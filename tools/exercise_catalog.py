"""Offline GymStar catalog validator and explicit, restartable backend bootstrap command."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import subprocess

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "data/exercise-catalog/tamadu"
IDS = {73, 75, 538, 537, 129, 135, 1689, 355, 1117, 310, 81, 83, 184, 222,
       567, 543, 348, 1882, 487, 92, 91, 272, 208, 805, 1185, 1336, 615, 371,
       507, 366, 294, 203, 257, 206, 1620, 1551, 475, 167, 458, 1104, 1574}


def resolve_alias(source_id: int, aliases: dict, records: dict) -> int:
    visited = set()
    while str(source_id) in aliases:
        if source_id in visited:
            raise ValueError("Source alias cycle")
        visited.add(source_id)
        source_id = int(aliases[str(source_id)])
    if source_id not in records:
        raise ValueError("Missing source alias target")
    return source_id


def image_frames(mapping: dict) -> list[tuple[str, str]]:
    frames = [(role, mapping[role]) for role in ("start", "end", "single") if role in mapping]
    frames.extend((f"step-{i + 1}", value) for i, value in enumerate(mapping.get("steps", [])))
    if not frames or any(not isinstance(path, str) or not path.startswith("exercise/") for _, path in frames):
        raise ValueError("Invalid source image mapping")
    return frames


def validate(directory: Path = DATASET) -> dict:
    if not __debug__:
        raise RuntimeError("Catalog validation requires Python assertions enabled; do not use -O/PYTHONOPTIMIZE")
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    raw = (directory / "exercises.json").read_bytes()
    assert hashlib.sha256(raw).hexdigest() == manifest["exercisesSha256"], "Dataset hash mismatch"
    entries = json.loads(raw)
    expected = {f"tamadu:{value}" for value in IDS} | {"gymstar:incline-treadmill-walking"}
    assert len(entries) == 42 and {entry["key"] for entry in entries} == expected
    source = json.loads((directory / "source/catalog.json").read_text(encoding="utf-8"))
    records = {entry["id"]: entry for entry in source["exercises"]}
    paths, hashes, identities = set(), set(), set()
    count = total = 0
    for entry in entries:
        assert entry['contentLocale'] == 'vi-VN' and entry['translationOrigin']
        assert entry['sourceContent']['description'] and entry['description']
        assert bool(entry['instructions']) == bool(entry['sourceContent']['instructions'])
        assert entry["equipment"] and isinstance(entry["primaryMuscles"], list) and entry["images"]
        assert entry["exerciseId"] not in identities
        identities.add(entry["exerciseId"])
        if entry["source"] == "tamadu":
            resolve_alias(entry["sourceId"], source["dup"], records)
            assert entry["name"] == records[entry["sourceId"]]["n"]["en"]
        for index, asset in enumerate(entry["images"]):
            assert asset["order"] == index
            assert asset["license"] in {"CC-BY-SA-4.0", "CC-BY-4.0", "CC0-1.0"}
            assert all(asset[field] for field in ("credit", "changes", "licenseUrl", "url", "sourceSha256"))
            path = (directory / asset["path"]).resolve(strict=True)
            assert path.is_relative_to(directory.parent.resolve()) and path not in paths
            paths.add(path)
            payload = path.read_bytes()
            digest = hashlib.sha256(payload).hexdigest()
            assert digest == asset["sha256"] and digest not in hashes
            hashes.add(digest)
            with Image.open(path) as image:
                image.load()
                assert image.format in {"JPEG", "PNG"}
                assert image.size == (asset["width"], asset["height"])
                assert max(image.size) <= 1024 and min(image.size) >= 200
            assert len(payload) == asset["bytes"]
            total += len(payload)
            count += 1
    assert count == manifest["imageCount"] and total == manifest["totalImageBytes"]
    assert next(x for x in entries if x["sourceId"] == 1620)["equipment"] == ["Dumbbell"]
    assert (directory / "ATTRIBUTION.md").is_file() and (directory / "LICENSE.md").is_file()
    localized = json.loads((ROOT / 'apps/mobile/src/features/exercise/exerciseVietnamese.json').read_text(encoding='utf-8'))
    for entry in entries:
        translated = localized['curated-' + entry['key'].replace(':', '-')]
        assert translated['source'] == entry['sourceContent']
        assert translated['vi'] == {key: entry[key] for key in ('description', 'instructions')}
    return {"entries": len(entries), "images": count, "imageBytes": total, "version": manifest["version"], "validation": "PASS"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("validate", "bootstrap"))
    parser.add_argument("--directory", type=Path, default=DATASET)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--jar", type=Path, default=ROOT / "services/backend/target/backend-0.0.1-SNAPSHOT.jar")
    args = parser.parse_args()
    print(json.dumps(validate(args.directory)), flush=True)
    if args.command == "bootstrap":
        if not args.jar.is_file():
            parser.error("Build backend first: services/backend/mvnw -DskipTests package")
        subprocess.run(["java", "-Xmx512m", "-XX:+UseSerialGC", "-jar", str(args.jar.resolve()),
                        "--server.port=0", "--gymstar.catalog.bootstrap.enabled=true",
                        f"--gymstar.catalog.bootstrap.directory={args.directory.resolve()}",
                        f"--gymstar.catalog.bootstrap.dry-run={str(args.dry_run).lower()}",
                        "--app.scheduling.enabled=false", "--ai.knowledge.outbox-worker.enabled=false",
                        "--ai.orphan-recovery.enabled=false"], cwd=ROOT / "services/backend", check=True)


if __name__ == "__main__":
    main()
