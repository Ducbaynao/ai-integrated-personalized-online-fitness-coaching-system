"""Unit and offline integration tests for tools/exercise_image_benchmark.py."""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path

import pytest

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT / "tools"))

import exercise_image_benchmark as bench

LOCAL_BUNDLE_DIR = Path(r"C:\Users\Admin\Downloads\IMAGE-001_model_bundle")
EXPECTED_MODEL_SHA256 = "d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507"


def _has_vision_runtime() -> bool:
    try:
        import PIL  # noqa: F401
        import torch  # noqa: F401
        import torchvision  # noqa: F401
    except ImportError:
        return False
    return True


def _make_record(
    *,
    case_id: str,
    arm: bench.ArmName = "B",
    source_group: str = "grp-1",
    evaluability: bench.Evaluability = "KNOWN_IN_CATALOG",
    ground_truth: str | None = "bench press",
    status: bench.AttemptStatus = "OK",
    abstained: bool = False,
    predicted_label: str | None = None,
    top3: list[dict[str, object]] | None = None,
    latency_ms: float = 12.0,
    estimated_cost_usd: float | str = 0.0,
) -> bench.PredictionRecord:
    return bench.PredictionRecord(
        case_id=case_id,
        arm=arm,
        split="dev",
        source_group=source_group,
        evaluability=evaluability,
        ground_truth=ground_truth,
        slice_tags=["test_slice"],
        status=status,
        abstained=abstained,
        predicted_label=predicted_label,
        top3=list(top3 or []),
        decision_kind="PREDICT" if status == "OK" and not abstained else "ABSTAIN_UNKNOWN",
        reason_code="NONE" if status == "OK" else status,
        latency_ms=latency_ms,
        input_tokens=0,
        output_tokens=0,
        estimated_cost_usd=estimated_cost_usd,
        model_id="test-model",
        prompt_version="v1",
    )


def test_hand_calculated_metrics_macro_f1_top3_dedup_and_failures_in_denominator() -> None:
    # 4 known cases + 2 OOC + 3 ambiguous/unreadable
    records = [
        # Known 1: exact bench press hit
        _make_record(
            case_id="k1",
            ground_truth="bench press",
            predicted_label="bench press",
            top3=[{"label": "bench press", "score": 0.9}],
            latency_ms=10.0,
        ),
        # Known 2: wrongly predicted bench press when GT is deadlift; top3 has duplicate bench press then deadlift
        _make_record(
            case_id="k2",
            ground_truth="deadlift",
            predicted_label="bench press",
            top3=[
                {"label": "bench press", "score": 0.5},
                {"label": "bench press", "score": 0.3},
                {"label": "deadlift", "score": 0.2},
            ],
            latency_ms=20.0,
        ),
        # Known 3: abstention (remains in denominator as FN for squat)
        _make_record(
            case_id="k3",
            ground_truth="squat",
            status="ABSTAIN",
            abstained=True,
            predicted_label=None,
            top3=[],
            latency_ms=30.0,
        ),
        # Known 4: TIMEOUT (remains in denominator; even non-empty top3 MUST be ignored for top3 hit rate)
        _make_record(
            case_id="k4",
            ground_truth="squat",
            status="TIMEOUT",
            abstained=True,
            predicted_label=None,
            top3=[{"label": "squat", "score": 0.99}],
            latency_ms=40.0,
        ),
        # OOC 1: falsely accepted into catalog
        _make_record(
            case_id="ooc1",
            evaluability="OUT_OF_CATALOG",
            ground_truth="OUT_OF_CATALOG",
            predicted_label="plank",
            top3=[{"label": "plank", "score": 0.7}],
        ),
        # OOC 2: properly abstained
        _make_record(
            case_id="ooc2",
            evaluability="OUT_OF_CATALOG",
            ground_truth="OUT_OF_CATALOG",
            status="ABSTAIN",
            abstained=True,
        ),
        # Ambig 1: properly deferred
        _make_record(
            case_id="a1",
            evaluability="AMBIGUOUS",
            ground_truth="AMBIGUOUS",
            status="ABSTAIN",
            abstained=True,
        ),
        # Ambig 2: wrongly answered
        _make_record(
            case_id="a2",
            evaluability="AMBIGUOUS",
            ground_truth="AMBIGUOUS",
            predicted_label="plank",
        ),
        # Unreadable 3: TIMEOUT must NOT count as safe defer
        _make_record(
            case_id="u3",
            evaluability="UNREADABLE",
            ground_truth="UNREADABLE",
            status="TIMEOUT",
            abstained=True,
            estimated_cost_usd="UNKNOWN",
        ),
    ]

    m = bench.compute_arm_metrics(records)
    assert m["known_cases"] == 4
    assert m["known_top1_accuracy"] == pytest.approx(1 / 4)
    assert m["known_top3_hit_rate"] == pytest.approx(2 / 4)
    assert m["known_coverage"] == pytest.approx(2 / 4)
    assert m["known_selective_accuracy"] == pytest.approx(1 / 2)

    # Macro-F1 across all 22 classes: bench press F1 = 2/(2+1+0) = 2/3; deadlift = 0; squat = 0; others = 0
    assert m["per_class_f1"]["bench press"] == pytest.approx(2 / 3)
    assert m["per_class_f1"]["deadlift"] == 0.0
    assert m["per_class_f1"]["squat"] == 0.0
    assert m["known_macro_f1_22"] == pytest.approx((2 / 3) / 22.0)

    assert m["out_of_catalog_false_acceptance_rate"] == pytest.approx(0.5)
    assert m["ambiguous_correct_defer_rate"] == pytest.approx(1 / 3)
    assert m["operational"]["timeout_count"] == 2
    assert m["operational"]["total_estimated_cost_usd"] == "UNKNOWN"


def test_paired_comparison_delta_rer_na_and_cluster_bootstrap_ci() -> None:
    a_recs = [
        _make_record(case_id="c1", arm="A", source_group="g1", ground_truth="bench press", predicted_label="bench press"),
        _make_record(case_id="c2", arm="A", source_group="g1", ground_truth="squat", predicted_label="plank"),
        _make_record(case_id="c3", arm="A", source_group="g2", ground_truth="plank", predicted_label="bench press"),
        _make_record(case_id="c4", arm="A", source_group="g2", ground_truth="deadlift", predicted_label="deadlift"),
    ]
    x_recs = [
        _make_record(case_id="c1", arm="C-text", source_group="g1", ground_truth="bench press", predicted_label="bench press"),
        _make_record(case_id="c2", arm="C-text", source_group="g1", ground_truth="squat", predicted_label="squat"),
        _make_record(case_id="c3", arm="C-text", source_group="g2", ground_truth="plank", predicted_label="plank"),
        _make_record(case_id="c4", arm="C-text", source_group="g2", ground_truth="deadlift", predicted_label="squat"),
    ]
    comp = bench.compute_paired_comparison(a_recs, x_recs, bootstrap_seed=42, bootstrap_iterations=500)
    assert comp["acc_a"] == pytest.approx(0.5)
    assert comp["acc_x"] == pytest.approx(0.75)
    assert comp["delta_percentage_points"] == pytest.approx(25.0)
    assert comp["relative_error_reduction_pct"] == pytest.approx(50.0)
    assert comp["paired_counts"] == {"both_right": 1, "only_a": 1, "only_x": 2, "both_wrong": 0}
    assert comp["cluster_bootstrap"] == {
        "seed": 42,
        "bootstrap_iterations": 500,
        "group_count": 2,
        "delta_pp_ci95_low": pytest.approx(comp["cluster_bootstrap"]["delta_pp_ci95_low"]),
        "delta_pp_ci95_high": pytest.approx(comp["cluster_bootstrap"]["delta_pp_ci95_high"]),
    }

    # Identical deterministic seed yields identical CI
    comp2 = bench.compute_paired_comparison(a_recs, x_recs, bootstrap_seed=42, bootstrap_iterations=500)
    assert comp["cluster_bootstrap"] == comp2["cluster_bootstrap"]

    # Acc_A == 1.0 -> relative_error_reduction_pct MUST be "N/A"
    perfect_a = [
        _make_record(case_id="c1", arm="A", source_group="g1", ground_truth="bench press", predicted_label="bench press"),
        _make_record(case_id="c2", arm="A", source_group="g2", ground_truth="squat", predicted_label="squat"),
    ]
    other_x = [
        _make_record(case_id="c1", arm="B", source_group="g1", ground_truth="bench press", predicted_label="bench press"),
        _make_record(case_id="c2", arm="B", source_group="g2", ground_truth="squat", predicted_label="plank"),
    ]
    comp_perf = bench.compute_paired_comparison(perfect_a, other_x, bootstrap_seed=7, bootstrap_iterations=100)
    assert comp_perf["relative_error_reduction_pct"] == "N/A"
    assert comp_perf["delta_percentage_points"] == pytest.approx(-50.0)


def test_manifest_validation_split_disjointness_holdout_lock_and_leakage_guards(tmp_path: Path) -> None:
    valid_sha_1 = "a" * 64
    valid_sha_2 = "b" * 64

    # 1. Source/person group overlap between dev and holdout must fail closed
    overlap_cases = [
        {
            "case_id": "d1",
            "image_sha256": valid_sha_1,
            "protected_uri": "images/d1.png",
            "source_group": "person-99",
            "split": "dev",
            "ground_truth": "squat",
            "evaluability": "KNOWN_IN_CATALOG",
            "slice_tags": ["front"],
            "consent_reference": "CONSENT-1",
            "label_version": bench.DEFAULT_LABEL_VERSION,
        },
        {
            "case_id": "h1",
            "image_sha256": valid_sha_2,
            "protected_uri": "images/h1.png",
            "source_group": "person-99",
            "split": "holdout",
            "ground_truth": "plank",
            "evaluability": "KNOWN_IN_CATALOG",
            "slice_tags": ["front"],
            "consent_reference": "CONSENT-1",
            "label_version": bench.DEFAULT_LABEL_VERSION,
        },
    ]
    with pytest.raises(bench.ManifestValidationError, match="overlap"):
        bench.validate_manifest_cases(overlap_cases)

    # 2. Sensitive host user path rejected by default
    host_path_case = [dict(overlap_cases[0], protected_uri=r"C:\Users\Admin\secret\bench_press.jpg")]
    with pytest.raises(bench.ManifestValidationError, match="sensitive host user path"):
        bench.validate_manifest_cases(host_path_case)

    # 3. Holdout locked unless allow_holdout=True
    clean_holdout = [dict(overlap_cases[1], source_group="person-holdout-only")]
    manifest_file = tmp_path / "holdout-manifest.json"
    manifest_file.write_text(json.dumps({"cases": clean_holdout}), encoding="utf-8")
    with pytest.raises(bench.HoldoutLockedError):
        bench.load_manifest(manifest_file, split_filter="holdout", allow_holdout=False)
    _, loaded_holdout = bench.load_manifest(manifest_file, split_filter="holdout", allow_holdout=True)
    assert len(loaded_holdout) == 1

    # 4. Live paid LLM vision arm refuses by default
    live_arm = bench.GuardedLiveVisionArm(model_id="gpt-vision-tbd", live_enabled=False)
    with pytest.raises(bench.LiveApiDisabledError):
        live_arm.evaluate_case(loaded_holdout[0], b"fake")

    # 5. Leakage guard catches forbidden metadata or Arm B leakage
    b_rec = _make_record(case_id="h1", arm="B", ground_truth="plank", predicted_label="plank")
    b_rec = bench.PredictionRecord(**{**b_rec.to_json_dict(), "raw_metadata": {"modelSha256": "deadbeef" * 8}})
    with pytest.raises(bench.LeakageViolationError):
        bench.assert_no_arm_a_leakage(
            {"case_id": "h1", "note": "images/h1.png", "prompt": "hi", "image_base64": "xx"},
            loaded_holdout[0],
            b_record=b_rec,
        )
    with pytest.raises(bench.LeakageViolationError):
        bench.assert_no_arm_a_leakage(
            {"case_id": "h1", "ground_truth": "plank", "prompt": "hi", "image_base64": "xx"},
            loaded_holdout[0],
            b_record=b_rec,
        )


def test_offline_dry_run_end_to_end_and_threshold_abstention(tmp_path: Path) -> None:
    dataset_dir = tmp_path / "synthetic-ds"
    manifest_path = bench.create_synthetic_fixture_dataset(dataset_dir)

    class _FakePredictor:
        def predict_bytes(self, image_bytes: bytes) -> dict[str, object]:
            # Return low confidence so top1_min=0.70 triggers ABSTAIN on syn-007/syn-008
            digest = bench.sha256_hex(image_bytes)
            idx = int(digest[:4], 16) % len(bench.CANONICAL_LABELS_22)
            lbl1 = bench.CANONICAL_LABELS_22[idx]
            lbl2 = bench.CANONICAL_LABELS_22[(idx + 1) % len(bench.CANONICAL_LABELS_22)]
            return {
                "modelVersion": "IMAGE-001",
                "modelSha256": EXPECTED_MODEL_SHA256,
                "scoreType": "uncalibrated_softmax",
                "unknownDetectionEvaluated": False,
                "top3": [
                    {"label": lbl1, "score": 0.55},
                    {"label": lbl2, "score": 0.30},
                    {"label": "squat", "score": 0.15},
                ],
            }

    arms: dict[bench.ArmName, bench.BenchmarkArm] = {
        "A": bench.MockOfflineArm(
            "A",
            model_id="mock-arm-a",
            overrides={"syn-002": {"status": "TIMEOUT", "abstained": True, "error": "simulated_timeout"}},
        ),
        "B": bench.StandaloneImage001Arm(predictor=_FakePredictor(), top1_min=0.70),
        "C-text": bench.MockOfflineArm("C-text", model_id="mock-arm-c-text"),
        "C-vision": bench.UnimplementedCVisionArm(),
    }

    out_root = tmp_path / "runs"
    res = bench.run_benchmark(
        manifest_path=manifest_path,
        output_dir=out_root,
        run_id="smoke-01",
        arms=arms,
        bootstrap_seed=123,
        bootstrap_iterations=200,
    )
    run_dir = Path(res["run_dir"])
    assert (run_dir / "run-manifest.json").is_file()
    assert (run_dir / "predictions.jsonl").is_file()
    assert (run_dir / "summary.json").is_file()
    report_text = (run_dir / "report.md").read_text(encoding="utf-8")
    assert "SYNTHETIC_FIXTURE_ONLY" in report_text
    assert "`C-text`" in report_text
    assert "`C-vision`" in report_text

    pred_rows = [json.loads(line) for line in (run_dir / "predictions.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    # 8 cases * 4 arms = 32 records
    assert len(pred_rows) == 32
    assert any(r["arm"] == "A" and r["case_id"] == "syn-002" and r["status"] == "TIMEOUT" for r in pred_rows)
    assert all(r["status"] == "ABSTAIN" for r in pred_rows if r["arm"] == "B")
    assert all(r["status"] == "NOT_IMPLEMENTED" for r in pred_rows if r["arm"] == "C-vision")


@pytest.mark.skipif(
    not (_has_vision_runtime() and LOCAL_BUNDLE_DIR.exists()),
    reason="Requires local vision runtime (torch/torchvision/pillow) and IMAGE-001 bundle",
)
def test_real_image001_arm_b_dry_run_on_synthetic_fixture(tmp_path: Path) -> None:
    manifest_path = bench.create_synthetic_fixture_dataset(tmp_path / "syn-real-b")
    arm_b = bench.StandaloneImage001Arm(
        bundle_dir=LOCAL_BUNDLE_DIR,
        expected_model_sha256=EXPECTED_MODEL_SHA256,
    )
    res = bench.run_benchmark(
        manifest_path=manifest_path,
        output_dir=tmp_path / "runs",
        run_id="real-b-synthetic-smoke",
        arms={
            "A": bench.MockOfflineArm("A", model_id="mock-arm-a"),
            "B": arm_b,
            "C-text": bench.MockOfflineArm("C-text", model_id="mock-arm-c-text"),
            "C-vision": bench.UnimplementedCVisionArm(),
        },
        bootstrap_iterations=100,
    )
    summary = res["summary"]
    assert summary["arms"]["B"]["operational"]["ok_count"] == 8
    assert summary["arms"]["B"]["operational"]["error_count"] == 0
    assert arm_b.load_ms > 0.0


def test_internal_test_replay_validates_hashes_and_keeps_missing_in_denominator(tmp_path: Path) -> None:
    ds_dir = tmp_path / "internal-ds"
    img_dir = ds_dir / "images" / "bench press"
    img_dir.mkdir(parents=True, exist_ok=True)
    bundle_dir = tmp_path / "bundle"
    bundle_dir.mkdir(parents=True, exist_ok=True)

    (ds_dir / "labels.json").write_text(json.dumps(list(bench.CANONICAL_LABELS_22)), encoding="utf-8")
    (bundle_dir / "labels.json").write_text(json.dumps(list(bench.CANONICAL_LABELS_22)), encoding="utf-8")

    b1 = b"fake-img-1"
    b2 = b"fake-img-2"
    b3_missing = b"fake-img-3-missing"
    (img_dir / "img1.jpg").write_bytes(b1)
    (img_dir / "img2.jpg").write_bytes(b2)
    # img3 intentionally omitted on disk to prove missing/corrupt images remain in denominator

    gt_rows = [
        ("images/bench press/img1.jpg", "bench press", bench.sha256_hex(b1), len(b1)),
        ("images/bench press/img2.jpg", "squat", bench.sha256_hex(b2), len(b2)),
        ("images/bench press/img3.jpg", "plank", bench.sha256_hex(b3_missing), len(b3_missing)),
    ]
    with (ds_dir / "ground_truth.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["image_path", "label", "sha256", "bytes"])
        w.writerows(gt_rows)

    with (ds_dir / "test_manifest.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["relative_path", "label", "sha256", "bytes", "source_group", "split", "used_for_training"])
        for p, lbl, s, n in gt_rows:
            w.writerow([p.removeprefix("images/"), lbl, s, n, "grp-1", "test", "True"])

    tm_sha = bench.sha256_hex((ds_dir / "test_manifest.csv").read_bytes())
    (ds_dir / "export_summary.json").write_text(
        json.dumps(
            {
                "test_manifest_sha256": tm_sha,
                "image_count": 3,
                "image_bytes": len(b1) + len(b2) + len(b3_missing),
            }
        ),
        encoding="utf-8",
    )

    class _ReplayPredictor:
        model_sha256 = EXPECTED_MODEL_SHA256
        load_count = 1

        def predict_bytes(self, image_bytes: bytes) -> dict[str, object]:
            lbl = "bench press" if image_bytes == b1 else "incline bench press"
            return {
                "modelVersion": "IMAGE-001",
                "modelSha256": EXPECTED_MODEL_SHA256,
                "scoreType": "uncalibrated_softmax",
                "unknownDetectionEvaluated": False,
                "top3": [
                    {"label": lbl, "score": 0.9},
                    {"label": "squat", "score": 0.08},
                    {"label": "plank", "score": 0.02},
                ],
            }

    out_root = tmp_path / "out"
    res = bench.run_internal_test_replay(
        dataset_dir=ds_dir,
        bundle_dir=bundle_dir,
        output_dir=out_root,
        run_id="replay-unit",
        predictor=_ReplayPredictor(),
    )
    metrics = res["summary"]["metrics"]
    assert metrics["known_cases"] == 3
    assert metrics["known_correct_top1_count"] == 1
    assert metrics["known_top1_accuracy"] == pytest.approx(1 / 3)
    assert metrics["known_top3_hit_count"] == 2
    assert metrics["operational"]["error_count"] == 1
    assert res["summary"]["integrity"]["hash_verified_count"] == 2
    assert res["summary"]["integrity"]["missing_file_count"] == 1
    assert metrics["per_class_metrics"]["bench press"]["precision"] == pytest.approx(1.0)
    assert metrics["per_class_metrics"]["squat"]["recall"] == pytest.approx(0.0)
    assert {"ground_truth": "squat", "predicted": "incline bench press", "count": 1} in metrics["top_confusions"]

    run_dir = Path(res["run_dir"])
    assert (run_dir / "confusion-matrix-22x22.json").is_file()
    report_txt = (run_dir / "report.md").read_text(encoding="utf-8")
    assert "INTERNAL_TEST_REPLAY" in report_txt
    assert str(tmp_path) not in report_txt


def test_pilot_abd_stratified_sampling_replay_lookup_and_error_fix_regression_counts(tmp_path: Path) -> None:
    ds_dir = tmp_path / "pilot-ds"
    ds_dir.mkdir(parents=True, exist_ok=True)
    imgs_dir = ds_dir / "images"
    replay_dir = tmp_path / "replay-out"
    replay_dir.mkdir(parents=True, exist_ok=True)
    (ds_dir / "labels.json").write_text(json.dumps(list(bench.CANONICAL_LABELS_22)), encoding="utf-8")

    # Build 2 images per class across all 22 classes from distinct source_groups
    gt_rows: list[tuple[str, str, str, int]] = []
    tm_rows: list[tuple[str, str, str, int, str, str, str]] = []
    pred_lines: list[str] = []

    for c_idx, lbl in enumerate(bench.CANONICAL_LABELS_22):
        for j in range(2):
            rel_img = f"images/{lbl}/sample_{j}.jpg"
            img_file = imgs_dir / lbl / f"sample_{j}.jpg"
            img_file.parent.mkdir(parents=True, exist_ok=True)
            content = f"img-{c_idx}-{j}".encode()
            img_file.write_bytes(content)
            sha = bench.sha256_hex(content)
            grp = f"grp-{c_idx:02d}-{j}"
            gt_rows.append((rel_img, lbl, sha, len(content)))
            tm_rows.append((f"{lbl}/sample_{j}.jpg", lbl, sha, len(content), grp, "test", "True"))

            # Make first 4 classes (j==0) errors for B in replay so fixed_error / broken_correct can be tested
            b_wrong = c_idx < 4 and j == 0
            wrong_lbl = bench.CANONICAL_LABELS_22[(c_idx + 5) % 22]
            b_pred = wrong_lbl if b_wrong else lbl
            pred_lines.append(
                json.dumps(
                    {
                        "case_id": rel_img,
                        "arm": "B",
                        "status": "OK",
                        "abstained": False,
                        "predicted_label": b_pred,
                        "ground_truth": lbl,
                        "correct": not b_wrong,
                        "decision_kind": "PREDICT",
                        "reason_code": "NONE",
                        "latency_ms": 15.0,
                        "model_id": "IMAGE-001",
                        "top3": [
                            {"label": b_pred, "score": 0.8},
                            {"label": bench.CANONICAL_LABELS_22[(c_idx + 6) % 22], "score": 0.15},
                            {"label": bench.CANONICAL_LABELS_22[(c_idx + 7) % 22], "score": 0.05},
                        ],
                        "raw_metadata": {
                            "modelSha256": EXPECTED_MODEL_SHA256,
                            "scoreType": "uncalibrated_softmax",
                            "imageSha256": sha,
                        },
                    }
                )
            )

    with (ds_dir / "ground_truth.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["image_path", "label", "sha256", "bytes"])
        w.writerows(gt_rows)
    with (ds_dir / "test_manifest.csv").open("w", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["relative_path", "label", "sha256", "bytes", "source_group", "split", "used_for_training"])
        w.writerows(tm_rows)
    (replay_dir / "predictions.jsonl").write_text("\n".join(pred_lines) + "\n", encoding="utf-8")

    pilot_out = tmp_path / "pilot-prep"
    prep = bench.prepare_internal_pilot_artifacts(
        dataset_dir=ds_dir,
        replay_dir=replay_dir,
        out_dir=pilot_out,
        per_class=1,
        sampling_seed="unit-seed",
        expected_model_sha256=EXPECTED_MODEL_SHA256,
    )
    assert prep["pilot_case_count"] == 22
    assert prep["error_case_count"] == 4
    manifest_data = json.loads((pilot_out / "pilot-manifest.json").read_text(encoding="utf-8"))
    assert manifest_data["fixtureKind"] == "INTERNAL_PILOT_NOT_NEW_HOLDOUT"
    assert manifest_data["blindToModelOutcomes"] is True
    # Case IDs must remain opaque (pilot-001..pilot-022) and never expose class names
    assert all(c["case_id"].startswith("pilot-") for c in manifest_data["cases"])
    assert (pilot_out / "error-analysis-196-manifest.json").is_file()
    assert (pilot_out / "pilot-proposal.md").is_file()

    # Run A/B/D with ReplayLookupArmB + Mock D fixing 1 case outside B's top3, breaking 1 right case, and 1 ASK
    pilot_cases = manifest_data["cases"]
    d_overrides = {
        pilot_cases[0]["case_id"]: {
            "status": "OK",
            "abstained": False,
            "predicted_label": pilot_cases[0]["ground_truth"],
        },
        pilot_cases[10]["case_id"]: {
            "status": "ABSTAIN",
            "abstained": True,
            "predicted_label": None,
            "decision_kind": "DEFER_AMBIGUOUS",
            "reason_code": "AMBIGUOUS_ASK",
        },
    }
    arm_b = bench.ReplayLookupArmB(
        replay_dir / "predictions.jsonl",
        expected_model_sha256=EXPECTED_MODEL_SHA256,
    )
    run_res = bench.run_benchmark(
        manifest_path=pilot_out / "pilot-manifest.json",
        output_dir=tmp_path / "pilot-runs",
        run_id="pilot-unit-run",
        images_root=ds_dir,
        arms={
            "B": arm_b,
            "A": bench.MockOfflineArm("A", model_id="mock-a"),
            "D": bench.MockOfflineArm("D", model_id="mock-d", overrides=d_overrides),
        },
        live_api_enabled=False,
        bootstrap_iterations=100,
    )
    pabd = run_res["summary"]["pilot_abd"]
    assert pabd is not None
    assert pabd["d_behavior"]["d_abstain_or_ask_count"] >= 1
    assert pabd["D_vs_B"]["fixed_error_count"] >= 0
    assert pabd["D_vs_B"]["broken_correct_count"] >= 1
    assert "D_vs_B" in pabd and "A_vs_B" in pabd
    assert str(tmp_path) not in (Path(run_res["run_dir"]) / "report.md").read_text(encoding="utf-8")

    # Arm D leakage guard rejects ground_truth leak
    sample_case = bench.ManifestCase(**pilot_cases[0])
    with pytest.raises(bench.LeakageViolationError):
        bench.assert_no_arm_d_leakage({"case_id": "pilot-001", "ground_truth": "squat", "image_base64": "x"}, sample_case)

    # Guarded live Arm D stays locked by default
    live_d = bench.GuardedLiveVisionArm(arm_name="D", model_id="gpt-4o-mini-2024-07-18", live_enabled=False)
    with pytest.raises(bench.LiveApiDisabledError):
        live_d.evaluate_case(sample_case, b"bytes")


def test_gpt4o_mini_image_token_math_and_live_budget_resume_fail_closed(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx

    # Exact OpenAI gpt-4o-mini vision formulas (2833 base + 5667/tile)
    assert bench.compute_gpt4o_mini_image_tokens(480, 360, detail="high") == 25501
    assert bench.compute_gpt4o_mini_image_tokens(1024, 1024, detail="high") == 25501
    assert bench.compute_gpt4o_mini_image_tokens(480, 360, detail="low") == 2833

    # Build 2 real PNG images and replay predictions
    ds_dir = tmp_path / "live-ds"
    (ds_dir / "images" / "squat").mkdir(parents=True, exist_ok=True)
    png1 = bench._encode_solid_rgb_png(224, 224, (10, 20, 30), (200, 210, 220))
    png2 = bench._encode_solid_rgb_png(224, 224, (40, 50, 60), (220, 210, 200))
    (ds_dir / "images" / "squat" / "p1.png").write_bytes(png1)
    (ds_dir / "images" / "squat" / "p2.png").write_bytes(png2)
    sha1, sha2 = bench.sha256_hex(png1), bench.sha256_hex(png2)

    pilot_manifest = tmp_path / "pilot.json"
    pilot_manifest.write_text(
        json.dumps(
            {
                "fixtureKind": "INTERNAL_PILOT_NOT_NEW_HOLDOUT",
                "cases": [
                    {
                        "case_id": "pilot-001",
                        "image_sha256": sha1,
                        "protected_uri": "images/squat/p1.png",
                        "source_group": "g1",
                        "split": "dev",
                        "ground_truth": "squat",
                        "evaluability": "KNOWN_IN_CATALOG",
                        "slice_tags": ["pilot"],
                        "consent_reference": "INTERNAL_TEST",
                        "label_version": bench.DEFAULT_LABEL_VERSION,
                    },
                    {
                        "case_id": "pilot-002",
                        "image_sha256": sha2,
                        "protected_uri": "images/squat/p2.png",
                        "source_group": "g2",
                        "split": "dev",
                        "ground_truth": "squat",
                        "evaluability": "KNOWN_IN_CATALOG",
                        "slice_tags": ["pilot"],
                        "consent_reference": "INTERNAL_TEST",
                        "label_version": bench.DEFAULT_LABEL_VERSION,
                    },
                ],
            }
        ),
        encoding="utf-8",
    )

    replay_preds = tmp_path / "replay-preds.jsonl"
    replay_preds.write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "case_id": "images/squat/p1.png",
                        "status": "OK",
                        "abstained": False,
                        "predicted_label": "plank",
                        "decision_kind": "PREDICT",
                        "reason_code": "NONE",
                        "latency_ms": 12.0,
                        "model_id": "IMAGE-001",
                        "top3": [{"label": "plank", "score": 0.7}, {"label": "squat", "score": 0.3}],
                        "raw_metadata": {"modelSha256": EXPECTED_MODEL_SHA256, "scoreType": "uncalibrated_softmax", "imageSha256": sha1},
                    }
                ),
                json.dumps(
                    {
                        "case_id": "images/squat/p2.png",
                        "status": "OK",
                        "abstained": False,
                        "predicted_label": "squat",
                        "decision_kind": "PREDICT",
                        "reason_code": "NONE",
                        "latency_ms": 12.0,
                        "model_id": "IMAGE-001",
                        "top3": [{"label": "squat", "score": 0.9}],
                        "raw_metadata": {"modelSha256": EXPECTED_MODEL_SHA256, "scoreType": "uncalibrated_softmax", "imageSha256": sha2},
                    }
                ),
            ]
        )
        + "\n",
        encoding="utf-8",
    )

    secret_key = "sk-test-secret-never-log"
    monkeypatch.setenv("OPENAI_API_KEY", secret_key)

    # Mock OpenAI: call 1 OK (A pilot-001), call 2 returns 500 error (charges conservative reserve!),
    # call 3 stops at max_requests=2
    calls: list[dict[str, object]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json={"id": bench.GPT4O_MINI_PINNED_MODEL, "owned_by": "openai"})
        body = json.loads(request.content.decode("utf-8"))
        user_txt = body["messages"][1]["content"][0]["text"]
        # Ensure ground truth / filenames never leaked into prompt
        assert "p1.png" not in user_txt and "p2.png" not in user_txt
        is_d = "Additional hint from closed-catalog" in user_txt
        calls.append({"is_d": is_d, "detail": body["messages"][1]["content"][1]["image_url"]["detail"]})
        if len(calls) == 2:
            return httpx.Response(503, headers={"x-request-id": "req-err-2"})
        content_json = (
            {"decision": "PREDICT", "predicted_label": "squat", "top3": [{"label": "squat", "score": 0.9}]}
            if len(calls) in (1, 3)
            else {"decision": "PREDICT", "predicted_label": "made_up_label_not_22", "top3": []}
        )
        return httpx.Response(
            200,
            headers={"x-request-id": f"req-ok-{len(calls)}"},
            json={
                "model": bench.GPT4O_MINI_PINNED_MODEL,
                "usage": {"prompt_tokens": 25800, "completion_tokens": 90, "prompt_tokens_details": {"cached_tokens": 0}},
                "choices": [{"message": {"role": "assistant", "content": json.dumps(content_json)}}],
            },
        )

    transport = httpx.MockTransport(handler)
    out_root = tmp_path / "live-out"
    with pytest.raises(bench.LiveBudgetExhaustedError):
        bench.run_live_pilot_abd(
            pilot_manifest_path=pilot_manifest,
            images_root=ds_dir,
            replay_predictions_path=replay_preds,
            output_dir=out_root,
            run_id="r1",
            max_requests=2,
            max_budget_usd=1.00,
            allow_live_api=True,
            resume=False,
            transport=transport,
        )

    state1 = json.loads((out_root / "r1" / "budget-state.json").read_text(encoding="utf-8"))
    assert state1["totalRequestsMade"] == 2
    # Failed HTTP 503 attempt MUST charge conservative reserve (> measured usage cost of 1st call)
    assert state1["unknownCostAttempts"] == 1
    assert state1["conservativeSpentOrReservedUsd"] > state1["measuredUsageCostUsd"]

    # Resume with max_requests=10 skips pilot-001:A and finishes remaining D(pilot-001) + A/D(pilot-002)
    res2 = bench.run_live_pilot_abd(
        pilot_manifest_path=pilot_manifest,
        images_root=ds_dir,
        replay_predictions_path=replay_preds,
        output_dir=out_root,
        run_id="r1",
        max_requests=10,
        max_budget_usd=1.00,
        allow_live_api=True,
        resume=True,
        skip_model_check=True,
        transport=transport,
    )
    assert len(calls) == 5  # 2 initial (1 OK + 1 retryable 503) + 3 remaining calls (no duplicate of pilot-001:A!)
    assert res2["summary"]["arms"]["A"]["operational"]["invalid_output_count"] == 1  # call 4 hallucinated label stayed INVALID_OUTPUT
    assert res2["summary"]["cost_and_budget"]["billingReconciledUsd"] == "NOT_RECONCILED_WITH_OPENAI_BILLING_DASHBOARD"

    # API key must NEVER appear anywhere in generated artifacts
    for file_path in (out_root / "r1").rglob("*"):
        if file_path.is_file():
            assert secret_key not in file_path.read_text(encoding="utf-8")


def test_external_dev_pilot_preparation_separates_controversial_and_is_blind_to_b(tmp_path: Path) -> None:
    coco_root = tmp_path / "fitness.v1i.coco"
    train_dir = coco_root / "train"
    train_dir.mkdir(parents=True, exist_ok=True)
    # Also create valid/ and test/ sentinel directories that must never be required or read
    (coco_root / "valid").mkdir(exist_ok=True)
    (coco_root / "test").mkdir(exist_ok=True)

    classes = [
        ("Plank", "plank", "KNOWN_IN_CATALOG", 3),
        ("Squat", "squat", "KNOWN_IN_CATALOG", 3),
        ("Sideplank", "OUT_OF_CATALOG:side_plank", "OUT_OF_CATALOG", 2),
        ("Baby", "OUT_OF_CATALOG:child_pose", "OUT_OF_CATALOG", 2),
        ("Snake", "OUT_OF_CATALOG:cobra_pose", "OUT_OF_CATALOG", 2),
        ("Superman", "OUT_OF_CATALOG:superman", "OUT_OF_CATALOG", 2),
    ]
    quotas = {norm: cnt for _, norm, _, cnt in classes}

    audit_cases: list[dict[str, object]] = []
    pred_lines: list[str] = []
    idx = 0

    for src_lbl, norm_lbl, ev, quota in classes:
        # Clean provisional groups (> quota so sampling actually selects)
        for g_i in range(quota + 2):
            idx += 1
            fname = f"{src_lbl}_{g_i}.png"
            png = bench._encode_solid_rgb_png(640, 640, (20 + idx, 40, 60), (200, 200, 200))
            (train_dir / fname).write_bytes(png)
            sha = bench.sha256_hex(png)
            grp = f"sg_{src_lbl}_{g_i}"
            audit_cases.append({
                "case_id": f"fitdev-{idx:04d}",
                "relative_file": fname,
                "base_prefix": f"{src_lbl}_{g_i}_png",
                "image_sha256": sha,
                "source_label": src_lbl,
                "normalized_label": norm_lbl,
                "evaluability": ev,
                "source_group": grp,
                "is_group_representative": True,
                "review_status": "PROVISIONAL_SINGLE_REVIEWER",
                "review_note": "clean single reviewer",
                "width": 640,
                "height": 640,
                "bytes": len(png),
                "source_provenance": "ROBOFLOW_TRAIN_ONLY",
            })
            pred_lines.append(json.dumps({
                "case_id": f"fitdev-{idx:04d}",
                "image_sha256": sha,
                "top1_label": "plank" if norm_lbl == "plank" else "push-up",
                "top3": [{"label": "plank", "score": 0.9}, {"label": "push-up", "score": 0.08}, {"label": "squat", "score": 0.02}],
                "modelSha256": EXPECTED_MODEL_SHA256,
                "scoreType": "uncalibrated_softmax",
            }))

    # Controversial groups that MUST be excluded from main evaluation
    for c_i, (src_lbl, norm_lbl, ev, note) in enumerate([
        ("object", "plank", "KNOWN_IN_CATALOG", "mislabeled object"),
        ("Squat", "AMBIGUOUS:squat_special_frame", "AMBIGUOUS", "two_people_in_frame"),
    ], start=1):
        idx += 1
        fname = f"controversial_{c_i}.png"
        png = bench._encode_solid_rgb_png(640, 640, (90, 90, 90), (150, 150, 150))
        (train_dir / fname).write_bytes(png)
        sha = bench.sha256_hex(png)
        audit_cases.append({
            "case_id": f"fitdev-excl-{c_i:02d}",
            "relative_file": fname,
            "base_prefix": f"controversial_{c_i}",
            "image_sha256": sha,
            "source_label": src_lbl,
            "normalized_label": norm_lbl,
            "evaluability": ev,
            "source_group": f"sg_excl_{c_i}",
            "is_group_representative": True,
            "review_status": "NEEDS_USER_CONFIRMATION",
            "review_note": note,
            "width": 640,
            "height": 640,
            "bytes": len(png),
            "source_provenance": "ROBOFLOW_TRAIN_ONLY",
        })

    # Blindness guard: injecting prediction fields into audit cases MUST fail closed
    with pytest.raises(bench.LeakageViolationError):
        bench.select_external_dev_pilot_cases(
            [{**audit_cases[0], "top1_label": "plank", "correct": True}],
            class_quotas=quotas,
        )

    dev_manifest_path = tmp_path / "dev-manifest.json"
    dev_manifest_path.write_text(json.dumps({"scope": "TRAIN_SPLIT_ONLY", "cases": audit_cases}), encoding="utf-8")
    dev_preds_path = tmp_path / "dev-preds.jsonl"
    dev_preds_path.write_text("\n".join(pred_lines) + "\n", encoding="utf-8")

    out_dir = tmp_path / "extdev-out"
    res = bench.prepare_external_dev_pilot_artifacts(
        coco_root=coco_root,
        dev_manifest_path=dev_manifest_path,
        dev_predictions_path=dev_preds_path,
        out_dir=out_dir,
        sheets_dir=None,
        class_quotas=quotas,
        sampling_seed="unit-extdev-seed",
        expected_model_sha256=EXPECTED_MODEL_SHA256,
    )

    assert res["pilot_case_count"] == sum(quotas.values())
    assert res["excluded_controversial_count"] == 2
    manifest = json.loads((out_dir / "pilot-manifest.json").read_text(encoding="utf-8"))
    assert manifest["fixtureKind"] == "EXTERNAL_DEV_PILOT_PROVISIONAL"
    assert manifest["provisionalLabelStatus"] == "PROVISIONAL_SINGLE_REVIEWER"
    assert manifest["independentDualReviewCompleted"] is False
    assert manifest["blindToModelOutcomes"] is True
    selected_groups = {c["source_group"] for c in manifest["cases"]}
    assert "sg_excl_1" not in selected_groups and "sg_excl_2" not in selected_groups
    assert len(selected_groups) == len(manifest["cases"])
    assert all(c["case_id"].startswith("extdev-") for c in manifest["cases"])

    # Confirm review table is blind to IMAGE-001 predictions
    review_txt = (out_dir / "label-confirmation-table.md").read_text(encoding="utf-8")
    assert "PROVISIONAL_SINGLE_REVIEWER" in review_txt
    assert "NEEDS_USER_CONFIRMATION" in review_txt
    assert "uncalibrated_softmax" not in review_txt

    # Frozen config and standalone budget policy
    frozen = json.loads((out_dir / "frozen-config.json").read_text(encoding="utf-8"))
    assert frozen["freezeStatus"] == "FROZEN_BEFORE_LIVE_RUN_NO_PAID_CALLS_MADE"
    assert "NONE_SEPARATE_BUDGET_REQUIRED" in frozen["budgetInheritance"]
    assert frozen["requestBudget"]["totalRequestsNominal"] == 2 * len(manifest["cases"])

    # Offline dry-run using ReplayLookupArmB + MockOfflineArm A & D succeeds without live API
    arm_b = bench.ReplayLookupArmB(out_dir / "arm-b-replay-predictions.jsonl", expected_model_sha256=EXPECTED_MODEL_SHA256)
    dry = bench.run_benchmark(
        manifest_path=out_dir / "pilot-manifest.json",
        output_dir=tmp_path / "runs",
        run_id="extdev-dry",
        images_root=train_dir,
        arms={
            "B": arm_b,
            "A": bench.MockOfflineArm("A", model_id="mock-a"),
            "D": bench.MockOfflineArm("D", model_id="mock-d"),
        },
        live_api_enabled=False,
        bootstrap_iterations=100,
    )
    assert dry["summary"]["pilot_abd"]["ooc_evaluation"]["ooc_cases"] == 8
    assert "EXTERNAL DEV PILOT" in (Path(dry["run_dir"]) / "report.md").read_text(encoding="utf-8")

    # Paged review UI + blind HTML generation (skipped only if Pillow unavailable)
    if _has_vision_runtime():
        rev_out = tmp_path / "review-ui-pkg"
        guide_md = out_dir / "label-review-guide.md"
        pkg = bench.generate_external_dev_review_package(
            pilot_manifest_path=out_dir / "pilot-manifest.json",
            review_csv_path=out_dir / "label-confirmation-pilot-70.csv",
            images_root=train_dir,
            out_dir=rev_out,
            repo_guide_path=guide_md,
        )
        assert pkg["case_count"] == len(manifest["cases"])
        assert len(pkg["pages"]) >= 1
        assert all(Path(p).is_file() for p in pkg["pages"])
        html_txt = Path(pkg["html_ui"]).read_text(encoding="utf-8")
        assert "Dong y" in html_txt and "Sua nhan" in html_txt and "Khong xac dinh" in html_txt
        assert "uncalibrated_softmax" not in html_txt and "top1_score" not in html_txt
        assert "user confirmed" not in html_txt.lower()
        assert guide_md.is_file()

    # Applying an incomplete review must fail closed
    incomplete_csv = tmp_path / "incomplete.csv"
    with (out_dir / "label-confirmation-pilot-70.csv").open("r", encoding="utf-8", newline="") as fh:
        rows_in = list(csv.DictReader(fh))
    with incomplete_csv.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["case_id", "user_decision", "user_confirmed_label", "user_confirmed_evaluability", "include_in_pilot", "reviewer2_note"])
        w.writeheader()
        for r in rows_in:
            w.writerow({"case_id": r["case_id"], "user_decision": "", "user_confirmed_label": "", "user_confirmed_evaluability": "", "include_in_pilot": "", "reviewer2_note": ""})
    with pytest.raises(bench.ManifestValidationError):
        bench.apply_external_dev_review(
            pilot_manifest_path=out_dir / "pilot-manifest.json",
            reviewed_csv_path=incomplete_csv,
            dev_predictions_path=dev_preds_path,
            images_root=train_dir,
            out_dir=tmp_path / "v2-fail",
            expected_model_sha256=EXPECTED_MODEL_SHA256,
        )

    # Applying completed review with 1 label edit + 1 UNCERTAIN produces a re-versioned & re-frozen v2 manifest
    reviewed_csv = tmp_path / "reviewed.csv"
    with reviewed_csv.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["case_id", "user_decision", "user_confirmed_label", "user_confirmed_evaluability", "include_in_pilot", "reviewer2_note"])
        w.writeheader()
        for i_r, r in enumerate(rows_in):
            if i_r == 0:
                w.writerow({"case_id": r["case_id"], "user_decision": "EDIT_LABEL", "user_confirmed_label": "push-up", "user_confirmed_evaluability": "KNOWN_IN_CATALOG", "include_in_pilot": "YES", "reviewer2_note": "edited"})
            elif i_r == 1:
                w.writerow({"case_id": r["case_id"], "user_decision": "UNCERTAIN", "user_confirmed_label": "", "user_confirmed_evaluability": "", "include_in_pilot": "NO", "reviewer2_note": "blurry"})
            else:
                w.writerow({"case_id": r["case_id"], "user_decision": "AGREE", "user_confirmed_label": r["provisional_label"], "user_confirmed_evaluability": r["evaluability"], "include_in_pilot": "YES", "reviewer2_note": ""})
    v2 = bench.apply_external_dev_review(
        pilot_manifest_path=out_dir / "pilot-manifest.json",
        reviewed_csv_path=reviewed_csv,
        dev_predictions_path=dev_preds_path,
        images_root=train_dir,
        out_dir=tmp_path / "extdev-v2",
        expected_model_sha256=EXPECTED_MODEL_SHA256,
    )
    assert v2["labels_or_membership_changed"] is True
    assert v2["changed_count"] == 1
    assert v2["excluded_count"] == 1
    assert v2["case_count"] == len(manifest["cases"]) - 1
    assert v2["frozen_hashes"]["pilotManifestSha256"] != v2["frozen_hashes"]["previousManifestSha256"]


def test_offline_ooc_analysis_and_dev_policy_simulation_distinguish_replay_from_live(tmp_path: Path) -> None:
    preds_path = tmp_path / "saved_preds.jsonl"
    rows: list[dict[str, object]] = [
        # Case 1: OOC side_plank -> A abstains, B has plank top1, D false-accepts plank
        _make_record(
            case_id="c-ooc-1", arm="B", evaluability="OUT_OF_CATALOG", ground_truth="OUT_OF_CATALOG:side_plank",
            predicted_label="plank", top3=[{"label": "plank", "score": 0.7}, {"label": "push-up", "score": 0.2}],
        ).to_json_dict(),
        {**_make_record(
            case_id="c-ooc-1", arm="A", evaluability="OUT_OF_CATALOG", ground_truth="OUT_OF_CATALOG:side_plank",
            status="ABSTAIN", abstained=True, predicted_label=None,
        ).to_json_dict(), "decision_kind": "ABSTAIN_UNKNOWN"},
        _make_record(
            case_id="c-ooc-1", arm="D", evaluability="OUT_OF_CATALOG", ground_truth="OUT_OF_CATALOG:side_plank",
            predicted_label="plank", top3=[{"label": "plank", "score": 0.7}, {"label": "push-up", "score": 0.2}],
        ).to_json_dict(),
        # Case 2: Known squat -> A abstains, B wrong push-up, D recovers squat
        _make_record(
            case_id="c-k-1", arm="B", evaluability="KNOWN_IN_CATALOG", ground_truth="squat",
            predicted_label="push-up", top3=[{"label": "push-up", "score": 0.8}],
        ).to_json_dict(),
        {**_make_record(
            case_id="c-k-1", arm="A", evaluability="KNOWN_IN_CATALOG", ground_truth="squat",
            status="ABSTAIN", abstained=True, predicted_label=None,
        ).to_json_dict(), "decision_kind": "ABSTAIN_UNKNOWN"},
        _make_record(
            case_id="c-k-1", arm="D", evaluability="KNOWN_IN_CATALOG", ground_truth="squat",
            predicted_label="squat", top3=[{"label": "squat", "score": 0.9}],
        ).to_json_dict(),
        # Case 3: Consensus A == B == plank
        _make_record(
            case_id="c-k-2", arm="B", evaluability="KNOWN_IN_CATALOG", ground_truth="plank",
            predicted_label="plank", top3=[{"label": "plank", "score": 0.9}],
        ).to_json_dict(),
        _make_record(
            case_id="c-k-2", arm="A", evaluability="KNOWN_IN_CATALOG", ground_truth="plank",
            predicted_label="plank", top3=[{"label": "plank", "score": 0.9}],
        ).to_json_dict(),
        _make_record(
            case_id="c-k-2", arm="D", evaluability="KNOWN_IN_CATALOG", ground_truth="plank",
            predicted_label="plank", top3=[{"label": "plank", "score": 0.9}],
        ).to_json_dict(),
    ]
    preds_path.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")

    analysis = bench.analyze_ooc_false_acceptance_cases(predictions_path=preds_path)
    assert analysis["oocTotalCases"] == 1
    assert analysis["focusCaseCount"] == 1
    assert analysis["focusCases"][0]["case_id"] == "c-ooc-1"
    assert analysis["focusCases"][0]["b_plank_rank_in_top3"] == 1

    sim_p1 = bench.simulate_dev_policy_from_saved_runs(
        predictions_path=preds_path,
        policy_name="P1_INDEPENDENT_FIRST_LOCK_UNKNOWN",
    )
    assert sim_p1["isNewLiveEvaluation"] is False
    assert sim_p1["accuracyImprovementClaimAllowed"] is False
    assert sim_p1["metrics"]["out_of_catalog_false_acceptance_rate"] == 0.0
    # Locking ABSTAIN_UNKNOWN also loses c-k-1 recovery by D
    assert sim_p1["metrics"]["known_correct_top1_count"] == 1

    sim_p2 = bench.simulate_dev_policy_from_saved_runs(
        predictions_path=preds_path,
        policy_name="P2_INDEPENDENT_FIRST_DISAGREEMENT_RECONCILE",
    )
    assert sim_p2["newPromptEvaluatedLive"] is False
    assert sim_p2["routingCounts"]["stage2SkippedConsensus"] == 1
    assert sim_p2["routingCounts"]["stage2EscalatedToSavedDProxy"] == 2

    prompt_p2 = bench._build_dev_candidate_p2_reconcile_prompt(
        a_record=_make_record(case_id="c-ooc-1", arm="A", status="ABSTAIN", abstained=True, predicted_label=None),
        b_record=_make_record(case_id="c-ooc-1", arm="B", predicted_label="plank", top3=[{"label": "plank", "score": 0.7}]),
    )
    assert "side plank" in prompt_p2.lower()
    assert "closed-set" in prompt_p2.lower()


def test_p2_dev_experiment_two_stage_cost_accounting_and_disjointness(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx

    # 1. Taxonomy v2 provenance separates user-confirmed vs proposed dev conventions
    prov = bench.EXERCISE_TAXONOMY_V2["confirmationProvenance"]
    assert "USER_CONFIRMED_BOUNDARY_ON_70_PILOT" in prov
    assert "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW" in prov
    assert bench.TAXONOMY_V2_VERSION in bench.build_arm_a_v2_prompt()
    assert bench.TAXONOMY_V2_VERSION in bench.build_p2_reconcile_template()

    # Build 2 real PNG images (1 consensus plank, 1 OOC side_plank where Stage-1 abstains & Stage-2 reconciles)
    ds_dir = tmp_path / "p2-ds"
    ds_dir.mkdir(parents=True, exist_ok=True)
    png1 = bench._encode_solid_rgb_png(640, 640, (10, 20, 30), (200, 210, 220))
    png2 = bench._encode_solid_rgb_png(640, 640, (40, 50, 60), (220, 210, 200))
    (ds_dir / "img1.png").write_bytes(png1)
    (ds_dir / "img2.png").write_bytes(png2)
    sha1, sha2 = bench.sha256_hex(png1), bench.sha256_hex(png2)

    analyzed_manifest = tmp_path / "analyzed.json"
    analyzed_manifest.write_text(json.dumps({"cases": [{"source_group": "already_used_sg", "image_sha256": "c" * 64}]}), encoding="utf-8")

    # Disjointness guard rejects source_group overlap
    with pytest.raises(bench.ManifestValidationError, match="overlaps"):
        bench.assert_manifest_disjoint_from_analyzed(
            [{"source_group": "already_used_sg", "image_sha256": sha1}],
            [analyzed_manifest],
        )

    manifest_path = tmp_path / "p2-manifest.json"
    manifest_path.write_text(
        json.dumps({
            "fixtureKind": "PROVISIONAL_UNSEEN_BY_LLM_TRAIN_HOLDASIDE",
            "cases": [
                {
                    "case_id": "p2dev-001", "image_sha256": sha1, "protected_uri": "img1.png",
                    "source_group": "new_sg_1", "split": "dev", "ground_truth": "plank",
                    "evaluability": "KNOWN_IN_CATALOG", "slice_tags": ["plank"],
                    "consent_reference": "DEV_ONLY", "label_version": bench.DEFAULT_LABEL_VERSION,
                },
                {
                    "case_id": "p2dev-002", "image_sha256": sha2, "protected_uri": "img2.png",
                    "source_group": "new_sg_2", "split": "dev", "ground_truth": "OUT_OF_CATALOG:side_plank",
                    "evaluability": "OUT_OF_CATALOG", "slice_tags": ["side_plank"],
                    "consent_reference": "DEV_ONLY", "label_version": bench.DEFAULT_LABEL_VERSION,
                },
            ],
        }),
        encoding="utf-8",
    )

    replay_path = tmp_path / "replay.jsonl"
    replay_path.write_text(
        "\n".join([
            json.dumps({
                "case_id": "img1.png", "status": "OK", "abstained": False, "predicted_label": "plank",
                "decision_kind": "PREDICT", "reason_code": "NONE", "latency_ms": 12.0, "model_id": "IMAGE-001",
                "top3": [{"label": "plank", "score": 0.9}],
                "raw_metadata": {"modelSha256": EXPECTED_MODEL_SHA256, "scoreType": "uncalibrated_softmax", "imageSha256": sha1},
            }),
            json.dumps({
                "case_id": "img2.png", "status": "OK", "abstained": False, "predicted_label": "plank",
                "decision_kind": "PREDICT", "reason_code": "NONE", "latency_ms": 12.0, "model_id": "IMAGE-001",
                "top3": [{"label": "plank", "score": 0.8}, {"label": "push-up", "score": 0.15}],
                "raw_metadata": {"modelSha256": EXPECTED_MODEL_SHA256, "scoreType": "uncalibrated_softmax", "imageSha256": sha2},
            }),
        ]) + "\n",
        encoding="utf-8",
    )

    # Live disabled by default
    with pytest.raises(bench.LiveApiDisabledError):
        bench.run_p2_dev_experiment(
            manifest_path=manifest_path, images_root=ds_dir, replay_predictions_path=replay_path,
            output_dir=tmp_path / "runs", run_id="locked", allow_live_api=False, offline_mock_mode=False,
        )

    # Mock HTTP run verifying:
    # - p2dev-001: A-v2 = plank, P2-Stage1 = plank == B -> skips P2-Stage2 (2 calls)
    # - p2dev-002: A-v2 = ABSTAIN_UNKNOWN, P2-Stage1 = ABSTAIN_UNKNOWN ("side plank") != B("plank") -> calls P2-Stage2 receiving Stage1 + B top3 (3 calls)
    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-never-logged")
    recorded_prompts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json={"id": bench.GPT4O_MINI_PINNED_MODEL, "owned_by": "openai"})
        body = json.loads(request.content.decode("utf-8"))
        user_txt = body["messages"][1]["content"][0]["text"]
        recorded_prompts.append(user_txt)
        call_idx = len(recorded_prompts)
        # Call order: 1=p2dev-001 A-v2, 2=p2dev-001 P2-S1, 3=p2dev-002 A-v2, 4=p2dev-002 P2-S1, 5=p2dev-002 P2-S2
        if call_idx in (1, 2):
            out = {"decision": "PREDICT", "predicted_label": "plank", "observed_exercise": "plank", "top3": [{"label": "plank", "score": 0.95}]}
        elif call_idx in (3, 4):
            out = {"decision": "ABSTAIN_UNKNOWN", "predicted_label": None, "observed_exercise": "side plank", "top3": []}
        else:
            # Stage-2 MUST receive Stage-1 observed_exercise and B top3, and is free to return ABSTAIN_UNKNOWN
            assert "observed_exercise='side plank'" in user_txt
            assert "plank (0.8000)" in user_txt
            out = {"decision": "ABSTAIN_UNKNOWN", "predicted_label": None, "observed_exercise": "side plank", "top3": []}
        return httpx.Response(
            200,
            json={
                "model": bench.GPT4O_MINI_PINNED_MODEL,
                "usage": {"prompt_tokens": 1000, "completion_tokens": 100, "prompt_tokens_details": {"cached_tokens": 0}},
                "choices": [{"message": {"role": "assistant", "content": json.dumps(out)}}],
            },
        )

    res = bench.run_p2_dev_experiment(
        manifest_path=manifest_path,
        images_root=ds_dir,
        replay_predictions_path=replay_path,
        output_dir=tmp_path / "p2-runs",
        run_id="mock-http-p2",
        analyzed_manifest_paths=[analyzed_manifest],
        allow_live_api=True,
        offline_mock_mode=False,
        max_budget_usd=1.0,
        max_requests=10,
        transport=httpx.MockTransport(handler),
    )
    assert len(recorded_prompts) == 5  # 2 (p2dev-001) + 3 (p2dev-002); Stage-2 skipped on p2dev-001 consensus!
    cr = res["summary"]["p2_two_stage_cost_and_routing"]
    assert cr["p2_stage1_calls"] == 2
    assert cr["p2_stage2_reconcile_called"] == 1
    assert cr["p2_stage2_reconcile_skipped_consensus"] == 1
    assert cr["reconcile_skip_does_not_make_p2_cheaper_than_a_only"] is True
    # P2 total cost = Stage-1 (2 calls) + Stage-2 (1 call) > A-v2 (2 calls) even though 1 reconcile was skipped!
    assert cr["p2_total_cost_usd"] > cr["a_v2_total_cost_usd"]
    assert (Path(res["run_dir"]) / "p2_stage1_predictions.jsonl").is_file()
    assert (Path(res["run_dir"]) / "p2_stage2_predictions.jsonl").is_file()


def test_p2_cohort1_review_ui_and_versioned_refreeze(tmp_path: Path) -> None:
    ds_dir = tmp_path / "train"
    ds_dir.mkdir(parents=True)
    cases = []
    review_rows = []
    dev_preds_lines = []
    for idx, (cid, sg, gt, ev) in enumerate([
        ("p2dev-001", "fitcoco_src_001", "plank", "KNOWN_IN_CATALOG"),
        ("p2dev-002", "fitcoco_src_002", "squat", "KNOWN_IN_CATALOG"),
        ("p2dev-003", "fitcoco_src_003", "OUT_OF_CATALOG:side_plank", "OUT_OF_CATALOG"),
    ], start=1):
        img = bench._encode_solid_rgb_png(24 + idx, 24 + idx, (20 * idx, 50, 90), (200, 210, 220))
        fname = f"sample_{idx}.png"
        (ds_dir / fname).write_bytes(img)
        sha = bench.sha256_hex(img)
        cases.append({
            "case_id": cid,
            "split": "dev",
            "protected_uri": fname,
            "source_group": sg,
            "evaluability": ev,
            "ground_truth": gt,
            "image_sha256": sha,
            "slice_tags": ["external_dev_provisional"],
            "consent_reference": "DEV_ONLY",
            "label_version": bench.DEFAULT_LABEL_VERSION,
        })
        review_rows.append({
            "sheet_index": idx,
            "case_id": cid,
            "source_group": sg,
            "source_label": gt,
            "provisional_label": gt,
            "evaluability": ev,
            "image_sha256": sha,
        })
        dev_preds_lines.append(json.dumps({
            "image_sha256": sha,
            "scoreType": "uncalibrated_softmax",
            "top3": [{"label": "plank", "score": 0.91}, {"label": "push-up", "score": 0.05}, {"label": "squat", "score": 0.04}],
        }))

    manifest_path = tmp_path / "unseen-train-holdaside-75-manifest.json"
    manifest_bytes = json.dumps({"fixtureKind": "PROVISIONAL_UNSEEN_BY_LLM_TRAIN_HOLDASIDE", "cases": cases}, indent=2).encode("utf-8")
    manifest_path.write_bytes(manifest_bytes)
    orig_sha = bench.sha256_hex(manifest_bytes)
    checklist_path = tmp_path / "review-checklist-75.csv"
    with checklist_path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["sheet_index", "case_id", "source_group", "source_label", "provisional_label", "evaluability", "image_sha256"])
        w.writeheader()
        w.writerows(review_rows)
    dev_preds_path = tmp_path / "dev_preds.jsonl"
    dev_preds_path.write_text("\n".join(dev_preds_lines) + "\n", encoding="utf-8")

    # HTML UI generation works even without Pillow and strictly hides IMAGE-001 predictions/preselections
    ui_items = [{**r, "protected_uri": f"sample_{r['sheet_index']}.png", "ui_image_rel": f"images/{r['case_id']}.png"} for r in review_rows]
    ui_pages = bench._split_pilot_cases_into_review_pages(ui_items)
    raw_html = bench._build_external_dev_review_html(
        manifest_sha256=orig_sha,
        pages=ui_pages,
        items_for_ui=ui_items,
        ui_title="Review Nhan 3 Case P2 Cohort 1 (Dev Bo Sung)",
        manifest_label="unseen-train-holdaside-75-manifest.json",
        csv_export_filename="review-checklist-75-reviewed.csv",
        storage_prefix="p2_cohort1_review_",
        scope_notice_html="<strong>Tap dev bo sung — KHONG phai holdout chua xem:</strong> ... <code>IMAGE-001-tax-v2-proposed</code>",
    )
    assert "P2 Cohort 1 (Dev Bo Sung)" in raw_html
    assert "review-checklist-75-reviewed.csv" in raw_html
    assert "KHONG phai holdout chua xem" in raw_html
    assert "IMAGE-001-tax-v2-proposed" in raw_html
    assert "zoomModal" in raw_html
    assert "Dong y" in raw_html and "Sua nhan" in raw_html and "Khong xac dinh" in raw_html
    assert "uncalibrated_softmax" not in raw_html and "0.91" not in raw_html
    assert "user confirmed" not in raw_html.lower()

    if _has_vision_runtime():
        ui_dir = tmp_path / "cohort1-ui"
        guide_md = tmp_path / "README-COHORT1-REVIEW.md"
        pkg = bench.generate_external_dev_review_package(
            pilot_manifest_path=manifest_path,
            review_csv_path=checklist_path,
            images_root=ds_dir,
            out_dir=ui_dir,
            repo_guide_path=guide_md,
            is_p2_cohort1=True,
        )
        assert pkg["case_count"] == 3
        html_txt = Path(pkg["html_ui"]).read_text(encoding="utf-8")
        assert "P2 Cohort 1 (Dev Bo Sung)" in html_txt
        assert "review-checklist-75-reviewed.csv" in html_txt
        assert "KHONG phai holdout chua xem" in html_txt
        assert "IMAGE-001-tax-v2-proposed" in html_txt
        assert "zoomModal" in html_txt
        assert "uncalibrated_softmax" not in html_txt and "0.91" not in html_txt
        assert "user confirmed" not in html_txt.lower()
        assert guide_md.is_file()
        assert "dev bổ sung" in guide_md.read_text(encoding="utf-8")

    # Original manifest remains untouched
    assert bench.sha256_hex(manifest_path.read_bytes()) == orig_sha

    reviewed_csv = tmp_path / "review-checklist-75-reviewed.csv"
    with reviewed_csv.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["case_id", "user_decision", "user_confirmed_label", "user_confirmed_evaluability", "include_in_pilot", "reviewer2_note"])
        w.writeheader()
        w.writerow({"case_id": "p2dev-001", "user_decision": "AGREE", "user_confirmed_label": "plank", "user_confirmed_evaluability": "KNOWN_IN_CATALOG", "include_in_pilot": "YES", "reviewer2_note": ""})
        w.writerow({"case_id": "p2dev-002", "user_decision": "AGREE", "user_confirmed_label": "squat", "user_confirmed_evaluability": "KNOWN_IN_CATALOG", "include_in_pilot": "YES", "reviewer2_note": ""})
        w.writerow({"case_id": "p2dev-003", "user_decision": "AGREE", "user_confirmed_label": "OUT_OF_CATALOG:side_plank", "user_confirmed_evaluability": "OUT_OF_CATALOG", "include_in_pilot": "YES", "reviewer2_note": ""})

    v2_out = tmp_path / "cohort1-v2-reviewed"
    res_v2 = bench.apply_p2_cohort1_review(
        cohort1_manifest_path=manifest_path,
        reviewed_csv_path=reviewed_csv,
        dev_predictions_path=dev_preds_path,
        images_root=ds_dir,
        out_dir=v2_out,
    )
    assert res_v2["is_unseen_holdout"] is False
    assert res_v2["image_labels_confirmed_by_user"] is True
    assert res_v2["full_taxonomy_specialist_approved"] is False
    v2_manifest = json.loads((v2_out / "unseen-train-holdaside-75-manifest-v2-reviewed.json").read_text(encoding="utf-8"))
    assert v2_manifest["isUnseenHoldout"] is False
    assert v2_manifest["datasetRole"] == "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT"
    assert v2_manifest["imageLabelsConfirmedByUser"] is True
    assert v2_manifest["fullTaxonomySpecialistApproved"] is False
    assert bench.sha256_hex(manifest_path.read_bytes()) == orig_sha


def test_p2_shared_stage1_as_a_v2_no_double_counting_and_budget(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx

    ds_dir = tmp_path / "p2-shared-ds"
    ds_dir.mkdir(parents=True)
    png1 = bench._encode_solid_rgb_png(640, 640, (12, 22, 32), (210, 210, 210))
    png2 = bench._encode_solid_rgb_png(640, 640, (42, 52, 62), (220, 220, 200))
    (ds_dir / "img1.png").write_bytes(png1)
    (ds_dir / "img2.png").write_bytes(png2)
    sha1, sha2 = bench.sha256_hex(png1), bench.sha256_hex(png2)

    manifest_path = tmp_path / "p2-shared-manifest.json"
    manifest_path.write_text(
        json.dumps({
            "fixtureKind": "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT",
            "cases": [
                {
                    "case_id": "p2dev-001", "image_sha256": sha1, "protected_uri": "img1.png",
                    "source_group": "sg_1", "split": "dev", "ground_truth": "plank",
                    "evaluability": "KNOWN_IN_CATALOG", "slice_tags": ["plank"],
                    "consent_reference": "DEV_ONLY", "label_version": bench.DEFAULT_LABEL_VERSION,
                },
                {
                    "case_id": "p2dev-002", "image_sha256": sha2, "protected_uri": "img2.png",
                    "source_group": "sg_2", "split": "dev", "ground_truth": "OUT_OF_CATALOG:side_plank",
                    "evaluability": "OUT_OF_CATALOG", "slice_tags": ["side_plank"],
                    "consent_reference": "DEV_ONLY", "label_version": bench.DEFAULT_LABEL_VERSION,
                },
            ],
        }),
        encoding="utf-8",
    )
    replay_path = tmp_path / "arm_b.jsonl"
    replay_path.write_text(
        "\n".join([
            json.dumps({
                "case_id": "img1.png", "arm": "B", "split": "dev", "source_group": "sg_1",
                "evaluability": "KNOWN_IN_CATALOG", "ground_truth": "plank",
                "status": "OK", "abstained": False, "predicted_label": "plank",
                "top3": [{"label": "plank", "score": 0.90}, {"label": "push-up", "score": 0.06}, {"label": "squat", "score": 0.04}],
                "decision_kind": "PREDICT", "reason_code": "NONE", "latency_ms": 15.0, "model_id": "IMAGE-001",
                "raw_metadata": {"modelSha256": EXPECTED_MODEL_SHA256, "imageSha256": sha1, "scoreType": "uncalibrated_softmax"},
            }),
            json.dumps({
                "case_id": "img2.png", "arm": "B", "split": "dev", "source_group": "sg_2",
                "evaluability": "OUT_OF_CATALOG", "ground_truth": "OUT_OF_CATALOG:side_plank",
                "status": "OK", "abstained": False, "predicted_label": "plank",
                "top3": [{"label": "plank", "score": 0.85}, {"label": "push-up", "score": 0.10}, {"label": "squat", "score": 0.05}],
                "decision_kind": "PREDICT", "reason_code": "NONE", "latency_ms": 15.0, "model_id": "IMAGE-001",
                "raw_metadata": {"modelSha256": EXPECTED_MODEL_SHA256, "imageSha256": sha2, "scoreType": "uncalibrated_softmax"},
            }),
        ]) + "\n",
        encoding="utf-8",
    )

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-never-logged")
    post_prompts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json={"id": bench.GPT4O_MINI_PINNED_MODEL, "owned_by": "openai"})
        body = json.loads(request.content.decode("utf-8"))
        user_txt = body["messages"][1]["content"][0]["text"]
        post_prompts.append(user_txt)
        call_num = len(post_prompts)
        # Shared Stage-1 order: 1 = p2dev-001 Stage-1 (consensus plank -> skip Stage-2!), 2 = p2dev-002 Stage-1, 3 = p2dev-002 Stage-2
        if call_num == 1:
            assert "IMAGE-001 top-3" not in user_txt and "uncalibrated_softmax" not in user_txt and "Reconcile" not in user_txt
            out = {"decision": "PREDICT", "predicted_label": "plank", "observed_exercise": "plank", "top3": [{"label": "plank", "score": 0.94}]}
        elif call_num == 2:
            assert "IMAGE-001 top-3" not in user_txt and "uncalibrated_softmax" not in user_txt and "Reconcile" not in user_txt
            out = {"decision": "ABSTAIN_UNKNOWN", "predicted_label": None, "observed_exercise": "side plank", "top3": []}
        else:
            assert "observed_exercise='side plank'" in user_txt
            assert "plank (0.8500)" in user_txt
            out = {"decision": "ABSTAIN_UNKNOWN", "predicted_label": None, "observed_exercise": "side plank", "top3": []}
        return httpx.Response(
            200,
            json={
                "model": bench.GPT4O_MINI_PINNED_MODEL,
                "usage": {"prompt_tokens": 1000, "completion_tokens": 100, "prompt_tokens_details": {"cached_tokens": 0}},
                "choices": [{"message": {"role": "assistant", "content": json.dumps(out)}}],
            },
        )

    res = bench.run_p2_dev_experiment(
        manifest_path=manifest_path,
        images_root=ds_dir,
        replay_predictions_path=replay_path,
        output_dir=tmp_path / "p2-shared-runs",
        run_id="mock-http-shared",
        reuse_stage1_as_a_v2=True,
        allow_live_api=True,
        offline_mock_mode=False,
        max_budget_usd=1.0,
        max_requests=10,
        transport=httpx.MockTransport(handler),
    )

    # Strictly 3 HTTP POST requests total (2 Stage-1 + 1 Stage-2 Reconcile), NEVER 5!
    assert len(post_prompts) == 3
    cr = res["summary"]["p2_two_stage_cost_and_routing"]
    assert cr["protocol_mode"] == "SHARED_STAGE1_AS_A_V2"
    assert cr["reuse_stage1_as_a_v2"] is True
    assert cr["extra_a_v2_calls_beyond_p2"] == 0
    assert cr["shared_stage1_call_deduplicated_count"] == 2
    assert cr["p2_stage1_calls"] == 2
    assert cr["p2_stage2_reconcile_called"] == 1
    assert cr["p2_stage2_reconcile_skipped_consensus"] == 1
    assert cr["p2_total_llm_calls"] == 3
    assert cr["experiment_total_actual_llm_calls"] == 3
    # Cost breakdown checks: Baseline (A-v2 == Stage-1) + Incremental (Stage-2) == Total (never double-counting Stage-1!)
    assert cr["baseline_a_v2_cost_usd"] == cr["p2_stage1_cost_usd"]
    assert cr["p2_incremental_cost_over_baseline_usd"] == cr["p2_stage2_cost_usd"]
    assert cr["p2_total_cost_usd"] == pytest.approx(cr["baseline_a_v2_cost_usd"] + cr["p2_incremental_cost_over_baseline_usd"], abs=1e-6)
    assert cr["experiment_total_actual_cost_usd"] == pytest.approx(cr["p2_total_cost_usd"], abs=1e-6)

    run_manifest = json.loads((Path(res["run_dir"]) / "run-manifest.json").read_text(encoding="utf-8"))
    assert run_manifest["protocolMode"] == "SHARED_STAGE1_AS_A_V2"
    assert run_manifest["budget"]["totalRequestsMade"] == 3
    assert run_manifest["budget"]["measuredUsageCostUsd"] == pytest.approx(cr["experiment_total_actual_cost_usd"], abs=1e-6)

    # Verify Cohort 1 budget & request cap reduction for shared Stage-1 mode (75..150 nominal, 173 hard cap vs 259)
    b_shared = bench._estimate_p2_cohort_budget(75, 640, 640, reuse_stage1_as_a_v2=True)
    b_indep = bench._estimate_p2_cohort_budget(75, 640, 640, reuse_stage1_as_a_v2=False)
    assert b_shared["nominalRequestsMinConsensus100Pct"] == 75
    assert b_shared["nominalRequestsMaxDisagreement100Pct"] == 150
    assert b_shared["hardMaxRequestsWithRetries"] == 173
    assert b_indep["hardMaxRequestsWithRetries"] == 259


def test_h1_a_v2_1_prompt_diff_freeze_runner_and_mock_transport_evaluation(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx

    p_v2 = bench.build_arm_a_v2_prompt()
    p_v2_1 = bench.build_arm_a_v2_1_prompt()
    diff_txt = bench.build_h1_prompt_diff()
    assert p_v2 != p_v2_1
    assert bench._PLANK_RULE_V2 not in p_v2_1
    assert bench._PLANK_RULE_V2_1_H1 in p_v2_1
    # Verify non-plank rules stayed bit-for-bit identical
    for snippet in (
        "'push-up' requires bent elbows",
        "'squat' covers bodyweight, goblet/dumbbell, and barbell squats",
        "'bench press' vs 'incline bench press'",
        "'deadlift' (bar from floor",
        "'barbell biceps curl' (supinated barbell",
        "'lat pulldown' (seated cable)",
        "'chest fly machine' (pec-deck machine only",
    ):
        assert snippet in p_v2 and snippet in p_v2_1
    assert "-'plank' ONLY covers" in diff_txt and "+'plank' covers prone planks" in diff_txt

    ds_dir = tmp_path / "h1-ds"
    ds_dir.mkdir(parents=True)
    raw_cases = []
    baseline_rows = []
    specs = [
        ("h1_case_01", "sg1", "plank", "KNOWN_IN_CATALOG", "ABSTAIN_UNKNOWN", None),
        ("h1_case_02", "sg2", "squat", "KNOWN_IN_CATALOG", "PREDICT", "squat"),
        ("h1_case_03", "sg3", "OUT_OF_CATALOG:side_plank", "OUT_OF_CATALOG", "ABSTAIN_UNKNOWN", None),
        ("h1_case_04", "sg4", "OUT_OF_CATALOG:child_pose", "OUT_OF_CATALOG", "ABSTAIN_UNKNOWN", None),
    ]
    for idx, (cid, sg, gt, ev, base_dk, base_lbl) in enumerate(specs, start=1):
        img = bench._encode_solid_rgb_png(640, 640, (10 * idx, 30, 50), (200, 200, 200))
        fname = f"h1_{idx}.png"
        (ds_dir / fname).write_bytes(img)
        sha = bench.sha256_hex(img)
        raw_cases.append({
            "case_id": cid, "image_sha256": sha, "protected_uri": fname,
            "source_group": sg, "split": "dev", "ground_truth": gt,
            "evaluability": ev, "slice_tags": [gt.split(":")[-1]],
            "consent_reference": "DEV_ONLY", "label_version": bench.DEFAULT_LABEL_VERSION,
        })
        baseline_rows.append(json.dumps({
            "case_id": cid, "arm": "D", "split": "dev", "source_group": sg,
            "evaluability": ev, "ground_truth": gt, "slice_tags": [],
            "status": "OK" if base_dk == "PREDICT" else "ABSTAIN",
            "abstained": base_dk != "PREDICT", "predicted_label": base_lbl,
            "top3": [], "decision_kind": base_dk, "reason_code": "NONE",
            "latency_ms": 100.0, "input_tokens": 1000, "output_tokens": 26,
            "estimated_cost_usd": 0.004, "model_id": bench.GPT4O_MINI_PINNED_MODEL,
            "prompt_version": "p2-stage1-v2", "error": None,
        }))

    manifest_path = tmp_path / "manifest.json"
    manifest_path.write_text(json.dumps({"fixtureKind": "SUPPLEMENTAL_DEV_SET_NOT_UNSEEN_HOLDOUT", "cases": raw_cases}), encoding="utf-8")
    baseline_path = tmp_path / "saved_a_v2.jsonl"
    baseline_path.write_text("\n".join(baseline_rows) + "\n", encoding="utf-8")

    # Fail-closed default when allow_live_api=False
    with pytest.raises(bench.LiveApiDisabledError):
        bench.run_h1_a_v2_1_experiment(
            manifest_path=manifest_path, images_root=ds_dir, output_dir=tmp_path / "runs",
            run_id="fail-closed", allow_live_api=False, offline_mock_mode=False,
        )

    prep = bench.prepare_h1_a_v2_1_experiment_artifacts(
        manifest_path=manifest_path,
        baseline_stage1_predictions_path=baseline_path,
        images_root=ds_dir,
        out_dir=tmp_path / "h1-prep",
        max_budget_usd=0.50,
        max_requests=90,
    )
    cfg = json.loads(Path(prep["frozen_config"]).read_text(encoding="utf-8"))
    assert cfg["budget"]["maxBudgetUsd"] == 0.50 and cfg["budget"]["maxRequests"] == 90
    assert cfg["liveApiDefaultEnabled"] is False and cfg["reconcileCalled"] is False and cfg["h2Executed"] is False
    assert Path(prep["runner"]).is_file() and Path(prep["diff_path"]).is_file()

    monkeypatch.setenv("OPENAI_API_KEY", "sk-test-never-logged")
    sent_prompts: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "GET":
            return httpx.Response(200, json={"id": bench.GPT4O_MINI_PINNED_MODEL, "owned_by": "openai"})
        body = json.loads(request.content.decode("utf-8"))
        user_txt = body["messages"][1]["content"][0]["text"]
        assert body["messages"][1]["content"][1]["image_url"]["detail"] == "high"
        assert user_txt == p_v2_1
        sent_prompts.append(user_txt)
        idx = len(sent_prompts)
        # 1=c_plank (fixed), 2=c_squat (broken -> ASK), 3=c_sp (new false accept -> plank!), 4=c_child (ABSTAIN_UNKNOWN)
        outs = {
            1: {"decision": "PREDICT", "predicted_label": "plank", "observed_exercise": "plank", "top3": [{"label": "plank", "score": 0.92}]},
            2: {"decision": "DEFER_AMBIGUOUS", "predicted_label": None, "observed_exercise": "squat", "top3": []},
            3: {"decision": "PREDICT", "predicted_label": "plank", "observed_exercise": "side plank", "top3": [{"label": "plank", "score": 0.65}]},
            4: {"decision": "ABSTAIN_UNKNOWN", "predicted_label": None, "observed_exercise": "child pose", "top3": []},
        }
        return httpx.Response(
            200,
            json={
                "model": bench.GPT4O_MINI_PINNED_MODEL,
                "usage": {"prompt_tokens": 26190, "completion_tokens": 30, "prompt_tokens_details": {"cached_tokens": 0}},
                "choices": [{"message": {"role": "assistant", "content": json.dumps(outs[idx])}}],
            },
        )

    res = bench.run_h1_a_v2_1_experiment(
        manifest_path=manifest_path,
        images_root=ds_dir,
        baseline_stage1_predictions_path=baseline_path,
        output_dir=tmp_path / "h1-runs",
        run_id="mock-transport-h1",
        allow_live_api=True,
        offline_mock_mode=False,
        max_budget_usd=0.50,
        max_requests=90,
        transport=httpx.MockTransport(handler),
    )
    assert len(sent_prompts) == 4  # A-v2.1 only: NO Reconcile, NO B
    s = res["summary"]
    assert s["evidence_kind"] == "MOCK_TRANSPORT_OFFLINE_EVIDENCE"
    assert s["caveats"]["isDevTuningOnAnalyzedCohort"] is True
    assert s["caveats"]["subjectToRunToRunVarianceBetweenSeparateCalls"] is True
    assert s["caveats"]["noReconcileOrH2Executed"] is True
    ev = s["h1_evaluation"]
    assert ev["known_by_class"]["plank"]["correct"] == 1 and ev["known_by_class"]["plank"]["recall"] == 1.0
    assert ev["known_by_class"]["squat"]["correct"] == 0 and ev["known_by_class"]["squat"]["defer_ambiguous_count"] == 1
    assert ev["ooc_by_group"]["side_plank"]["false_acceptance_count"] == 1
    assert ev["ooc_by_group"]["other_ooc"]["false_acceptance_count"] == 0
    assert ev["unknown_vs_ask"]["total_75"] == {"predict": 2, "abstain_unknown": 1, "defer_ambiguous": 1, "failure": 0}
    pv = ev["paired_vs_saved_a_v2"]
    assert pv["known_fixed_vs_saved_a_v2"]["plank_case_ids"] == ["h1_case_01"]
    assert pv["known_broken_vs_saved_a_v2"]["squat_case_ids"] == ["h1_case_02"]
    assert len(pv["ooc_newly_false_accepted_vs_saved_a_v2"]["side_plank"]) == 1
    assert pv["ooc_newly_false_accepted_vs_saved_a_v2"]["other_ooc"] == []
