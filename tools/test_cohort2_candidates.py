"""Unit tests for tools/cohort2_candidates.py (synthetic train/ fixtures only, 0 paid APIs)."""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import pytest

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT / "tools"))

import cohort2_candidates as c2c
import exercise_image_benchmark as bench


def _has_pil() -> bool:
    try:
        import PIL  # noqa: F401
    except ImportError:
        return False
    return True


def _write_pattern_png(path: Path, *, seed: int, rotate_90: bool = False) -> None:
    from PIL import Image, ImageDraw

    im = Image.new("RGB", (64, 64), (240, 240, 240))
    dr = ImageDraw.Draw(im)
    dr.rectangle([4 + (seed % 15), 8, 28 + (seed % 20), 50], fill=((seed * 37) % 250, (seed * 73) % 250, (seed * 19) % 250))
    dr.line([0, (seed * 11) % 64, 63, (seed * 29) % 64], fill=(20, 20, 20), width=3)
    if rotate_90:
        im = im.rotate(90, expand=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="PNG")


@pytest.mark.skipif(not _has_pil(), reason="Requires Pillow in vision env")
def test_cohort2_candidates_train_only_grouping_multi_bbox_and_blind_ui(tmp_path: Path) -> None:
    d1_root = tmp_path / "d1"
    d2_root = tmp_path / "d2"
    prev_root = tmp_path / "prev"

    # Put invalid traps in valid/test to prove they are NEVER touched
    for rt in (d1_root, d2_root, prev_root):
        (rt / "valid").mkdir(parents=True, exist_ok=True)
        (rt / "test").mkdir(parents=True, exist_ok=True)
        (rt / "valid/trap.png").write_bytes(b"NOT_A_PNG")
        (rt / "test/trap.png").write_bytes(b"NOT_A_PNG")

    # PREV COCO train (1 plank that overlaps D2 plank)
    (prev_root / "train").mkdir(parents=True)
    _write_pattern_png(prev_root / "train/prev_plank.png", seed=99)
    (prev_root / "train/_annotations.coco.json").write_text(
        json.dumps(
            {
                "categories": [{"id": 1, "name": "Plank"}],
                "images": [{"id": 1, "file_name": "prev_plank.png"}],
                "annotations": [{"id": 1, "image_id": 1, "category_id": 1}],
            }
        ),
        encoding="utf-8",
    )

    # D1 train: push up (2 distinct), squat (2 distinct), lunge (2 distinct)
    _write_pattern_png(d1_root / "train/push up/a_jpg.rf.111.png", seed=1)
    _write_pattern_png(d1_root / "train/push up/a_jpg.rf.222.png", seed=1)  # same base
    _write_pattern_png(d1_root / "train/push up/b_jpg.rf.333.png", seed=2)
    _write_pattern_png(d1_root / "train/squat/sq1_jpg.rf.111.png", seed=3)
    _write_pattern_png(d1_root / "train/squat/sq2_jpg.rf.222.png", seed=4)
    _write_pattern_png(d1_root / "train/lunge/lg1_jpg.rf.111.png", seed=5)

    # D2 train: plank (1 rotated copy of same image, 1 multi-bbox plank, 1 overlapping PREV), pushdown (2 youtube frames -> 1 group), crunches (1)
    (d2_root / "train").mkdir(parents=True)
    _write_pattern_png(d2_root / "train/0001.rf.aaa.png", seed=10, rotate_90=False)
    _write_pattern_png(d2_root / "train/0002_rot.rf.bbb.png", seed=10, rotate_90=True)  # rotated copy -> must merge!
    _write_pattern_png(d2_root / "train/0003_multi.rf.ccc.png", seed=11)
    _write_pattern_png(d2_root / "train/0004_dup_prev.rf.ddd.png", seed=99)  # exact/near dup of prev -> must exclude!
    _write_pattern_png(d2_root / "train/youtube-10_jpg.rf.eee.png", seed=12)
    _write_pattern_png(d2_root / "train/youtube-20_jpg.rf.fff.png", seed=13)  # same youtube video prefix -> must merge!
    _write_pattern_png(d2_root / "train/crunch_01.rf.ggg.png", seed=14)
    (d2_root / "train/_annotations.coco.json").write_text(
        json.dumps(
            {
                "categories": [
                    {"id": 1, "name": "plank"},
                    {"id": 2, "name": "pushdown"},
                    {"id": 3, "name": "crunches"},
                ],
                "images": [
                    {"id": 1, "file_name": "0001.rf.aaa.png"},
                    {"id": 2, "file_name": "0002_rot.rf.bbb.png"},
                    {"id": 3, "file_name": "0003_multi.rf.ccc.png"},
                    {"id": 4, "file_name": "0004_dup_prev.rf.ddd.png"},
                    {"id": 5, "file_name": "youtube-10_jpg.rf.eee.png"},
                    {"id": 6, "file_name": "youtube-20_jpg.rf.fff.png"},
                    {"id": 7, "file_name": "crunch_01.rf.ggg.png"},
                ],
                "annotations": [
                    {"id": 1, "image_id": 1, "category_id": 1},
                    {"id": 2, "image_id": 2, "category_id": 1},
                    {"id": 3, "image_id": 3, "category_id": 1},
                    {"id": 4, "image_id": 3, "category_id": 1},  # multi-bbox plank
                    {"id": 5, "image_id": 4, "category_id": 1},
                    {"id": 6, "image_id": 5, "category_id": 2},
                    {"id": 7, "image_id": 6, "category_id": 2},
                    {"id": 8, "image_id": 7, "category_id": 3},
                ],
            }
        ),
        encoding="utf-8",
    )

    ext_dir = tmp_path / "ext-review"
    repo_dir = tmp_path / "repo-out"
    summary = c2c.build_cohort2_candidate_package(
        d1_root=d1_root,
        d2_root=d2_root,
        prev_coco_root=prev_root,
        analyzed_manifests=(),
        external_review_dir=ext_dir,
        repo_out_dir=repo_dir,
        known_candidates_per_class=15,
    )

    # Rotated copy merged -> 2 clean plank groups (not 3, and 0004 excluded due to PREV overlap)
    assert summary["cleanSourceGroupsByProposedLabel"]["plank"] == 2
    # D2 pushdown -> mapped to push-up (merged youtube-10 & youtube-20 into 1), plus 2 from D1 = 3 push-up groups
    assert summary["cleanSourceGroupsByProposedLabel"]["push-up"] == 3
    assert "tricep pushdown" not in summary["cleanSourceGroupsByProposedLabel"]
    assert summary["reviewedLabelsCount"] == 0 and summary["confirmedLabelsCount"] == 0

    # Multi-bbox plank stays KNOWN_IN_CATALOG plank with review flag (NOT auto-converted to ASK)
    manifest = json.loads((repo_dir / "candidate-manifest-67-provisional.json").read_text(encoding="utf-8"))
    assert manifest["userConfirmed"] is False
    multi_cases = [c for c in manifest["cases"] if "MULTI_BBOX_IDENTIFY_PRIMARY_SUBJECT" in c.get("review_flag", "")]
    assert len(multi_cases) == 1 and multi_cases[0]["ground_truth"] == "plank" and multi_cases[0]["evaluability"] == "KNOWN_IN_CATALOG"
    bench.validate_manifest_cases(manifest["cases"])

    # Checklist CSV leaves user decision columns empty
    with (repo_dir / "candidate-review-checklist-67.csv").open("r", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    assert all(r["user_decision"] == "" and r["user_confirmed_label"] == "" for r in rows)

    # Blind UI hides predictions and contains no pre-confirmed user labels
    ui_html = (ext_dir / "review-ui.html").read_text(encoding="utf-8")
    assert "b_top1" not in ui_html and "predicted_label" not in ui_html
    assert (ext_dir / "pages").is_dir() and any((ext_dir / "pages").glob("page-*.png"))
    assert len(summary["progressTable22Classes"]) == 22

    # Apply review into a new v2-reviewed directory (with 1 real change + 1 noop EDIT_LABEL)
    prov_manifest_path = repo_dir / "candidate-manifest-67-provisional.json"
    with (repo_dir / "candidate-review-checklist-67.csv").open("r", encoding="utf-8") as fh:
        orig_rows = list(csv.DictReader(fh))
    reviewed_csv_path = tmp_path / "reviewed.csv"
    with reviewed_csv_path.open("w", encoding="utf-8", newline="") as fh:
        fields = [
            "sheet_index",
            "case_id",
            "source_group",
            "source_label",
            "provisional_label",
            "evaluability",
            "user_decision",
            "user_confirmed_label",
            "user_confirmed_evaluability",
            "include_in_pilot",
            "reviewer2_note",
        ]
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        for idx, r in enumerate(orig_rows):
            row_out = {
                "sheet_index": r["sheet_index"],
                "case_id": r["case_id"],
                "source_group": r["source_group"],
                "source_label": r["source_label"],
                "provisional_label": r["provisional_label"],
                "evaluability": r["evaluability"],
                "user_decision": "AGREE",
                "user_confirmed_label": r["provisional_label"],
                "user_confirmed_evaluability": r["evaluability"],
                "include_in_pilot": "YES",
                "reviewer2_note": "",
            }
            if idx == 0:
                row_out["user_decision"] = "EDIT_LABEL"
                row_out["user_confirmed_label"] = "OUT_OF_CATALOG:superman"
                row_out["user_confirmed_evaluability"] = "OUT_OF_CATALOG"
            elif idx == 1:
                row_out["user_decision"] = "EDIT_LABEL"  # noop edit (same label/evaluability)
            w.writerow(row_out)

    with pytest.raises(ValueError, match="Refusing to overwrite provisional directory"):
        c2c.apply_cohort2_wave_a_review(
            provisional_manifest_path=prov_manifest_path,
            reviewed_csv_path=reviewed_csv_path,
            out_dir=repo_dir,
            external_review_dir=ext_dir,
            d1_root=d1_root,
            d2_root=d2_root,
        )

    v2_dir = tmp_path / "repo-v2-reviewed"
    receipt = c2c.apply_cohort2_wave_a_review(
        provisional_manifest_path=prov_manifest_path,
        reviewed_csv_path=reviewed_csv_path,
        out_dir=v2_dir,
        external_review_dir=ext_dir,
        d1_root=d1_root,
        d2_root=d2_root,
    )
    assert receipt["provisionalLabelStatus"] == "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER"
    assert receipt["independentDualSpecialistReviewCompleted"] is False
    assert receipt["sourceAndPersonIndependenceVerified"] is False
    assert receipt["changeHistory"]["actualChangedCount"] == 1
    assert receipt["changeHistory"]["noopEditDecisionCount"] == 1
    assert receipt["reviewedCounts"]["total"] == len(orig_rows)
    assert receipt["deficits"]["missingKnownClassesCount"] == 19
    assert receipt["deficits"]["sidePlank"]["missing"] == 15
    assert receipt["deficits"]["ambiguousAsk"]["missing"] == 20


def test_prepare_wave_b_checklist_and_scan_wave_a_overlap(tmp_path: Path) -> None:
    import cohort2_collection as c2

    # Build a synthetic 67-case v2-reviewed manifest matching Wave A counts (13, 16, 16, 22 OOC)
    cases: list[dict[str, object]] = []
    idx = 1
    for label, cnt in (("plank", 13), ("push-up", 16), ("squat", 16)):
        for j in range(cnt):
            cases.append(
                {
                    "case_id": f"c2cand-{idx:03d}",
                    "image_sha256": f"{idx:064x}",
                    "protected_uri": f"D1/train/{label}/{j}.jpg",
                    "source_group": f"sg_{idx:03d}",
                    "split": "dev",
                    "ground_truth": label,
                    "evaluability": "KNOWN_IN_CATALOG",
                }
            )
            idx += 1
    for ooc_lbl, cnt in (
        ("OUT_OF_CATALOG:lunge", 8),
        ("OUT_OF_CATALOG:jumping_jacks", 6),
        ("OUT_OF_CATALOG:crunches", 6),
        ("OUT_OF_CATALOG:standing", 1),
        ("OUT_OF_CATALOG:superman", 1),
    ):
        for j in range(cnt):
            cases.append(
                {
                    "case_id": f"c2cand-{idx:03d}",
                    "image_sha256": f"{idx:064x}",
                    "protected_uri": f"D2/train/{ooc_lbl}/{j}.jpg",
                    "source_group": f"sg_{idx:03d}",
                    "split": "dev",
                    "ground_truth": ooc_lbl,
                    "evaluability": "OUT_OF_CATALOG",
                }
            )
            idx += 1

    assert len(cases) == 67
    rev_manifest_path = tmp_path / "cohort2-wave-a-manifest-v2-reviewed.json"
    rev_manifest_path.write_text(json.dumps({"cases": cases}), encoding="utf-8")

    ext_root = tmp_path / "ext_c2"
    repo_rep = tmp_path / "repo_rep"
    c2.init_cohort2_workspace(external_root=ext_root, repo_report_dir=repo_rep)

    wave_b_dir = repo_rep / "wave-b"
    summary = c2c.prepare_cohort2_wave_b_checklist(
        reviewed_manifest_path=rev_manifest_path,
        out_dir=wave_b_dir,
        external_cohort2_root=ext_root,
        repo_report_dir=repo_rep,
    )

    assert summary["waveARetained"]["totalCasesRetainedIntact"] == 67
    assert summary["waveARetained"]["droppedFromWaveA"] == 0
    assert summary["waveBChecklistTargets"]["missingKnownClassesCount"] == 19
    assert summary["waveBChecklistTargets"]["missingKnownImagesNeeded"] == 190
    assert summary["waveBChecklistTargets"]["sidePlankNeeded"] == 15
    assert summary["waveBChecklistTargets"]["otherOocNeeded"] == 3
    assert summary["waveBChecklistTargets"]["ambiguousAskNeeded"] == 20
    assert summary["waveBChecklistTargets"]["totalSlots"] == 228

    rec = summary["poolVsTargetReconciliation"]
    assert rec["combinedCandidatePoolIfWaveBComplete"] == 295
    assert rec["cohort2DevTargetTotal"] == 280
    assert rec["retainedKnownSurplusOverTarget"] == 15
    assert rec["retainedKnownSurplusByClass"]["plank"]["retainedSurplus"] == 3
    assert rec["retainedKnownSurplusByClass"]["push-up"]["retainedSurplus"] == 6
    assert rec["retainedKnownSurplusByClass"]["squat"]["retainedSurplus"] == 6

    with (wave_b_dir / "wave-b-intake-slots-228.csv").open("r", encoding="utf-8") as fh:
        slots = list(csv.DictReader(fh))
    assert len(slots) == 228
    assert (ext_root / "review/wave-b-intake-slots-228.csv").is_file()
    assert summary["externalWorkspaceStatus"]["actualNewImagesInFoldersFound"] == 0

    if _has_pil():
        import hashlib

        dup_path = ext_root / "known/plank/dup_from_wave_a.png"
        _write_pattern_png(dup_path, seed=7)
        dup_sha = hashlib.sha256(dup_path.read_bytes()).hexdigest()
        cases[0]["image_sha256"] = dup_sha
        rev_manifest_path.write_text(json.dumps({"cases": cases}), encoding="utf-8")

        scan_res = c2.scan_cohort2_workspace(
            external_root=ext_root,
            repo_report_dir=repo_rep,
            existing_cohort_manifest_path=rev_manifest_path,
        )
        assert scan_res["actualImagesFound"] == 1
        assert scan_res["waveAOverlapSha256"] == [dup_sha]
        assert scan_res["existingCohortManifestCasesCount"] == 67
