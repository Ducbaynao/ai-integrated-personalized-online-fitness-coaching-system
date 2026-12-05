"""Prepare Cohort 2 Dev candidate pool from train/ splits ONLY (0 model calls, 0 paid APIs).

Hard boundaries:
- Reads ONLY `train/` of `fitness coach.v4i.folder`, `Common Fitness Workouts.v16i.coco`,
  and `fitness.v1i.coco` (NEVER touches `valid/` or `test/`).
- Clusters Roboflow augmentations (.rf.<hash>), same-video frames, exact SHA-256 duplicates,
  and 8-way dihedral dHash near-duplicates (rotations + flips) so rotated/cropped copies are
  never counted as independent samples.
- Selects ~15 deterministic source groups per available known class + diverse OOC review
  candidates without using any model prediction.
- Preserves multi-person/multi-bbox flags for reviewer inspection (does NOT auto-convert to ASK).
- Generates blind HTML review UI + paged contact sheets outside Git using existing helpers.
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import re
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_TOOLS_DIR = Path(__file__).resolve().parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

import cohort2_collection as c2
import exercise_image_benchmark as bench
import prepare_fitness_coco_dev as coco_prep

DEFAULT_D1_ROOT = Path(r"C:\Users\Admin\Downloads\fitness coach.v4i.folder")
DEFAULT_D2_ROOT = Path(r"C:\Users\Admin\Downloads\Common Fitness Workouts.v16i.coco")
DEFAULT_PREV_COCO_ROOT = Path(r"C:\Users\Admin\Downloads\fitness.v1i.coco")
DEFAULT_EXTERNAL_REVIEW_DIR = Path(r"D:\Projects\cohort2-dev-collection-20261202\wave-a-candidates-review")
DEFAULT_REPO_OUT_DIR = Path("reports/evaluation/exercise-image/cohort2-dev-collection-20261202/wave-a-candidates-20261202")
DEFAULT_PROVISIONAL_MANIFEST = (
    DEFAULT_REPO_OUT_DIR / "candidate-manifest-67-provisional.json"
)
DEFAULT_V2_REVIEWED_DIR = Path(
    "reports/evaluation/exercise-image/cohort2-dev-collection-20261202/wave-a-candidates-20261202-v2-reviewed"
)
DEFAULT_V2_REVIEWED_MANIFEST = (
    DEFAULT_V2_REVIEWED_DIR / "cohort2-wave-a-manifest-v2-reviewed.json"
)
DEFAULT_WAVE_B_OUT_DIR = Path(
    "reports/evaluation/exercise-image/cohort2-dev-collection-20261202/wave-b-collection-20261202"
)

DEFAULT_ANALYZED_MANIFESTS: tuple[Path, ...] = (
    Path("reports/evaluation/exercise-image/internal-pilot-20261201/pilot-manifest.json"),
    Path("reports/evaluation/exercise-image/external-dev-pilot-20261202-v2-reviewed/pilot-manifest-v2-reviewed.json"),
    Path("reports/evaluation/exercise-image/p2-dev-experiment-20261202-v2-reviewed/unseen-train-holdaside-75-manifest-v2-reviewed.json"),
)

_IMAGE_EXTS: frozenset[str] = frozenset({".jpg", ".jpeg", ".png"})
_SAMPLING_SEED = "cohort2-wave-a-deterministic-20261202"


@dataclass
class SourceImageRecord:
    dataset: str  # "D1" | "D2" | "PREV"
    source_category: str
    rel_uri: str
    abs_path: Path
    file_name: str
    base_prefix: str
    image_sha256: str
    file_bytes: int
    dhashes_8way: tuple[int, ...]
    bbox_count: int = 1
    cutout_black_score: int = 0
    source_group: str = ""


def _require_train_only(dataset_root: Path) -> Path:
    train_dir = dataset_root.resolve() / "train"
    if not train_dir.is_dir():
        raise FileNotFoundError(f"Missing train/ directory under {dataset_root}")
    if train_dir.name.lower() != "train":
        raise ValueError(f"Refusing non-train path: {train_dir}")
    return train_dir


def _dihedral_dhash8(img_path: Path) -> tuple[tuple[int, ...], int]:
    """Compute 8-way dihedral 64-bit dHash (0/90/180/270 + flips) and simple black-cutout count."""
    from PIL import Image, ImageOps

    with Image.open(img_path) as im:
        norm = ImageOps.exif_transpose(im).convert("RGB")
        gray = norm.convert("L")
        out: list[int] = []
        cur = gray
        for _ in range(4):
            out.append(coco_prep._compute_single_dhash(cur) if hasattr(coco_prep, "_compute_single_dhash") else _dhash_gray(cur))
            out.append(_dhash_gray(ImageOps.mirror(cur)))
            cur = cur.rotate(90, expand=True)

        # Deterministic pixel hygiene metric: count near-zero-luminance 16x16 grid blocks (cutout squares)
        small_g = gray.resize((64, 64))
        px = list(small_g.getdata())
        black_blocks = 0
        for by in range(0, 64, 8):
            for bx in range(0, 64, 8):
                block = [px[(by + dy) * 64 + (bx + dx)] for dy in range(8) for dx in range(8)]
                if max(block) <= 4:
                    black_blocks += 1
        return tuple(out), black_blocks


def _dhash_gray(im_gray: Any) -> int:
    small = im_gray.resize((9, 8))
    px = list(small.getdata())
    val = 0
    for r in range(8):
        off = r * 9
        for c in range(8):
            val = (val << 1) | (1 if px[off + c + 1] > px[off + c] else 0)
    return val


def _video_family_key(dataset: str, base_prefix: str) -> tuple[str, str] | None:
    if dataset == "D2":
        if re.match(r"^youtube-\d+", base_prefix):
            return ("D2", "youtube_rooftop_pushup_video")
        m = re.match(r"^(\d+)-frame-at-", base_prefix)
        if m:
            return ("D2", f"frame_at_{m.group(1)}")
    if dataset == "D1":
        m = re.match(r"^push-up_(\d+)_mp4-", base_prefix)
        if m:
            return ("D1", f"pushup_mp4_{m.group(1)}")
    return None


def _subfamily_bucket(dataset: str, base_prefix: str) -> str:
    if dataset == "D2" and re.match(r"^youtube-\d+", base_prefix):
        return "d2_youtube_rooftop"
    if base_prefix.startswith("frame_"):
        return "d1_frame_seq"
    if base_prefix.startswith("Copy-of-push-up-164_merged_mp4"):
        return "d1_merged_mp4"
    if base_prefix.startswith("push-up_"):
        return "d1_pushup_mp4"
    if base_prefix.startswith("-_2024"):
        return "d1_ts_2024"
    if re.match(r"^\d+-frame-at-", base_prefix):
        return "d2_frame_at"
    return f"{dataset.lower()}_{base_prefix[:12]}"


def _load_d1_train(d1_root: Path) -> list[SourceImageRecord]:
    train_dir = _require_train_only(d1_root)
    records: list[SourceImageRecord] = []
    for sub in sorted(train_dir.iterdir()):
        if not sub.is_dir():
            continue
        for p in sorted(sub.iterdir()):
            if not p.is_file() or p.suffix.lower() not in _IMAGE_EXTS:
                continue
            raw = p.read_bytes()
            dhashes, black_blocks = _dihedral_dhash8(p)
            records.append(
                SourceImageRecord(
                    dataset="D1",
                    source_category=sub.name,
                    rel_uri=p.relative_to(train_dir).as_posix(),
                    abs_path=p,
                    file_name=p.name,
                    base_prefix=p.name.split(".rf.", 1)[0],
                    image_sha256=bench.sha256_hex(raw),
                    file_bytes=len(raw),
                    dhashes_8way=dhashes,
                    bbox_count=1,
                    cutout_black_score=black_blocks,
                )
            )
    return records


def _load_coco_train(coco_root: Path, *, dataset_tag: str) -> list[SourceImageRecord]:
    train_dir = _require_train_only(coco_root)
    ann_path = train_dir / "_annotations.coco.json"
    if not ann_path.is_file():
        raise FileNotFoundError(f"Missing COCO train annotations: {ann_path}")
    coco = json.loads(ann_path.read_text(encoding="utf-8"))
    cats = {int(c["id"]): str(c["name"]) for c in coco["categories"]}
    anns: dict[int, list[str]] = collections.defaultdict(list)
    for ann in coco["annotations"]:
        anns[int(ann["image_id"])].append(cats[int(ann["category_id"])])

    records: list[SourceImageRecord] = []
    for im_rec in sorted(coco["images"], key=lambda r: (str(r["file_name"]), int(r["id"]))):
        fname = str(im_rec["file_name"])
        p = (train_dir / fname).resolve()
        if p.parent != train_dir or not p.is_file():
            raise FileNotFoundError(f"Image missing or escapes {train_dir}: {fname}")
        raw = p.read_bytes()
        lbls = anns.get(int(im_rec["id"]), [])
        uniq = sorted(set(lbls))
        src_cat = "+".join(uniq) if uniq else "NO_ANNOTATION"
        dhashes, black_blocks = _dihedral_dhash8(p)
        records.append(
            SourceImageRecord(
                dataset=dataset_tag,
                source_category=src_cat,
                rel_uri=fname,
                abs_path=p,
                file_name=fname,
                base_prefix=fname.split(".rf.", 1)[0],
                image_sha256=bench.sha256_hex(raw),
                file_bytes=len(raw),
                dhashes_8way=dhashes,
                bbox_count=len(lbls),
                cutout_black_score=black_blocks,
            )
        )
    return records


def _load_analyzed_sha256s(manifest_paths: tuple[Path, ...]) -> set[str]:
    shas: set[str] = set()
    for p in manifest_paths:
        if p.is_file():
            _, raw_cases = bench._parse_manifest_entries(p)
            for c in raw_cases:
                s = str(c.get("image_sha256", "")).strip().lower()
                if s:
                    shas.add(s)
    return shas


def _proposed_mapping_for_source(dataset: str, source_category: str) -> dict[str, Any]:
    """Deterministic label mapping table (Req 1): pushdown visually verified as push-up."""
    if dataset == "D2" and source_category == "plank":
        return {
            "proposed_label": "plank",
            "evaluability": "KNOWN_IN_CATALOG",
            "mapping_note": "Direct map; reviewer must filter side_plank / reverse_plank / push-up / diagrams.",
            "requires_ooc_or_ask_review": False,
        }
    if (dataset == "D1" and source_category == "push up") or (dataset == "D2" and source_category == "pushups"):
        return {
            "proposed_label": "push-up",
            "evaluability": "KNOWN_IN_CATALOG",
            "mapping_note": "Direct map (pushups -> push-up); reviewer checks knee/high-plank boundary.",
            "requires_ooc_or_ask_review": False,
        }
    if dataset == "D2" and source_category == "pushdown":
        return {
            "proposed_label": "push-up",
            "evaluability": "KNOWN_IN_CATALOG",
            "mapping_note": "Visual audit of all 30/30 rf bases confirmed rooftop push-up lowering phase (0/30 tricep pushdown).",
            "requires_ooc_or_ask_review": False,
        }
    if (dataset == "D1" and source_category == "squat") or (dataset == "D2" and source_category == "squats"):
        return {
            "proposed_label": "squat",
            "evaluability": "KNOWN_IN_CATALOG",
            "mapping_note": "Direct map (squats -> squat); includes bodyweight/DB/barbell.",
            "requires_ooc_or_ask_review": False,
        }
    if (dataset == "D1" and source_category == "lunge") or (dataset == "D2" and source_category == "lungees"):
        return {
            "proposed_label": "OUT_OF_CATALOG:lunge",
            "evaluability": "OUT_OF_CATALOG",
            "mapping_note": "Needs reviewer confirmation: clear lunge OOC vs blurred/text-card ASK.",
            "requires_ooc_or_ask_review": True,
        }
    if dataset == "D2" and source_category == "jumping jacks":
        return {
            "proposed_label": "OUT_OF_CATALOG:jumping_jacks",
            "evaluability": "OUT_OF_CATALOG",
            "mapping_note": "Needs reviewer confirmation: OOC jumping jacks vs cartoon/collage ASK.",
            "requires_ooc_or_ask_review": True,
        }
    if dataset == "D2" and source_category == "crunches":
        return {
            "proposed_label": "OUT_OF_CATALOG:crunches",
            "evaluability": "OUT_OF_CATALOG",
            "mapping_note": "Needs reviewer confirmation: OOC crunches/bicycle crunch vs ASK.",
            "requires_ooc_or_ask_review": True,
        }
    if dataset == "D2" and source_category == "standing":
        return {
            "proposed_label": "OUT_OF_CATALOG:standing",
            "evaluability": "OUT_OF_CATALOG",
            "mapping_note": "Needs reviewer confirmation: idle standing OOC vs 2-frame front-squat collage ASK.",
            "requires_ooc_or_ask_review": True,
        }
    return {
        "proposed_label": f"UNMAPPED:{source_category}",
        "evaluability": "AMBIGUOUS",
        "mapping_note": "Unannotated or multi-label in source; requires manual review.",
        "requires_ooc_or_ask_review": True,
    }


def _select_spread_deterministic(
    clusters: list[dict[str, Any]],
    *,
    target_count: int,
    seed: str,
) -> list[dict[str, Any]]:
    """Deterministically select up to target_count clusters spread across subfamilies without model info."""
    if len(clusters) <= target_count:
        return list(clusters)

    by_bucket: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for cl in clusters:
        key = bench.sha256_hex(f"{seed}:{cl['source_group']}".encode())
        cl["_sort_key"] = key
        by_bucket[cl["subfamily_bucket"]].append(cl)

    for b in by_bucket.values():
        b.sort(key=lambda c: c["_sort_key"])

    bucket_names = sorted(by_bucket.keys(), key=lambda name: bench.sha256_hex(f"{seed}:bucket:{name}".encode()))
    chosen: list[dict[str, Any]] = []
    idx = 0
    while len(chosen) < target_count:
        progressed = False
        for bname in bucket_names:
            arr = by_bucket[bname]
            if idx < len(arr):
                chosen.append(arr[idx])
                progressed = True
                if len(chosen) >= target_count:
                    break
        if not progressed:
            break
        idx += 1
    return chosen


def build_cohort2_candidate_package(
    *,
    d1_root: Path = DEFAULT_D1_ROOT,
    d2_root: Path = DEFAULT_D2_ROOT,
    prev_coco_root: Path = DEFAULT_PREV_COCO_ROOT,
    analyzed_manifests: tuple[Path, ...] = DEFAULT_ANALYZED_MANIFESTS,
    external_review_dir: Path = DEFAULT_EXTERNAL_REVIEW_DIR,
    repo_out_dir: Path = DEFAULT_REPO_OUT_DIR,
    known_candidates_per_class: int = 15,
) -> dict[str, Any]:
    """Build inventory, cluster overlaps, deterministic candidates, blind UI, and 22-class progress report."""
    d1_recs = _load_d1_train(d1_root)
    d2_recs = _load_coco_train(d2_root, dataset_tag="D2")
    prev_recs = _load_coco_train(prev_coco_root, dataset_tag="PREV")
    analyzed_shas = _load_analyzed_sha256s(analyzed_manifests)

    all_recs = prev_recs + d1_recs + d2_recs
    n = len(all_recs)
    parent = list(range(n))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    def union(i: int, j: int) -> None:
        ri, rj = find(i), find(j)
        if ri != rj:
            parent[ri] = rj

    # 1. Exact SHA-256 merge
    by_sha: dict[str, int] = {}
    for i, r in enumerate(all_recs):
        if r.image_sha256 in by_sha:
            union(i, by_sha[r.image_sha256])
        else:
            by_sha[r.image_sha256] = i

    # 2. Roboflow base prefix merge within same (dataset, source_category)
    by_ds_cat_base: dict[tuple[str, str, str], int] = {}
    for i, r in enumerate(all_recs):
        k = (r.dataset, r.source_category, r.base_prefix)
        if k in by_ds_cat_base:
            union(i, by_ds_cat_base[k])
        else:
            by_ds_cat_base[k] = i

    # 3. Video prefix merge
    by_vid: dict[tuple[str, str], int] = {}
    for i, r in enumerate(all_recs):
        vk = _video_family_key(r.dataset, r.base_prefix)
        if vk is not None:
            if vk in by_vid:
                union(i, by_vid[vk])
            else:
                by_vid[vk] = i

    # 4. Pairwise perceptual dihedral dHash across unique (dataset, source_category, base_prefix) reps
    rep_idxs = list(by_ds_cat_base.values())
    exact_d1_d2_shas = {r.image_sha256 for r in d1_recs} & {r.image_sha256 for r in d2_recs}
    exact_d1_prev_shas = {r.image_sha256 for r in d1_recs} & {r.image_sha256 for r in prev_recs}
    exact_d2_prev_shas = {r.image_sha256 for r in d2_recs} & {r.image_sha256 for r in prev_recs}
    cross_d1_d2_links: list[dict[str, Any]] = []
    cross_prev_links: list[dict[str, Any]] = []

    for pos_a in range(len(rep_idxs)):
        ia = rep_idxs[pos_a]
        ra = all_recs[ia]
        ha0 = ra.dhashes_8way[0]
        for pos_b in range(pos_a + 1, len(rep_idxs)):
            ib = rep_idxs[pos_b]
            rb = all_recs[ib]
            hb = rb.dhashes_8way
            d_upright = min((ha0 ^ hb[0]).bit_count(), (ha0 ^ hb[1]).bit_count())
            d_rot = min((ha0 ^ h).bit_count() for h in hb[2:])
            same_cat = (ra.dataset == rb.dataset) and (ra.source_category == rb.source_category)
            same_semantic = (
                _proposed_mapping_for_source(ra.dataset, ra.source_category)["proposed_label"]
                == _proposed_mapping_for_source(rb.dataset, rb.source_category)["proposed_label"]
            )
            same_vid_family = (
                ra.dataset == rb.dataset
                and ra.source_category == rb.source_category
                and _subfamily_bucket(ra.dataset, ra.base_prefix) == _subfamily_bucket(rb.dataset, rb.base_prefix)
                and _subfamily_bucket(ra.dataset, ra.base_prefix)
                in ("d1_frame_seq", "d1_merged_mp4", "d1_pushup_mp4", "d2_frame_at")
            )
            touches_prev = "PREV" in (ra.dataset, rb.dataset)
            if same_vid_family:
                matched = d_upright <= 11 or d_rot <= 4
            elif same_cat or same_semantic or touches_prev:
                matched = d_upright <= 6 or d_rot <= 3
            else:
                matched = d_upright <= 2 or d_rot <= 2
            if matched:
                union(ia, ib)
                if {ra.dataset, rb.dataset} == {"D1", "D2"}:
                    cross_d1_d2_links.append(
                        {
                            "d1_ref": f"{ra.dataset}/{ra.source_category}/{ra.base_prefix}" if ra.dataset == "D1" else f"{rb.dataset}/{rb.source_category}/{rb.base_prefix}",
                            "d2_ref": f"{rb.dataset}/{rb.source_category}/{rb.base_prefix}" if rb.dataset == "D2" else f"{ra.dataset}/{ra.source_category}/{ra.base_prefix}",
                            "d_upright": d_upright,
                            "d_rot": d_rot,
                        }
                    )
                elif touches_prev and not (ra.dataset == "PREV" and rb.dataset == "PREV"):
                    other = rb if ra.dataset == "PREV" else ra
                    prev_m = ra if ra.dataset == "PREV" else rb
                    cross_prev_links.append(
                        {
                            "candidate_ref": f"{other.dataset}/{other.source_category}/{other.base_prefix}",
                            "prev_ref": f"{prev_m.source_category}/{prev_m.base_prefix}",
                            "d_upright": d_upright,
                            "d_rot": d_rot,
                        }
                    )

    # Group clusters & identify any cluster touching PREV or analyzed SHA-256
    clusters_by_root: dict[int, list[SourceImageRecord]] = collections.defaultdict(list)
    for i, r in enumerate(all_recs):
        clusters_by_root[find(i)].append(r)

    excluded_roots: set[int] = set()
    for root, members in clusters_by_root.items():
        if any(m.dataset == "PREV" or m.image_sha256 in analyzed_shas for m in members):
            excluded_roots.add(root)

    # Assign deterministic source_group IDs to clean (non-PREV) D1/D2 clusters
    clean_clusters: list[dict[str, Any]] = []
    raw_counts_by_ds_cat = collections.Counter((r.dataset, r.source_category) for r in (d1_recs + d2_recs))
    clean_group_counts_by_mapped = collections.Counter()
    excluded_group_counts_by_ds_cat = collections.Counter()

    sorted_roots = sorted(
        clusters_by_root.keys(),
        key=lambda rt: (
            min(m.dataset for m in clusters_by_root[rt]),
            min(m.source_category for m in clusters_by_root[rt]),
            min(m.file_name for m in clusters_by_root[rt]),
        ),
    )

    sg_counter = 0
    for root in sorted_roots:
        members = [m for m in clusters_by_root[root] if m.dataset in ("D1", "D2")]
        if not members:
            continue
        if root in excluded_roots:
            prim = min((m.dataset, m.source_category) for m in members)
            excluded_group_counts_by_ds_cat[prim] += 1
            continue

        sg_counter += 1
        sg_id = f"c2src_{sg_counter:04d}"
        for m in members:
            m.source_group = sg_id

        # Deterministic pixel-hygiene representative choice (no model info): fewest cutout black blocks, then filename
        members_sorted = sorted(members, key=lambda m: (m.cutout_black_score, m.dataset, m.file_name))
        rep = members_sorted[0]

        # Resolve source labels present in this cluster
        distinct_ds_cats = sorted({(m.dataset, m.source_category) for m in members})
        if all(sc == "NO_ANNOTATION" for _, sc in distinct_ds_cats):
            continue

        non_empty_cats = [(ds, sc) for ds, sc in distinct_ds_cats if sc != "NO_ANNOTATION"]
        mapped_infos = [_proposed_mapping_for_source(ds, sc) for ds, sc in non_empty_cats]
        distinct_proposed = sorted({mi["proposed_label"] for mi in mapped_infos})
        primary_ds, primary_src_cat = non_empty_cats[0]
        primary_map = _proposed_mapping_for_source(primary_ds, primary_src_cat)

        has_multi_bbox = any(m.bbox_count > 1 for m in members)
        has_cross_label = len(distinct_proposed) > 1
        review_flags: list[str] = []
        if has_multi_bbox:
            review_flags.append("MULTI_BBOX_IDENTIFY_PRIMARY_SUBJECT")
        if has_cross_label:
            review_flags.append(f"CROSS_SOURCE_LABEL_CONFLICT({'|'.join(distinct_proposed)})")
        if primary_map["requires_ooc_or_ask_review"]:
            review_flags.append("NEEDS_REVIEW_OOC_OR_ASK")
        if rep.cutout_black_score >= 2:
            review_flags.append("HAS_ROBOFLOW_CUTOUT_SQUARES")

        clean_group_counts_by_mapped[primary_map["proposed_label"]] += 1
        clean_clusters.append(
            {
                "source_group": sg_id,
                "dataset": rep.dataset,
                "source_category": primary_src_cat,
                "all_source_categories": [f"{ds}/{sc}" for ds, sc in non_empty_cats],
                "proposed_label": primary_map["proposed_label"],
                "evaluability": primary_map["evaluability"],
                "member_count": len(members),
                "unique_rf_bases": len({m.base_prefix for m in members}),
                "subfamily_bucket": _subfamily_bucket(rep.dataset, rep.base_prefix),
                "multi_bbox_flag": has_multi_bbox,
                "cross_label_flag": has_cross_label,
                "review_flag": "; ".join(review_flags),
                "representative": rep,
            }
        )

    # Deterministic selection of candidates (Req 3):
    # - 15 source groups per available known class (plank, push-up, squat)
    # - Diverse OOC review candidates across lunge, jumping jacks, crunches, standing
    by_proposed: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for cl in clean_clusters:
        by_proposed[cl["proposed_label"]].append(cl)

    selected_candidates: list[dict[str, Any]] = []

    # 1. Plank (all from D2/plank)
    selected_candidates.extend(
        _select_spread_deterministic(by_proposed.get("plank", []), target_count=known_candidates_per_class, seed=_SAMPLING_SEED + ":plank")
    )
    # 2. Push-up (spread across D1 prefix families + D2 youtube video)
    selected_candidates.extend(
        _select_spread_deterministic(by_proposed.get("push-up", []), target_count=known_candidates_per_class, seed=_SAMPLING_SEED + ":push-up")
    )
    # 3. Squat (stratified D1 + D2: 8 from D1, 7 from D2)
    sq_all = by_proposed.get("squat", [])
    sq_d1 = _select_spread_deterministic([c for c in sq_all if c["dataset"] == "D1"], target_count=8, seed=_SAMPLING_SEED + ":squat_d1")
    sq_d2 = _select_spread_deterministic([c for c in sq_all if c["dataset"] == "D2"], target_count=7, seed=_SAMPLING_SEED + ":squat_d2")
    selected_candidates.extend(sq_d1 + sq_d2)

    # 4. OOC / ASK-review candidates (stratified across lunge, jumping jacks, crunches, standing)
    lunge_all = by_proposed.get("OUT_OF_CATALOG:lunge", [])
    lunge_d1 = _select_spread_deterministic([c for c in lunge_all if c["dataset"] == "D1"], target_count=4, seed=_SAMPLING_SEED + ":lunge_d1")
    lunge_d2 = _select_spread_deterministic([c for c in lunge_all if c["dataset"] == "D2"], target_count=4, seed=_SAMPLING_SEED + ":lunge_d2")
    selected_candidates.extend(lunge_d1 + lunge_d2)
    selected_candidates.extend(
        _select_spread_deterministic(by_proposed.get("OUT_OF_CATALOG:jumping_jacks", []), target_count=6, seed=_SAMPLING_SEED + ":jj")
    )
    selected_candidates.extend(
        _select_spread_deterministic(by_proposed.get("OUT_OF_CATALOG:crunches", []), target_count=6, seed=_SAMPLING_SEED + ":crunch")
    )
    selected_candidates.extend(
        _select_spread_deterministic(by_proposed.get("OUT_OF_CATALOG:standing", []), target_count=2, seed=_SAMPLING_SEED + ":standing")
    )

    # Sort deterministically by (evaluability, proposed_label, source_group)
    selected_candidates.sort(
        key=lambda c: (
            0 if c["evaluability"] == "KNOWN_IN_CATALOG" else 1,
            c["proposed_label"],
            c["source_group"],
        )
    )

    # Assign blind case_ids and copy ONLY candidate images to external_review_dir/images/
    external_review_dir = external_review_dir.resolve()
    repo_out_dir = repo_out_dir.resolve()
    images_out = external_review_dir / "images"
    pages_out = external_review_dir / "pages"
    images_out.mkdir(parents=True, exist_ok=True)
    pages_out.mkdir(parents=True, exist_ok=True)
    repo_out_dir.mkdir(parents=True, exist_ok=True)
    for old_f in images_out.glob("c2cand-*"):
        if old_f.is_file():
            old_f.unlink()
    for old_p in pages_out.glob("page-*.png"):
        if old_p.is_file():
            old_p.unlink()

    manifest_cases: list[dict[str, Any]] = []
    csv_rows: list[dict[str, Any]] = []
    ui_items: list[dict[str, Any]] = []

    for idx, cl in enumerate(selected_candidates, start=1):
        rep: SourceImageRecord = cl["representative"]
        cid = f"c2cand-{idx:03d}"
        ext = rep.abs_path.suffix.lower() or ".jpg"
        ui_rel = f"images/{cid}{ext}"
        raw_bytes = rep.abs_path.read_bytes()
        (external_review_dir / ui_rel).write_bytes(raw_bytes)

        manifest_cases.append(
            {
                "case_id": cid,
                "image_sha256": rep.image_sha256,
                "protected_uri": f"{rep.dataset}/train/{rep.rel_uri}",
                "source_group": cl["source_group"],
                "split": "dev",
                "ground_truth": cl["proposed_label"],
                "evaluability": cl["evaluability"],
                "slice_tags": [
                    "cohort2_wave_a_candidate",
                    f"source_{rep.dataset.lower()}",
                    f"raw_cat_{cl['source_category'].replace(' ', '_')}",
                    *(["multi_bbox_review"] if cl["multi_bbox_flag"] else []),
                ],
                "consent_reference": f"ROBOFLOW_CC_BY_4_0_{rep.dataset}_TRAIN_ORIGIN_UNVERIFIED",
                "label_version": bench.TAXONOMY_V2_VERSION,
                "provisional_unreviewed": True,
                "user_confirmed": False,
                "review_flag": cl["review_flag"],
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            }
        )
        csv_rows.append(
            {
                "sheet_index": idx,
                "case_id": cid,
                "source_group": cl["source_group"],
                "source_dataset": rep.dataset,
                "source_label": cl["source_category"],
                "provisional_label": cl["proposed_label"],
                "evaluability": cl["evaluability"],
                "review_flag": cl["review_flag"],
                "image_sha256": rep.image_sha256,
                "user_decision": "",
                "user_confirmed_label": "",
                "user_confirmed_evaluability": "",
                "include_in_cohort2": "",
                "reviewer_note": "",
            }
        )
        ui_items.append(
            {
                "sheet_index": idx,
                "case_id": cid,
                "source_group": cl["source_group"],
                "source_label": f"{rep.dataset}/{cl['source_category']}",
                "provisional_label": cl["proposed_label"],
                "evaluability": cl["evaluability"],
                "review_flag": cl["review_flag"],
                "protected_uri": ui_rel,
                "ui_image_rel": ui_rel,
            }
        )

    manifest_obj = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "fixtureKind": "COHORT2_WAVE_A_PROVISIONAL_CANDIDATES_UNREVIEWED",
        "scope": "TRAIN_SPLIT_ONLY (valid and test UNOPENED; 0 model calls; 0 paid APIs)",
        "taxonomyVersion": bench.TAXONOMY_V2_VERSION,
        "provisionalLabelStatus": "PROVISIONAL_UNREVIEWED_CANDIDATE_POOL",
        "userConfirmed": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "originProvenanceStatus": "ROBOFLOW_UNIVERSE_CC_BY_4_0_ORIGINAL_CAPTURE_UNVERIFIED",
        "note": (
            "Provisional candidate pool from train/ splits ONLY. Not yet reviewed or confirmed by user/specialists. "
            "Different dataset names do NOT establish source/person independence."
        ),
        "cases": manifest_cases,
    }
    manifest_path = repo_out_dir / "candidate-manifest-67-provisional.json"
    bench._atomic_write_json(manifest_path, manifest_obj)
    bench.validate_manifest_cases(manifest_cases)
    manifest_sha = bench.sha256_hex(manifest_path.read_bytes())

    csv_path = repo_out_dir / "candidate-review-checklist-67.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(csv_rows[0].keys()))
        w.writeheader()
        w.writerows(csv_rows)

    # Render paged blind PNG contact sheets + blind review HTML reusing benchmark helpers
    pages = _split_cohort2_candidates_into_pages(ui_items)
    page_paths: list[str] = []
    for p in pages:
        p_path = pages_out / p["file_name"]
        bench._render_paged_review_sheet(
            page_info=p,
            total_pages=len(pages),
            train_dir=external_review_dir,
            manifest_sha256=manifest_sha,
            out_path=p_path,
        )
        page_paths.append(str(p_path))

    extra_ooc = [
        "OUT_OF_CATALOG:lunge",
        "OUT_OF_CATALOG:jumping_jacks",
        "OUT_OF_CATALOG:crunches",
        "OUT_OF_CATALOG:standing",
        "OUT_OF_CATALOG:reverse_plank",
        "AMBIGUOUS:needs_ask_review",
    ]
    scope_notice_html = (
        "<strong>Dot ung vien Cohort 2 Dev (CHUA review, CHUA co user confirmed):</strong> "
        f"{len(ui_items)} nhom nguon doc lap duoc chon theo quy tac co dinh tu <code>train/</code> cua 2 bo dataset "
        "(<code>valid/</code> &amp; <code>test/</code> van dong; 0 model/API calls; 0 anh trung voi tap cu).<br>"
        "<strong>Luu y quan trong:</strong> Cac anh co co <code>MULTI_BBOX_IDENTIFY_PRIMARY_SUBJECT</code> hoac "
        "<code>NEEDS_REVIEW_OOC_OR_ASK</code> can reviewer xac dinh doi tuong chinh / phan loai OOC vs ASK, khong tu dong ep thanh ASK."
    )
    html_path = external_review_dir / "review-ui.html"
    bench._atomic_write_text(
        html_path,
        bench._build_external_dev_review_html(
            manifest_sha256=manifest_sha,
            pages=pages,
            items_for_ui=ui_items,
            ui_title=f"Review Mu {len(ui_items)} Ung Vien Cohort 2 Dev (Wave A)",
            manifest_label=manifest_path.name,
            csv_export_filename="cohort2-wave-a-candidates-67-reviewed.csv",
            storage_prefix="cohort2_wave_a_review_",
            scope_notice_html=scope_notice_html,
            extra_ooc_labels=extra_ooc,
        ),
    )

    readme_rev = [
        f"# Huong dan Review Mu {len(ui_items)} Ung Vien Cohort 2 Dev (Wave A)",
        "",
        f"- **Manifest:** `{manifest_path.name}` (`manifestSha256={manifest_sha}`)",
        "- **Trang thai:** `PROVISIONAL_UNREVIEWED_CANDIDATE_POOL` (0 prediction hien thi; 0 ca tu ghi user confirmed).",
        f"- **Giao dien review tuong tac (mo bang trinh duyet):** `{html_path}`",
        "- **Contact sheets anh lon (360x360):**",
    ]
    for p, p_str in zip(pages, page_paths):
        readme_rev.append(f"  - Trang {p['page_number']}/{len(pages)} ({p['title']}, {len(p['items'])} anh): `{p_str}`")
    bench._atomic_write_text(external_review_dir / "README-REVIEW.md", "\n".join(readme_rev) + "\n")

    # Build 22-class progress table (Req 5)
    candidate_counts_by_label = collections.Counter(c["proposed_label"] for c in selected_candidates)
    raw_by_mapped = collections.Counter()
    for (ds, sc), cnt in raw_counts_by_ds_cat.items():
        if ds == "PREV" or sc == "NO_ANNOTATION":
            continue
        mapped = _proposed_mapping_for_source(ds, sc)["proposed_label"]
        raw_by_mapped[mapped] += cnt

    progress_22: list[dict[str, Any]] = []
    for lbl in bench.CANONICAL_LABELS_22:
        cand_n = candidate_counts_by_label.get(lbl, 0)
        clean_sg = clean_group_counts_by_mapped.get(lbl, 0)
        raw_n = raw_by_mapped.get(lbl, 0)
        progress_22.append(
            {
                "label": lbl,
                "target_dev_groups": 10,
                "raw_train_images": raw_n,
                "clean_source_groups": clean_sg,
                "candidates_selected_for_review": cand_n,
                "reviewed_count": 0,
                "confirmed_count": 0,
                "remaining_gap_to_target_10": 10,
                "note": (
                    "Available in D1/D2 train; pushdown verified 0/30 tricep pushdown (all rooftop push-up)."
                    if lbl in ("plank", "push-up", "squat")
                    else ("0/30 D2 pushdown were tricep pushdown (all rooftop push-up)." if lbl == "tricep pushdown" else "Missing from both datasets (0 raw images).")
                ),
            }
        )

    summary_obj = {
        "schemaVersion": "cohort2-wave-a-inventory-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "scope": "TRAIN_ONLY (valid and test UNOPENED; 0 model calls; 0 paid APIs)",
        "rawCountsByDatasetAndSourceCategory": {f"{ds}/{sc}": cnt for (ds, sc), cnt in sorted(raw_counts_by_ds_cat.items())},
        "totalRawTrainImagesD1D2": len(d1_recs) + len(d2_recs),
        "totalRawTrainImagesD1": len(d1_recs),
        "totalRawTrainImagesD2": len(d2_recs),
        "prevCocoTrainImagesChecked": len(prev_recs),
        "overlaps": {
            "exactSha256_D1_and_D2": len(exact_d1_d2_shas),
            "exactSha256_D1_and_PrevCocoTrain": len(exact_d1_prev_shas),
            "exactSha256_D2_and_PrevCocoTrain": len(exact_d2_prev_shas),
            "perceptualLinks_D1_vs_D2_count": len(cross_d1_d2_links),
            "perceptualLinks_vs_PrevCocoTrain_count": len(cross_prev_links),
            "clustersExcludedDueToPrevOverlap": len(excluded_roots),
            "sampleCrossD1D2Links": cross_d1_d2_links[:25],
            "sampleCrossPrevLinks": cross_prev_links[:25],
        },
        "cleanSourceGroupsByProposedLabel": dict(sorted(clean_group_counts_by_mapped.items())),
        "selectedCandidatesTotal": len(manifest_cases),
        "selectedCandidatesByLabel": dict(sorted(candidate_counts_by_label.items())),
        "reviewedLabelsCount": 0,
        "confirmedLabelsCount": 0,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "originProvenanceStatus": "ROBOFLOW_UNIVERSE_CC_BY_4_0_ORIGINAL_CAPTURE_UNVERIFIED",
        "externalReviewUiPath": str(html_path),
        "externalReviewPagesDir": str(pages_out),
        "manifestPath": str(manifest_path),
        "manifestSha256": manifest_sha,
        "progressTable22Classes": progress_22,
    }
    bench._atomic_write_json(repo_out_dir / "inventory-and-overlap-summary.json", summary_obj)
    bench._atomic_write_text(
        repo_out_dir / "cohort2-22class-progress-report.md",
        _render_progress_report_markdown(summary_obj),
    )
    return summary_obj


def _split_cohort2_candidates_into_pages(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    by_label: dict[str, list[dict[str, Any]]] = collections.defaultdict(list)
    for it in items:
        by_label[str(it["provisional_label"])].append(it)

    order = [
        ("plank", "Known Candidate: Plank (D2)"),
        ("push-up", "Known Candidate: Push-up (D1 + D2)"),
        ("squat", "Known Candidate: Squat (D1 + D2)"),
        ("OUT_OF_CATALOG:lunge", "Review OOC/ASK: Lunge (D1 + D2)"),
        ("OUT_OF_CATALOG:jumping_jacks", "Review OOC/ASK: Jumping Jacks (D2)"),
        ("OUT_OF_CATALOG:crunches", "Review OOC/ASK: Crunches (D2)"),
        ("OUT_OF_CATALOG:standing", "Review OOC/ASK: Standing / Collage (D2)"),
    ]
    pages: list[dict[str, Any]] = []
    page_num = 0
    for lbl, title in order:
        arr = by_label.pop(lbl, [])
        if not arr:
            continue
        chunks = [arr[i : i + 8] for i in range(0, len(arr), 8)]
        for c_idx, ch in enumerate(chunks, start=1):
            page_num += 1
            suffix = f" ({c_idx}/{len(chunks)})" if len(chunks) > 1 else ""
            slug = lbl.replace("OUT_OF_CATALOG:", "ooc-").replace("_", "-").replace(" ", "-")
            pages.append(
                {
                    "page_number": page_num,
                    "slug": f"{slug}-{c_idx}",
                    "file_name": f"page-{page_num:02d}-{slug}-{c_idx}.png",
                    "title": f"{title}{suffix}",
                    "items": ch,
                }
            )
    return pages


def _render_progress_report_markdown(summary: dict[str, Any]) -> str:
    ov = summary["overlaps"]
    lines = [
        "# Inventory & Tiến Độ Ứng Viên Cohort 2 Dev — Wave A (Chỉ `train/`)",
        "",
        "> **Phạm vi:** Chỉ đọc `train/` của `fitness coach.v4i.folder` (`D1`) và `Common Fitness Workouts.v16i.coco` (`D2`); **không** mở `valid/` hoặc `test/`, **không** chạy model hoặc API trả phí.  ",
        "> **Trạng thái review:** `PROVISIONAL_UNREVIEWED_CANDIDATE_POOL` (**`0` nhãn đã review / `0` user confirmed**).  ",
        f"> **Provenance:** `{summary['trainProvenanceStatus']}` · `{summary['originProvenanceStatus']}`. Khác tên dataset **không** đồng nghĩa độc lập người/nguồn.  ",
        f"> **Giao diện review mù ngoài Git:** `{summary['externalReviewUiPath']}`",
        "",
        "---",
        "",
        "## 1. Inventory `train/` & ánh xạ nhãn đề xuất",
        "",
        "| Nguồn (`train/` only) | Nhãn gốc | Ảnh thô | Ánh xạ đề xuất | Ghi chú kiểm tra |",
        "|---|---|---:|---|---|",
    ]
    for key, cnt in sorted(summary["rawCountsByDatasetAndSourceCategory"].items()):
        ds, sc = key.split("/", 1)
        if sc == "NO_ANNOTATION":
            lines.append(f"| `{ds}` | `NO_ANNOTATION` | {cnt} | Loại khỏi ứng viên | 36 ảnh COCO không có bbox |")
        else:
            mp = _proposed_mapping_for_source(ds, sc)
            lines.append(f"| `{ds}` | `{sc}` | {cnt} | `{mp['proposed_label']}` (`{mp['evaluability']}`) | {mp['mapping_note']} |")

    lines.extend(
        [
            "",
            "**Kết luận kiểm tra ảnh `D2/pushdown` (`90` ảnh thô / `30` `.rf.` bases):**",
            "- Sau khi kiểm tra trực quan toàn bộ `30/30` base của `D2/pushdown`, **`30/30` là động tác hạ người `push-up` từ cùng một video YouTube trên sân thượng** (`0/30` là `tricep pushdown`). Đã gộp vào nhóm video `youtube` của `push-up` và **không** map vào `tricep pushdown` (`tricep pushdown` giữ `0`).",
            "",
            "---",
            "",
            "## 2. Gom nhóm augmentation/video & kiểm tra trùng chéo",
            "",
            "- **Gom nhóm:** SHA-256 trùng khít + prefix Roboflow `.rf.<hash>` (gộp crop, xoay ±10°, xoay 90°, blur, noise, cutout, brightness) + prefix chuỗi video (`D2/youtube-*`, `D2/<id>-frame-at-*`, `D1/push-up_<id>_mp4-*`, `dHash <= 11` trong cùng chuỗi clip) + perceptual 8 hướng xoay/lật `dHash` (`upright <= 6` / `rot <= 3` nội lớp & vs `PREV`; `upright <= 2` / `rot <= 2` liên lớp).",
            f"- **Trùng chính xác `SHA-256`:** `D1 ↔ D2 = {ov['exactSha256_D1_and_D2']}`, `D1 ↔ PREV = {ov['exactSha256_D1_and_PrevCocoTrain']}`, `D2 ↔ PREV = {ov['exactSha256_D2_and_PrevCocoTrain']}`.",
            f"- **Liên kết near-duplicate perceptual (`dHash`):** `D1 ↔ D2 = {ov['perceptualLinks_D1_vs_D2_count']}` cặp; liên kết với `PREV` (`fitness.v1i.coco/train/`): `{ov['perceptualLinks_vs_PrevCocoTrain_count']}` cặp (tổng `{ov['clustersExcludedDueToPrevOverlap']}` cụm liên quan `PREV` đã bị loại khỏi pool ứng viên).",
            "- **Giới hạn nguồn gốc:** Cả `D1` và `D2` đều là dataset cộng đồng Roboflow (`CC BY 4.0`, `640×640 Stretch`, chưa có manifest ảnh gốc `IMAGE-001` train), nên **không tuyên bố đã loại hết trùng nguồn** với `IMAGE-001` và giữ `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`.",
            "",
            "---",
            "",
            "## 3. Bảng tiến độ đủ 22 lớp Known + OOC / ASK (Cohort 2 Dev)",
            "",
            "| # | Lớp chuẩn (`22` Known) | Mục tiêu Dev | Ảnh thô (`train`) | Nhóm nguồn sạch | Ứng viên chọn review | Đã review | Còn thiếu (tới mục tiêu 10) | Ghi chú |",
            "|---:|---|---:|---:|---:|---:|---:|---:|---|",
        ]
    )
    for idx, row in enumerate(summary["progressTable22Classes"], start=1):
        lines.append(
            f"| {idx} | `{row['label']}` | {row['target_dev_groups']} | {row['raw_train_images']} | {row['clean_source_groups']} | {row['candidates_selected_for_review']} | {row['reviewed_count']} | **{row['remaining_gap_to_target_10']}** | {row['note']} |"
        )

    ooc_cand = sum(v for k, v in summary["selectedCandidatesByLabel"].items() if k.startswith("OUT_OF_CATALOG:"))
    lines.extend(
        [
            "",
            f"- **Nhóm OOC & `ASK` (ngoài 22 lớp Known):** chọn `{ooc_cand}` nhóm nguồn ứng viên đa dạng (`lunge=8`, `jumping_jacks=6`, `crunches=6`, `standing=2`) cần reviewer phân định `OUT_OF_CATALOG` vs `AMBIGUOUS` (`ASK`). Riêng `side_plank` (`0/15` trong `D1`/`D2` sạch) và `AMBIGUOUS` chủ động (`0/20`) tiếp tục cần bổ sung ngoài hai dataset này. **Tổng đã review: `0` / Tổng ứng viên: `{summary['selectedCandidatesTotal']}`.**",
            "",
        ]
    )
    return "\n".join(lines)


def _verify_disk_image_hashes_for_manifest(
    manifest_cases: list[dict[str, Any]],
    *,
    external_review_dir: Path | None = None,
    d1_root: Path | None = None,
    d2_root: Path | None = None,
) -> dict[str, Any]:
    """Verify SHA-256 of every candidate image on disk against the provisional manifest."""
    verified_external = 0
    verified_source_train = 0
    mismatches: list[str] = []

    ext_images = (external_review_dir.resolve() / "images") if external_review_dir is not None else None
    d1_train = _require_train_only(d1_root) if d1_root is not None and (d1_root / "train").is_dir() else None
    d2_train = _require_train_only(d2_root) if d2_root is not None and (d2_root / "train").is_dir() else None

    for c in manifest_cases:
        cid = str(c["case_id"])
        expected_sha = str(c["image_sha256"]).strip().lower()
        checked_any = False

        if ext_images is not None and ext_images.is_dir():
            matches = sorted(ext_images.glob(f"{cid}.*"))
            if len(matches) == 1 and matches[0].is_file():
                actual_sha = bench.sha256_hex(matches[0].read_bytes())
                if actual_sha != expected_sha:
                    mismatches.append(f"{cid} external {matches[0].name}: {actual_sha} != {expected_sha}")
                else:
                    verified_external += 1
                checked_any = True

        prot = str(c.get("protected_uri", ""))
        src_path: Path | None = None
        if prot.startswith("D1/train/") and d1_train is not None:
            src_path = (d1_train / prot[len("D1/train/") :]).resolve()
        elif prot.startswith("D2/train/") and d2_train is not None:
            src_path = (d2_train / prot[len("D2/train/") :]).resolve()
        if src_path is not None and src_path.is_file():
            actual_src_sha = bench.sha256_hex(src_path.read_bytes())
            if actual_src_sha != expected_sha:
                mismatches.append(f"{cid} source train {prot}: {actual_src_sha} != {expected_sha}")
            else:
                verified_source_train += 1
            checked_any = True

        if not checked_any:
            mismatches.append(f"{cid}: no disk image found to verify SHA-256")

    if mismatches:
        raise ValueError(f"Disk image SHA-256 verification failed: {mismatches[:10]}")

    return {
        "totalCases": len(manifest_cases),
        "verifiedExternalReviewImages": verified_external,
        "verifiedSourceTrainImages": verified_source_train,
        "mismatches": 0,
    }


def apply_cohort2_wave_a_review(
    *,
    provisional_manifest_path: Path = DEFAULT_PROVISIONAL_MANIFEST,
    reviewed_csv_path: Path,
    out_dir: Path = DEFAULT_V2_REVIEWED_DIR,
    external_review_dir: Path | None = DEFAULT_EXTERNAL_REVIEW_DIR,
    d1_root: Path | None = DEFAULT_D1_ROOT,
    d2_root: Path | None = DEFAULT_D2_ROOT,
) -> dict[str, Any]:
    """Apply user-reviewed CSV to Cohort 2 Wave A candidates into a new v2-reviewed directory."""
    prov_path = provisional_manifest_path.resolve()
    out_dir = out_dir.resolve()
    if out_dir == prov_path.parent:
        raise ValueError(f"Refusing to overwrite provisional directory: {out_dir}")

    prov_bytes = prov_path.read_bytes()
    prov_sha = bench.sha256_hex(prov_bytes)
    prov_manifest = json.loads(prov_bytes.decode("utf-8"))
    prov_cases = list(prov_manifest.get("cases", []))
    if not prov_cases:
        raise ValueError(f"Provisional manifest has zero cases: {prov_path}")

    disk_check = _verify_disk_image_hashes_for_manifest(
        prov_cases,
        external_review_dir=external_review_dir,
        d1_root=d1_root,
        d2_root=d2_root,
    )

    csv_raw_bytes = reviewed_csv_path.resolve().read_bytes()
    csv_sha = bench.sha256_hex(csv_raw_bytes)
    with reviewed_csv_path.resolve().open("r", encoding="utf-8-sig", newline="") as fh:
        csv_rows = list(csv.DictReader(fh))

    if len(csv_rows) != len(prov_cases):
        raise ValueError(f"Reviewed CSV row count ({len(csv_rows)}) != manifest cases ({len(prov_cases)})")

    prov_by_id = {str(c["case_id"]): c for c in prov_cases}
    seen_ids: set[str] = set()
    updated_cases: list[dict[str, Any]] = []
    changed_cases: list[dict[str, Any]] = []
    noop_edit_cases: list[dict[str, Any]] = []
    decision_counts = collections.Counter()

    for row in csv_rows:
        cid = str(row["case_id"]).strip()
        if not cid or cid in seen_ids:
            raise ValueError(f"Duplicate or empty case_id in CSV: {cid!r}")
        seen_ids.add(cid)

        orig = prov_by_id.get(cid)
        if orig is None:
            raise ValueError(f"Case {cid} in CSV missing from provisional manifest")

        csv_sg = str(row["source_group"]).strip()
        if csv_sg != str(orig["source_group"]):
            raise ValueError(f"Case {cid}: source_group mismatch ({csv_sg!r} != {orig['source_group']!r})")

        if "image_sha256" in row and str(row["image_sha256"]).strip():
            csv_img_sha = str(row["image_sha256"]).strip().lower()
            if csv_img_sha != str(orig["image_sha256"]).lower():
                raise ValueError(f"Case {cid}: CSV image_sha256 mismatch")

        csv_prov_lbl = str(row.get("provisional_label", "")).strip()
        csv_prov_ev = str(row.get("evaluability", "")).strip()
        if csv_prov_lbl and csv_prov_lbl != str(orig["ground_truth"]):
            raise ValueError(f"Case {cid}: provisional_label mismatch ({csv_prov_lbl!r} != {orig['ground_truth']!r})")
        if csv_prov_ev and csv_prov_ev != str(orig["evaluability"]):
            raise ValueError(f"Case {cid}: provisional evaluability mismatch ({csv_prov_ev!r} != {orig['evaluability']!r})")

        user_dec = str(row["user_decision"]).strip()
        if user_dec not in ("AGREE", "EDIT_LABEL", "UNCERTAIN"):
            raise ValueError(f"Case {cid}: invalid user_decision {user_dec!r}")
        decision_counts[user_dec] += 1

        include_val = str(row.get("include_in_pilot", "YES")).strip().upper()
        if include_val != "YES":
            raise ValueError(f"Case {cid}: expected all 67 cases included (include_in_pilot='YES'), got {include_val!r}")

        new_lbl = str(row["user_confirmed_label"]).strip()
        new_ev = str(row["user_confirmed_evaluability"]).strip()
        if not new_lbl or not new_ev:
            raise ValueError(f"Case {cid}: empty user_confirmed_label or user_confirmed_evaluability")

        if user_dec == "AGREE" and (new_lbl != orig["ground_truth"] or new_ev != orig["evaluability"]):
            raise ValueError(f"Case {cid}: AGREE cannot alter label/evaluability")

        actually_changed = (new_lbl != orig["ground_truth"]) or (new_ev != orig["evaluability"])
        if actually_changed:
            changed_cases.append(
                {
                    "case_id": cid,
                    "source_group": csv_sg,
                    "user_decision": user_dec,
                    "from_label": orig["ground_truth"],
                    "from_evaluability": orig["evaluability"],
                    "to_label": new_lbl,
                    "to_evaluability": new_ev,
                    "reviewer_note": str(row.get("reviewer2_note", "")).strip(),
                }
            )
        elif user_dec == "EDIT_LABEL":
            noop_edit_cases.append(
                {
                    "case_id": cid,
                    "source_group": csv_sg,
                    "user_decision": user_dec,
                    "label": new_lbl,
                    "evaluability": new_ev,
                    "note": "Marked EDIT_LABEL in UI without changing label or evaluability; not counted as actual change.",
                }
            )

        updated_cases.append(
            {
                **orig,
                "ground_truth": new_lbl,
                "evaluability": new_ev,
                "provisional_unreviewed": False,
                "user_confirmed": True,
                "user_decision": user_dec,
                "previous_provisional_label": orig["ground_truth"],
                "previous_provisional_evaluability": orig["evaluability"],
                "label_changed_in_review": actually_changed,
                "slice_tags": [
                    *[t for t in orig["slice_tags"] if t != "cohort2_wave_a_candidate"],
                    "cohort2_wave_a_v2_reviewed",
                ],
                "review_provenance": {
                    "confirmationType": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
                    "independentDualSpecialistReviewCompleted": False,
                    "sourceCsvSha256": csv_sha,
                },
            }
        )

    bench.validate_manifest_cases(updated_cases)

    # Summarize counts & 22-class gaps
    reviewed_by_known = collections.Counter()
    reviewed_by_ooc = collections.Counter()
    reviewed_by_ambig = collections.Counter()
    for c in updated_cases:
        ev = c["evaluability"]
        gt = str(c["ground_truth"])
        if ev == "KNOWN_IN_CATALOG":
            reviewed_by_known[gt] += 1
        elif ev == "OUT_OF_CATALOG":
            reviewed_by_ooc[gt] += 1
        else:
            reviewed_by_ambig[gt] += 1

    known_progress_22: list[dict[str, Any]] = []
    missing_19_classes: list[dict[str, Any]] = []
    for lbl in bench.CANONICAL_LABELS_22:
        cnt = reviewed_by_known.get(lbl, 0)
        gap = max(0, 10 - cnt)
        known_progress_22.append(
            {
                "label": lbl,
                "target_dev_groups": 10,
                "reviewed_candidate_groups": cnt,
                "remaining_gap_to_target_10": gap,
            }
        )
        if cnt == 0:
            missing_19_classes.append({"label": lbl, "target_dev_groups": 10, "reviewed_groups": 0, "needed_groups": 10})

    side_plank_cnt = reviewed_by_ooc.get("OUT_OF_CATALOG:side_plank", 0)
    ask_cnt = sum(reviewed_by_ambig.values())
    ooc_total = sum(reviewed_by_ooc.values())

    out_dir.mkdir(parents=True, exist_ok=True)
    csv_copy_path = out_dir / "cohort2-wave-a-candidates-67-reviewed.csv"
    csv_copy_path.write_bytes(csv_raw_bytes)

    new_manifest_obj = {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "manifestVersion": "v2-reviewed",
        "fixtureKind": "COHORT2_WAVE_A_USER_CONFIRMED_SINGLE_REVIEWER",
        "scope": "TRAIN_SPLIT_ONLY (valid and test UNOPENED; 0 model calls; 0 paid APIs)",
        "previousManifestPath": str(provisional_manifest_path),
        "previousManifestSha256": prov_sha,
        "reviewedCsvSha256": csv_sha,
        "taxonomyVersion": bench.TAXONOMY_V2_VERSION,
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
        "imageLabelsConfirmedByUser": True,
        "independentDualSpecialistReviewCompleted": False,
        "fullTaxonomySpecialistApproved": False,
        "sourceAndPersonIndependenceVerified": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "originProvenanceStatus": "ROBOFLOW_UNIVERSE_CC_BY_4_0_ORIGINAL_CAPTURE_UNVERIFIED",
        "deduplicationClaim": "NOT_EXHAUSTIVELY_VERIFIED_AGAINST_TRAIN",
        "note": (
            "Cohort 2 Wave A reviewed candidate pool (67 cases retained; 0 model-based filtering). "
            "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER only; does NOT establish 2 independent specialists, "
            "person/video independence, or non-overlap with IMAGE-001 training data."
        ),
        "reviewSummary": {
            "totalCases": len(updated_cases),
            "agreeCount": decision_counts["AGREE"],
            "editDecisionCount": decision_counts["EDIT_LABEL"],
            "actualLabelChangedCount": len(changed_cases),
            "noopEditDecisionCount": len(noop_edit_cases),
            "uncertainCount": decision_counts["UNCERTAIN"],
            "excludedCount": 0,
            "changedCases": changed_cases,
            "noopEditDecisionCases": noop_edit_cases,
        },
        "cases": updated_cases,
    }
    new_manifest_path = out_dir / "cohort2-wave-a-manifest-v2-reviewed.json"
    bench._atomic_write_json(new_manifest_path, new_manifest_obj)
    new_manifest_sha = bench.sha256_hex(new_manifest_path.read_bytes())

    receipt_obj = {
        "schemaVersion": "cohort2-wave-a-v2-reviewed-receipt-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "provisionalManifestPath": str(provisional_manifest_path),
        "provisionalManifestSha256": prov_sha,
        "reviewedManifestPath": str(new_manifest_path),
        "reviewedManifestSha256": new_manifest_sha,
        "reviewedCsvCopyPath": str(csv_copy_path),
        "reviewedCsvSha256": csv_sha,
        "diskImageVerification": disk_check,
        "provisionalLabelStatus": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
        "independentDualSpecialistReviewCompleted": False,
        "sourceAndPersonIndependenceVerified": False,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "reviewedCounts": {
            "total": len(updated_cases),
            "knownTotal": sum(reviewed_by_known.values()),
            "knownByClass": dict(sorted(reviewed_by_known.items())),
            "oocTotal": ooc_total,
            "oocByLabel": dict(sorted(reviewed_by_ooc.items())),
            "ambiguousAskTotal": ask_cnt,
        },
        "changeHistory": {
            "actualChangedCount": len(changed_cases),
            "noopEditDecisionCount": len(noop_edit_cases),
            "changedCases": changed_cases,
            "noopEditDecisionCases": noop_edit_cases,
        },
        "deficits": {
            "missingKnownClassesCount": len(missing_19_classes),
            "missingKnownClassesTotalGroupsNeeded": sum(m["needed_groups"] for m in missing_19_classes),
            "missingKnownClasses": missing_19_classes,
            "knownProgress22Classes": known_progress_22,
            "sidePlank": {"reviewed": side_plank_cnt, "target": 15, "missing": max(0, 15 - side_plank_cnt)},
            "ambiguousAsk": {"reviewed": ask_cnt, "target": 20, "missing": max(0, 20 - ask_cnt)},
        },
    }
    receipt_path = out_dir / "review-receipt.json"
    bench._atomic_write_json(receipt_path, receipt_obj)

    report_md = _render_v2_reviewed_report_markdown(receipt_obj)
    report_path = out_dir / "review-and-gap-report.md"
    bench._atomic_write_text(report_path, report_md)

    return receipt_obj


def _write_csv_rows(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> str:
    """Serialize rows to UTF-8 CSV cleanly and return the serialized string."""
    import io

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()
    for row in rows:
        writer.writerow({k: row.get(k, "") for k in fieldnames})
    text = buf.getvalue()
    bench._atomic_write_text(path, text)
    return text


_WAVE_B_OTHER_OOC_SUGGESTIONS: tuple[dict[str, str], ...] = (
    {
        "subfolder": "gym-near-variants/dumbbell-cable-fly",
        "target_label": "OUT_OF_CATALOG:dumbbell_or_cable_fly",
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Dumbbell chest fly / standing cable fly (phan biet chest fly machine).",
    },
    {
        "subfolder": "gym-near-variants/kettlebell-swing-good-morning",
        "target_label": "OUT_OF_CATALOG:kettlebell_swing_or_good_morning",
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Hinge OOC gan deadlift / romanian deadlift.",
    },
    {
        "subfolder": "gym-near-variants/seated-cable-bent-over-row",
        "target_label": "OUT_OF_CATALOG:seated_cable_or_bent_over_row",
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Seated cable row / bent-over row (phan biet t bar row).",
    },
)


def prepare_cohort2_wave_b_checklist(
    *,
    reviewed_manifest_path: Path = DEFAULT_V2_REVIEWED_MANIFEST,
    out_dir: Path = DEFAULT_WAVE_B_OUT_DIR,
    external_cohort2_root: Path | None = c2.DEFAULT_EXTERNAL_ROOT,
    repo_report_dir: Path | None = c2.DEFAULT_REPO_REPORT_DIR,
    target_per_known_class: int = 10,
    side_plank_target: int = 15,
    ooc_total_target: int = 40,
    ambiguous_ask_target: int = 20,
) -> dict[str, Any]:
    """Build Wave B checklist from Wave A v2-reviewed keeping all 67 candidates intact."""
    rev_path = reviewed_manifest_path.resolve()
    out_dir = out_dir.resolve()
    rev_bytes = rev_path.read_bytes()
    rev_sha = bench.sha256_hex(rev_bytes)
    rev_manifest = json.loads(rev_bytes.decode("utf-8"))
    rev_cases = list(rev_manifest.get("cases", []))
    if not rev_cases:
        raise ValueError(f"Reviewed Wave A manifest has zero cases: {rev_path}")

    known_counts = collections.Counter()
    ooc_counts = collections.Counter()
    ask_count = 0
    retained_groups: set[str] = set()
    for case in rev_cases:
        retained_groups.add(str(case["source_group"]))
        ev = str(case.get("evaluability", ""))
        gt = str(case.get("ground_truth", ""))
        if ev == "KNOWN_IN_CATALOG":
            known_counts[gt] += 1
        elif ev == "OUT_OF_CATALOG":
            ooc_counts[gt] += 1
        elif ev in ("AMBIGUOUS", "UNREADABLE"):
            ask_count += 1
        else:
            raise ValueError(f"Unexpected evaluability in {case['case_id']}: {ev!r}")

    wave_a_known_total = sum(known_counts.values())
    wave_a_ooc_total = sum(ooc_counts.values())
    wave_a_total = len(rev_cases)

    # Known: 19 missing classes x target_per_known_class; retained surplus kept intact.
    missing_known_rows: list[dict[str, Any]] = []
    retained_known_rows: list[dict[str, Any]] = []
    for label in bench.CANONICAL_LABELS_22:
        have = int(known_counts.get(label, 0))
        detail = c2.KNOWN_BOUNDARY_DETAILS[label]
        slug = c2._label_slug(label)
        target_subfolder = f"known/{slug}/"
        if have == 0:
            missing_known_rows.append(
                {
                    "bucket_type": "KNOWN_MISSING",
                    "priority_wave": detail["wave"],
                    "evaluability": "KNOWN_IN_CATALOG",
                    "target_label": label,
                    "target_subfolder": target_subfolder,
                    "wave_a_reviewed_count": 0,
                    "cohort2_dev_target": target_per_known_class,
                    "wave_b_needed_count": target_per_known_class,
                    "surplus_retained_count": 0,
                    "pool_status": "NEEDED_IN_WAVE_B",
                    "boundary_confirmation_status": detail["provenance_tag"],
                    "definition": detail["definition"],
                    "exclude": detail["exclude"],
                }
            )
        else:
            needed = max(0, target_per_known_class - have)
            surplus = max(0, have - target_per_known_class)
            retained_known_rows.append(
                {
                    "bucket_type": "KNOWN_WAVE_A_RETAINED",
                    "priority_wave": detail["wave"],
                    "evaluability": "KNOWN_IN_CATALOG",
                    "target_label": label,
                    "target_subfolder": target_subfolder,
                    "wave_a_reviewed_count": have,
                    "cohort2_dev_target": target_per_known_class,
                    "wave_b_needed_count": needed,
                    "surplus_retained_count": surplus,
                    "pool_status": "RETAINED_SURPLUS_DO_NOT_DROP",
                    "boundary_confirmation_status": detail["provenance_tag"],
                    "definition": detail["definition"],
                    "exclude": detail["exclude"],
                }
            )

    missing_known_needed_total = sum(r["wave_b_needed_count"] for r in missing_known_rows)
    surplus_known_total = sum(r["surplus_retained_count"] for r in retained_known_rows)

    # OOC: 15 side_plank + remaining other OOC to reach ooc_total_target (40 - 22 - 15 = 3).
    have_side_plank = int(ooc_counts.get("OUT_OF_CATALOG:side_plank", 0))
    side_plank_needed = max(0, side_plank_target - have_side_plank)
    other_ooc_needed = max(0, ooc_total_target - wave_a_ooc_total - side_plank_needed)

    ooc_rows: list[dict[str, Any]] = [
        {
            "bucket_type": "OOC_SIDE_PLANK",
            "priority_wave": "WAVE_1",
            "evaluability": "OUT_OF_CATALOG",
            "target_label": "OUT_OF_CATALOG:side_plank",
            "target_subfolder": "ooc/side-plank/",
            "wave_a_reviewed_count": have_side_plank,
            "cohort2_dev_target": side_plank_target,
            "wave_b_needed_count": side_plank_needed,
            "surplus_retained_count": 0,
            "pool_status": "NEEDED_IN_WAVE_B",
            "boundary_confirmation_status": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
            "definition": c2.OOC_SUBFOLDERS["side-plank"]["notes"],
            "exclude": "plank (prone), child_pose, cobra_pose, superman.",
        }
    ]
    other_ooc_allocs: list[dict[str, Any]] = []
    if other_ooc_needed > 0:
        n_sug = len(_WAVE_B_OTHER_OOC_SUGGESTIONS)
        base_q, rem_q = divmod(other_ooc_needed, n_sug)
        for idx, sug in enumerate(_WAVE_B_OTHER_OOC_SUGGESTIONS):
            cnt = base_q + (1 if idx < rem_q else 0)
            if cnt <= 0:
                continue
            item = {
                "bucket_type": "OOC_OTHER_GYM_NEAR",
                "priority_wave": sug["wave"],
                "evaluability": "OUT_OF_CATALOG",
                "target_label": sug["target_label"],
                "target_subfolder": f"ooc/{sug['subfolder']}/",
                "wave_a_reviewed_count": 0,
                "cohort2_dev_target": cnt,
                "wave_b_needed_count": cnt,
                "surplus_retained_count": 0,
                "pool_status": "NEEDED_IN_WAVE_B",
                "boundary_confirmation_status": sug["provenance_tag"],
                "definition": sug["notes"],
                "exclude": "Phai tach ro khoi 22 bai Known va chot ranh gioi voi chuyen gia.",
            }
            ooc_rows.append(item)
            other_ooc_allocs.append(item)

    # ASK: 20 needed matching AMBIGUOUS_SUBFOLDERS target counts (sum=20).
    ask_needed = max(0, ambiguous_ask_target - ask_count)
    ask_rows: list[dict[str, Any]] = []
    remaining_ask = ask_needed
    for sub, meta in c2.AMBIGUOUS_SUBFOLDERS.items():
        slot_target = min(int(meta["target_count"]), remaining_ask)
        if slot_target <= 0:
            continue
        remaining_ask -= slot_target
        gt_prefix = f"{meta['evaluability']}:{sub.replace('-', '_')}"
        ask_rows.append(
            {
                "bucket_type": "AMBIGUOUS_UNREADABLE_ASK",
                "priority_wave": meta["wave"],
                "evaluability": meta["evaluability"],
                "target_label": gt_prefix,
                "target_subfolder": f"ambiguous-unreadable/{sub}/",
                "wave_a_reviewed_count": 0,
                "cohort2_dev_target": int(meta["target_count"]),
                "wave_b_needed_count": slot_target,
                "surplus_retained_count": 0,
                "pool_status": "NEEDED_IN_WAVE_B",
                "boundary_confirmation_status": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
                "definition": meta["notes"],
                "exclude": "Chi dua vao ASK khi thieu bang chung hinh anh; khong ep ASK cho anh ro.",
            }
        )
    if remaining_ask > 0 and ask_rows:
        ask_rows[0]["wave_b_needed_count"] += remaining_ask

    wave_b_total_needed = (
        missing_known_needed_total + side_plank_needed + other_ooc_needed + ask_needed
    )
    combined_pool_known = wave_a_known_total + missing_known_needed_total
    combined_pool_ooc = wave_a_ooc_total + side_plank_needed + other_ooc_needed
    combined_pool_ask = ask_count + ask_needed
    combined_pool_total = wave_a_total + wave_b_total_needed

    cohort2_dev_known_target = len(bench.CANONICAL_LABELS_22) * target_per_known_class
    cohort2_dev_total_target = (
        cohort2_dev_known_target + ooc_total_target + ambiguous_ask_target
    )

    slot_rows: list[dict[str, Any]] = []
    slot_idx = 1
    for bucket in [*missing_known_rows, *ooc_rows, *ask_rows]:
        for rep_i in range(1, int(bucket["wave_b_needed_count"]) + 1):
            slot_rows.append(
                {
                    "slot_id": f"waveb-{slot_idx:03d}",
                    "bucket_type": bucket["bucket_type"],
                    "wave_id": bucket["priority_wave"],
                    "target_subfolder": bucket["target_subfolder"],
                    "target_evaluability": bucket["evaluability"],
                    "target_label": bucket["target_label"],
                    "slot_in_bucket": f"{rep_i}/{bucket['wave_b_needed_count']}",
                    "boundary_confirmation_status": bucket["boundary_confirmation_status"],
                    "actual_filename": "",
                    "protected_uri": "",
                    "image_sha256": "",
                    "source_origin": "",
                    "person_code": "",
                    "source_group": "",
                    "consent_reference": "",
                    "split": "dev",
                    "camera_angle": "",
                    "occlusion_level": "",
                    "r1_eval": "",
                    "r1_label": "",
                    "r2_eval": "",
                    "r2_label": "",
                    "adj_eval": "",
                    "adj_label": "",
                    "final_evaluability": "",
                    "final_ground_truth": "",
                    "review_status": "PENDING_COLLECTION",
                    "note": "",
                }
            )
            slot_idx += 1

    all_checklist_rows = [*missing_known_rows, *ooc_rows, *ask_rows, *retained_known_rows]
    summary_csv_fields = [
        "bucket_type",
        "priority_wave",
        "evaluability",
        "target_label",
        "target_subfolder",
        "wave_a_reviewed_count",
        "cohort2_dev_target",
        "wave_b_needed_count",
        "surplus_retained_count",
        "pool_status",
        "boundary_confirmation_status",
        "definition",
        "exclude",
    ]
    slot_csv_fields = [
        "slot_id",
        "bucket_type",
        "wave_id",
        "target_subfolder",
        "target_evaluability",
        "target_label",
        "slot_in_bucket",
        "boundary_confirmation_status",
        "actual_filename",
        "protected_uri",
        "image_sha256",
        "source_origin",
        "person_code",
        "source_group",
        "consent_reference",
        "split",
        "camera_angle",
        "occlusion_level",
        "r1_eval",
        "r1_label",
        "r2_eval",
        "r2_label",
        "adj_eval",
        "adj_label",
        "final_evaluability",
        "final_ground_truth",
        "review_status",
        "note",
    ]

    out_dir.mkdir(parents=True, exist_ok=True)
    summary_csv_path = out_dir / "wave-b-checklist-summary.csv"
    slots_csv_path = out_dir / f"wave-b-intake-slots-{len(slot_rows)}.csv"
    summary_csv_txt = _write_csv_rows(summary_csv_path, summary_csv_fields, all_checklist_rows)
    slots_csv_txt = _write_csv_rows(slots_csv_path, slot_csv_fields, slot_rows)

    external_intake_status: dict[str, Any] | None = None
    copied_external_files: list[str] = []
    if external_cohort2_root is not None and external_cohort2_root.is_dir():
        ext_review_dir = external_cohort2_root / "review"
        ext_review_dir.mkdir(parents=True, exist_ok=True)
        bench._atomic_write_text(ext_review_dir / summary_csv_path.name, summary_csv_txt)
        bench._atomic_write_text(ext_review_dir / slots_csv_path.name, slots_csv_txt)
        copied_external_files = [
            str(ext_review_dir / summary_csv_path.name),
            str(ext_review_dir / slots_csv_path.name),
        ]
        external_intake_status = c2.scan_cohort2_workspace(
            external_root=external_cohort2_root,
            repo_report_dir=repo_report_dir,
            existing_cohort_manifest_path=rev_path,
        )

    summary_obj: dict[str, Any] = {
        "schemaVersion": "cohort2-wave-b-checklist-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "taxonomyVersion": bench.TAXONOMY_V2_VERSION,
        "splitScope": "DEV_ONLY (verification holdout NOT collected and NOT opened)",
        "waveAManifestFile": rev_path.name,
        "waveAManifestSha256": rev_sha,
        "waveARetained": {
            "totalCasesRetainedIntact": wave_a_total,
            "uniqueSourceGroups": len(retained_groups),
            "knownTotal": wave_a_known_total,
            "knownByClass": dict(sorted(known_counts.items())),
            "oocTotal": wave_a_ooc_total,
            "oocByLabel": dict(sorted(ooc_counts.items())),
            "ambiguousAskTotal": ask_count,
            "droppedFromWaveA": 0,
            "policyNote": (
                "Retained all 67 reviewed Wave A candidates intact; do NOT drop surplus "
                "before Wave B dual-specialist review."
            ),
        },
        "waveBChecklistTargets": {
            "totalSlots": len(slot_rows),
            "missingKnownClassesCount": len(missing_known_rows),
            "missingKnownImagesNeeded": missing_known_needed_total,
            "missingKnownClasses": [
                {
                    "label": r["target_label"],
                    "wave": r["priority_wave"],
                    "targetSubfolder": r["target_subfolder"],
                    "neededGroups": r["wave_b_needed_count"],
                    "boundaryStatus": r["boundary_confirmation_status"],
                }
                for r in missing_known_rows
            ],
            "sidePlankNeeded": side_plank_needed,
            "otherOocNeeded": other_ooc_needed,
            "otherOocSuggestions": [
                {
                    "label": r["target_label"],
                    "wave": r["priority_wave"],
                    "targetSubfolder": r["target_subfolder"],
                    "neededGroups": r["wave_b_needed_count"],
                    "boundaryStatus": r["boundary_confirmation_status"],
                }
                for r in other_ooc_allocs
            ],
            "ambiguousAskNeeded": ask_needed,
            "ambiguousAskBreakdown": [
                {
                    "label": r["target_label"],
                    "evaluability": r["evaluability"],
                    "wave": r["priority_wave"],
                    "targetSubfolder": r["target_subfolder"],
                    "neededGroups": r["wave_b_needed_count"],
                }
                for r in ask_rows
            ],
        },
        "poolVsTargetReconciliation": {
            "waveARetainedCandidates": wave_a_total,
            "waveBCollectionSlots": len(slot_rows),
            "combinedCandidatePoolIfWaveBComplete": combined_pool_total,
            "combinedCandidatePoolBreakdown": {
                "known": combined_pool_known,
                "ooc": combined_pool_ooc,
                "ambiguousAsk": combined_pool_ask,
            },
            "cohort2DevTargetTotal": cohort2_dev_total_target,
            "cohort2DevTargetBreakdown": {
                "known": cohort2_dev_known_target,
                "ooc": ooc_total_target,
                "ambiguousAsk": ambiguous_ask_target,
            },
            "retainedKnownSurplusOverTarget": surplus_known_total,
            "retainedKnownSurplusByClass": {
                r["target_label"]: {
                    "waveAReviewed": r["wave_a_reviewed_count"],
                    "targetDev": r["cohort2_dev_target"],
                    "retainedSurplus": r["surplus_retained_count"],
                }
                for r in retained_known_rows
                if r["surplus_retained_count"] > 0
            },
        },
        "externalWorkspaceStatus": {
            "actualNewImagesInFoldersFound": (
                external_intake_status.get("actualImagesFound", 0)
                if external_intake_status is not None
                else None
            ),
            "waveAOverlapInFolders": (
                len(external_intake_status.get("waveAOverlapSha256", []))
                if external_intake_status is not None
                else None
            ),
            "reviewUiReady": bool(
                external_cohort2_root
                and (external_cohort2_root / "review/cohort2-intake-review-ui.html").is_file()
            ),
            "copiedReviewFilesCount": len(copied_external_files),
        },
        "outputs": {
            "checklistSummaryCsv": summary_csv_path.name,
            "intakeSlotsCsv": slots_csv_path.name,
            "collectionPlanMarkdown": "wave-b-collection-plan.md",
            "manifestSummaryJson": "wave-b-manifest-summary.json",
        },
        "safetyBoundaries": {
            "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            "h1CandidateAndImage001Untouched": True,
            "validAndTestNotOpened": True,
            "modelOrPaidApiCalled": False,
            "externalImagesDownloaded": False,
        },
    }

    plan_md = _render_wave_b_collection_plan_md(summary_obj)
    bench._atomic_write_text(out_dir / "wave-b-collection-plan.md", plan_md)
    bench._atomic_write_json(out_dir / "wave-b-manifest-summary.json", summary_obj)
    if external_cohort2_root is not None and external_cohort2_root.is_dir():
        bench._atomic_write_text(
            external_cohort2_root / "review/wave-b-collection-plan.md",
            plan_md,
        )

    return summary_obj


def _render_wave_b_collection_plan_md(summary: dict[str, Any]) -> str:
    wa = summary["waveARetained"]
    wb = summary["waveBChecklistTargets"]
    rec = summary["poolVsTargetReconciliation"]
    ext = summary["externalWorkspaceStatus"]

    lines = [
        "# Kế Hoạch & Checklist Thu Thập Cohort 2 Dev — Wave B",
        "",
        (
            f"> **Nguồn đầu vào (giữ nguyên 100%):** `{summary['waveAManifestFile']}` "
            f"(`SHA-256: {summary['waveAManifestSha256']}`)  "
        ),
        (
            "> **Phạm vi & ranh giới an toàn:** Chỉ thu thập cho `split=dev`; **0** chạy model "
            "(`IMAGE-001`/LLM), **0** paid API, **chưa** mở `valid`/`test`, **chưa** tải ảnh "
            "ngoài, **0** loại bỏ ảnh từ `67` ứng viên Wave A.  "
        ),
        (
            f"> **Provenance:** `{summary['safetyBoundaries']['trainProvenanceStatus']}` | "
            "`USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER` (chưa hoàn tất dual-specialist review)."
        ),
        "",
        "## 1. Phân biệt Pool Ứng Viên (`295`) vs Bộ Mục Tiêu Cohort 2 Dev (`280`)",
        "",
        "| Thành phần | Known | OOC | `ASK` (`AMBIGUOUS`/`UNREADABLE`) | Tổng | Ghi chú |",
        "|---|---:|---:|---:|---:|---|",
        (
            f"| **Wave A `v2-reviewed` giữ nguyên** | **{wa['knownTotal']}** "
            f"(`plank={wa['knownByClass'].get('plank', 0)}`, "
            f"`push-up={wa['knownByClass'].get('push-up', 0)}`, "
            f"`squat={wa['knownByClass'].get('squat', 0)}`) "
            f"| **{wa['oocTotal']}** | **{wa['ambiguousAskTotal']}** "
            f"| **{wa['totalCasesRetainedIntact']}** "
            "| Giữ nguyên 67/67; **không tự loại** |"
        ),
        (
            f"| **Wave B cần thu thập thêm** | **{wb['missingKnownImagesNeeded']}** "
            f"(`{wb['missingKnownClassesCount']}` lớp x `10`) "
            f"| **{wb['sidePlankNeeded'] + wb['otherOocNeeded']}** "
            f"(`side_plank={wb['sidePlankNeeded']}`, OOC khác=`{wb['otherOocNeeded']}`) "
            f"| **{wb['ambiguousAskNeeded']}** | **{wb['totalSlots']}** "
            "| Checklist chi tiết bên dưới |"
        ),
        (
            f"| **Pool ứng viên sau Wave B (nếu gom đủ)** "
            f"| **{rec['combinedCandidatePoolBreakdown']['known']}** "
            f"| **{rec['combinedCandidatePoolBreakdown']['ooc']}** "
            f"| **{rec['combinedCandidatePoolBreakdown']['ambiguousAsk']}** "
            f"| **{rec['combinedCandidatePoolIfWaveBComplete']}** "
            f"| Có **`+{rec['retainedKnownSurplusOverTarget']}`** dư dự phòng ở 3 lớp Wave A |"
        ),
        (
            f"| **Bộ mục tiêu Cohort 2 Dev cuối** "
            f"| **{rec['cohort2DevTargetBreakdown']['known']}** (`22 x 10`) "
            f"| **{rec['cohort2DevTargetBreakdown']['ooc']}** "
            f"| **{rec['cohort2DevTargetBreakdown']['ambiguousAsk']}** "
            f"| **{rec['cohort2DevTargetTotal']}** "
            "| Chỉ rút chọn sau khi gom & dual-review xong |"
        ),
        "",
        "### Phần dư dự phòng Wave A đang giữ nguyên (`+15`, không tự loại)",
        "",
    ]
    for lbl, info in rec["retainedKnownSurplusByClass"].items():
        lines.append(
            f"- `{lbl}`: giữ đủ **`{info['waveAReviewed']}`** (mục tiêu Dev `10` → dư "
            f"**`+{info['retainedSurplus']}`**)."
        )

    lines.extend(
        [
            "",
            "## 2. Checklist 19 lớp Known còn thiếu (`190` nhóm nguồn)",
            "",
            (
                "| # | Lớp Known thiếu | Đợt ưu tiên | Thư mục nhận ngoài Git | Cần bổ sung | "
                "Trạng thái ranh giới |"
            ),
            "|---:|---|---|---|---:|---|",
        ]
    )
    for idx, item in enumerate(wb["missingKnownClasses"], start=1):
        win_sub = item["targetSubfolder"].replace("/", "\\")
        lines.append(
            f"| {idx} | `{item['targetSubfolder']}` (`{item['label']}`) | {item['wave']} "
            f"| `D:\\Projects\\cohort2-dev-collection-20261202\\{win_sub}` "
            f"| **{item['neededGroups']}** | `{item['boundaryStatus']}` |"
        )

    ooc_win_total = wb["sidePlankNeeded"] + wb["otherOocNeeded"]
    lines.extend(
        [
            "",
            (
                f"## 3. Checklist OOC (`{wb['sidePlankNeeded']}` `side_plank` + "
                f"`{wb['otherOocNeeded']}` OOC khác = `{ooc_win_total}`)"
            ),
            "",
            "| Nhóm OOC | Thư mục nhận | Đã có (Wave A) | Cần thêm (Wave B) | Trạng thái ranh giới |",
            "|---|---|---:|---:|---|",
            (
                f"| `OUT_OF_CATALOG:side_plank` | `ooc/side-plank/` | 0 | "
                f"**{wb['sidePlankNeeded']}** | `USER_CONFIRMED_BOUNDARY_ON_70_PILOT` |"
            ),
        ]
    )
    for item in wb["otherOocSuggestions"]:
        lines.append(
            f"| `{item['label']}` | `{item['targetSubfolder']}` | 0 | "
            f"**{item['neededGroups']}** | `{item['boundaryStatus']}` |"
        )

    lines.extend(
        [
            "",
            f"## 4. Checklist `ASK` (`AMBIGUOUS` / `UNREADABLE`, cần `{wb['ambiguousAskNeeded']}` ảnh)",
            "",
            "| Nhóm lý do `ASK` | `evaluability` | Đợt | Thư mục nhận | Cần thêm |",
            "|---|---|---|---|---:|",
        ]
    )
    for item in wb["ambiguousAskBreakdown"]:
        lines.append(
            f"| `{item['label']}` | `{item['evaluability']}` | {item['wave']} "
            f"| `{item['targetSubfolder']}` | **{item['neededGroups']}** |"
        )

    lines.extend(
        [
            "",
            "## 5. Sẵn sàng nhập & review nguồn mới bằng tooling hiện có",
            "",
            (
                f"- **Ảnh mới hiện có trong thư mục thu thập Wave B:** "
                f"`{ext['actualNewImagesInFoldersFound']}` "
                f"(`waveAOverlapInFolders={ext['waveAOverlapInFolders']}`)."
            ),
            (
                "- **Thư mục nhận ảnh ngoài Git:** "
                "`D:\\Projects\\cohort2-dev-collection-20261202\\` "
                "(`known/`, `ooc/`, `ambiguous-unreadable/`)."
            ),
            (
                f"- **Checklist slots chi tiết (`{wb['totalSlots']}` dòng):** "
                f"`{summary['outputs']['intakeSlotsCsv']}` (đã đồng bộ sang `review/` ngoài Git)."
            ),
            "- **Bước nhập & quét trùng lặp offline (0 model, 0 API trả phí):**",
            "  ```powershell",
            (
                "  python tools\\cohort2_collection.py scan-intake --wave-a-manifest "
                "reports\\evaluation\\exercise-image\\cohort2-dev-collection-20261202\\"
                "wave-a-candidates-20261202-v2-reviewed\\cohort2-wave-a-manifest-v2-reviewed.json"
            ),
            "  ```",
            (
                "- **Giao diện review mù 2 chuyên gia (ẩn toàn bộ dự đoán model):** "
                "`D:\\Projects\\cohort2-dev-collection-20261202\\review\\cohort2-intake-review-ui.html`."
            ),
            (
                "- **Cập nhật ẩn danh người tham gia ngoài Git:** "
                "`D:\\Projects\\cohort2-dev-collection-20261202\\private-metadata\\person-consent-registry.csv`."
            ),
            "",
        ]
    )
    return "\n".join(lines)


def _render_v2_reviewed_report_markdown(receipt: dict[str, Any]) -> str:
    rc = receipt["reviewedCounts"]
    ch = receipt["changeHistory"]
    df = receipt["deficits"]
    lines = [
        "# Cohort 2 Dev Wave A (`v2-reviewed`) — Xác Nhận Nhãn & Bảng Thiếu Hụt",
        "",
        "> **Trạng thái:** `USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER` (người dùng xác nhận ảnh, **chưa** có hai chuyên gia độc lập, **chưa** duyệt full taxonomy).  ",
        "> **Giới hạn nguồn & provenance:** Giữ toàn bộ `67/67` ca trong manifest; không loại ảnh theo kết quả model; **không** tuyên bố đã xác minh độc lập người/video hoặc không trùng tập train (`UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`).  ",
        f"> **Manifest gốc (giữ nguyên):** `candidate-manifest-67-provisional.json` (`SHA-256: {receipt['provisionalManifestSha256']}`)  ",
        f"> **Manifest mới (`v2-reviewed`):** `cohort2-wave-a-manifest-v2-reviewed.json` (`SHA-256: {receipt['reviewedManifestSha256']}`)  ",
        f"> **CSV review gốc (lưu kèm bản sao):** `cohort2-wave-a-candidates-67-reviewed.csv` (`SHA-256: {receipt['reviewedCsvSha256']}`)",
        "",
        "## 1. Xác minh toàn vẹn & phân bổ nhãn sau review (`67/67` giữ nguyên)",
        "",
        "- **Kiểm tra đĩa & manifest:** `67/67` `case_id` + `source_group` khớp manifest gốc; `67/67` ảnh trên đĩa khớp `SHA-256` (`0` mismatch).",
        f"- **Số lượng ứng viên đã review (`tổng = {rc['total']}`):**",
        f"  - `plank`: **`{rc['knownByClass'].get('plank', 0)}`**",
        f"  - `push-up`: **`{rc['knownByClass'].get('push-up', 0)}`**",
        f"  - `squat`: **`{rc['knownByClass'].get('squat', 0)}`**",
        f"  - `OOC` (`OUT_OF_CATALOG`): **`{rc['oocTotal']}`** (`lunge={rc['oocByLabel'].get('OUT_OF_CATALOG:lunge', 0)}`, `jumping_jacks={rc['oocByLabel'].get('OUT_OF_CATALOG:jumping_jacks', 0)}`, `crunches={rc['oocByLabel'].get('OUT_OF_CATALOG:crunches', 0)}`, `standing={rc['oocByLabel'].get('OUT_OF_CATALOG:standing', 0)}`, `superman={rc['oocByLabel'].get('OUT_OF_CATALOG:superman', 0)}`)",
        f"  - `AMBIGUOUS` / `UNREADABLE` (`ASK`): **`{rc['ambiguousAskTotal']}`**",
        "",
        "## 2. Lịch sử thay đổi nhãn (`3` thay đổi thực tế, `2` `EDIT_LABEL` không đổi nhãn)",
        "",
        "| `case_id` | `source_group` | Quyết định UI | Nhãn cũ (`provisional`) | Nhãn mới (`v2-reviewed`) | Tính thay đổi thực tế |",
        "|---|---|---|---|---|---|",
    ]
    for item in ch["changedCases"]:
        lines.append(
            f"| `{item['case_id']}` | `{item['source_group']}` | `{item['user_decision']}` | `{item['from_label']}` (`{item['from_evaluability']}`) | **`{item['to_label']}`** (`{item['to_evaluability']}`) | **Có** |"
        )
    for item in ch["noopEditDecisionCases"]:
        lines.append(
            f"| `{item['case_id']}` | `{item['source_group']}` | `{item['user_decision']}` | `{item['label']}` (`{item['evaluability']}`) | `{item['label']}` (`{item['evaluability']}`) | Không (nhãn giữ nguyên) |"
        )

    lines.extend(
        [
            "",
            "## 3. Thiếu hụt theo mục tiêu Cohort 2 Dev (`19` lớp Known thiếu + `side_plank` + `ASK`)",
            "",
            f"- **`OUT_OF_CATALOG:side_plank`:** hiện có **`{df['sidePlank']['reviewed']}` / `{df['sidePlank']['target']}`** → **còn thiếu `{df['sidePlank']['missing']}` nhóm nguồn**.",
            f"- **`AMBIGUOUS` / `UNREADABLE` (`ASK`):** hiện có **`{df['ambiguousAsk']['reviewed']}` / `{df['ambiguousAsk']['target']}`** → **còn thiếu `{df['ambiguousAsk']['missing']}` nhóm nguồn**.",
            f"- **19 lớp Known còn thiếu (`0` nhóm đã review, cần `10` nhóm/lớp = `{df['missingKnownClassesTotalGroupsNeeded']}` nhóm nguồn):**",
            "",
            "| # | Lớp Known còn thiếu | Đã review | Mục tiêu Cohort 2 Dev | Cần bổ sung |",
            "|---:|---|---:|---:|---:|",
        ]
    )
    for idx, m in enumerate(df["missingKnownClasses"], start=1):
        lines.append(f"| {idx} | `{m['label']}` | {m['reviewed_groups']} | {m['target_dev_groups']} | **{m['needed_groups']}** |")
    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prepare and review Cohort 2 Dev Wave A candidates (train/ only)")
    sub = parser.add_subparsers(dest="cmd")

    p_prep = sub.add_parser("prepare", help="Prepare 67 provisional Wave A candidates from train/ splits")
    p_prep.add_argument("--d1-root", type=Path, default=DEFAULT_D1_ROOT)
    p_prep.add_argument("--d2-root", type=Path, default=DEFAULT_D2_ROOT)
    p_prep.add_argument("--prev-coco-root", type=Path, default=DEFAULT_PREV_COCO_ROOT)
    p_prep.add_argument("--external-review-dir", type=Path, default=DEFAULT_EXTERNAL_REVIEW_DIR)
    p_prep.add_argument("--repo-out-dir", type=Path, default=DEFAULT_REPO_OUT_DIR)
    p_prep.add_argument("--known-per-class", type=int, default=15)

    p_apply = sub.add_parser("apply-review", help="Apply reviewed CSV to create v2-reviewed manifest in a new directory")
    p_apply.add_argument("--provisional-manifest", type=Path, default=DEFAULT_PROVISIONAL_MANIFEST)
    p_apply.add_argument("--reviewed-csv", type=Path, required=True)
    p_apply.add_argument("--out-dir", type=Path, default=DEFAULT_V2_REVIEWED_DIR)
    p_apply.add_argument("--external-review-dir", type=Path, default=DEFAULT_EXTERNAL_REVIEW_DIR)
    p_apply.add_argument("--d1-root", type=Path, default=DEFAULT_D1_ROOT)
    p_apply.add_argument("--d2-root", type=Path, default=DEFAULT_D2_ROOT)

    p_wave_b = sub.add_parser(
        "prepare-wave-b",
        help="Build Wave B collection checklist (228 slots) from Wave A v2-reviewed manifest",
    )
    p_wave_b.add_argument("--reviewed-manifest", type=Path, default=DEFAULT_V2_REVIEWED_MANIFEST)
    p_wave_b.add_argument("--out-dir", type=Path, default=DEFAULT_WAVE_B_OUT_DIR)
    p_wave_b.add_argument("--external-cohort2-root", type=Path, default=c2.DEFAULT_EXTERNAL_ROOT)
    p_wave_b.add_argument("--repo-report-dir", type=Path, default=c2.DEFAULT_REPO_REPORT_DIR)

    # Backwards-compatible fallback when invoked without subcommand
    if argv is None:
        raw_argv = sys.argv[1:]
    else:
        raw_argv = list(argv)
    if not raw_argv or raw_argv[0].startswith("-"):
        raw_argv = ["prepare", *raw_argv]

    args = parser.parse_args(raw_argv)
    if args.cmd == "prepare":
        summary = build_cohort2_candidate_package(
            d1_root=args.d1_root,
            d2_root=args.d2_root,
            prev_coco_root=args.prev_coco_root,
            external_review_dir=args.external_review_dir,
            repo_out_dir=args.repo_out_dir,
            known_candidates_per_class=args.known_per_class,
        )
        print(
            json.dumps(
                {
                    "selectedCandidatesTotal": summary["selectedCandidatesTotal"],
                    "selectedCandidatesByLabel": summary["selectedCandidatesByLabel"],
                    "cleanSourceGroupsByProposedLabel": summary["cleanSourceGroupsByProposedLabel"],
                    "overlaps": {k: v for k, v in summary["overlaps"].items() if not isinstance(v, list)},
                    "externalReviewUiPath": summary["externalReviewUiPath"],
                    "manifestSha256": summary["manifestSha256"],
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0

    if args.cmd == "apply-review":
        receipt = apply_cohort2_wave_a_review(
            provisional_manifest_path=args.provisional_manifest,
            reviewed_csv_path=args.reviewed_csv,
            out_dir=args.out_dir,
            external_review_dir=args.external_review_dir,
            d1_root=args.d1_root,
            d2_root=args.d2_root,
        )
        print(json.dumps(receipt, indent=2, ensure_ascii=False))
        return 0

    if args.cmd == "prepare-wave-b":
        ext_root = args.external_cohort2_root if args.external_cohort2_root.is_dir() else None
        summary = prepare_cohort2_wave_b_checklist(
            reviewed_manifest_path=args.reviewed_manifest,
            out_dir=args.out_dir,
            external_cohort2_root=ext_root,
            repo_report_dir=args.repo_report_dir,
        )
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
