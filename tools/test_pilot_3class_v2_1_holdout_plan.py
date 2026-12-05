#!/usr/bin/env python3
"""Offline tests for tools/pilot_3class_v2_1_holdout_plan.py (zero API calls, zero valid/test access)."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

TOOLS_DIR = Path(__file__).resolve().parent
if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

import exercise_image_benchmark as bench
import pilot_3class_v2_1_holdout_plan as hp

hp._ensure_pil_available()
from PIL import Image, ImageDraw


def _make_distinct_img(path: Path, *, mode: str) -> None:
    im = Image.new("RGB", (64, 64), (240, 240, 240) if mode == "stripes" else (20, 40, 90))
    dr = ImageDraw.Draw(im)
    if mode == "stripes":
        for y in range(0, 64, 8):
            dr.rectangle([0, y, 63, y + 3], fill=(10, 10, 10))
    elif mode == "checker":
        for y in range(0, 64, 16):
            for x in range(0, 64, 16):
                if (x + y) // 16 % 2 == 0:
                    dr.rectangle([x, y, x + 15, y + 15], fill=(220, 180, 30))
    else:
        dr.polygon([(8, 56), (32, 8), (56, 56)], fill=(200, 30, 50))
    im.save(path, format="PNG")


def test_forbids_valid_and_test_paths(tmp_path: Path) -> None:
    for seg in ("valid", "val", "test", "valid_split", "test_split"):
        with pytest.raises(PermissionError):
            hp._assert_no_valid_test_path(tmp_path / seg / "img.jpg")


def test_normalized_cost_report_separates_usage_reserve_and_unknown() -> None:
    v21_live = hp.v21.DEFAULT_V2_1_LIVE_DIR
    if not (v21_live / "summary.json").is_file():
        pytest.skip("v2.1 live summary not present")

    rep = hp.build_normalized_cost_report(write_outputs=False)
    tot = rep["experimentTotals"]
    assert tot["okCallsCount"] == 354
    assert tot["measuredOkUsageUsd"] == 0.358733
    assert tot["unknownCostAttemptsCount"] == 334
    assert tot["conservativeReserveForUnknownUsd"] == 0.530392
    assert tot["totalConservativeLedgerUsd"] == 0.889125
    assert tot["billingReconciledUsd"] == "NOT_RECONCILED_WITH_OPENAI_BILLING"
    assert rep["byArmV2_1"]["A_stage1Shared"]["measuredOkUsageUsd"] == 0.126852
    assert rep["byArmV2_1"]["A2_endToEnd"]["measuredOkUsageUsd"] == 0.238760
    assert rep["byArmV2_1"]["C_endToEnd"]["measuredOkUsageUsd"] == 0.246825
    assert rep["byArmV2_1"]["B_cpuOffline"]["measuredOkUsageUsd"] == 0.0


def test_holdout_audit_rejects_tuning_overlaps_near_dups_and_renders_blind_ui(tmp_path: Path) -> None:
    tune_img = tmp_path / "tune_pool" / "sample_frame.rf.abc123.png"
    tune_img.parent.mkdir(parents=True, exist_ok=True)
    _make_distinct_img(tune_img, mode="stripes")
    tune_sha = bench.sha256_hex(tune_img.read_bytes())
    tune_dhash8, _ = hp.c2c._dihedral_dhash8(tune_img)

    exclusion_index = {
        "sha256s": [tune_sha],
        "sourceGroups": ["used_person_99"],
        "rfBases": ["sample_frame"],
        "videoClusters": ["D2:youtube_rooftop_pushup_video"],
        "dhash8BySha256": {tune_sha: list(tune_dhash8)},
    }

    intake = tmp_path / "fresh_intake"
    intake.mkdir(parents=True, exist_ok=True)
    # 1. Exact duplicate of tuning image
    _make_distinct_img(intake / "exact_dup.png", mode="stripes")
    # 2. Rotated near-duplicate of tuning image
    with Image.open(tune_img) as im:
        im.rotate(90, expand=True).save(intake / "rotated_near_dup.png", format="PNG")
    # 3. Clean novel image + its internal copy
    _make_distinct_img(intake / "fresh_novel_01.png", mode="checker")
    _make_distinct_img(intake / "fresh_novel_01_dup.png", mode="checker")
    # 4. Forbidden source_group folder overlap
    bad_sg_dir = intake / "used_person_99"
    bad_sg_dir.mkdir(parents=True, exist_ok=True)
    _make_distinct_img(bad_sg_dir / "fresh_triangle.png", mode="tri")
    # 5. Corrupted non-image bytes
    (intake / "broken.png").write_bytes(b"not-a-valid-png")

    audit = hp.audit_holdout_intake_directory(intake_dir=intake, exclusion_index=exclusion_index)
    assert audit["validAndTestTouched"] is False
    assert audit["trainProvenanceStatus"] == "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
    assert audit["cleanAcceptedCandidatesCount"] == 1
    assert audit["acceptedCandidates"][0]["protected_uri"] == "fresh_novel_01.png"
    assert audit["rejectedOverlapOrInvalidCount"] == 5

    html = hp.render_blind_holdout_review_html(
        candidates=audit["acceptedCandidates"],
        audit_sha256="deadbeef" * 8,
    )
    for key in hp.FORBIDDEN_BLIND_KEYS:
        assert key not in html
    assert "fresh_novel_01.png" in html


def test_internal_rf_and_near_dup_rejected_and_staged_export(tmp_path: Path) -> None:
    intake = tmp_path / "intake_pool"
    intake.mkdir(parents=True, exist_ok=True)
    _make_distinct_img(intake / "pose_a.rf.111111.png", mode="checker")
    # Same .rf. base should be rejected as internal duplicate
    _make_distinct_img(intake / "pose_a.rf.222222.png", mode="tri")
    # Rotated near-dup of pose_a should also be rejected internally
    with Image.open(intake / "pose_a.rf.111111.png") as im:
        im.rotate(90, expand=True).save(intake / "pose_a_rot90.png", format="PNG")
    # Distinct second image
    _make_distinct_img(intake / "pose_b.png", mode="stripes")

    audit = hp.audit_holdout_intake_directory(
        intake_dir=intake,
        exclusion_index={"sha256s": [], "sourceGroups": [], "rfBases": [], "videoClusters": [], "dhash8BySha256": {}},
    )
    assert audit["cleanAcceptedCandidatesCount"] == 2
    assert audit["rejectedOverlapOrInvalidCount"] == 2
    accepted_uris = {c["protected_uri"] for c in audit["acceptedCandidates"]}
    assert accepted_uris == {"pose_a.rf.111111.png", "pose_b.png"}

    out_dir = tmp_path / "blind_pkg"
    exp = hp.export_blind_holdout_audit_package(intake_dir=intake, audit=audit, out_dir=out_dir)
    assert exp["stagedImagesCount"] == 2
    assert (out_dir / "images" / "pose_a.rf.111111.png").is_file()
    assert (out_dir / "images" / "pose_b.png").is_file()
    assert (out_dir / "holdout-review-template.csv").is_file()
    assert (out_dir / "pages" / "page-01.png").is_file()
    assert (out_dir / "blind-holdout-review-ui.html").is_file()


def test_native_cutout_detector_and_group_manifest_indexing(tmp_path: Path) -> None:
    # Build synthetic image with a 32x32 black cutout block inside central region
    im = Image.new("RGB", (200, 200), (200, 180, 160))
    dr = ImageDraw.Draw(im)
    dr.rectangle([60, 60, 100, 100], fill=(0, 0, 0))
    cut_img = tmp_path / "cutout.jpg"
    im.save(cut_img, format="JPEG")
    assert hp.count_native_black_cutouts(cut_img) >= 1

    # Verify build_tuning_exclusion_index reads "groups" manifests (like excluded-controversial-47)
    prev_root = tmp_path / "prev_ds"
    (prev_root / "train").mkdir(parents=True, exist_ok=True)
    _make_distinct_img(prev_root / "train" / "grp_sample.rf.abc.png", mode="tri")
    sha = bench.sha256_hex((prev_root / "train" / "grp_sample.rf.abc.png").read_bytes())

    m_path = tmp_path / "excluded-groups.json"
    m_path.write_text(
        '{"groups": [{"source_group": "sg_excl_1", "representative_sha256": "'
        + sha
        + '", "protected_uri": "grp_sample.rf.abc.png", "member_files": ["grp_sample.rf.abc.png"]}]}',
        encoding="utf-8",
    )
    excl = hp.build_tuning_exclusion_index(manifest_paths=(m_path,), prev_coco_root=prev_root)
    assert sha in excl["sha256s"]
    assert "sg_excl_1" in excl["sourceGroups"]
    assert "grp_sample" in excl["rfBases"]
    assert sha in excl["dhash8BySha256"]
