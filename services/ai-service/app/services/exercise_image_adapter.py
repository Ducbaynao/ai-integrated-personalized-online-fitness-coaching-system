"""Isolated EfficientNet-B0 exercise image classification adapter (IMG-04).

Torch, torchvision, and Pillow are imported lazily inside load/preprocess/predict
so existing AI Service and agent features do not load vision dependencies when
`ai_exercise_image_enabled` is False.
"""

from __future__ import annotations

import hashlib
import importlib
import io
import json
import threading
from pathlib import Path
from typing import Any

EXPECTED_ARCHITECTURE = "efficientnet_b0"
EXPECTED_IMAGE_SIZE = 224
EXPECTED_LABELS: tuple[str, ...] = (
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
EXPECTED_PREPROCESS: dict[str, Any] = {
    "mode": "RGB",
    "exif_transpose": True,
    "resize": "preserve aspect ratio and pad to 224 square",
    "fill": [0, 0, 0],
    "interpolation": "bilinear",
    "mean": [0.485, 0.456, 0.406],
    "std": [0.229, 0.224, 0.225],
}
REQUIRED_BUNDLE_FILES: tuple[str, ...] = (
    "SHA256SUMS.json",
    "best_model.pt",
    "labels.json",
    "preprocess.json",
    "run_config.json",
)


class ExerciseImageAdapterError(RuntimeError):
    """Explicit failure raised by the exercise image adapter (never falls back to simulated)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1048576), b""):
            digest.update(chunk)
    return digest.hexdigest()


class ExerciseImageAdapter:
    """Process-scoped adapter for IMAGE-001 EfficientNet-B0 CPU/GPU inference."""

    def __init__(
        self,
        bundle_dir: Path | str,
        *,
        device: str = "cpu",
        expected_model_sha256: str | None = None,
        model_version: str = "IMAGE-001",
    ) -> None:
        if device not in ("cpu", "cuda"):
            raise ExerciseImageAdapterError(
                "INVALID_DEVICE",
                f"Unsupported device '{device}'; expected 'cpu' or 'cuda'.",
            )
        self.bundle_dir = Path(bundle_dir)
        self.device = device
        self.expected_model_sha256 = (
            expected_model_sha256.strip().lower() if expected_model_sha256 else None
        )
        self.model_version = model_version
        self._lock = threading.Lock()
        self._model: Any = None
        self._labels: list[str] = []
        self._preprocess: dict[str, Any] = {}
        self._model_sha256: str = ""
        self._load_count: int = 0

    @property
    def is_loaded(self) -> bool:
        return self._model is not None

    @property
    def load_count(self) -> int:
        return self._load_count

    @property
    def model_sha256(self) -> str:
        return self._model_sha256

    @property
    def labels(self) -> tuple[str, ...]:
        return tuple(self._labels)

    def load(self) -> None:
        """Verify bundle integrity/config and load weights once per adapter instance."""
        if self._model is not None:
            return
        with self._lock:
            if self._model is not None:
                return
            self._load_locked()

    def _validate_bundle_metadata(self) -> tuple[list[str], dict[str, Any], str]:
        root = self.bundle_dir.resolve()
        if not root.exists() or not root.is_dir():
            raise ExerciseImageAdapterError(
                "BUNDLE_MISSING",
                f"Exercise image bundle directory does not exist: {root}",
            )

        for filename in REQUIRED_BUNDLE_FILES:
            candidate = (root / filename).resolve()
            if candidate.parent != root or not candidate.is_file():
                raise ExerciseImageAdapterError(
                    "BUNDLE_MISSING",
                    f"Required bundle file is missing: {filename}",
                )

        try:
            sums = json.loads((root / "SHA256SUMS.json").read_text(encoding="utf-8"))
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                f"Failed to parse SHA256SUMS.json: {exc}",
            ) from exc

        if not isinstance(sums, dict):
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                "SHA256SUMS.json must be a JSON object.",
            )

        for filename in ("best_model.pt", "labels.json", "preprocess.json", "run_config.json"):
            expected_digest = sums.get(filename)
            if not isinstance(expected_digest, str) or not expected_digest:
                raise ExerciseImageAdapterError(
                    "BUNDLE_HASH_MISMATCH",
                    f"SHA256SUMS.json is missing digest for {filename}.",
                )
            actual_digest = _sha256_file(root / filename)
            if actual_digest != expected_digest.lower():
                raise ExerciseImageAdapterError(
                    "BUNDLE_HASH_MISMATCH",
                    f"SHA-256 mismatch for {filename}: expected {expected_digest}, got {actual_digest}.",
                )

        model_sha256 = _sha256_file(root / "best_model.pt")
        if self.expected_model_sha256 and model_sha256 != self.expected_model_sha256:
            raise ExerciseImageAdapterError(
                "BUNDLE_HASH_MISMATCH",
                f"Model SHA-256 mismatch: expected {self.expected_model_sha256}, got {model_sha256}.",
            )

        try:
            labels = json.loads((root / "labels.json").read_text(encoding="utf-8"))
            preprocess = json.loads((root / "preprocess.json").read_text(encoding="utf-8"))
            run_config = json.loads((root / "run_config.json").read_text(encoding="utf-8"))
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                f"Failed to parse bundle JSON metadata: {exc}",
            ) from exc

        if run_config.get("architecture") != EXPECTED_ARCHITECTURE:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                f"Unexpected architecture: {run_config.get('architecture')!r}.",
            )
        if not isinstance(labels, list) or tuple(labels) != EXPECTED_LABELS:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                "labels.json does not match the frozen 22-label order.",
            )
        if run_config.get("labels") != labels:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                "run_config.json labels do not match labels.json.",
            )
        if preprocess != EXPECTED_PREPROCESS or run_config.get("preprocess") != preprocess:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                "preprocess.json does not match frozen EXIF/RGB/pad-224/ImageNet config.",
            )
        classifier_cfg = run_config.get("classifier") or {}
        if classifier_cfg.get("image_size") != EXPECTED_IMAGE_SIZE:
            raise ExerciseImageAdapterError(
                "CONFIG_MISMATCH",
                f"Unexpected classifier image_size: {classifier_cfg.get('image_size')!r}.",
            )

        return labels, preprocess, model_sha256

    def _import_vision_runtime(self) -> tuple[Any, Any]:
        try:
            torch = importlib.import_module("torch")
            torchvision_models = importlib.import_module("torchvision.models")
            importlib.import_module("PIL.Image")
            importlib.import_module("torchvision.transforms.functional")
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "RUNTIME_DEPENDENCY_MISSING",
                f"Vision runtime dependencies (torch/torchvision/pillow) unavailable: {exc}",
            ) from exc
        return torch, torchvision_models

    def _load_locked(self) -> None:
        labels, preprocess, model_sha256 = self._validate_bundle_metadata()
        torch, torchvision_models = self._import_vision_runtime()

        if self.device == "cuda" and not torch.cuda.is_available():
            raise ExerciseImageAdapterError(
                "INVALID_DEVICE",
                "CUDA is not available in this runtime; configure cpu.",
            )

        weights_path = self.bundle_dir.resolve() / "best_model.pt"
        try:
            # Never download pretrained weights; load local state_dict only.
            net = torchvision_models.efficientnet_b0(weights=None)
            net.classifier[1] = torch.nn.Linear(net.classifier[1].in_features, len(labels))
            net = net.to(self.device)
            state_dict = torch.load(weights_path, map_location=self.device, weights_only=True)
            net.load_state_dict(state_dict)
            net.eval()
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "MODEL_LOAD_FAILED",
                f"Failed to load EfficientNet-B0 weights from {weights_path}: {exc}",
            ) from exc

        self._labels = labels
        self._preprocess = preprocess
        self._model_sha256 = model_sha256
        self._model = net
        self._load_count += 1

    def preprocess_image_bytes(self, image_bytes: bytes) -> Any:
        """Apply bundle-identical EXIF transpose, RGB, aspect-ratio pad 224, and ImageNet norm."""
        if not image_bytes:
            raise ExerciseImageAdapterError("INVALID_IMAGE", "Image payload is empty.")
        if not self._preprocess:
            self.load()

        try:
            pil_image = importlib.import_module("PIL.Image")
            pil_ops = importlib.import_module("PIL.ImageOps")
            tv_functional = importlib.import_module("torchvision.transforms.functional")
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "RUNTIME_DEPENDENCY_MISSING",
                f"Vision preprocessing dependencies unavailable: {exc}",
            ) from exc

        try:
            with pil_image.open(io.BytesIO(image_bytes)) as raw:
                rgb = pil_ops.exif_transpose(raw).convert(self._preprocess["mode"])
            padded = pil_ops.pad(
                rgb,
                (EXPECTED_IMAGE_SIZE, EXPECTED_IMAGE_SIZE),
                method=pil_image.Resampling.BILINEAR,
                color=tuple(self._preprocess["fill"]),
            )
            tensor = tv_functional.to_tensor(padded)
            return tv_functional.normalize(
                tensor,
                self._preprocess["mean"],
                self._preprocess["std"],
            )
        except ExerciseImageAdapterError:
            raise
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "INVALID_IMAGE",
                f"Failed to decode or preprocess image: {exc}",
            ) from exc

    def predict_bytes(self, image_bytes: bytes) -> dict[str, Any]:
        """Run inference on image bytes and return top 3 uncalibrated softmax candidates."""
        if not self.is_loaded:
            self.load()

        torch = importlib.import_module("torch")
        image_sha256 = hashlib.sha256(image_bytes).hexdigest()
        tensor = self.preprocess_image_bytes(image_bytes)

        try:
            with torch.no_grad():
                scores = self._model(tensor[None].to(self.device)).softmax(1).cpu()
            if not torch.isfinite(scores).all():
                raise ExerciseImageAdapterError(
                    "INFERENCE_FAILED",
                    "Model produced non-finite softmax scores.",
                )
            values, indices = scores[0].topk(min(3, len(self._labels)))
        except ExerciseImageAdapterError:
            raise
        except Exception as exc:
            raise ExerciseImageAdapterError(
                "INFERENCE_FAILED",
                f"Inference failed: {exc}",
            ) from exc

        top3 = [
            {"label": self._labels[int(idx)], "score": float(val)}
            for val, idx in zip(values, indices)
        ]
        return {
            "modelVersion": self.model_version,
            "modelSha256": self._model_sha256,
            "architecture": EXPECTED_ARCHITECTURE,
            "device": self.device,
            "imageSha256": image_sha256,
            "prediction": top3[0]["label"],
            "top3": top3,
            "scoreType": "uncalibrated_softmax",
            "unknownDetectionEvaluated": False,
            "limitations": [
                "uncalibrated_softmax_not_accuracy_probability",
                "closed_set_22_labels_only",
                "unknown_detection_not_evaluated",
            ],
        }


def create_exercise_image_adapter_from_settings(settings_obj: Any) -> ExerciseImageAdapter:
    """Construct an ExerciseImageAdapter from Settings; fail clearly if unconfigured."""
    bundle_dir = str(getattr(settings_obj, "exercise_image_bundle_dir", "") or "").strip()
    if not bundle_dir:
        raise ExerciseImageAdapterError(
            "MODEL_NOT_CONFIGURED",
            "EXERCISE_IMAGE_BUNDLE_DIR must be set when AI_EXERCISE_IMAGE_ENABLED=true.",
        )
    device = str(getattr(settings_obj, "exercise_image_device", "cpu") or "cpu").strip()
    expected_sha = getattr(settings_obj, "exercise_image_expected_model_sha256", None)
    model_version = str(
        getattr(settings_obj, "exercise_image_model_version", "IMAGE-001") or "IMAGE-001"
    )
    return ExerciseImageAdapter(
        bundle_dir=Path(bundle_dir),
        device=device,
        expected_model_sha256=expected_sha,
        model_version=model_version,
    )
