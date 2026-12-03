"""Prepare dev known/unknown benchmark manifest and review sheets from fitness.v1i.coco train/ ONLY.

Hard boundaries:
- ONLY reads `train/` under the COCO dataset root. Explicitly refuses touching `valid/` or `test/`.
- Groups augmented siblings (Roboflow `.rf.<hash>` prefix) + exact SHA-256 + perceptual dHash/flipped-dHash
  clusters into connected `source_group` IDs so augmented copies are never treated as independent images.
- Saves third-party contact sheets outside the git repository (scratch/artifact dir) while storing
  metadata-only manifests, review CSVs, CPU exploratory stats, and policy reports under `reports/`.
"""

from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import json
import math
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

CANONICAL_LABELS_22: tuple[str, ...] = (
    "barbell biceps curl",
    "bench press",
    "chest fly machine",
    "deadlift",
    "decline bench press",
    "hammer curl",
    "hip thrust",
    "incline bench press",
    "lat pulldown",
    "lateral raise",
    "leg extension",
    "leg raises",
    "plank",
    "pull up",
    "push-up",
    "romanian deadlift",
    "russian twist",
    "shoulder press",
    "squat",
    "t bar row",
    "tricep dips",
    "tricep pushdown",
)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_dhash_pair(pil_image: Any) -> tuple[int, int]:
    """Compute 64-bit grayscale dHash for original and horizontally flipped image."""
    from PIL import ImageOps

    gray = pil_image.convert("L")
    small = gray.resize((9, 8))
    small_flip = ImageOps.mirror(small)

    def _bits(im: Any) -> int:
        px = list(im.getdata())
        val = 0
        for row in range(8):
            off = row * 9
            for col in range(8):
                val = (val << 1) | (1 if px[off + col + 1] > px[off + col] else 0)
        return val

    return _bits(small), _bits(small_flip)


def _hamming64(a: int, b: int) -> int:
    return (a ^ b).bit_count()


@dataclass
class TrainImageEntry:
    image_id: int
    file_name: str
    base_prefix: str
    source_label: str
    bbox_count: int
    image_sha256: str
    file_bytes: int
    width: int
    height: int
    dhash_orig: int
    dhash_flip: int
    exact_dup_cluster: str = ""
    perceptual_cluster: str = ""
    source_group: str = ""


def load_train_only_entries(coco_root: Path) -> list[TrainImageEntry]:
    """Read ONLY `train/_annotations.coco.json` and `train/` images; never touch valid/ or test/."""
    from PIL import Image

    train_dir = coco_root.resolve() / "train"
    ann_path = train_dir / "_annotations.coco.json"
    if not ann_path.is_file():
        raise FileNotFoundError(f"Missing train COCO annotation file: {ann_path}")

    coco = json.loads(ann_path.read_text(encoding="utf-8"))
    cats = {int(c["id"]): str(c["name"]) for c in coco["categories"]}
    anns_by_img: dict[int, list[str]] = collections.defaultdict(list)
    for ann in coco["annotations"]:
        anns_by_img[int(ann["image_id"])].append(cats[int(ann["category_id"])])

    entries: list[TrainImageEntry] = []
    for im_rec in sorted(coco["images"], key=lambda r: (str(r["file_name"]), int(r["id"]))):
        fname = str(im_rec["file_name"])
        img_path = (train_dir / fname).resolve()
        if img_path.parent != train_dir or not img_path.is_file():
            raise FileNotFoundError(f"Train image missing or escapes train/: {fname}")
        raw = img_path.read_bytes()
        img_sha = sha256_bytes(raw)
        with Image.open(img_path) as im:
            im.load()
            dh_orig, dh_flip = compute_dhash_pair(im)
            w, h = im.size

        lbls = sorted(set(anns_by_img.get(int(im_rec["id"]), [])))
        src_label = lbls[0] if len(lbls) == 1 else ("MULTI:" + "+".join(lbls) if lbls else "UNLABELED")
        base_prefix = fname.split(".rf.", 1)[0]
        entries.append(
            TrainImageEntry(
                image_id=int(im_rec["id"]),
                file_name=fname,
                base_prefix=base_prefix,
                source_label=src_label,
                bbox_count=len(anns_by_img.get(int(im_rec["id"]), [])),
                image_sha256=img_sha,
                file_bytes=len(raw),
                width=int(w),
                height=int(h),
                dhash_orig=dh_orig,
                dhash_flip=dh_flip,
            )
        )
    return entries


def cluster_duplicates_and_augmentations(
    entries: list[TrainImageEntry],
    *,
    dhash_threshold: int = 6,
) -> dict[str, Any]:
    """Cluster exact SHA-256 duplicates, Roboflow prefix siblings, and perceptual dHash near-duplicates."""
    n = len(entries)

    def _make_uf(size: int):
        parent = list(range(size))

        def find(i: int) -> int:
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i

        def union(i: int, j: int) -> None:
            ri, rj = find(i), find(j)
            if ri != rj:
                parent[ri] = rj

        return find, union

    # 1. Exact SHA-256 clusters
    sha_map: dict[str, list[int]] = collections.defaultdict(list)
    for idx, e in enumerate(entries):
        sha_map[e.image_sha256].append(idx)
    exact_groups = 0
    for idxs in sha_map.values():
        if len(idxs) > 1:
            exact_groups += 1
            cid = f"sha_dup_{exact_groups:03d}"
            for i in idxs:
                entries[i].exact_dup_cluster = cid

    # 2. Perceptual + Roboflow prefix + exact union-find -> consolidated source_group
    find_p, union_p = _make_uf(n)
    find_all, union_all = _make_uf(n)

    by_prefix: dict[str, int] = {}
    by_sha: dict[str, int] = {}
    for i, e in enumerate(entries):
        if e.base_prefix in by_prefix:
            union_all(i, by_prefix[e.base_prefix])
        else:
            by_prefix[e.base_prefix] = i
        if e.image_sha256 in by_sha:
            union_all(i, by_sha[e.image_sha256])
            union_p(i, by_sha[e.image_sha256])
        else:
            by_sha[e.image_sha256] = i

    perceptual_links = 0
    cross_label_links: list[tuple[str, str, int]] = []
    for i in range(n):
        ei = entries[i]
        for j in range(i + 1, n):
            ej = entries[j]
            d_direct = min(
                _hamming64(ei.dhash_orig, ej.dhash_orig),
                _hamming64(ei.dhash_orig, ej.dhash_flip),
                _hamming64(ei.dhash_flip, ej.dhash_orig),
            )
            if d_direct <= dhash_threshold:
                union_p(i, j)
                union_all(i, j)
                if ei.base_prefix != ej.base_prefix:
                    perceptual_links += 1
                    if ei.source_label != ej.source_label:
                        cross_label_links.append((ei.file_name, ej.file_name, d_direct))

    # Label perceptual clusters deterministically
    p_buckets: dict[int, list[int]] = collections.defaultdict(list)
    for i in range(n):
        p_buckets[find_p(i)].append(i)
    p_num = 0
    multi_p_clusters = 0
    for root_i in sorted(p_buckets.keys(), key=lambda r: entries[p_buckets[r][0]].file_name):
        members = p_buckets[root_i]
        p_num += 1
        if len(members) > 1:
            multi_p_clusters += 1
        cid = f"pdup_{p_num:04d}"
        for idx in members:
            entries[idx].perceptual_cluster = cid

    # Label consolidated source_group IDs
    sg_buckets: dict[int, list[int]] = collections.defaultdict(list)
    for i in range(n):
        sg_buckets[find_all(i)].append(i)
    sg_num = 0
    cross_prefix_merged_groups = 0
    for root_i in sorted(sg_buckets.keys(), key=lambda r: (entries[sg_buckets[r][0]].source_label, entries[sg_buckets[r][0]].file_name)):
        members = sg_buckets[root_i]
        sg_num += 1
        gid = f"fitcoco_src_{sg_num:04d}"
        if len({entries[idx].base_prefix for idx in members}) > 1:
            cross_prefix_merged_groups += 1
        for idx in members:
            entries[idx].source_group = gid

    return {
        "total_images": n,
        "unique_base_prefixes": len(by_prefix),
        "unique_sha256": len(by_sha),
        "exact_duplicate_sha256_groups": exact_groups,
        "perceptual_clusters_total": p_num,
        "perceptual_clusters_gt1": multi_p_clusters,
        "consolidated_source_groups": sg_num,
        "cross_prefix_merged_groups": cross_prefix_merged_groups,
        "cross_prefix_perceptual_links": perceptual_links,
        "cross_label_near_duplicate_pairs": cross_label_links[:50],
        "cross_label_near_duplicate_count": len(cross_label_links),
    }


def generate_contact_sheets(
    coco_root: Path,
    entries: list[TrainImageEntry],
    out_dir: Path,
) -> list[dict[str, Any]]:
    """Render per-category contact sheets of unique source_group representatives outside git repo."""
    from PIL import Image, ImageDraw

    out_dir.mkdir(parents=True, exist_ok=True)
    train_dir = coco_root.resolve() / "train"

    # Pick one representative per (source_label, source_group)
    by_cat_rep: dict[str, list[TrainImageEntry]] = collections.defaultdict(list)
    seen_cat_grp: set[tuple[str, str]] = set()
    for e in sorted(entries, key=lambda r: (r.source_label, r.source_group, r.file_name)):
        k = (e.source_label, e.source_group)
        if k not in seen_cat_grp:
            seen_cat_grp.add(k)
            by_cat_rep[e.source_label].append(e)

    sheets_meta: list[dict[str, Any]] = []
    cols = 6
    cell_w, cell_h = 190, 210
    thumb_sz = 170

    for cat, reps in sorted(by_cat_rep.items()):
        rows = max(1, math.ceil(len(reps) / cols))
        canvas = Image.new("RGB", (cols * cell_w, rows * cell_h + 34), (245, 245, 245))
        draw = ImageDraw.Draw(canvas)
        draw.text(
            (10, 8),
            f"train/{cat}: {len(reps)} source_group reps (total train imgs={sum(1 for e in entries if e.source_label == cat)})",
            fill=(15, 15, 15),
        )
        for idx, rep in enumerate(reps):
            r_idx = idx // cols
            c_idx = idx % cols
            x0 = c_idx * cell_w + 10
            y0 = 34 + r_idx * cell_h + 6
            with Image.open(train_dir / rep.file_name) as im:
                thumb = im.convert("RGB").resize((thumb_sz, thumb_sz))
            canvas.paste(thumb, (x0, y0))
            caption = f"[{idx+1}] {rep.source_group.replace('fitcoco_src_', 'sg')}"
            sub = rep.base_prefix[:26]
            draw.text((x0, y0 + thumb_sz + 3), caption, fill=(20, 20, 140))
            draw.text((x0, y0 + thumb_sz + 17), sub, fill=(40, 40, 40))

        sheet_path = out_dir / f"contact-sheet-{cat.lower()}.png"
        canvas.save(sheet_path)
        sheets_meta.append(
            {
                "source_label": cat,
                "source_group_reps": len(reps),
                "total_images": sum(1 for e in entries if e.source_label == cat),
                "sheet_path": str(sheet_path),
            }
        )
    return sheets_meta


_DIAGRAM_OR_SPECIAL_PREFIXES: dict[str, tuple[str, str]] = {
    # Plank
    "plank031_jpg": ("KNOWN_IN_CATALOG", "diagram_and_chinese_text_overlay"),
    # Squat
    "squat44_png": ("AMBIGUOUS", "two_people_in_frame"),
    "squat50_png": ("AMBIGUOUS", "infographic_diagram_overlay"),
    "squat53_jpg": ("AMBIGUOUS", "split_two_angle_collage"),
    # Sideplank illustrations / text cards
    "Sideplank_026_jpg": ("OUT_OF_CATALOG", "vector_diagram"),
    "Sideplank_036_png": ("OUT_OF_CATALOG", "infographic_text_overlay"),
    "Sideplank_043_jpg": ("OUT_OF_CATALOG", "vector_diagram"),
    # Superman illustrations / mirrored text overlays
    "Superman_010_jpg": ("OUT_OF_CATALOG", "text_overlay"),
    "Superman_017_jpg": ("OUT_OF_CATALOG", "sketch_illustration"),
    "Superman_018_png": ("OUT_OF_CATALOG", "mirrored_text_overlay"),
    "Superman_021_jpg": ("OUT_OF_CATALOG", "mirrored_text_overlay"),
    "Superman_032_jpg": ("OUT_OF_CATALOG", "text_overlay"),
    "Superman_034_jpg": ("OUT_OF_CATALOG", "text_overlay"),
    "Superman_055_jpg": ("OUT_OF_CATALOG", "diagram_text_overlay"),
    "Superman_059_jpg": ("OUT_OF_CATALOG", "cartoon_illustration_text"),
    # Baby (Child's Pose) illustrations / text diagrams
    "Baby_01_png": ("OUT_OF_CATALOG", "vector_illustration_child_pose"),
    "Baby_06_png": ("OUT_OF_CATALOG", "annotated_text_arrows_child_pose"),
    "Baby_13_png": ("OUT_OF_CATALOG", "vector_illustration_child_pose"),
    "Baby_14_png": ("OUT_OF_CATALOG", "vector_illustration_child_pose"),
    "Baby_18_png": ("OUT_OF_CATALOG", "vector_illustration_child_pose"),
    "Baby_20_png": ("OUT_OF_CATALOG", "text_banner_child_pose"),
    "Baby_25_png": ("OUT_OF_CATALOG", "vector_illustration_child_pose"),
    "Baby_30_png": ("OUT_OF_CATALOG", "annotated_text_arrows_child_pose"),
    "Baby_33_png": ("OUT_OF_CATALOG", "vector_illustration_child_pose"),
    # Snake (Cobra Pose) text diagrams & cross-label dup
    "3-0_png": ("OUT_OF_CATALOG", "text_banner_cobra_pose"),
    "91-0_png": ("OUT_OF_CATALOG", "text_label_cobra_pose"),
    "34-0_png": ("OUT_OF_CATALOG", "cross_label_near_duplicate_with_object"),
}

_OBJECT_COBRA_PREFIXES: frozenset[str] = frozenset({
    "images--4-_jpg",
    "10-0_png",
    "4-0_png",
    "82-0_png",
    "images--7-_jpg",
})


def classify_visual_proposal(entry: TrainImageEntry) -> tuple[str, str, str, str]:
    """Return (proposed_normalized_label, proposed_evaluability, review_status, review_note)."""
    src = entry.source_label
    pref = entry.base_prefix

    if src == "object":
        if pref in _OBJECT_COBRA_PREFIXES or entry.source_group == "fitcoco_src_0139":
            return (
                "OUT_OF_CATALOG:cobra_pose",
                "OUT_OF_CATALOG",
                "NEEDS_USER_CONFIRMATION",
                "source_label='object'; visual inspection shows Yoga Cobra Pose (near Snake category).",
            )
        if pref.startswith("plank"):
            return (
                "plank",
                "KNOWN_IN_CATALOG",
                "NEEDS_USER_CONFIRMATION",
                "source_label='object'; visual inspection shows forearm plank (likely mislabeled as object in COCO export).",
            )
        return (
            "AMBIGUOUS:object_unclassified",
            "AMBIGUOUS",
            "NEEDS_USER_CONFIRMATION",
            "source_label='object'; requires manual review.",
        )

    if src == "Plank":
        if pref in _DIAGRAM_OR_SPECIAL_PREFIXES:
            ev, note = _DIAGRAM_OR_SPECIAL_PREFIXES[pref]
            return "plank", ev, "NEEDS_USER_CONFIRMATION", note
        return "plank", "KNOWN_IN_CATALOG", "PROVISIONAL_SINGLE_REVIEWER", "clear forearm plank (stretched 640x640 Roboflow)"

    if src == "Squat":
        if pref in _DIAGRAM_OR_SPECIAL_PREFIXES:
            ev, note = _DIAGRAM_OR_SPECIAL_PREFIXES[pref]
            lbl = "AMBIGUOUS:squat_special_frame" if ev == "AMBIGUOUS" else "squat"
            return lbl, ev, "NEEDS_USER_CONFIRMATION", note
        return "squat", "KNOWN_IN_CATALOG", "PROVISIONAL_SINGLE_REVIEWER", "clear bodyweight/goblet squat (stretched 640x640 Roboflow)"

    if src == "Sideplank":
        note = "side plank (distinct from 22-class forearm plank)"
        status = "PROVISIONAL_SINGLE_REVIEWER"
        if pref in _DIAGRAM_OR_SPECIAL_PREFIXES:
            _, flag_note = _DIAGRAM_OR_SPECIAL_PREFIXES[pref]
            status = "NEEDS_USER_CONFIRMATION"
            note = f"{note}; {flag_note}"
        return "OUT_OF_CATALOG:side_plank", "OUT_OF_CATALOG", status, note

    if src == "Superman":
        note = "prone superman / back extension (not in 22-class catalog)"
        status = "PROVISIONAL_SINGLE_REVIEWER"
        if pref in _DIAGRAM_OR_SPECIAL_PREFIXES:
            _, flag_note = _DIAGRAM_OR_SPECIAL_PREFIXES[pref]
            status = "NEEDS_USER_CONFIRMATION"
            note = f"{note}; {flag_note}"
        return "OUT_OF_CATALOG:superman", "OUT_OF_CATALOG", status, note

    if src == "Baby":
        note = "visually Yoga Child's Pose / Balasana (not infant; out of 22-class catalog)"
        status = "PROVISIONAL_SINGLE_REVIEWER"
        if pref in _DIAGRAM_OR_SPECIAL_PREFIXES:
            _, flag_note = _DIAGRAM_OR_SPECIAL_PREFIXES[pref]
            status = "NEEDS_USER_CONFIRMATION"
            note = f"{note}; {flag_note}"
        return "OUT_OF_CATALOG:child_pose", "OUT_OF_CATALOG", status, note

    if src == "Snake":
        note = "visually Yoga Cobra Pose / Bhujangasana (out of 22-class catalog)"
        status = "PROVISIONAL_SINGLE_REVIEWER"
        if pref in _DIAGRAM_OR_SPECIAL_PREFIXES:
            _, flag_note = _DIAGRAM_OR_SPECIAL_PREFIXES[pref]
            status = "NEEDS_USER_CONFIRMATION"
            note = f"{note}; {flag_note}"
        return "OUT_OF_CATALOG:cobra_pose", "OUT_OF_CATALOG", status, note

    return f"AMBIGUOUS:{src}", "AMBIGUOUS", "NEEDS_USER_CONFIRMATION", f"unmapped source label {src!r}"


def _summary_stats(vals: list[float]) -> dict[str, float | int | None]:
    if not vals:
        return {"count": 0, "min": None, "p10": None, "p25": None, "p50": None, "mean": None, "p75": None, "p90": None, "max": None}
    s = sorted(vals)

    def pct(p: float) -> float:
        pos = (len(s) - 1) * (p / 100.0)
        lo, hi = math.floor(pos), math.ceil(pos)
        return s[lo] if lo == hi else s[lo] + (pos - lo) * (s[hi] - s[lo])

    return {
        "count": len(s),
        "min": round(s[0], 6),
        "p10": round(pct(10), 6),
        "p25": round(pct(25), 6),
        "p50": round(pct(50), 6),
        "mean": round(sum(s) / len(s), 6),
        "p75": round(pct(75), 6),
        "p90": round(pct(90), 6),
        "max": round(s[-1], 6),
    }


def _generate_needs_review_sheet(
    coco_root: Path,
    flagged_rows: list[dict[str, Any]],
    out_path: Path,
) -> None:
    from PIL import Image, ImageDraw

    if not flagged_rows:
        return
    train_dir = coco_root.resolve() / "train"
    cols = 6
    cell_w, cell_h, thumb_sz = 200, 220, 175
    rows = max(1, math.ceil(len(flagged_rows) / cols))
    canvas = Image.new("RGB", (cols * cell_w, rows * cell_h + 36), (250, 248, 240))
    draw = ImageDraw.Draw(canvas)
    draw.text(
        (10, 8),
        f"NEEDS_USER_CONFIRMATION representatives ({len(flagged_rows)} source_groups: COCO 'object', collages, diagrams)",
        fill=(150, 20, 20),
    )
    for idx, item in enumerate(flagged_rows):
        r_idx, c_idx = idx // cols, idx % cols
        x0, y0 = c_idx * cell_w + 10, 36 + r_idx * cell_h + 6
        with Image.open(train_dir / item["relative_file"]) as im:
            thumb = im.convert("RGB").resize((thumb_sz, thumb_sz))
        canvas.paste(thumb, (x0, y0))
        draw.text((x0, y0 + thumb_sz + 3), f"{item['case_id']} | src:{item['source_label']}", fill=(160, 20, 20))
        draw.text((x0, y0 + thumb_sz + 17), f"-> {item['normalized_label'][:24]}", fill=(20, 40, 120))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)


def run_build_dev_and_eval(
    *,
    coco_root: Path,
    bundle_dir: Path,
    out_dir: Path,
    sheets_dir: Path,
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
) -> dict[str, Any]:
    """Build dev manifest from train/, flag ambiguous items, and run provisional CPU eval."""
    repo_root = Path(__file__).resolve().parents[1]
    ai_root = repo_root / "services" / "ai-service"
    if str(ai_root) not in sys.path:
        sys.path.insert(0, str(ai_root))
    from app.services.exercise_image_adapter import ExerciseImageAdapter

    entries = load_train_only_entries(coco_root)
    dedup_stats = cluster_duplicates_and_augmentations(entries)
    sheets_meta = generate_contact_sheets(coco_root, entries, sheets_dir)

    # Mark 1 canonical representative per consolidated source_group (deterministic sorted file_name)
    rep_by_group: dict[str, str] = {}
    for e in sorted(entries, key=lambda r: (r.source_group, r.file_name)):
        if e.source_group not in rep_by_group:
            rep_by_group[e.source_group] = e.file_name

    # Also detect if any consolidated source_group spans conflicting review_statuses -> elevate group conservatively
    rows: list[dict[str, Any]] = []
    for idx, e in enumerate(entries, start=1):
        norm_lbl, ev, rev_status, rev_note = classify_visual_proposal(e)
        is_rep = rep_by_group[e.source_group] == e.file_name
        rows.append(
            {
                "case_id": f"fitdev-{idx:04d}",
                "relative_file": e.file_name,
                "base_prefix": e.base_prefix,
                "image_sha256": e.image_sha256,
                "source_label": e.source_label,
                "normalized_label": norm_lbl,
                "evaluability": ev,
                "source_group": e.source_group,
                "is_group_representative": is_rep,
                "exact_dup_cluster": e.exact_dup_cluster,
                "perceptual_cluster": e.perceptual_cluster,
                "review_status": rev_status,
                "review_note": rev_note,
                "width": e.width,
                "height": e.height,
                "bytes": e.file_bytes,
                "source_provenance": "ROBOFLOW_SCU_FITNESS_V1_TRAIN_ONLY_ORIGIN_UNVERIFIED",
                "reviewer_count": 1,
                "independent_dual_review": False,
            }
        )

    flagged_reps = [r for r in rows if r["is_group_representative"] and r["review_status"] == "NEEDS_USER_CONFIRMATION"]
    _generate_needs_review_sheet(coco_root, flagged_reps, sheets_dir / "contact-sheet-needs-review.png")

    # Load IMAGE-001 once on CPU
    adapter = ExerciseImageAdapter(
        bundle_dir=bundle_dir,
        device="cpu",
        expected_model_sha256=expected_model_sha256,
        model_version="IMAGE-001",
    )
    adapter.load()

    train_dir = coco_root.resolve() / "train"
    # Evaluate ALL 264 group representatives on CPU (preserving all results; filter cleanly in metrics)
    rep_rows = [r for r in rows if r["is_group_representative"]]
    eval_records: list[dict[str, Any]] = []
    for r in rep_rows:
        raw_bytes = (train_dir / r["relative_file"]).read_bytes()
        pred = adapter.predict_bytes(raw_bytes)
        top3 = pred["top3"]
        top1_lbl = top3[0]["label"]
        top1_score = float(top3[0]["score"])
        top2_score = float(top3[1]["score"]) if len(top3) > 1 else 0.0
        margin = top1_score - top2_score
        eval_records.append(
            {
                **r,
                "top1_label": top1_lbl,
                "top1_score": round(top1_score, 6),
                "top2_label": top3[1]["label"] if len(top3) > 1 else None,
                "top2_score": round(top2_score, 6),
                "margin_top1_top2": round(margin, 6),
                "top3": top3,
                "modelSha256": pred["modelSha256"],
                "scoreType": pred["scoreType"],
            }
        )

    # Primary PROVISIONAL_SINGLE_REVIEWER clean slice (excludes NEEDS_USER_CONFIRMATION items until confirmed)
    clear_known = [
        rec for rec in eval_records
        if rec["review_status"] == "PROVISIONAL_SINGLE_REVIEWER" and rec["evaluability"] == "KNOWN_IN_CATALOG"
    ]
    clear_ooc = [
        rec for rec in eval_records
        if rec["review_status"] == "PROVISIONAL_SINGLE_REVIEWER" and rec["evaluability"] == "OUT_OF_CATALOG"
    ]

    known_correct = [rec for rec in clear_known if rec["top1_label"] == rec["normalized_label"]]
    known_wrong = [rec for rec in clear_known if rec["top1_label"] != rec["normalized_label"]]
    plank_recs = [rec for rec in clear_known if rec["normalized_label"] == "plank"]
    squat_recs = [rec for rec in clear_known if rec["normalized_label"] == "squat"]

    # Breakdown across the 4 OOC groups + score distributions
    ooc_by_class: dict[str, Any] = {}
    for ooc_lbl in sorted({r["normalized_label"] for r in clear_ooc}):
        sub = [r for r in clear_ooc if r["normalized_label"] == ooc_lbl]
        top_preds = collections.Counter(r["top1_label"] for r in sub).most_common(5)
        ooc_by_class[ooc_lbl] = {
            "count": len(sub),
            "top1_score": _summary_stats([r["top1_score"] for r in sub]),
            "margin": _summary_stats([r["margin_top1_top2"] for r in sub]),
            "most_predicted_catalog_labels": top_preds,
        }

    # Sensitivity check including object/confirmed candidates separately
    obj_plank = [r for r in eval_records if r["source_label"] == "object" and r["normalized_label"] == "plank"]

    # Threshold sweep over (top1_min, margin_min)
    threshold_grid: list[dict[str, Any]] = []
    for t1 in (0.0, 0.50, 0.65, 0.75, 0.80, 0.85, 0.90, 0.95):
        for mg in (0.0, 0.20, 0.40, 0.60, 0.80):
            accepted_known = [r for r in clear_known if r["top1_score"] >= t1 and r["margin_top1_top2"] >= mg]
            correct_accepted_known = [r for r in accepted_known if r["top1_label"] == r["normalized_label"]]
            accepted_ooc = [r for r in clear_ooc if r["top1_score"] >= t1 and r["margin_top1_top2"] >= mg]
            rejected_ooc = len(clear_ooc) - len(accepted_ooc)
            n_k = len(clear_known)
            n_o = len(clear_ooc)
            threshold_grid.append(
                {
                    "top1_min": t1,
                    "margin_min": mg,
                    "known_coverage": round(len(accepted_known) / n_k, 4) if n_k else None,
                    "known_selective_accuracy": round(len(correct_accepted_known) / len(accepted_known), 4) if accepted_known else None,
                    "known_accept_accuracy": round(len(correct_accepted_known) / n_k, 4) if n_k else None,
                    "unknown_false_acceptance_rate": round(len(accepted_ooc) / n_o, 4) if n_o else None,
                    "unknown_correct_rejection_rate": round(rejected_ooc / n_o, 4) if n_o else None,
                    "accepted_known_count": len(accepted_known),
                    "accepted_ooc_count": len(accepted_ooc),
                    "escalate_or_ask_known": n_k - len(accepted_known),
                    "escalate_or_ask_ooc": rejected_ooc,
                }
            )

    summary_payload = {
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "scope": "TRAIN_SPLIT_ONLY (valid and test untouched)",
        "reviewStatusSummary": {
            "reviewerCount": 1,
            "independentDualReviewCompleted": False,
            "provisionalWarning": "Single-reviewer provisional classification; all NEEDS_USER_CONFIRMATION items require user / 2nd-reviewer confirmation.",
            "countsAll851": dict(collections.Counter(r["review_status"] for r in rows)),
            "countsGroupReps264": dict(collections.Counter(r["review_status"] for r in rep_rows)),
            "needsConfirmationGroupReps": len(flagged_reps),
        },
        "dedupStats": dedup_stats,
        "datasetCoverageLimitation": {
            "knownClassesPresent": ["plank", "squat"],
            "knownClassesMissingCount": 20,
            "missingKnownClasses": [c for c in CANONICAL_LABELS_22 if c not in ("plank", "squat")],
            "preprocessingArtifactNote": "Roboflow export resized images to 640x640 (Stretch) with -25..+25% bounding-box brightness augmentations.",
        },
        "provisionalCpuResultsClearSlice": {
            "sliceDescription": "PROVISIONAL_SINGLE_REVIEWER source_group representatives only (excludes object/collage/diagrams)",
            "known_count": len(clear_known),
            "known_plank_correct": f"{sum(1 for r in plank_recs if r['top1_label'] == 'plank')}/{len(plank_recs)}",
            "known_squat_correct": f"{sum(1 for r in squat_recs if r['top1_label'] == 'squat')}/{len(squat_recs)}",
            "known_top1_accuracy": round(len(known_correct) / len(clear_known), 6) if clear_known else None,
            "known_wrong_details": [
                {
                    "case_id": r["case_id"],
                    "source_group": r["source_group"],
                    "true": r["normalized_label"],
                    "pred": r["top1_label"],
                    "top1_score": r["top1_score"],
                    "margin": r["margin_top1_top2"],
                }
                for r in known_wrong
            ],
            "ooc_count": len(clear_ooc),
            "ooc_false_acceptance_no_threshold": 1.0,
            "ooc_by_class": ooc_by_class,
            "distributions": {
                "known_correct_top1": _summary_stats([r["top1_score"] for r in known_correct]),
                "known_correct_margin": _summary_stats([r["margin_top1_top2"] for r in known_correct]),
                "known_wrong_top1": _summary_stats([r["top1_score"] for r in known_wrong]),
                "known_wrong_margin": _summary_stats([r["margin_top1_top2"] for r in known_wrong]),
                "unknown_ooc_top1": _summary_stats([r["top1_score"] for r in clear_ooc]),
                "unknown_ooc_margin": _summary_stats([r["margin_top1_top2"] for r in clear_ooc]),
            },
            "threshold_sweep": threshold_grid,
        },
        "objectSensitivityCheck": {
            "object_mislabeled_as_plank_groups": len(obj_plank),
            "object_plank_predicted_as_plank_by_model": sum(1 for r in obj_plank if r["top1_label"] == "plank"),
        },
    }

    # Write sanitized metadata artifacts under out_dir (NO host personal paths, NO copied images)
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "dev-manifest-full-851.json").write_text(
        json.dumps(
            {
                "schemaVersion": "fitness-coco-dev-manifest-v1",
                "scope": "TRAIN_SPLIT_ONLY",
                "independentDualReviewCompleted": False,
                "cases": rows,
            },
            indent=2,
            ensure_ascii=False,
        ) + "\n",
        encoding="utf-8",
    )

    csv_fields = [
        "case_id",
        "source_group",
        "is_group_representative",
        "source_label",
        "normalized_label",
        "evaluability",
        "review_status",
        "review_note",
        "image_sha256",
        "exact_dup_cluster",
        "perceptual_cluster",
        "base_prefix",
        "width",
        "height",
        "bytes",
    ]
    with (out_dir / "dev-manifest-full-851.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=csv_fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)

    with (out_dir / "review-checklist.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=csv_fields + ["user_confirmed_label", "user_confirmed_evaluability", "user_decision_note"], extrasaction="ignore")
        w.writeheader()
        for r in flagged_reps:
            w.writerow({**r, "user_confirmed_label": "", "user_confirmed_evaluability": "", "user_decision_note": ""})

    with (out_dir / "provisional-cpu-predictions-264-reps.jsonl").open("w", encoding="utf-8") as fh:
        for rec in eval_records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    (out_dir / "provisional-summary.json").write_text(
        json.dumps(summary_payload, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    # Render markdown summary + review table + exploratory policy proposal
    _write_dev_reports(out_dir, summary_payload, flagged_reps, sheets_meta)
    return summary_payload


def _write_dev_reports(
    out_dir: Path,
    s: dict[str, Any],
    flagged_reps: list[dict[str, Any]],
    sheets_meta: list[dict[str, Any]],
) -> None:
    d = s["dedupStats"]
    c = s["provisionalCpuResultsClearSlice"]
    dist = c["distributions"]

    lines = [
        "# Fitness v1i COCO Dev Known/Unknown Preparation & Exploratory CPU Report",
        "",
        "> **Phạm vi dữ liệu:** Chỉ đọc **`train/`** của `fitness.v1i.coco` (`851` ảnh). Không đọc `valid/` hay `test/`.  ",
        (
            "> **Trạng thái review nhãn:** **Mới chỉ có 1 reviewer kiểm đọc trực quan (`independentDualReviewCompleted=False`)**. "
            f"Có **`{len(flagged_reps)}` `source_group`** gắn `NEEDS_USER_CONFIRMATION` (gồm toàn bộ nhóm `object`, ảnh ghép, nhiều người, và tranh minh họa/diagram) chờ người dùng và reviewer thứ 2 xác nhận.  "
        ),
        "> **Giới hạn 2/22 lớp:** Tập này **CHỈ** có 2 bài thuộc danh mục là **`plank`** và **`squat`**, thiếu hoàn toàn **20/22** bài còn lại, và bị Roboflow biến đổi `640x640 (Stretch)` + box brightness. **Không đủ để chốt ngưỡng production chung cho cả 22 bài.**",
        "",
        "## 1. Thống kê nhóm nguồn & chống trùng lặp (`train/` = 851 ảnh)",
        "",
        f"- Tổng số ảnh `train/`: **`{d['total_images']}`** (`unique_sha256={d['unique_sha256']}`, exact SHA-256 dup=`{d['exact_duplicate_sha256_groups']}`).",
        f"- Số tiền tố gốc Roboflow (`.rf.` trước augmentation): **`{d['unique_base_prefixes']}`**.",
        f"- Số liên kết near-duplicate khác tiền tố phát hiện qua dHash/flip-dHash (`<=6` bit): **`{d['cross_prefix_perceptual_links']}`** (gộp thành **`{d['cross_prefix_merged_groups']}`** cụm).",
        f"- **Tổng số `source_group` hợp nhất sau gom augmentation + near-duplicate:** **`{d['consolidated_source_groups']}`**.",
        f"- Phát hiện **`{d['cross_label_near_duplicate_count']}`** cặp near-dup khác nhãn nguồn: `Snake/34-0_png` ↔ `object/images--4-_jpg` (`dHash=6`).",
        "- **Xác minh nguồn gốc gốc:** Không xác minh được danh tính người chụp/video gốc từ export Roboflow (`origin_unverified`); chỉ đảm bảo mọi bản augment `.rf.` và near-duplicate dHash không bị tách thành mẫu độc lập.",
        "",
        "## 2. Kết quả kiểm đọc trực quan các nhãn `Baby`, `Snake`, `object` & `Sideplank`/`Superman`",
        "",
        "| Nhãn nguồn COCO | Ảnh | `source_group` | Nhãn chuẩn hóa đề xuất | Phân loại | Ghi chú trực quan |",
        "|---|---:|---:|---|---|---|",
        "| `Plank` | 93 | 31 | `plank` | `KNOWN_IN_CATALOG` | Forearm plank rõ; `plank031_jpg` có chữ hướng dẫn → chờ confirm |",
        "| `Squat` | 124 | 43 | `squat` | `KNOWN_IN_CATALOG` | Squat rõ; `squat44` (2 người), `squat50` (infographic), `squat53` (collage) → chờ confirm |",
        "| `Sideplank` | 150 | 49 | `OUT_OF_CATALOG:side_plank` | `OUT_OF_CATALOG` | Tuyệt đối không gộp thành `plank`; 3 diagram → chờ confirm |",
        "| `Superman` | 143 | 39 | `OUT_OF_CATALOG:superman` | `OUT_OF_CATALOG` | Back extension/superman ngoài danh mục; 8 diagram/overlay → chờ confirm |",
        "| `Baby` | 148 | 48 | `OUT_OF_CATALOG:child_pose` | `OUT_OF_CATALOG` | **Xem ảnh thật:** tư thế Yoga **Child's Pose (Balasana)** (gồm vector/ảnh), không phải em bé; ngoài 22 bài |",
        "| `Snake` | 127 | 34 | `OUT_OF_CATALOG:cobra_pose` | `OUT_OF_CATALOG` | **Xem ảnh thật:** tư thế Yoga **Cobra / Upward-Facing Dog**; ngoài 22 bài |",
        "| `object` | 66 | 21 | Hỗn hợp (`plank` / `cobra_pose`) | `NEEDS_USER_CONFIRMATION` | **16** nhóm (`plank006..048`) thực chất là `plank` bị gán nhầm `object`; **5** nhóm (`10-0`, `4-0`, `82-0`, `images--4-`, `images--7-`) là Cobra Pose |",
        "",
        "## 3. Danh sách `source_group` cần người dùng xác nhận (`NEEDS_USER_CONFIRMATION` = " + str(len(flagged_reps)) + " nhóm)",
        "",
        "| `case_id` | `source_group` | Nhãn nguồn | Đề xuất | Lý do cần xác nhận |",
        "|---|---|---|---|---|",
    ]
    for r in flagged_reps:
        lines.append(
            f"| `{r['case_id']}` | `{r['source_group']}` | `{r['source_label']}` | `{r['normalized_label']}` (`{r['evaluability']}`) | {r['review_note']} |"
        )

    lines.extend([
        "",
        "## 4. Kết quả CPU `IMAGE-001` trên tập con tạm sạch (`PROVISIONAL_SINGLE_REVIEWER`, 1 đại diện/`source_group`)",
        "",
        f"- **Known (`plank` + `squat`):** **`{c['known_plank_correct']}`** Plank + **`{c['known_squat_correct']}`** Squat = **{c['known_count'] - len(c['known_wrong_details'])} / {c['known_count']} (`{c['known_top1_accuracy'] * 100:.2f}%`)**.",
        f"- **Out-of-catalog (`Sideplank`, `Superman`, `Baby/child_pose`, `Snake/cobra_pose`):** `{c['ooc_count']}` nhóm (không có ngưỡng: mọi ảnh đều bị gán nhãn trong 22 lớp → false acceptance `100,0%`).",
        "",
        "### Phân bố `top1_score` và `margin (top1 - top2)`",
        "",
        "| Nhóm | Count | `top1_score` (min / p25 / p50 / p75 / max) | `margin` (min / p25 / p50 / p75 / max) |",
        "|---|---:|---|---|",
    ])
    for name, k_top1, k_mg in (
        ("`known_correct`", "known_correct_top1", "known_correct_margin"),
        ("`known_wrong`", "known_wrong_top1", "known_wrong_margin"),
        ("`unknown (OOC)`", "unknown_ooc_top1", "unknown_ooc_margin"),
    ):
        st1 = dist[k_top1]
        sm = dist[k_mg]
        lines.append(
            f"| {name} | {st1['count']} | {st1['min']} / {st1['p25']} / {st1['p50']} / {st1['p75']} / {st1['max']} | "
            f"{sm['min']} / {sm['p25']} / {sm['p50']} / {sm['p75']} / {sm['max']} |"
        )

    lines.extend(["", "### Khả năng tách từng lớp Out-of-Catalog (không ngưỡng)", ""])
    for ooc_lbl, info in c["ooc_by_class"].items():
        st = info["top1_score"]
        preds_s = ", ".join(f"{lbl} ({cnt})" for lbl, cnt in info["most_predicted_catalog_labels"])
        lines.append(f"- **`{ooc_lbl}`** (`n={info['count']}`): `top1_score` median `{st['p50']}` (max `{st['max']}`); hay bị nhận nhầm thành: {preds_s}.")

    lines.extend([
        "",
        "### Bảng thử nghiệm ngưỡng (`dev` Plank/Squat vs 4 OOC — KHÔNG áp dụng trực tiếp cho 22 lớp)",
        "",
        "| `top1_min` | `margin_min` | Known Coverage | Selective Acc | Known Accept Acc | OOC False Accept (FAR) | OOC Correct Reject | Escalate/Ask (Known / OOC) |",
        "|---:|---:|---:|---:|---:|---:|---:|---|",
    ])
    for row in c["threshold_sweep"]:
        if row["margin_min"] in (0.0, 0.20, 0.40) and row["top1_min"] in (0.0, 0.50, 0.65, 0.75, 0.80, 0.85, 0.90):
            sel = "N/A" if row["known_selective_accuracy"] is None else f"{row['known_selective_accuracy']*100:.1f}%"
            lines.append(
                f"| {row['top1_min']:.2f} | {row['margin_min']:.2f} | {row['known_coverage']*100:.1f}% | {sel} | "
                f"{row['known_accept_accuracy']*100:.1f}% | {row['unknown_false_acceptance_rate']*100:.1f}% | "
                f"{row['unknown_correct_rejection_rate']*100:.1f}% | {row['escalate_or_ask_known']}/{c['known_count']} / {row['escalate_or_ask_ooc']}/{c['ooc_count']} |"
            )

    lines.extend([
        "",
        "## 5. Hạn chế bắt buộc & Dữ liệu cần bổ sung thêm",
        "",
        "- **Chỉ phủ 2 / 22 lớp known (`plank`, `squat`):** 20 lớp còn lại chưa hề có mẫu nào trong tập dev này.",
        "- **Artifact Roboflow `640x640 (Stretch)` + box brightness:** Ảnh bị kéo méo tỷ lệ gốc và có vùng sáng chữ nhật quanh người; không phản ánh ảnh chụp dọc/ngang tự nhiên từ camera điện thoại của học viên.",
        "- **Thiếu review độc lập 2 người:** Mới chỉ có 1 reviewer rà contact sheet; các nhóm `NEEDS_USER_CONFIRMATION` (đặc biệt 21 nhóm `object`) chưa được user xác nhận cuối.",
        "- **Cần bổ sung trước khi chốt ngưỡng sản phẩm:** (1) mẫu đại diện đủ 20 lớp known còn lại (đặc biệt `bench` variants, `deadlift`/`RDL`, curls, shoulder press, rows); (2) ảnh thật chưa stretch từ nhiều góc/ánh sáng khác nhau; (3) nhiều ca out-of-catalog gần hơn với tạ/máy (dumbbell fly, kettlebell swing, lunges, leg press) và ảnh non-exercise/nhiều người.",
    ])

    (out_dir / "dev-evaluation-report.md").write_text("\n".join(lines) + "\n", encoding="utf-8")


def _render_labeled_contact_sheet(
    *,
    items: list[dict[str, Any]],
    images_root: Path,
    title: str,
    out_path: Path,
    line1_fn: Any,
    line2_fn: Any,
) -> None:
    from PIL import Image, ImageDraw

    cols = 6
    cell_w, cell_h, thumb_sz = 205, 224, 175
    rows = max(1, math.ceil(len(items) / cols))
    canvas = Image.new("RGB", (cols * cell_w, rows * cell_h + 36), (247, 247, 247))
    draw = ImageDraw.Draw(canvas)
    draw.text((10, 8), title, fill=(15, 15, 15))
    for idx, item in enumerate(items):
        r_idx, c_idx = idx // cols, idx % cols
        x0, y0 = c_idx * cell_w + 10, 36 + r_idx * cell_h + 6
        with Image.open(images_root / item["rel_path"]) as im:
            thumb = im.convert("RGB").resize((thumb_sz, thumb_sz))
        canvas.paste(thumb, (x0, y0))
        draw.text((x0, y0 + thumb_sz + 3), line1_fn(idx, item)[:30], fill=(20, 30, 140))
        draw.text((x0, y0 + thumb_sz + 18), line2_fn(idx, item)[:30], fill=(40, 40, 40))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path)


def run_squat_root_cause_audit(
    *,
    coco_root: Path,
    bundle_dir: Path,
    dev_out_dir: Path,
    internal_testset_dir: Path,
    internal_replay_dir: Path,
    sheets_dir: Path,
    expected_model_sha256: str = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
) -> dict[str, Any]:
    """Audit 0/40 squat root causes with COCO/SHA/tensor/inference_example.py parity & domain evidence."""
    import importlib.util

    import torch

    repo_root = Path(__file__).resolve().parents[1]
    ai_root = repo_root / "services" / "ai-service"
    if str(ai_root) not in sys.path:
        sys.path.insert(0, str(ai_root))
    from app.services.exercise_image_adapter import ExerciseImageAdapter

    train_dir = coco_root.resolve() / "train"
    coco = json.loads((train_dir / "_annotations.coco.json").read_text(encoding="utf-8"))
    cats = {int(c["id"]): str(c["name"]) for c in coco["categories"]}
    coco_by_fname: dict[str, dict[str, Any]] = {}
    anns_by_img: dict[int, list[dict[str, Any]]] = collections.defaultdict(list)
    for ann in coco["annotations"]:
        anns_by_img[int(ann["image_id"])].append(ann)
    for im in coco["images"]:
        coco_by_fname[str(im["file_name"])] = {
            "image_id": int(im["id"]),
            "cats": [cats[int(a["category_id"])] for a in anns_by_img[int(im["id"])]],
            "cat_ids": [int(a["category_id"]) for a in anns_by_img[int(im["id"])]],
        }

    preds_264 = [
        json.loads(line)
        for line in (dev_out_dir / "provisional-cpu-predictions-264-reps.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    squat_40 = [
        r for r in preds_264
        if r["review_status"] == "PROVISIONAL_SINGLE_REVIEWER" and r["normalized_label"] == "squat"
    ]
    flagged_47 = [r for r in preds_264 if r["review_status"] == "NEEDS_USER_CONFIRMATION"]

    # Load adapter AND original inference_example.py
    adapter = ExerciseImageAdapter(
        bundle_dir=bundle_dir,
        device="cpu",
        expected_model_sha256=expected_model_sha256,
        model_version="IMAGE-001",
    )
    adapter.load()
    labels_list = list(adapter.labels)
    squat_idx = labels_list.index("squat")

    inf_spec = importlib.util.spec_from_file_location("orig_inf_ex", bundle_dir.resolve() / "inference_example.py")
    inf_mod = importlib.util.module_from_spec(inf_spec)
    assert inf_spec and inf_spec.loader
    inf_spec.loader.exec_module(inf_mod)

    pipe_spec = importlib.util.spec_from_file_location("exercise_image_bundle", bundle_dir.resolve() / "image_pipeline.py")
    pipe_mod = importlib.util.module_from_spec(pipe_spec)
    assert pipe_spec and pipe_spec.loader
    sys.modules["exercise_image_bundle"] = pipe_mod
    pipe_spec.loader.exec_module(pipe_mod)

    # 1. Verify all 40 squats: file hash, COCO category, reviewed image hash == inference input hash, exact squat prob rank
    integrity_rows: list[dict[str, Any]] = []
    sha_mismatches = 0
    coco_mismatches = 0
    seen_groups: set[str] = set()
    squat_scores: list[float] = []
    squat_ranks: list[int] = []

    for r in squat_40:
        img_path = (train_dir / r["relative_file"]).resolve()
        raw = img_path.read_bytes()
        disk_sha = sha256_bytes(raw)
        if disk_sha != r["image_sha256"] or disk_sha != r.get("imageSha256", disk_sha):
            sha_mismatches += 1
        cinfo = coco_by_fname.get(r["relative_file"], {})
        if cinfo.get("cats") != ["Squat"] or r["normalized_label"] != "squat":
            coco_mismatches += 1
        seen_groups.add(r["source_group"])

        # Compute full 22-class softmax distribution for exact squat probability & rank
        ten = adapter.preprocess_image_bytes(raw)
        with torch.no_grad():
            probs = adapter._model(ten[None]).softmax(1).cpu()[0]
        sq_prob = float(probs[squat_idx])
        rank = int((probs > probs[squat_idx]).sum().item()) + 1
        squat_scores.append(sq_prob)
        squat_ranks.append(rank)
        integrity_rows.append({
            "case_id": r["case_id"],
            "source_group": r["source_group"],
            "base_prefix": r["base_prefix"],
            "disk_sha_match": disk_sha == r["image_sha256"],
            "coco_cat_ids": cinfo.get("cat_ids"),
            "coco_cats": cinfo.get("cats"),
            "top1_label": r["top1_label"],
            "top1_score": r["top1_score"],
            "squat_prob": round(sq_prob, 8),
            "squat_rank_of_22": rank,
        })

    # Verify adapter.predict_bytes imageSha256 on one fresh read too
    sample_pred = adapter.predict_bytes((train_dir / squat_40[0]["relative_file"]).read_bytes())
    assert sample_pred["imageSha256"] == squat_40[0]["image_sha256"]

    # 2. Pick up to 6 diverse predicted-label examples for exact adapter vs inference_example.py parity
    picked: list[dict[str, Any]] = []
    seen_preds: set[str] = set()
    for r in squat_40:
        if r["top1_label"] not in seen_preds:
            seen_preds.add(r["top1_label"])
            picked.append(r)
        if len(picked) == 6:
            break
    for r in squat_40:
        if len(picked) < 6 and r["case_id"] not in {x["case_id"] for x in picked}:
            picked.append(r)

    parity_results: list[dict[str, Any]] = []
    max_tensor_diff_all = 0.0
    max_score_diff_all = 0.0
    for r in picked:
        img_path = train_dir / r["relative_file"]
        raw = img_path.read_bytes()
        t_adapter = adapter.preprocess_image_bytes(raw)
        t_orig = pipe_mod.image_tensor(img_path)
        t_diff = float((t_adapter - t_orig).abs().max().item())

        out_adapter = adapter.predict_bytes(raw)
        out_orig = inf_mod.predict(img_path, bundle_dir, device="cpu")
        s_diff = max(
            abs(float(a["score"]) - float(b["score"]))
            for a, b in zip(out_adapter["top3"], out_orig["top3"])
        )
        lbl_match = [a["label"] for a in out_adapter["top3"]] == [b["label"] for b in out_orig["top3"]]
        max_tensor_diff_all = max(max_tensor_diff_all, t_diff)
        max_score_diff_all = max(max_score_diff_all, s_diff)
        parity_results.append({
            "case_id": r["case_id"],
            "base_prefix": r["base_prefix"],
            "max_abs_tensor_diff": t_diff,
            "max_abs_top3_score_diff": s_diff,
            "top3_labels_identical": lbl_match,
            "adapter_top3": out_adapter["top3"],
            "orig_top3": out_orig["top3"],
        })

    # 3. Render 40 clear squat contact sheet + IMAGE-001 internal test squat contact sheet outside repo
    squat_sheet_items = [
        {
            "rel_path": r["relative_file"],
            "case_id": r["case_id"],
            "source_group": r["source_group"],
            "base_prefix": r["base_prefix"],
            "top1": f"{r['top1_label']} ({r['top1_score']:.2f})",
        }
        for r in squat_40
    ]
    _render_labeled_contact_sheet(
        items=squat_sheet_items,
        images_root=train_dir,
        title=f"fitness.v1i.coco/train Clear Squat Representatives (n={len(squat_40)}, unique source_groups={len(seen_groups)})",
        out_path=sheets_dir / "contact-sheet-squat-40-clear-review.png",
        line1_fn=lambda i, it: f"[{i+1}] {it['case_id']} {it['source_group'].replace('fitcoco_src_', 'sg')}",
        line2_fn=lambda _i, it: f"p:{it['top1']}",
    )

    # Check internal IMAGE-001_test_set squats (correct vs wrong)
    replay_preds = [
        json.loads(line)
        for line in (internal_replay_dir / "predictions.jsonl").read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    int_squats = [r for r in replay_preds if r["ground_truth"] == "squat"]
    int_wrong = [r for r in int_squats if not r["correct"]]
    int_right = [r for r in int_squats if r["correct"]]
    # 19 wrong + first 23 correct evenly spaced = 42 sample thumbnails of IMAGE-001's squat domain
    step = max(1, len(int_right) // 23)
    int_sample = int_wrong + int_right[::step][:23]
    _render_labeled_contact_sheet(
        items=[{"rel_path": r["case_id"], "ok": r["correct"], "pred": r["predicted_label"], "fname": Path(r["case_id"]).name} for r in int_sample],
        images_root=internal_testset_dir,
        title=f"IMAGE-001_test_set/squat sample (19 wrong + 23/129 correct = {len(int_sample)}/{len(int_squats)})",
        out_path=sheets_dir / "contact-sheet-image001-internal-squat-sample.png",
        line1_fn=lambda i, it: f"[{'OK' if it['ok'] else 'ERR'}] {it['fname'][:22]}",
        line2_fn=lambda _i, it: f"pred:{it['pred']}",
    )

    # 4. Combined 40 clear squat + 47 needs-review CSV table (no host personal paths)
    combined_csv_path = dev_out_dir / "squat-40-and-47-review-table.csv"
    combined_rows = sorted(squat_40 + flagged_47, key=lambda r: (0 if r["normalized_label"] == "squat" and r["review_status"] == "PROVISIONAL_SINGLE_REVIEWER" else 1, r["case_id"]))
    csv_cols = [
        "case_id", "source_group", "base_prefix", "source_label", "normalized_label",
        "evaluability", "review_status", "review_note", "top1_label", "top1_score",
        "image_sha256", "user_confirmed_label", "user_confirmed_evaluability", "user_decision_note",
    ]
    with combined_csv_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=csv_cols, extrasaction="ignore")
        w.writeheader()
        for r in combined_rows:
            w.writerow({**r, "user_confirmed_label": "", "user_confirmed_evaluability": "", "user_decision_note": ""})

    audit_summary = {
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "squatClearCount": len(squat_40),
        "uniqueSourceGroups": len(seen_groups),
        "diskShaMismatches": sha_mismatches,
        "cocoAnnotationMismatches": coco_mismatches,
        "bundleLabelOrderValid": labels_list[squat_idx] == "squat" and squat_idx == 18,
        "bundleModelSha256": adapter.model_sha256,
        "squatSoftmaxProbStats": _summary_stats(squat_scores),
        "squatRankOf22Stats": _summary_stats([float(x) for x in squat_ranks]),
        "paritySubsetSize": len(parity_results),
        "maxAbsTensorDiffAdapterVsOrig": max_tensor_diff_all,
        "maxAbsTop3ScoreDiffAdapterVsOrig": max_score_diff_all,
        "parityCases": parity_results,
        "internalTestSquatStats": {
            "total": len(int_squats),
            "correct": len(int_right),
            "wrong": len(int_wrong),
            "top1_accuracy": round(len(int_right) / len(int_squats), 6),
        },
        "reviewTableRowCount": len(combined_rows),
        "squat40PerCaseAudit": integrity_rows,
    }
    (dev_out_dir / "squat-zero-audit.json").write_text(
        json.dumps(audit_summary, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return audit_summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prepare dev review artifacts from fitness.v1i.coco train/ only")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_inspect = sub.add_parser("inspect-sheets", help="Cluster train/ duplicates and generate contact sheets")
    p_inspect.add_argument("--coco-root", type=Path, required=True)
    p_inspect.add_argument("--sheets-dir", type=Path, required=True)
    p_inspect.add_argument("--summary-out", type=Path, required=True)

    p_eval = sub.add_parser("build-dev-and-eval", help="Build dev manifest/checklist from train/ and run provisional CPU eval")
    p_eval.add_argument("--coco-root", type=Path, required=True)
    p_eval.add_argument("--bundle-dir", type=Path, required=True)
    p_eval.add_argument("--out-dir", type=Path, required=True)
    p_eval.add_argument("--sheets-dir", type=Path, required=True)
    p_eval.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    p_audit = sub.add_parser("audit-squat-zero", help="Audit 0/40 squat root causes with parity and contact sheets")
    p_audit.add_argument("--coco-root", type=Path, required=True)
    p_audit.add_argument("--bundle-dir", type=Path, required=True)
    p_audit.add_argument("--dev-out-dir", type=Path, required=True)
    p_audit.add_argument("--internal-testset-dir", type=Path, required=True)
    p_audit.add_argument("--internal-replay-dir", type=Path, required=True)
    p_audit.add_argument("--sheets-dir", type=Path, required=True)
    p_audit.add_argument(
        "--expected-sha256",
        default="d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507",
    )

    args = parser.parse_args(argv)
    if args.cmd == "inspect-sheets":
        entries = load_train_only_entries(args.coco_root)
        stats = cluster_duplicates_and_augmentations(entries)
        sheets = generate_contact_sheets(args.coco_root, entries, args.sheets_dir)
        by_cat_stats = {}
        for cat in sorted({e.source_label for e in entries}):
            sub_e = [e for e in entries if e.source_label == cat]
            by_cat_stats[cat] = {
                "images": len(sub_e),
                "unique_prefixes": len({e.base_prefix for e in sub_e}),
                "unique_source_groups": len({e.source_group for e in sub_e}),
            }
        out_payload = {
            "generatedAtUtc": datetime.now(UTC).isoformat(),
            "scope": "TRAIN_SPLIT_ONLY (valid and test untouched)",
            "dedupStats": stats,
            "perCategory": by_cat_stats,
            "contactSheets": sheets,
        }
        args.summary_out.parent.mkdir(parents=True, exist_ok=True)
        args.summary_out.write_text(json.dumps(out_payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(json.dumps(out_payload, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "build-dev-and-eval":
        res = run_build_dev_and_eval(
            coco_root=args.coco_root,
            bundle_dir=args.bundle_dir,
            out_dir=args.out_dir,
            sheets_dir=args.sheets_dir,
            expected_model_sha256=args.expected_sha256,
        )
        c = res["provisionalCpuResultsClearSlice"]
        print(json.dumps({
            "outDir": str(args.out_dir),
            "consolidatedGroups": res["dedupStats"]["consolidated_source_groups"],
            "needsConfirmationGroups": res["reviewStatusSummary"]["needsConfirmationGroupReps"],
            "clearKnownCount": c["known_count"],
            "clearKnownTop1Acc": c["known_top1_accuracy"],
            "clearOocCount": c["ooc_count"],
            "distributions": c["distributions"],
        }, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "audit-squat-zero":
        res = run_squat_root_cause_audit(
            coco_root=args.coco_root,
            bundle_dir=args.bundle_dir,
            dev_out_dir=args.dev_out_dir,
            internal_testset_dir=args.internal_testset_dir,
            internal_replay_dir=args.internal_replay_dir,
            sheets_dir=args.sheets_dir,
            expected_model_sha256=args.expected_sha256,
        )
        print(json.dumps({
            "squatClearCount": res["squatClearCount"],
            "uniqueSourceGroups": res["uniqueSourceGroups"],
            "diskShaMismatches": res["diskShaMismatches"],
            "cocoAnnotationMismatches": res["cocoAnnotationMismatches"],
            "bundleLabelOrderValid": res["bundleLabelOrderValid"],
            "maxAbsTensorDiff": res["maxAbsTensorDiffAdapterVsOrig"],
            "maxAbsTop3ScoreDiff": res["maxAbsTop3ScoreDiffAdapterVsOrig"],
            "squatSoftmaxProbStats": res["squatSoftmaxProbStats"],
            "squatRankOf22Stats": res["squatRankOf22Stats"],
            "internalTestSquatStats": res["internalTestSquatStats"],
            "reviewTableRowCount": res["reviewTableRowCount"],
        }, indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
