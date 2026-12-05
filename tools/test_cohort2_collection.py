"""Unit tests for tools/cohort2_collection.py (100% offline, 0 paid API, 0 model calls)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT / "tools"))

import cohort2_collection as c2
import exercise_image_benchmark as bench


def test_init_workspace_creates_22_known_ooc_ambiguous_templates_and_blind_ui(tmp_path: Path) -> None:
    ext_root = tmp_path / "ext-cohort2"
    repo_dir = tmp_path / "repo-cohort2"
    res = c2.init_cohort2_workspace(external_root=ext_root, repo_report_dir=repo_dir)

    assert res["status"]["actualImagesFound"] == 0
    assert res["status"]["reviewedLabelsCount"] == 0
    assert res["status"]["trainProvenanceStatus"] == "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
    assert res["status"]["verificationHoldoutStatus"] == "NOT_COLLECTED_NOT_OPENED"

    # All 22 canonical folders exist
    for lbl in bench.CANONICAL_LABELS_22:
        folder = ext_root / "known" / c2._label_slug(lbl)
        assert folder.is_dir() and (folder / "FOLDER_GUIDE.txt").is_file()

    # OOC & Ambiguous folders exist
    assert (ext_root / "ooc/side-plank/FOLDER_GUIDE.txt").is_file()
    for sub in c2.OOC_SUBFOLDERS:
        assert (ext_root / "ooc" / sub).is_dir()
    for sub in c2.AMBIGUOUS_SUBFOLDERS:
        assert (ext_root / "ambiguous-unreadable" / sub).is_dir()

    # Private metadata stays outside repo_dir
    assert (ext_root / "private-metadata/person-consent-registry.template.csv").is_file()
    assert not (repo_dir / "private-metadata").exists()

    # Template manifest examples pass validate_manifest_cases
    tmpl = json.loads((repo_dir / "cohort2-dev-manifest.template.json").read_text(encoding="utf-8"))
    assert tmpl["templateOnly"] is True and tmpl["actualCollectedImages"] == 0 and tmpl["cases"] == []
    validated_examples = bench.validate_manifest_cases(tmpl["exampleEntries"])
    assert len(validated_examples) == 3

    # Guide marks specialist-unconfirmed boundaries clearly
    guide = (repo_dir / "CAPTURE-AND-LABELING-GUIDE.md").read_text(encoding="utf-8")
    assert "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW" in guide
    assert "CHƯA CHUYÊN GIA XÁC NHẬN" in guide
    assert "USER_CONFIRMED_BOUNDARY_ON_70_PILOT" in guide

    # Wave plan starts with Wave 1 plank/side_plank/squat
    wave_md = (repo_dir / "WAVE-COLLECTION-PLAN.md").read_text(encoding="utf-8")
    assert "WAVE_1" in wave_md and "side_plank" in wave_md and "280" in wave_md

    # UI HTML hides predictions and embeds 22 canonical labels
    ui_html = (ext_root / "review/cohort2-intake-review-ui.html").read_text(encoding="utf-8")
    assert "barbell biceps curl" in ui_html
    assert "b_top1" not in ui_html and "h1_decision" not in ui_html


def test_scan_intake_counts_images_detects_coco_overlap_and_guards_provenance(tmp_path: Path) -> None:
    ext_root = tmp_path / "ext-cohort2"
    repo_dir = tmp_path / "repo-cohort2"
    c2.init_cohort2_workspace(external_root=ext_root, repo_report_dir=repo_dir)

    png_plank = bench._encode_solid_rgb_png(64, 48, (10, 20, 30), (200, 100, 50))
    png_ooc = bench._encode_solid_rgb_png(80, 60, (40, 50, 60), (150, 180, 90))
    png_amb = bench._encode_solid_rgb_png(72, 54, (70, 80, 90), (220, 220, 220))

    (ext_root / "known/plank/p1.png").write_bytes(png_plank)
    (ext_root / "ooc/side-plank/sp1.png").write_bytes(png_ooc)
    (ext_root / "ambiguous-unreadable/heavy-occlusion/occ1.png").write_bytes(png_amb)

    coco_train = tmp_path / "coco-train"
    coco_train.mkdir()
    (coco_train / "dup.png").write_bytes(png_ooc)

    csv_path = ext_root / "review/intake.csv"
    csv_path.write_text(
        "\n".join(
            [
                "case_id,protected_uri,image_sha256,wave_id,source_origin,person_code,source_group,consent_reference,split,camera_angle,occlusion_level,r1_eval,r1_label,r2_eval,r2_label,adj_eval,adj_label,final_evaluability,final_ground_truth,review_status,note",
                f"c1,known/plank/p1.png,{bench.sha256_hex(png_plank)},WAVE_1,SELF_CAPTURED,P001,c2_P001_s01,CONSENT-P001,dev,side_left,partial_far_limb,KNOWN_IN_CATALOG,plank,KNOWN_IN_CATALOG,plank,,,KNOWN_IN_CATALOG,plank,AGREED,",
                f"c2,ooc/side-plank/sp1.png,{bench.sha256_hex(png_ooc)},WAVE_1,SELF_CAPTURED,P002,c2_P002_s01,CONSENT-P002,dev,front,none,OUT_OF_CATALOG,OUT_OF_CATALOG:side_plank,OUT_OF_CATALOG,OUT_OF_CATALOG:side_plank,,,OUT_OF_CATALOG,OUT_OF_CATALOG:side_plank,AGREED,",
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    status = c2.scan_cohort2_workspace(
        external_root=ext_root,
        repo_report_dir=repo_dir,
        fitness_coco_train_dir=coco_train,
        intake_csv_path=csv_path,
    )
    assert status["actualImagesFound"] == 3
    assert status["actualKnownFound"] == 1
    assert status["actualOocFound"] == 1
    assert status["actualAmbiguousUnreadableFound"] == 1
    assert status["reviewedLabelsCount"] == 2
    assert status["fitnessCocoTrainOverlapSha256"] == [bench.sha256_hex(png_ooc)]
    assert status["trainProvenanceStatus"] == "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
    assert status["deduplicationClaim"] == "NOT_EXHAUSTIVELY_VERIFIED_AGAINST_TRAIN"


def test_rejects_prediction_columns_pii_holdout_and_split_group_leakage(tmp_path: Path) -> None:
    ext_root = tmp_path / "ext-cohort2"
    repo_dir = tmp_path / "repo-cohort2"
    c2.init_cohort2_workspace(external_root=ext_root, repo_report_dir=repo_dir)

    bad_pred_csv = ext_root / "review/bad-pred.csv"
    bad_pred_csv.write_text("case_id,predicted_label,split\nc1,plank,dev\n", encoding="utf-8")
    with pytest.raises(ValueError, match="forbidden prediction columns"):
        c2.scan_cohort2_workspace(external_root=ext_root, intake_csv_path=bad_pred_csv)

    bad_pii_csv = ext_root / "review/bad-pii.csv"
    bad_pii_csv.write_text("case_id,person_code,split\nc1,user@example.com,dev\n", encoding="utf-8")
    with pytest.raises(ValueError, match="PII"):
        c2.scan_cohort2_workspace(external_root=ext_root, intake_csv_path=bad_pii_csv)

    bad_split_csv = ext_root / "review/bad-split.csv"
    bad_split_csv.write_text("case_id,person_code,split\nc1,P001,holdout\n", encoding="utf-8")
    with pytest.raises(ValueError, match="holdout locked"):
        c2.scan_cohort2_workspace(external_root=ext_root, intake_csv_path=bad_split_csv)

    with pytest.raises(ValueError, match="Group-coherent split violated"):
        c2.verify_group_coherent_split(
            [
                {"case_id": "a", "person_code": "P001", "source_group": "g1", "image_sha256": "a" * 64, "split": "dev"},
                {"case_id": "b", "person_code": "P001", "source_group": "g2", "image_sha256": "b" * 64, "split": "holdout"},
            ]
        )
