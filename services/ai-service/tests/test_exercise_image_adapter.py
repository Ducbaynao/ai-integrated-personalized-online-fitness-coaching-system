from __future__ import annotations

import hashlib
import importlib.util
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app
from app.services.exercise_image_adapter import (
    EXPECTED_LABELS,
    EXPECTED_PREPROCESS,
    ExerciseImageAdapter,
    ExerciseImageAdapterError,
    create_exercise_image_adapter_from_settings,
)

LOCAL_BUNDLE_DIR = Path(r"C:\Users\Admin\Downloads\IMAGE-001_model_bundle")
LOCAL_SMOKE_IMAGE = Path(r"C:\Users\Admin\Downloads\images (2).jpg")


def _has_vision_runtime() -> bool:
    return (
        importlib.util.find_spec("torch") is not None
        and importlib.util.find_spec("torchvision") is not None
        and importlib.util.find_spec("PIL") is not None
    )


def _write_valid_fake_bundle(
    root: Path,
    *,
    labels: list[str] | None = None,
    preprocess: dict | None = None,
    architecture: str = "efficientnet_b0",
    corrupt_weights_hash: bool = False,
) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    labels_data = labels if labels is not None else list(EXPECTED_LABELS)
    preprocess_data = preprocess if preprocess is not None else dict(EXPECTED_PREPROCESS)
    run_config_data = {
        "architecture": architecture,
        "labels": labels_data,
        "preprocess": preprocess_data,
        "classifier": {"image_size": 224},
    }

    (root / "best_model.pt").write_bytes(b"fake-weights-payload")
    (root / "labels.json").write_text(json.dumps(labels_data), encoding="utf-8")
    (root / "preprocess.json").write_text(json.dumps(preprocess_data), encoding="utf-8")
    (root / "run_config.json").write_text(json.dumps(run_config_data), encoding="utf-8")

    sums = {
        name: hashlib.sha256((root / name).read_bytes()).hexdigest()
        for name in ("best_model.pt", "labels.json", "preprocess.json", "run_config.json")
    }
    if corrupt_weights_hash:
        sums["best_model.pt"] = "0" * 64
    (root / "SHA256SUMS.json").write_text(json.dumps(sums), encoding="utf-8")
    return root


def test_default_disabled_does_not_import_torch() -> None:
    assert settings.ai_exercise_image_enabled is False
    with TestClient(app) as client:
        response = client.get("/health")
        assert response.status_code == 200
        assert app.state.exercise_image_recognizer is None
    if not _has_vision_runtime():
        assert "torch" not in sys.modules
        assert "torchvision" not in sys.modules


def test_enabled_uses_llm_vision_not_image001_bundle(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "ai_exercise_image_enabled", True)
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert app.state.exercise_image_recognizer is not None
        assert not isinstance(app.state.exercise_image_recognizer, ExerciseImageAdapter)


def test_missing_bundle_directory_fails_clearly(tmp_path: Path) -> None:
    adapter = ExerciseImageAdapter(tmp_path / "does-not-exist", device="cpu")
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.load()
    assert exc_info.value.code == "BUNDLE_MISSING"


def test_missing_required_file_fails_clearly(tmp_path: Path) -> None:
    bundle = _write_valid_fake_bundle(tmp_path / "bundle")
    (bundle / "best_model.pt").unlink()

    adapter = ExerciseImageAdapter(bundle, device="cpu")
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.load()
    assert exc_info.value.code == "BUNDLE_MISSING"


def test_hash_mismatch_fails_clearly(tmp_path: Path) -> None:
    bundle = _write_valid_fake_bundle(tmp_path / "bundle", corrupt_weights_hash=True)
    adapter = ExerciseImageAdapter(bundle, device="cpu")
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.load()
    assert exc_info.value.code == "BUNDLE_HASH_MISMATCH"


def test_label_order_mismatch_fails_clearly(tmp_path: Path) -> None:
    swapped = list(EXPECTED_LABELS)
    swapped[0], swapped[1] = swapped[1], swapped[0]
    bundle = _write_valid_fake_bundle(tmp_path / "bundle", labels=swapped)

    adapter = ExerciseImageAdapter(bundle, device="cpu")
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.load()
    assert exc_info.value.code == "CONFIG_MISMATCH"


def test_preprocess_mismatch_fails_clearly(tmp_path: Path) -> None:
    bad_preprocess = dict(EXPECTED_PREPROCESS)
    bad_preprocess["exif_transpose"] = False
    bundle = _write_valid_fake_bundle(tmp_path / "bundle", preprocess=bad_preprocess)

    adapter = ExerciseImageAdapter(bundle, device="cpu")
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.load()
    assert exc_info.value.code == "CONFIG_MISMATCH"


def test_missing_runtime_dependency_fails_without_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    bundle = _write_valid_fake_bundle(tmp_path / "bundle")
    adapter = ExerciseImageAdapter(bundle, device="cpu")

    def fake_import_module(name: str):
        raise ImportError(f"No module named '{name}'")

    monkeypatch.setattr("app.services.exercise_image_adapter.importlib.import_module", fake_import_module)
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.load()
    assert exc_info.value.code == "RUNTIME_DEPENDENCY_MISSING"


def test_empty_image_bytes_rejected(tmp_path: Path) -> None:
    adapter = ExerciseImageAdapter(tmp_path / "bundle", device="cpu")
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        adapter.predict_bytes(b"")
    assert exc_info.value.code in ("INVALID_IMAGE", "BUNDLE_MISSING")


def test_invalid_device_rejected(tmp_path: Path) -> None:
    with pytest.raises(ExerciseImageAdapterError) as exc_info:
        ExerciseImageAdapter(tmp_path / "bundle", device="tpu")
    assert exc_info.value.code == "INVALID_DEVICE"


@pytest.mark.skipif(
    not (_has_vision_runtime() and LOCAL_BUNDLE_DIR.exists() and LOCAL_SMOKE_IMAGE.exists()),
    reason="Requires local vision runtime (torch/torchvision/pillow), bundle, and smoke image",
)
def test_real_cpu_parity_with_bundle() -> None:
    spec = importlib.util.spec_from_file_location(
        "bundle_inference_example", LOCAL_BUNDLE_DIR / "inference_example.py"
    )
    assert spec is not None and spec.loader is not None
    bundle_mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bundle_mod)

    bundle_result = bundle_mod.predict(LOCAL_SMOKE_IMAGE, LOCAL_BUNDLE_DIR, device="cpu")

    spec_pipe = importlib.util.spec_from_file_location(
        "bundle_image_pipeline", LOCAL_BUNDLE_DIR / "image_pipeline.py"
    )
    assert spec_pipe is not None and spec_pipe.loader is not None
    pipe_mod = importlib.util.module_from_spec(spec_pipe)
    sys.modules[spec_pipe.name] = pipe_mod
    spec_pipe.loader.exec_module(pipe_mod)
    expected_tensor = pipe_mod.image_tensor(LOCAL_SMOKE_IMAGE)

    cfg = SimpleNamespace(
        exercise_image_bundle_dir=str(LOCAL_BUNDLE_DIR),
        exercise_image_device="cpu",
        exercise_image_expected_model_sha256=bundle_result["model_sha256"],
        exercise_image_model_version="IMAGE-001",
    )
    adapter = create_exercise_image_adapter_from_settings(cfg)
    adapter.load()
    assert adapter.load_count == 1

    raw_bytes = LOCAL_SMOKE_IMAGE.read_bytes()
    actual_tensor = adapter.preprocess_image_bytes(raw_bytes)
    assert float((actual_tensor - expected_tensor).abs().max().item()) == 0.0

    adapter_result = adapter.predict_bytes(raw_bytes)
    assert adapter.load_count == 1
    assert adapter_result["modelSha256"] == bundle_result["model_sha256"]
    assert adapter_result["imageSha256"] == bundle_result["photo_sha256"]
    assert adapter_result["scoreType"] == "uncalibrated_softmax"
    assert adapter_result["unknownDetectionEvaluated"] is False
    assert adapter_result["prediction"] == bundle_result["prediction"]
    assert len(adapter_result["top3"]) == 3
    for actual_item, expected_item in zip(adapter_result["top3"], bundle_result["top3"]):
        assert actual_item["label"] == expected_item["label"]
        assert abs(actual_item["score"] - expected_item["score"]) < 1e-6
