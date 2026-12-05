"""Offline Cohort 2 Dev collection workspace, capture/labeling guide, template manifest, and intake scanner.

Hard boundaries:
- Never downloads external images, runs models, or calls paid APIs.
- Keeps raw images and private consent/person mapping outside Git.
- Never uses model/LLM predictions as ground truth.
- Marks train provenance as UNKNOWN when no train manifest is supplied.
- Enforces group-coherent splits (all items sharing person_code/source_group/perceptual cluster stay together).
"""

from __future__ import annotations

import argparse
import collections
import csv
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

_TOOLS_DIR = Path(__file__).resolve().parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

import exercise_image_benchmark as bench
import prepare_fitness_coco_dev as coco_prep

COHORT2_SPEC_VERSION = "cohort2-dev-collection-v1"
DEFAULT_EXTERNAL_ROOT = Path(r"D:\Projects\cohort2-dev-collection-20261202")
DEFAULT_REPO_REPORT_DIR = Path("reports/evaluation/exercise-image/cohort2-dev-collection-20261202")

USER_CONFIRMED_KNOWN_70_PILOT: frozenset[str] = frozenset({"plank", "squat"})
USER_CONFIRMED_OOC_70_PILOT: frozenset[str] = frozenset(
    {
        "OUT_OF_CATALOG:side_plank",
        "OUT_OF_CATALOG:child_pose",
        "OUT_OF_CATALOG:cobra_pose",
        "OUT_OF_CATALOG:superman",
    }
)

FORBIDDEN_PREDICTION_COLUMNS: frozenset[str] = frozenset(
    {
        "predicted_label",
        "prediction",
        "model_prediction",
        "b_top1",
        "b_top3",
        "h1_decision",
        "a_v2_decision",
        "model_score",
        "softmax_score",
        "top1_score",
        "top3",
    }
)

_EMAIL_OR_PII_RE = re.compile(r"(@|https?://|\\users\\|/users/|/home/)", re.IGNORECASE)
_IMAGE_EXTS: frozenset[str] = frozenset({".jpg", ".jpeg", ".png"})

OOC_SUBFOLDERS: dict[str, dict[str, Any]] = {
    "side-plank": {
        "gt_prefix": "OUT_OF_CATALOG:side_plank",
        "target_count": 15,
        "wave": "WAVE_1",
        "provenance_tag": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
        "notes": "Lateral plank on one forearm or straight arm (left/right, hip/raised arm, front/oblique).",
    },
    "gym-near-variants/lunges-split-squat": {
        "gt_prefix": "OUT_OF_CATALOG:lunges_or_split_squat",
        "target_count": 4,
        "wave": "WAVE_1",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Forward/reverse lunges, walking lunges, Bulgarian split squat (distinct from squat).",
    },
    "gym-near-variants/leg-press-wall-sit": {
        "gt_prefix": "OUT_OF_CATALOG:leg_press_or_wall_sit",
        "target_count": 3,
        "wave": "WAVE_1",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Leg press machine, hack squat, wall sit (distinct from squat & leg extension).",
    },
    "gym-near-variants/dumbbell-cable-fly": {
        "gt_prefix": "OUT_OF_CATALOG:dumbbell_or_cable_fly",
        "target_count": 3,
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Dumbbell chest fly / standing cable fly (distinct from chest fly machine).",
    },
    "gym-near-variants/floor-machine-chest-press": {
        "gt_prefix": "OUT_OF_CATALOG:floor_or_machine_chest_press",
        "target_count": 3,
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Seated machine chest press / floor press (verify specialist convention vs bench press).",
    },
    "gym-near-variants/kettlebell-swing-good-morning": {
        "gt_prefix": "OUT_OF_CATALOG:kettlebell_swing_or_good_morning",
        "target_count": 3,
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Hinge OOC variants near deadlift / romanian deadlift.",
    },
    "gym-near-variants/glute-bridge-back-extension": {
        "gt_prefix": "OUT_OF_CATALOG:glute_bridge_or_back_extension",
        "target_count": 2,
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Floor glute bridge (no bench) and 45-deg/horizontal back extension.",
    },
    "gym-near-variants/dumbbell-cable-preacher-curl": {
        "gt_prefix": "OUT_OF_CATALOG:dumbbell_cable_or_preacher_curl",
        "target_count": 2,
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Supinated dumbbell curl, cable curl, preacher curl (distinct from barbell biceps curl & hammer curl).",
    },
    "gym-near-variants/chin-up-inverted-row": {
        "gt_prefix": "OUT_OF_CATALOG:chin_up_or_inverted_row",
        "target_count": 2,
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Supinated chin-up / TRX or bar inverted row (specialist boundary vs pull up).",
    },
    "gym-near-variants/seated-cable-bent-over-row": {
        "gt_prefix": "OUT_OF_CATALOG:seated_cable_or_bent_over_row",
        "target_count": 2,
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Seated cable row, bent-over barbell/dumbbell row (distinct from t bar row).",
    },
    "gym-near-variants/bicycle-crunch-mountain-climber": {
        "gt_prefix": "OUT_OF_CATALOG:bicycle_crunch_or_mountain_climber",
        "target_count": 1,
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Core/mat OOC near plank / russian twist / leg raises.",
    },
    "yoga-mat-non-catalog/child-pose": {
        "gt_prefix": "OUT_OF_CATALOG:child_pose",
        "target_count": 0,
        "wave": "WAVE_1_OPTIONAL",
        "provenance_tag": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
        "notes": "Optional extra multi-source samples outside fitness.v1i.coco.",
    },
    "yoga-mat-non-catalog/cobra-pose": {
        "gt_prefix": "OUT_OF_CATALOG:cobra_pose",
        "target_count": 0,
        "wave": "WAVE_1_OPTIONAL",
        "provenance_tag": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
        "notes": "Optional extra multi-source samples outside fitness.v1i.coco.",
    },
    "yoga-mat-non-catalog/superman": {
        "gt_prefix": "OUT_OF_CATALOG:superman",
        "target_count": 0,
        "wave": "WAVE_1_OPTIONAL",
        "provenance_tag": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
        "notes": "Optional extra multi-source samples outside fitness.v1i.coco.",
    },
    "non-exercise-idle": {
        "gt_prefix": "OUT_OF_CATALOG:non_exercise_idle",
        "target_count": 0,
        "wave": "WAVE_3_OPTIONAL",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "notes": "Empty gym equipment, resting/standing person not performing an exercise.",
    },
}

AMBIGUOUS_SUBFOLDERS: dict[str, dict[str, Any]] = {
    "motion-blur-low-light": {
        "evaluability": "UNREADABLE",
        "target_count": 4,
        "wave": "WAVE_1",
        "notes": "Severe motion blur or very dark lighting preventing confident identification.",
    },
    "heavy-occlusion": {
        "evaluability": "AMBIGUOUS",
        "target_count": 4,
        "wave": "WAVE_1",
        "notes": "Plates, rack, or bystanders occlude key joints/equipment.",
    },
    "hidden-bench-angle": {
        "evaluability": "AMBIGUOUS",
        "target_count": 3,
        "wave": "WAVE_2",
        "notes": "Head-on/foot-on bench press shot where bench backrest angle (flat/incline/decline) is hidden.",
    },
    "high-plank-vs-pushup-unclear": {
        "evaluability": "AMBIGUOUS",
        "target_count": 3,
        "wave": "WAVE_1",
        "notes": "Static high plank vs top/mid push-up indistinguishable in a single frame.",
    },
    "extreme-crop": {
        "evaluability": "AMBIGUOUS",
        "target_count": 2,
        "wave": "WAVE_3",
        "notes": "Body or equipment cropped so the primary exercise cannot be verified.",
    },
    "multi-person-conflicting": {
        "evaluability": "AMBIGUOUS",
        "target_count": 2,
        "wave": "WAVE_3",
        "notes": "Multiple people performing different exercises in the same frame.",
    },
    "collage-multi-frame": {
        "evaluability": "AMBIGUOUS",
        "target_count": 2,
        "wave": "WAVE_3",
        "notes": "Split-screen or collage combining multiple exercise poses.",
    },
}

WAVE_PLAN: list[dict[str, Any]] = [
    {
        "wave_id": "WAVE_1",
        "title": "Đợt 1 — Core sàn (`plank`/`side_plank`/`push-up`), `squat` (có & không tạ) + `ASK` nền",
        "priority": "P0 (bắt đầu trước)",
        "known_classes": ["plank", "push-up", "squat"],
        "known_target": 30,
        "ooc_targets": ["side-plank (15)", "lunges-split-squat (4)", "leg-press-wall-sit (3)"],
        "ooc_target_total": 22,
        "ambiguous_targets": ["high-plank-vs-pushup-unclear (3)", "heavy-occlusion (4)", "motion-blur-low-light (4)"],
        "ambiguous_target_total": 11,
        "total_target": 63,
        "focus": [
            "Plank phủ đủ góc chính diện/45°/ngang trái-phải (kể cả ngang che 1 phần tay xa) + forearm & static high plank.",
            "Side plank đa góc trái/phải, cẳng tay & bàn tay thẳng, tay trên chống hông hoặc giơ cao.",
            "Squat tách tối thiểu 3 bodyweight + 3 goblet/DB + 4 barbell back/front squat.",
            "Thu thập 11 ảnh mờ/che khuất/high-plank vs push-up cần ASK ngay từ đợt 1.",
        ],
    },
    {
        "wave_id": "WAVE_2",
        "title": "Đợt 2 — Các cặp tạ/máy dễ nhầm (Bench 3 góc, Hinge, Curl, Vertical Pull, Fly/Tricep)",
        "priority": "P1",
        "known_classes": [
            "bench press",
            "incline bench press",
            "decline bench press",
            "deadlift",
            "romanian deadlift",
            "barbell biceps curl",
            "hammer curl",
            "lat pulldown",
            "pull up",
            "chest fly machine",
            "tricep dips",
            "tricep pushdown",
        ],
        "known_target": 120,
        "ooc_targets": [
            "dumbbell-cable-fly (3)",
            "floor-machine-chest-press (3)",
            "kettlebell-swing-good-morning (3)",
            "dumbbell-cable-preacher-curl (2)",
            "chin-up-inverted-row (2)",
        ],
        "ooc_target_total": 13,
        "ambiguous_targets": ["hidden-bench-angle (3)"],
        "ambiguous_target_total": 3,
        "total_target": 136,
        "focus": [
            "Mỗi cặp dễ nhầm chốt trước câu hỏi ranh giới với 2 chuyên gia thể hình.",
            "Bench 3 góc phải thấy rõ độ nghiêng lưng ghế cho KNOWN; ảnh trực diện che lưng ghế đưa vào hidden-bench-angle (ASK).",
            "Deadlift vs RDL bảo đảm nhìn rõ vị trí tạ (sàn/ống chân dưới vs giữa đùi-cẳng) và góc gối.",
        ],
    },
    {
        "wave_id": "WAVE_3",
        "title": "Đợt 3 — Phủ đủ 7 lớp Known còn lại + OOC/ASK bù khuyết đạt 280 ảnh Dev",
        "priority": "P2",
        "known_classes": [
            "hip thrust",
            "lateral raise",
            "leg extension",
            "leg raises",
            "russian twist",
            "shoulder press",
            "t bar row",
        ],
        "known_target": 70,
        "ooc_targets": [
            "glute-bridge-back-extension (2)",
            "seated-cable-bent-over-row (2)",
            "bicycle-crunch-mountain-climber (1)",
        ],
        "ooc_target_total": 5,
        "ambiguous_targets": ["extreme-crop (2)", "multi-person-conflicting (2)", "collage-multi-frame (2)"],
        "ambiguous_target_total": 6,
        "total_target": 81,
        "focus": [
            "Hoàn tất đủ 22 lớp Known (10 ảnh/lớp = 220), 40 OOC, 20 Ambiguous/Unreadable = 280 ảnh Cohort 2 Dev.",
            "Kiểm tra độ phủ tối thiểu >= 5 person_code/source_group độc lập mỗi lớp, tỷ lệ khung hình tự nhiên (không 640x640 Stretch).",
            "CHƯA thu thập/mở verification holdout trong bước này; hoàn tất và khóa Dev trước.",
        ],
    },
]

KNOWN_BOUNDARY_DETAILS: dict[str, dict[str, Any]] = {
    "plank": {
        "wave": "WAVE_1",
        "provenance_tag": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
        "definition": "Cơ thể nằm sấp (prone), mặt/ngực/bụng/mũi chân hướng xuống sàn, thân thẳng giữ tĩnh trên 2 cẳng tay (forearm) hoặc 2 bàn tay (static high plank); gồm cả góc ngang che khuất một phần tay xa.",
        "exclude": "side plank (OOC), push-up (khuỷu gập/đẩy), cobra pose, child pose, superman.",
    },
    "squat": {
        "wave": "WAVE_1",
        "provenance_tag": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
        "definition": "Gập hông/gối hai chân cân bằng; gồm bodyweight squat, goblet/dumbbell squat và barbell back/front squat.",
        "exclude": "lunges, split squat, leg press, wall sit (OOC).",
    },
    "push-up": {
        "wave": "WAVE_1",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Nằm sấp chống 2 bàn tay, khuỷu tay gập hoặc đang ở biên độ hạ/đẩy ngực rõ rệt.",
        "exclude": "forearm plank, static high plank rõ; nếu static high plank vs push-up không phân biệt được -> AMBIGUOUS (ASK).",
    },
    "bench press": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Đẩy ngực trên ghế phẳng (~0 độ) thấy rõ lưng ghế phẳng.",
        "exclude": "incline/decline bench press; floor press / machine chest press (cần specialist chốt OOC hay gộp); góc che độ nghiêng ghế -> ASK.",
    },
    "incline bench press": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Đẩy ngực trên ghế dốc lên (~15-45 độ) nhìn rõ độ dốc lưng ghế.",
        "exclude": "flat bench press, shoulder press ngồi thẳng ~90 độ; góc che độ nghiêng -> ASK.",
    },
    "decline bench press": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Đẩy ngực trên ghế dốc đầu xuống thấp hơn hông, thấy rõ độ dốc.",
        "exclude": "flat bench press; góc che độ nghiêng -> ASK.",
    },
    "deadlift": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Conventional hoặc sumo deadlift: tạ đặt sàn hoặc gối gập sâu ngang đùi dưới/ống chân dưới.",
        "exclude": "romanian deadlift (RDL), kettlebell swing, good morning.",
    },
    "romanian deadlift": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Hip hinge với gối gần thẳng/gập rất nhẹ, hông đẩy sau, tạ giữ lơ lửng giữa đùi và ống chân.",
        "exclude": "conventional/sumo deadlift, good morning.",
    },
    "barbell biceps curl": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Cuốn tay trước bằng thanh đòn thẳng hoặc thanh EZ với lòng bàn tay ngửa (supinated).",
        "exclude": "hammer curl; dumbbell supinated curl / cable curl / preacher curl (cần specialist chốt ranh giới OOC).",
    },
    "hammer curl": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Cuốn tay trước bằng tạ đơn cầm trung tính (lòng bàn tay hướng vào thân/nhau).",
        "exclude": "barbell biceps curl, dumbbell supinated curl.",
    },
    "lat pulldown": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Ngồi máy kéo cáp xô từ trên xuống.",
        "exclude": "pull up, seated cable row.",
    },
    "pull up": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Treo toàn thân trên xà đơn kéo người lên (overhand/pronated; chin-up supinated cần specialist chốt quy ước).",
        "exclude": "lat pulldown, inverted row.",
    },
    "chest fly machine": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Ngồi máy ép ngực (pec-deck / machine fly).",
        "exclude": "dumbbell fly, cable fly (OOC).",
    },
    "tricep dips": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Chống tay trên xà kép hoặc mép ghế hạ thân gập khuỷu.",
        "exclude": "tricep pushdown, push-up.",
    },
    "tricep pushdown": {
        "wave": "WAVE_2",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Đứng kéo thanh/dây cáp từ trên xuống duỗi khuỷu tay sau.",
        "exclude": "tricep dips, overhead tricep extension (OOC), lat pulldown.",
    },
    "hip thrust": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Lưng trên tựa ghế đẩy hông lên (thường có thanh đòn/tạ đặt hông).",
        "exclude": "glute bridge nằm sàn không tựa ghế (OOC).",
    },
    "lateral raise": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Nâng tạ giang hai tay ngang vai.",
        "exclude": "front raise (OOC), shoulder press.",
    },
    "leg extension": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Ngồi máy đá duỗi gối tập đùi trước.",
        "exclude": "leg curl, leg press (OOC).",
    },
    "leg raises": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Treo xà/tựa cẳng tay hoặc nằm sàn nâng thẳng hai chân (specialist chốt phạm vi hanging vs lying).",
        "exclude": "crunch, russian twist.",
    },
    "russian twist": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Ngồi giữ thân ngả sau xoay thân hai bên (có hoặc không tạ).",
        "exclude": "bicycle crunch (OOC), sit-up.",
    },
    "shoulder press": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Đẩy tạ qua đầu theo phương thẳng đứng (barbell/dumbbell/machine, ngồi tựa thẳng hoặc đứng).",
        "exclude": "incline bench press, lateral raise.",
    },
    "t bar row": {
        "wave": "WAVE_3",
        "provenance_tag": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
        "definition": "Kéo thanh T-bar hoặc landmine gắn một đầu.",
        "exclude": "bent-over barbell/dumbbell row, seated cable row (OOC).",
    },
}


def _label_slug(label: str) -> str:
    return label.strip().lower().replace(" ", "-")


def _dhash_pair_if_pil_available(img_path: Path) -> tuple[str | None, str | None, int | None, int | None]:
    """Compute dimensions and optional 64-bit dHash hex pair when Pillow is installed."""
    try:
        from PIL import Image, ImageOps
    except ImportError:
        raw = img_path.read_bytes()
        try:
            w, h = bench.read_jpeg_png_dimensions(raw)
        except ValueError:
            return None, None, None, None
        return None, None, w, h

    with Image.open(img_path) as im:
        im_norm = ImageOps.exif_transpose(im)
        w, h = im_norm.size
        d_orig, d_flip = coco_prep.compute_dhash_pair(im_norm)
        return f"{d_orig:016x}", f"{d_flip:016x}", w, h


def _validate_no_pii_or_prediction_columns(row: dict[str, Any], *, row_label: str) -> None:
    bad_cols = [c for c in row if str(c).strip().lower() in FORBIDDEN_PREDICTION_COLUMNS]
    if bad_cols:
        raise ValueError(
            f"{row_label}: forbidden model/LLM prediction columns present in ground-truth intake: {bad_cols}"
        )
    for key in ("person_code", "source_group", "protected_uri", "consent_reference"):
        val = str(row.get(key, "") or "")
        if _EMAIL_OR_PII_RE.search(val):
            raise ValueError(
                f"{row_label}: field {key!r} appears to contain PII/URL/host user path ({val!r}); keep PII outside Git/manifests."
            )


def _render_capture_and_labeling_guide() -> str:
    lines = [
        "# Hướng Dẫn Chụp & Gán Nhãn Cohort 2 Dev (`IMAGE-001-tax-v2-proposed`)",
        "",
        "> **Phạm vi:** Hướng dẫn thu thập **Cohort 2 Dev** (`280` ảnh mục tiêu: `220` Known 22 lớp + `40` OOC + `20` Ambiguous/Unreadable). **Chưa** thu thập hoặc mở **Verification Holdout**.  ",
        "> **Quy tắc bất biến:** **Không** dùng dự đoán `IMAGE-001` hoặc `H1` làm ground truth; **không** đưa tên thật/email/SĐT/link cá nhân vào manifest/report công khai; giữ `H1` và `IMAGE-001` nguyên trạng.",
        "",
        "---",
        "",
        "## 1. Phân biệt rõ mức xác nhận ranh giới theo taxonomy hiện tại",
        "",
        "| Ký hiệu trạng thái | Ý nghĩa | Lớp áp dụng hiện tại |",
        "|---|---|---|",
        "| `USER_CONFIRMED_BOUNDARY_ON_70_PILOT` | Ranh giới đã được user confirm trên pilot 70 ảnh (`AI review + user confirmation`, **chưa phải 2 chuyên gia độc lập**) | `plank`, `squat`, `OUT_OF_CATALOG:side_plank`, `child_pose`, `cobra_pose`, `superman` |",
        "| `PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW` | **CHƯA ĐƯỢC CHUYÊN GIA XÁC NHẬN** — đề xuất dev cần 2 chuyên gia thể hình rà soát & chốt trước khi đóng băng | **20 lớp Known còn lại** + toàn bộ cặp biến thể gym gần danh mục (`dumbbell/cable fly`, `lunges`, `glute bridge`, `chin-up`, `machine chest press`, `dumbbell curl`, ...) |",
        "",
        "---",
        "",
        "## 2. Quy chuẩn chụp / chọn ảnh & chống rò rỉ đáp án",
        "",
        "1. **Định dạng & tỷ lệ tự nhiên:** JPEG hoặc PNG `<= 10 MB`, giữ tỷ lệ gốc điện thoại (`3:4`, `4:3`, `9:16`, `16:9`). **Cấm** `640×640 Stretch` hoặc dán khung sáng nhân tạo kiểu Roboflow.",
        "2. **Độ đa dạng bắt buộc:** nhiều người tập (`person_code` ẩn danh riêng), nhiều góc (chính diện, chếch 45°, ngang trái/phải, hơi cao), bối cảnh gym thực tế & tại nhà, trang phục sáng/tối.",
        "3. **Không lộ đáp án:** tên file không cần giữ tên bài tập làm gợi ý cho model; loại bỏ ảnh có chữ/caption/watermark in tên bài tập.",
        "4. **Quyền xử lý (`consent_reference`) & ẩn danh:** mọi `person_code` phải có dòng tương ứng trong `private-metadata/person-consent-registry.csv` (lưu **ngoài Git**). Manifest và report chỉ ghi `person_code` ẩn danh (`P001`, `P002`, ...) và mã `consent_reference`, tuyệt đối không ghi tên thật/tài khoản.",
        "5. **Nhóm nguồn (`source_group`) đi cùng nhau:** nhiều frame từ cùng video hoặc cùng buổi chụp hoặc cặp ảnh lật gương (`dHash <= 6`) phải dùng chung `source_group` và **bắt buộc đi cùng nhau** khi chia tập (`dev` vs `holdout`).",
        "",
        "---",
        "",
        "## 3. Bảng ranh giới 22 lớp Known & đánh dấu mức xác nhận chuyên gia",
        "",
        "| # | Thư mục / Nhãn chuẩn | Đợt | Trạng thái xác nhận ranh giới | Định nghĩa & điểm phân biệt | Loại trừ bắt buộc |",
        "|---:|---|---|---|---|---|",
    ]
    for idx, label in enumerate(bench.CANONICAL_LABELS_22, start=1):
        d = KNOWN_BOUNDARY_DETAILS[label]
        badge = "✅ `USER_CONFIRMED (70-pilot)`" if d["provenance_tag"] == "USER_CONFIRMED_BOUNDARY_ON_70_PILOT" else "⚠️ **`CHƯA CHUYÊN GIA XÁC NHẬN` (`PROPOSED_DEV_ONLY`)**"
        lines.append(
            f"| {idx} | `known/{_label_slug(label)}/` (`{label}`) | {d['wave']} | {badge} | {d['definition']} | {d['exclude']} |"
        )

    lines.extend(
        [
            "",
            "---",
            "",
            "## 4. Quy chuẩn Out-of-Catalog (`OUT_OF_CATALOG`) & `ASK` (`AMBIGUOUS` / `UNREADABLE`)",
            "",
            "### A. `OUT_OF_CATALOG` (`ooc/`, mục tiêu `40` ảnh)",
            "- **Bắt buộc `side_plank` (`ooc/side-plank/`, mục tiêu `15`):** thân & hông xoay nghiêng sang một bên tì trên 1 cẳng tay hoặc 1 bàn tay. Tuyệt đối **không** gộp vào `plank`.",
            "- **Các bài gym gần 22 danh mục (`ooc/gym-near-variants/`, mục tiêu `25`):** `lunges / split squat`, `leg press / wall sit`, `dumbbell / cable fly`, `floor / machine chest press`, `kettlebell swing / good morning`, `glute bridge / back extension`, `dumbbell / cable / preacher curl`, `chin-up / inverted row`, `seated cable / bent-over row`, `bicycle crunch / mountain climber`. Lưu ý các ranh giới `machine chest press`, `chin-up`, `dumbbell supinated curl` đang là ⚠️ **`PROPOSED_DEV_ONLY — CHƯA CHUYÊN GIA XÁC NHẬN`**.",
            "",
            "### B. `AMBIGUOUS` / `UNREADABLE` cần `ASK` (`ambiguous-unreadable/`, mục tiêu `20` ảnh)",
            "- Chỉ xếp vào nhóm này khi động tác **có thể** là bài tập trong hoặc gần danh mục nhưng **thiếu bằng chứng hình ảnh** để khẳng định: `motion-blur-low-light` (4), `heavy-occlusion` (4), `hidden-bench-angle` (3 — ảnh chính diện không thấy độ nghiêng ghế bench), `high-plank-vs-pushup-unclear` (3), `extreme-crop` (2), `multi-person-conflicting` (2), `collage-multi-frame` (2).",
            "",
            "---",
            "",
            "## 5. Quy trình gán nhãn mù 2 chuyên gia & chính sách provenance `UNKNOWN`",
            "",
            "1. Dùng giao diện offline `review/cohort2-intake-review-ui.html` (hoặc CSV mẫu) **ẩn toàn bộ dự đoán `IMAGE-001` và `H1`**.",
            "2. **Reviewer 1** và **Reviewer 2** (hai người am hiểu thể hình độc lập) chọn `evaluability` + `ground_truth`; mọi ca bất đồng phải qua **Adjudicator (trọng tài)** và ghi rõ lý do.",
            "3. **Kiểm tra nguồn train & khai báo provenance:** khi `scan-intake` không có manifest ảnh gốc của tập train `IMAGE-001`, hệ thống tự động gán `train_provenance_status = \"UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST\"`. **Không được tuyên bố đã loại hết trùng nguồn** nếu chưa đối chiếu được với toàn bộ dữ liệu train.",
            "",
        ]
    )
    return "\n".join(lines)


def _render_wave_collection_plan() -> str:
    lines = [
        "# Kế Hoạch Thu Thập Cohort 2 Dev Theo Từng Đợt (`280` Ảnh Mục Tiêu)",
        "",
        "> **Hiện trạng thực nhận:** `0` ảnh thực nhận (`0/280`), `0` nhãn đã review.  ",
        "> **Phạm vi:** Chỉ thu thập cho `split = \"dev\"`. **Chưa** thu thập hoặc mở **Verification Holdout**; giữ `H1` và `IMAGE-001` nguyên trạng.",
        "",
        "## Tổng quan 3 đợt thu thập",
        "",
        "| Đợt | Trọng tâm | Known (22 lớp) | OOC | Ambiguous / Unreadable (`ASK`) | Tổng mục tiêu |",
        "|---|---|---:|---:|---:|---:|",
    ]
    for w in WAVE_PLAN:
        lines.append(
            f"| **{w['wave_id']}** ({w['priority']}) | {w['title']} | {w['known_target']} ({len(w['known_classes'])} lớp) | {w['ooc_target_total']} | {w['ambiguous_target_total']} | **{w['total_target']}** |"
        )
    lines.append("| **Tổng Cohort 2 Dev** | Đủ 22 lớp + OOC gần + `ASK` | **220** | **40** | **20** | **280** |")

    for w in WAVE_PLAN:
        lines.extend(
            [
                "",
                f"## {w['title']}",
                f"- **Ưu tiên:** {w['priority']} · **Mục tiêu:** `{w['total_target']}` ảnh (`Known={w['known_target']}`, `OOC={w['ooc_target_total']}`, `Ambiguous/Unreadable={w['ambiguous_target_total']}`).",
                f"- **Lớp Known trong đợt:** `{', '.join(w['known_classes'])}`.",
                f"- **OOC trong đợt:** {', '.join(w['ooc_targets'])}.",
                f"- **ASK trong đợt:** {', '.join(w['ambiguous_targets'])}.",
                "- **Yêu cầu chi tiết:**",
            ]
        )
        for item in w["focus"]:
            lines.append(f"  - {item}")

    lines.extend(
        [
            "",
            "## Quy tắc chia nhóm nguồn & kiểm tra trùng lặp sau mỗi đợt",
            "",
            "1. Mỗi người tập (`person_code`) và mỗi video/buổi (`source_group`) được ghi nhận ngay khi nhập ảnh; khi kiểm tra/chia tập sau này, **toàn bộ ảnh cùng `person_code`, `source_group`, hoặc cụm `dHash <= 6` phải đi cùng nhau**.",
            "2. Chạy `cohort2_collection.py scan-intake` (hoàn toàn offline, 0 model, 0 API trả phí) để kiểm tra exact SHA-256 + `dHash` với `fitness.v1i.coco/train/` và các manifest dev cũ.",
            "3. Nếu không có dữ liệu train gốc của `IMAGE-001`, luôn giữ `train_provenance_status = \"UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST\"` và **không** tuyên bố đã loại hết trùng nguồn.",
            "",
        ]
    )
    return "\n".join(lines)


def _build_template_manifest() -> dict[str, Any]:
    return {
        "schemaVersion": "exercise-image-benchmark-manifest-v1",
        "collectionSpecVersion": COHORT2_SPEC_VERSION,
        "fixtureKind": "COHORT2_MULTI_SOURCE_DEV_TEMPLATE_EMPTY",
        "templateOnly": True,
        "actualCollectedImages": 0,
        "actualReviewedLabels": 0,
        "splitScope": "DEV_ONLY (verification holdout NOT collected and NOT opened)",
        "taxonomyVersion": bench.TAXONOMY_V2_VERSION,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
        "deduplicationClaim": "NOT_EXHAUSTIVELY_VERIFIED_AGAINST_TRAIN",
        "note": (
            "TEMPLATE ONLY (0 real images collected yet). Replace example rows via `scan-intake` and blind dual-specialist review. "
            "Never put model/LLM predictions in ground_truth, and never include PII or host user paths."
        ),
        "exampleEntries": [
            {
                "case_id": "c2dev-example-0001",
                "image_sha256": "0" * 64,
                "protected_uri": "known/plank/c2_gym_p001_s01_plank_side_01.jpg",
                "source_group": "c2_gym_p001_s01",
                "person_code": "P001",
                "source_origin": "SELF_CAPTURED_GYM_CONSENTED",
                "split": "dev",
                "ground_truth": "plank",
                "evaluability": "KNOWN_IN_CATALOG",
                "slice_tags": ["cohort2_dev", "wave_1", "angle_side_left", "arm_occluded_far"],
                "consent_reference": "CONSENT-C2-2026-P001",
                "label_version": "IMAGE-001-tax-v2-proposed",
                "boundary_confirmation_status": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
                "review_provenance": {
                    "reviewer_1_id": "SPEC_01",
                    "reviewer_2_id": "SPEC_02",
                    "adjudicator_id": None,
                    "blind_review_verified": True,
                },
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            },
            {
                "case_id": "c2dev-example-0002",
                "image_sha256": "1" * 64,
                "protected_uri": "ooc/side-plank/c2_gym_p002_s01_side_plank_01.jpg",
                "source_group": "c2_gym_p002_s01",
                "person_code": "P002",
                "source_origin": "SELF_CAPTURED_GYM_CONSENTED",
                "split": "dev",
                "ground_truth": "OUT_OF_CATALOG:side_plank",
                "evaluability": "OUT_OF_CATALOG",
                "slice_tags": ["cohort2_dev", "wave_1", "ooc_side_plank", "angle_front_oblique"],
                "consent_reference": "CONSENT-C2-2026-P002",
                "label_version": "IMAGE-001-tax-v2-proposed",
                "boundary_confirmation_status": "USER_CONFIRMED_BOUNDARY_ON_70_PILOT",
                "review_provenance": {
                    "reviewer_1_id": "SPEC_01",
                    "reviewer_2_id": "SPEC_02",
                    "adjudicator_id": None,
                    "blind_review_verified": True,
                },
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            },
            {
                "case_id": "c2dev-example-0003",
                "image_sha256": "2" * 64,
                "protected_uri": "ambiguous-unreadable/hidden-bench-angle/c2_gym_p003_s01_bench_front_01.jpg",
                "source_group": "c2_gym_p003_s01",
                "person_code": "P003",
                "source_origin": "SELF_CAPTURED_GYM_CONSENTED",
                "split": "dev",
                "ground_truth": "AMBIGUOUS:hidden_bench_angle",
                "evaluability": "AMBIGUOUS",
                "slice_tags": ["cohort2_dev", "wave_2", "ambiguous_ask", "hidden_bench_angle"],
                "consent_reference": "CONSENT-C2-2026-P003",
                "label_version": "IMAGE-001-tax-v2-proposed",
                "boundary_confirmation_status": "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
                "review_provenance": {
                    "reviewer_1_id": "SPEC_01",
                    "reviewer_2_id": "SPEC_02",
                    "adjudicator_id": "ADJ_01",
                    "blind_review_verified": True,
                },
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
            },
        ],
        "cases": [],
    }


def build_cohort2_intake_review_html(
    *,
    scanned_items: list[dict[str, Any]] | None = None,
    intake_status: dict[str, Any] | None = None,
) -> str:
    """Render offline HTML intake & blind dual-reviewer labeling interface (0 predictions shown)."""
    items = list(scanned_items or [])
    status = intake_status or {
        "actualImagesFound": len(items),
        "reviewedLabelsCount": 0,
        "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
    }
    ooc_options = sorted({meta["gt_prefix"] for meta in OOC_SUBFOLDERS.values()} | {"OUT_OF_CATALOG:other"})
    ambig_options = [
        "AMBIGUOUS:motion_blur_low_light",
        "AMBIGUOUS:heavy_occlusion",
        "AMBIGUOUS:hidden_bench_angle",
        "AMBIGUOUS:high_plank_vs_pushup_unclear",
        "AMBIGUOUS:extreme_crop",
        "AMBIGUOUS:multi_person_conflicting",
        "AMBIGUOUS:collage_multi_frame",
        "UNREADABLE:corrupt_or_too_blurry",
    ]
    payload = {
        "specVersion": COHORT2_SPEC_VERSION,
        "taxonomyVersion": bench.TAXONOMY_V2_VERSION,
        "canonicalLabels22": list(bench.CANONICAL_LABELS_22),
        "userConfirmedKnown": sorted(USER_CONFIRMED_KNOWN_70_PILOT),
        "userConfirmedOoc": sorted(USER_CONFIRMED_OOC_70_PILOT),
        "oocLabels": ooc_options,
        "ambiguousLabels": ambig_options,
        "boundaryDetails": KNOWN_BOUNDARY_DETAILS,
        "scannedItems": items,
        "intakeStatus": status,
    }
    payload_json = json.dumps(payload, ensure_ascii=False)

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cohort 2 Dev — Nhap Anh & Review Nhan Mu (Offline)</title>
<style>
  :root {{ --bg:#f4f6f9; --card:#fff; --ink:#0f172a; --muted:#475569; --border:#cbd5e1; --blue:#1d4ed8; --green:#15803d; --amber:#b45309; --red:#b91c1c; }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--ink); }}
  header {{ position:sticky; top:0; z-index:20; background:#0f172a; color:#fff; padding:12px 20px; box-shadow:0 2px 8px rgba(0,0,0,.15); }}
  .banner {{ background:#fef3c7; color:#78350f; border-bottom:1px solid #f59e0b; padding:10px 20px; font-size:13px; line-height:1.45; }}
  .toolbar {{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; padding:12px 20px; background:#fff; border-bottom:1px solid var(--border); }}
  .btn {{ border:1px solid var(--border); background:#fff; padding:7px 12px; border-radius:6px; cursor:pointer; font-size:13px; font-weight:600; }}
  .btn.primary {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn.danger {{ color:var(--red); border-color:#fecaca; }}
  .grid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(400px, 1fr)); gap:16px; padding:18px 20px; }}
  .card {{ background:var(--card); border:2px solid var(--border); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }}
  .card.state-DONE {{ border-color:#22c55e; }}
  .card.state-DISAGREE {{ border-color:#ef4444; }}
  .img-wrap {{ background:#111827; display:flex; align-items:center; justify-content:center; height:280px; cursor:zoom-in; }}
  .img-wrap img {{ width:100%; height:100%; object-fit:contain; }}
  .meta {{ padding:12px; display:flex; flex-direction:column; gap:8px; font-size:12.5px; }}
  .row2 {{ display:grid; grid-template-columns:1fr 1fr; gap:8px; }}
  label {{ display:block; font-weight:600; margin-bottom:2px; color:#334155; }}
  select, input[type="text"] {{ width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:5px; font-size:12px; }}
  .warn {{ background:#fffbeb; border:1px solid #fcd34d; color:#92400e; padding:6px 8px; border-radius:6px; font-size:12px; }}
  .ok {{ background:#f0fdf4; border:1px solid #86efac; color:#166534; padding:6px 8px; border-radius:6px; font-size:12px; }}
  .err {{ background:#fef2f2; border:1px solid #fca5a5; color:#991b1b; padding:6px 8px; border-radius:6px; font-size:12px; }}
  .modal {{ position:fixed; inset:0; background:rgba(0,0,0,.85); display:none; align-items:center; justify-content:center; z-index:50; padding:24px; }}
  .modal.open {{ display:flex; }}
  .modal img {{ max-width:92vw; max-height:88vh; background:#fff; border-radius:8px; }}
</style>
</head>
<body>
<header>
  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
    <div>
      <strong>Cohort 2 Dev — Nhap Anh & Review Nhan Mu (Offline)</strong>
      <span style="opacity:.85;font-size:12px;margin-left:8px;">Taxonomy: {bench.TAXONOMY_V2_VERSION} | Provenance: UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST</span>
    </div>
    <div id="summaryStats" style="font-size:13px;font-weight:700;">Thuc nhan: 0 | Da review du: 0</div>
  </div>
</header>
<div class="banner">
  <strong>Che do nhap & review doc lap (Blind):</strong> Khong hien thi du doan IMAGE-001 hay H1; khong dung du doan lam ground truth; chi thu thap cho <code>split=dev</code> (chua mo holdout).
  Khong nhap ten that/email/SĐT vao <code>person_code</code> hay <code>consent_reference</code>. Cac ranh gioi ngoai <code>plank/squat/side_plank/child/cobra/superman</code> deu dang o trang thai <strong>CHUA CHUYEN GIA XAC NHAN</strong>.
</div>
<div class="toolbar">
  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
    <input type="file" id="filePicker" multiple accept="image/jpeg,image/png" style="width:auto;">
    <select id="waveFilter" style="width:auto;">
      <option value="ALL">Tat ca dot (Wave 1-3)</option>
      <option value="WAVE_1">Chi Wave 1</option>
      <option value="WAVE_2">Chi Wave 2</option>
      <option value="WAVE_3">Chi Wave 3</option>
    </select>
    <select id="reviewFilter" style="width:auto;">
      <option value="ALL">Tat ca anh</option>
      <option value="PENDING">Chua du 2 reviewer</option>
      <option value="DISAGREE">Bat dong R1 vs R2</option>
      <option value="READY">Da dong thuan / trong tai</option>
    </select>
  </div>
  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
    <button class="btn primary" id="exportCsvBtn">Xuat Dual-Review CSV</button>
    <button class="btn primary" id="exportManifestBtn">Xuat Manifest JSON (Dev)</button>
    <button class="btn danger" id="clearLocalBtn">Xoa nhap local</button>
  </div>
</div>
<div id="emptyNotice" style="padding:20px;margin:16px 20px;background:#fff;border:1px dashed var(--border);border-radius:10px;font-size:13px;">
  <strong>Chua co anh nao duoc nap tu thu muc quet (0 anh thuc nhan).</strong><br>
  Ban co the: (1) Chon anh JPEG/PNG truc tiep bang nut <em>Choose Files</em> phia tren de nhap metadata + review offline ngay trong trinh duyet (SHA-256 tinh tai may, khong gui ra ngoai),
  hoac (2) Tha anh vao cac thu muc trong <code>D:\\Projects\\cohort2-dev-collection-20261202\\</code> roi chay <code>cohort2_collection.py scan-intake</code> de nap danh sach anh da hash.
</div>
<main class="grid" id="cardGrid"></main>
<div class="modal" id="zoomModal"><img id="zoomImg" alt="zoom"></div>
<script>
const CONFIG = {payload_json};
const STORE_KEY = "cohort2_intake_review_v1";
let localItems = [];
let reviews = {{}};
try {{
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{{}}");
  localItems = Array.isArray(saved.localItems) ? saved.localItems : [];
  reviews = saved.reviews && typeof saved.reviews === "object" ? saved.reviews : {{}};
}} catch {{
  localItems = [];
  reviews = {{}};
}}

function saveAll() {{
  localStorage.setItem(STORE_KEY, JSON.stringify({{ localItems, reviews }}));
}}
function esc(s) {{
  return String(s || "").replace(/[&<>"]/g, c => ({{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}}[c]));
}}
function allItems() {{
  const byId = new Map();
  for (const it of CONFIG.scannedItems) byId.set(it.case_id, it);
  for (const it of localItems) byId.set(it.case_id, it);
  return Array.from(byId.values());
}}
function getRec(cid, item) {{
  return reviews[cid] || {{
    wave_id: item.wave_id || "WAVE_1",
    source_origin: item.source_origin || "SELF_CAPTURED_GYM_CONSENTED",
    person_code: item.person_code || "",
    session_id: item.session_id || "",
    source_group: item.source_group || "",
    consent_reference: item.consent_reference || "",
    camera_angle: item.camera_angle || "side_left",
    occlusion_level: item.occlusion_level || "none",
    lighting: item.lighting || "normal",
    r1_eval: item.r1_eval || "",
    r1_label: item.r1_label || "",
    r2_eval: item.r2_eval || "",
    r2_label: item.r2_label || "",
    adj_eval: item.adj_eval || "",
    adj_label: item.adj_label || "",
    note: item.note || ""
  }};
}}
function finalDecision(rec) {{
  if (rec.adj_eval && rec.adj_label) return {{ eval: rec.adj_eval, label: rec.adj_label, status: "ADJUDICATED" }};
  if (rec.r1_eval && rec.r1_label && rec.r2_eval && rec.r2_label) {{
    if (rec.r1_eval === rec.r2_eval && rec.r1_label === rec.r2_label) {{
      return {{ eval: rec.r1_eval, label: rec.r1_label, status: "AGREED" }};
    }}
    return {{ eval: "", label: "", status: "DISAGREE" }};
  }}
  return {{ eval: "", label: "", status: "PENDING" }};
}}
function isConfirmedBoundary(label) {{
  return CONFIG.userConfirmedKnown.includes(label) || CONFIG.userConfirmedOoc.includes(label);
}}
function labelOptionsFor(evalKind) {{
  if (evalKind === "KNOWN_IN_CATALOG") return CONFIG.canonicalLabels22;
  if (evalKind === "OUT_OF_CATALOG") return CONFIG.oocLabels;
  if (evalKind === "AMBIGUOUS" || evalKind === "UNREADABLE") return CONFIG.ambiguousLabels;
  return [...CONFIG.canonicalLabels22, ...CONFIG.oocLabels, ...CONFIG.ambiguousLabels];
}}

async function sha256Hex(buf) {{
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, "0")).join("");
}}
function readImageDims(dataUrl) {{
  return new Promise(resolve => {{
    const img = new Image();
    img.onload = () => resolve({{ w: img.naturalWidth, h: img.naturalHeight }});
    img.onerror = () => resolve({{ w: 0, h: 0 }});
    img.src = dataUrl;
  }});
}}

document.getElementById("filePicker").addEventListener("change", async ev => {{
  const files = Array.from(ev.target.files || []);
  for (const f of files) {{
    if (!/\\.(jpe?g|png)$/i.test(f.name)) continue;
    const buf = await f.arrayBuffer();
    const sha = await sha256Hex(buf);
    const dataUrl = await new Promise(res => {{
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.readAsDataURL(f);
    }});
    const dims = await readImageDims(dataUrl);
    const cid = "c2dev-" + sha.slice(0, 10);
    if (!allItems().some(x => x.case_id === cid)) {{
      localItems.push({{
        case_id: cid,
        image_sha256: sha,
        protected_uri: "raw-inbox/" + f.name,
        ui_src: dataUrl,
        width: dims.w,
        height: dims.h,
        wave_id: "WAVE_1"
      }});
    }}
  }}
  saveAll();
  render();
}});

function render() {{
  const items = allItems();
  document.getElementById("emptyNotice").style.display = items.length ? "none" : "block";
  const wFilter = document.getElementById("waveFilter").value;
  const rFilter = document.getElementById("reviewFilter").value;
  let readyCnt = 0;
  for (const it of items) {{
    const fd = finalDecision(getRec(it.case_id, it));
    if (fd.status === "AGREED" || fd.status === "ADJUDICATED") readyCnt++;
  }}
  document.getElementById("summaryStats").textContent = `Thuc nhan: ${{items.length}} | Da review du: ${{readyCnt}}`;

  const grid = document.getElementById("cardGrid");
  grid.innerHTML = "";
  for (const it of items) {{
    const rec = getRec(it.case_id, it);
    const fd = finalDecision(rec);
    if (wFilter !== "ALL" && rec.wave_id !== wFilter) continue;
    if (rFilter === "PENDING" && fd.status !== "PENDING") continue;
    if (rFilter === "DISAGREE" && fd.status !== "DISAGREE") continue;
    if (rFilter === "READY" && !(fd.status === "AGREED" || fd.status === "ADJUDICATED")) continue;

    const card = document.createElement("article");
    card.className = "card " + (fd.status === "DISAGREE" ? "state-DISAGREE" : (fd.status !== "PENDING" ? "state-DONE" : ""));
    const src = it.ui_src || it.ui_image_rel || "";
    const stretchWarn = (it.width === 640 && it.height === 640) ? '<div class="err">Canh bao: 640x640 (kiem tra khong dung anh Roboflow stretch!)</div>' : "";
    const targetLbl = fd.label || rec.r1_label || rec.r2_label;
    const boundaryBanner = targetLbl
      ? (isConfirmedBoundary(targetLbl)
          ? `<div class="ok">Ranh gioi da xac nhan tren 70-pilot (van khong thay 2 chuyen gia): <b>${{esc(targetLbl)}}</b></div>`
          : `<div class="warn">Ranh gioi <b>CHUA CHUYEN GIA XAC NHAN</b> (PROPOSED_DEV_ONLY): <b>${{esc(targetLbl)}}</b></div>`)
      : "";
    const autoGroup = rec.source_group || ((rec.person_code && rec.session_id) ? `c2_${{rec.person_code}}_${{rec.session_id}}` : "");

    card.innerHTML = `
      <div class="img-wrap"><img src="${{esc(src)}}" alt="${{esc(it.case_id)}}"></div>
      <div class="meta">
        <div><b>${{esc(it.case_id)}}</b> · ${{it.width || "?"}}x${{it.height || "?"}} · sha256: <code>${{esc((it.image_sha256||"").slice(0,12))}}</code></div>
        ${{stretchWarn}}
        <div class="row2">
          <div><label>Dot (Wave)</label><select data-k="wave_id"><option value="WAVE_1">WAVE_1</option><option value="WAVE_2">WAVE_2</option><option value="WAVE_3">WAVE_3</option></select></div>
          <div><label>Nguon (source_origin)</label><input type="text" data-k="source_origin" value="${{esc(rec.source_origin)}}"></div>
        </div>
        <div class="row2">
          <div><label>person_code (an danh, vd P001)</label><input type="text" data-k="person_code" value="${{esc(rec.person_code)}}" placeholder="P001"></div>
          <div><label>session_id (vd s01)</label><input type="text" data-k="session_id" value="${{esc(rec.session_id)}}" placeholder="s01"></div>
        </div>
        <div class="row2">
          <div><label>source_group (auto/manual)</label><input type="text" data-k="source_group" value="${{esc(autoGroup)}}" placeholder="c2_P001_s01"></div>
          <div><label>consent_reference</label><input type="text" data-k="consent_reference" value="${{esc(rec.consent_reference)}}" placeholder="CONSENT-C2-2026-P001"></div>
        </div>
        <div class="row2">
          <div><label>Goc chup</label><select data-k="camera_angle"><option value="front">front</option><option value="oblique_45">oblique_45</option><option value="side_left">side_left</option><option value="side_right">side_right</option><option value="elevated">elevated</option></select></div>
          <div><label>Che khuat / Anh sang</label><select data-k="occlusion_level"><option value="none">none</option><option value="partial_far_limb">partial_far_limb</option><option value="heavy_occlusion">heavy_occlusion</option><option value="low_light_or_blur">low_light_or_blur</option></select></div>
        </div>
        <hr style="width:100%;border:none;border-top:1px solid var(--border);margin:2px 0;">
        <div class="row2">
          <div><label>Reviewer 1 Evaluability</label><select data-k="r1_eval"><option value="">--Chon--</option><option value="KNOWN_IN_CATALOG">KNOWN_IN_CATALOG</option><option value="OUT_OF_CATALOG">OUT_OF_CATALOG</option><option value="AMBIGUOUS">AMBIGUOUS</option><option value="UNREADABLE">UNREADABLE</option></select></div>
          <div><label>Reviewer 1 Ground Truth</label><select data-k="r1_label"></select></div>
        </div>
        <div class="row2">
          <div><label>Reviewer 2 Evaluability</label><select data-k="r2_eval"><option value="">--Chon--</option><option value="KNOWN_IN_CATALOG">KNOWN_IN_CATALOG</option><option value="OUT_OF_CATALOG">OUT_OF_CATALOG</option><option value="AMBIGUOUS">AMBIGUOUS</option><option value="UNREADABLE">UNREADABLE</option></select></div>
          <div><label>Reviewer 2 Ground Truth</label><select data-k="r2_label"></select></div>
        </div>
        ${{fd.status === "DISAGREE" ? `
        <div class="err">R1 vs R2 bat dong — can Adjudicator (trong tai):</div>
        <div class="row2">
          <div><label>Adjudicator Evaluability</label><select data-k="adj_eval"><option value="">--Chon--</option><option value="KNOWN_IN_CATALOG">KNOWN_IN_CATALOG</option><option value="OUT_OF_CATALOG">OUT_OF_CATALOG</option><option value="AMBIGUOUS">AMBIGUOUS</option><option value="UNREADABLE">UNREADABLE</option></select></div>
          <div><label>Adjudicator Ground Truth</label><select data-k="adj_label"></select></div>
        </div>` : ""}}
        ${{boundaryBanner}}
        <div><label>Ghi chu chuyen mon</label><input type="text" data-k="note" value="${{esc(rec.note)}}" placeholder="Ly do ranh gioi / che khuat..."></div>
      </div>
    `;

    card.querySelector(".img-wrap").onclick = () => {{
      document.getElementById("zoomImg").src = src;
      document.getElementById("zoomModal").classList.add("open");
    }};

    for (const prefix of ["r1", "r2", "adj"]) {{
      const eSel = card.querySelector(`select[data-k="${{prefix}}_eval"]`);
      const lSel = card.querySelector(`select[data-k="${{prefix}}_label"]`);
      if (!eSel || !lSel) continue;
      eSel.value = rec[`${{prefix}}_eval`] || "";
      lSel.innerHTML = '<option value="">--Chon nhan--</option>' + labelOptionsFor(eSel.value).map(o => `<option value="${{esc(o)}}">${{esc(o)}}</option>`).join("");
      lSel.value = rec[`${{prefix}}_label`] || "";
    }}
    for (const k of ["wave_id", "camera_angle", "occlusion_level"]) {{
      const el = card.querySelector(`select[data-k="${{k}}"]`);
      if (el) el.value = rec[k];
    }}

    card.querySelectorAll("[data-k]").forEach(el => {{
      el.addEventListener("change", () => {{
        const k = el.getAttribute("data-k");
        const cur = getRec(it.case_id, it);
        cur[k] = el.value;
        if ((k === "person_code" || k === "session_id") && !cur.source_group) {{
          if (cur.person_code && cur.session_id) cur.source_group = `c2_${{cur.person_code}}_${{cur.session_id}}`;
        }}
        reviews[it.case_id] = cur;
        saveAll();
        render();
      }});
    }});

    grid.appendChild(card);
  }}
}}

document.getElementById("zoomModal").onclick = () => document.getElementById("zoomModal").classList.remove("open");
document.getElementById("waveFilter").onchange = render;
document.getElementById("reviewFilter").onchange = render;
document.getElementById("clearLocalBtn").onclick = () => {{
  if (!confirm("Xoa toan bo du lieu nhap trong localStorage?")) return;
  localItems = [];
  reviews = {{}};
  saveAll();
  render();
}};

function downloadFile(name, content, mime) {{
  const blob = new Blob([content], {{ type: mime }});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}}

document.getElementById("exportCsvBtn").onclick = () => {{
  const cols = ["case_id","image_sha256","protected_uri","wave_id","source_origin","person_code","source_group","consent_reference","split","camera_angle","occlusion_level","r1_eval","r1_label","r2_eval","r2_label","adj_eval","adj_label","final_evaluability","final_ground_truth","review_status","note"];
  const lines = [cols.join(",")];
  for (const it of allItems()) {{
    const rec = getRec(it.case_id, it);
    const fd = finalDecision(rec);
    const sg = rec.source_group || ((rec.person_code && rec.session_id) ? `c2_${{rec.person_code}}_${{rec.session_id}}` : "");
    const row = [it.case_id, it.image_sha256, it.protected_uri, rec.wave_id, rec.source_origin, rec.person_code, sg, rec.consent_reference, "dev", rec.camera_angle, rec.occlusion_level, rec.r1_eval, rec.r1_label, rec.r2_eval, rec.r2_label, rec.adj_eval, rec.adj_label, fd.eval, fd.label, fd.status, rec.note];
    lines.push(row.map(v => `"${{String(v||"").replace(/"/g,'""')}}"`).join(","));
  }}
  downloadFile("cohort2-dual-review-export.csv", lines.join("\\n") + "\\n", "text/csv;charset=utf-8");
}}

document.getElementById("exportManifestBtn").onclick = () => {{
  const cases = [];
  for (const it of allItems()) {{
    const rec = getRec(it.case_id, it);
    const fd = finalDecision(rec);
    if (fd.status !== "AGREED" && fd.status !== "ADJUDICATED") continue;
    const sg = rec.source_group || `c2_${{rec.person_code || "anon"}}_${{rec.session_id || "s01"}}`;
    cases.push({{
      case_id: it.case_id,
      image_sha256: it.image_sha256,
      protected_uri: it.protected_uri,
      source_group: sg,
      person_code: rec.person_code || "UNASSIGNED",
      source_origin: rec.source_origin,
      split: "dev",
      ground_truth: fd.label,
      evaluability: fd.eval,
      slice_tags: ["cohort2_dev", rec.wave_id.toLowerCase(), `angle_${{rec.camera_angle}}`, `occl_${{rec.occlusion_level}}`],
      consent_reference: rec.consent_reference || "MISSING_CONSENT_REF",
      label_version: CONFIG.taxonomyVersion,
      boundary_confirmation_status: isConfirmedBoundary(fd.label) ? "USER_CONFIRMED_BOUNDARY_ON_70_PILOT" : "PROPOSED_DEV_ONLY_NEEDS_SPECIALIST_REVIEW",
      train_provenance_status: "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
    }});
  }}
  downloadFile("cohort2-dev-manifest.reviewed.json", JSON.stringify({{
    schemaVersion: "exercise-image-benchmark-manifest-v1",
    collectionSpecVersion: CONFIG.specVersion,
    splitScope: "DEV_ONLY",
    taxonomyVersion: CONFIG.taxonomyVersion,
    trainProvenanceStatus: "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
    cases
  }}, null, 2) + "\\n", "application/json;charset=utf-8");
}};

render();
</script>
</body>
</html>
"""


def _build_intake_template_csv() -> str:
    cols = [
        "case_id",
        "protected_uri",
        "image_sha256",
        "wave_id",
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
    return ",".join(cols) + "\n"


def _build_person_registry_template_csv() -> str:
    cols = [
        "person_code",
        "consent_reference",
        "consent_scope",
        "consent_date_utc",
        "verified_by",
        "notes_keep_outside_git_never_commit_pii",
    ]
    sample = "P001,CONSENT-C2-2026-P001,AI_BENCHMARK_DEV_EVALUATION_NON_COMMERCIAL,2026-12-02,OWNER_OR_COORDINATOR,Keep real name/contact ONLY outside Git"
    return ",".join(cols) + "\n" + sample + "\n"


def scan_cohort2_workspace(
    *,
    external_root: Path,
    repo_report_dir: Path | None = None,
    fitness_coco_train_dir: Path | None = None,
    train_manifest_path: Path | None = None,
    intake_csv_path: Path | None = None,
    existing_cohort_manifest_path: Path | None = None,
) -> dict[str, Any]:
    """Scan local Cohort 2 folders offline without calling any model or paid API."""
    known_counts: dict[str, int] = {lbl: 0 for lbl in bench.CANONICAL_LABELS_22}
    ooc_counts: dict[str, int] = {sub: 0 for sub in OOC_SUBFOLDERS}
    ambig_counts: dict[str, int] = {sub: 0 for sub in AMBIGUOUS_SUBFOLDERS}
    scanned_items: list[dict[str, Any]] = []
    sha_map: dict[str, list[str]] = collections.defaultdict(list)

    def _register_file(img_path: Path, rel_uri: str, bucket: str, suggested_tag: str, wave: str) -> None:
        raw = img_path.read_bytes()
        mime = bench.detect_image_mime(raw)
        if mime not in ("image/jpeg", "image/png"):
            raise ValueError(f"{rel_uri}: unsupported image magic bytes ({mime})")
        sha = bench.sha256_hex(raw)
        d_orig, d_flip, w, h = _dhash_pair_if_pil_available(img_path)
        cid = f"c2dev-{sha[:12]}"
        sha_map[sha].append(rel_uri)
        scanned_items.append(
            {
                "case_id": cid,
                "image_sha256": sha,
                "protected_uri": rel_uri,
                "ui_image_rel": f"../{rel_uri}",
                "bucket": bucket,
                "suggested_tag": suggested_tag,
                "wave_id": wave,
                "width": w,
                "height": h,
                "dhash_orig": d_orig,
                "dhash_flip": d_flip,
            }
        )

    for lbl in bench.CANONICAL_LABELS_22:
        folder = external_root / "known" / _label_slug(lbl)
        if folder.is_dir():
            for p in sorted(folder.rglob("*")):
                if p.is_file() and p.suffix.lower() in _IMAGE_EXTS:
                    rel = p.relative_to(external_root).as_posix()
                    _register_file(p, rel, "KNOWN_IN_CATALOG", lbl, KNOWN_BOUNDARY_DETAILS[lbl]["wave"])
                    known_counts[lbl] += 1

    for sub, meta in OOC_SUBFOLDERS.items():
        folder = external_root / "ooc" / sub
        if folder.is_dir():
            for p in sorted(folder.rglob("*")):
                if p.is_file() and p.suffix.lower() in _IMAGE_EXTS:
                    rel = p.relative_to(external_root).as_posix()
                    _register_file(p, rel, "OUT_OF_CATALOG", meta["gt_prefix"], meta["wave"])
                    ooc_counts[sub] += 1

    for sub, meta in AMBIGUOUS_SUBFOLDERS.items():
        folder = external_root / "ambiguous-unreadable" / sub
        if folder.is_dir():
            for p in sorted(folder.rglob("*")):
                if p.is_file() and p.suffix.lower() in _IMAGE_EXTS:
                    rel = p.relative_to(external_root).as_posix()
                    _register_file(p, rel, meta["evaluability"], f"{meta['evaluability']}:{sub}", meta["wave"])
                    ambig_counts[sub] += 1

    # Optional CSV intake validation (no prediction columns, no PII, group-coherent split)
    reviewed_count = 0
    reviewed_known = 0
    reviewed_ooc = 0
    reviewed_ambig = 0
    if intake_csv_path is not None and intake_csv_path.is_file():
        with intake_csv_path.open("r", encoding="utf-8", newline="") as fh:
            reader = csv.DictReader(fh)
            if reader.fieldnames:
                bad_hdr = [c for c in reader.fieldnames if str(c).strip().lower() in FORBIDDEN_PREDICTION_COLUMNS]
                if bad_hdr:
                    raise ValueError(f"Intake CSV contains forbidden prediction columns: {bad_hdr}")
            person_splits: dict[str, set[str]] = collections.defaultdict(set)
            group_splits: dict[str, set[str]] = collections.defaultdict(set)
            for idx, row in enumerate(reader, start=1):
                _validate_no_pii_or_prediction_columns(row, row_label=f"CSV row {idx}")
                split_val = str(row.get("split", "dev") or "dev").strip()
                if split_val != "dev":
                    raise ValueError(
                        f"CSV row {idx}: Cohort 2 Dev intake only permits split='dev', got {split_val!r} (holdout locked)."
                    )
                pcode = str(row.get("person_code", "")).strip()
                sgrp = str(row.get("source_group", "")).strip()
                if pcode:
                    person_splits[pcode].add(split_val)
                if sgrp:
                    group_splits[sgrp].add(split_val)
                rstat = str(row.get("review_status", "")).strip()
                fev = str(row.get("final_evaluability", "")).strip()
                fgt = str(row.get("final_ground_truth", "")).strip()
                if rstat in ("AGREED", "ADJUDICATED") and fev and fgt:
                    reviewed_count += 1
                    if fev == "KNOWN_IN_CATALOG":
                        reviewed_known += 1
                    elif fev == "OUT_OF_CATALOG":
                        reviewed_ooc += 1
                    elif fev in ("AMBIGUOUS", "UNREADABLE"):
                        reviewed_ambig += 1

    # Overlap check against known train/dev sets if supplied
    coco_overlap_sha: list[str] = []
    if fitness_coco_train_dir is not None and fitness_coco_train_dir.is_dir():
        coco_shas = {
            bench.sha256_hex(p.read_bytes())
            for p in fitness_coco_train_dir.iterdir()
            if p.is_file() and p.suffix.lower() in _IMAGE_EXTS
        }
        coco_overlap_sha = sorted(s for s in sha_map if s in coco_shas)

    if train_manifest_path is not None and train_manifest_path.is_file():
        _, train_cases = bench._parse_manifest_entries(train_manifest_path)
        train_shas = {str(c.get("image_sha256", "")).lower() for c in train_cases}
        train_overlap = sorted(s for s in sha_map if s in train_shas)
        train_provenance_status = "CHECKED_AGAINST_SUPPLIED_TRAIN_MANIFEST"
        dedup_claim = "EXACT_SHA_CHECKED_AGAINST_SUPPLIED_TRAIN_ONLY"
    else:
        train_overlap = []
        train_provenance_status = "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST"
        dedup_claim = "NOT_EXHAUSTIVELY_VERIFIED_AGAINST_TRAIN"

    wave_a_overlap: list[str] = []
    existing_cohort_cases_count = 0
    existing_cohort_manifest_sha: str | None = None
    if existing_cohort_manifest_path is not None and existing_cohort_manifest_path.is_file():
        existing_cohort_manifest_sha = bench.sha256_hex(existing_cohort_manifest_path.read_bytes())
        _, existing_cases = bench._parse_manifest_entries(existing_cohort_manifest_path)
        existing_cohort_cases_count = len(existing_cases)
        wave_a_shas = {
            str(c.get("image_sha256", "")).lower()
            for c in existing_cases
            if c.get("image_sha256")
        }
        wave_a_overlap = sorted(s for s in sha_map if s in wave_a_shas)

    exact_internal_dups = {sha: paths for sha, paths in sha_map.items() if len(paths) > 1}
    total_found = len(scanned_items)

    status_obj = {
        "schemaVersion": "cohort2-intake-status-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "collectionSpecVersion": COHORT2_SPEC_VERSION,
        "targetTotalImages": 280,
        "actualImagesFound": total_found,
        "actualKnownFound": sum(known_counts.values()),
        "actualOocFound": sum(ooc_counts.values()),
        "actualAmbiguousUnreadableFound": sum(ambig_counts.values()),
        "reviewedLabelsCount": reviewed_count,
        "reviewedKnownCount": reviewed_known,
        "reviewedOocCount": reviewed_ooc,
        "reviewedAmbiguousUnreadableCount": reviewed_ambig,
        "knownCountsByClass": known_counts,
        "oocCountsBySubfolder": ooc_counts,
        "ambiguousCountsBySubfolder": ambig_counts,
        "exactInternalDuplicateSha256": exact_internal_dups,
        "fitnessCocoTrainOverlapSha256": coco_overlap_sha,
        "suppliedTrainManifestOverlapSha256": train_overlap,
        "waveAOverlapSha256": wave_a_overlap,
        "existingCohortManifestCasesCount": existing_cohort_cases_count,
        "existingCohortManifestSha256": existing_cohort_manifest_sha,
        "trainProvenanceStatus": train_provenance_status,
        "deduplicationClaim": dedup_claim,
        "verificationHoldoutStatus": "NOT_COLLECTED_NOT_OPENED",
        "h1CandidateAndImage001Untouched": True,
        "paidApiCalled": False,
    }

    bench._atomic_write_json(external_root / "manifests/intake-status.json", status_obj)
    bench._atomic_write_text(
        external_root / "review/cohort2-intake-review-ui.html",
        build_cohort2_intake_review_html(scanned_items=scanned_items, intake_status=status_obj),
    )
    if repo_report_dir is not None:
        repo_report_dir.mkdir(parents=True, exist_ok=True)
        bench._atomic_write_json(repo_report_dir / "intake-status.json", status_obj)

    return status_obj


def init_cohort2_workspace(
    *,
    external_root: Path,
    repo_report_dir: Path,
) -> dict[str, Any]:
    """Create Cohort 2 Dev collection directories outside Git plus metadata-only templates in repo."""
    external_root = external_root.resolve()
    repo_report_dir = repo_report_dir.resolve()

    (external_root / "raw-inbox").mkdir(parents=True, exist_ok=True)
    (external_root / "private-metadata").mkdir(parents=True, exist_ok=True)
    (external_root / "manifests").mkdir(parents=True, exist_ok=True)
    (external_root / "review").mkdir(parents=True, exist_ok=True)
    (external_root / "docs").mkdir(parents=True, exist_ok=True)

    for label in bench.CANONICAL_LABELS_22:
        folder = external_root / "known" / _label_slug(label)
        folder.mkdir(parents=True, exist_ok=True)
        d = KNOWN_BOUNDARY_DETAILS[label]
        guide_txt = (
            f"Label: {label}\n"
            f"Target Cohort 2 Dev count: 10 images (natural aspect ratio, multi-person, multi-angle)\n"
            f"Wave: {d['wave']}\n"
            f"Boundary confirmation status: {d['provenance_tag']}\n"
            f"Definition: {d['definition']}\n"
            f"Exclude: {d['exclude']}\n"
        )
        bench._atomic_write_text(folder / "FOLDER_GUIDE.txt", guide_txt)

    for sub, meta in OOC_SUBFOLDERS.items():
        folder = external_root / "ooc" / sub
        folder.mkdir(parents=True, exist_ok=True)
        guide_txt = (
            f"Evaluability: OUT_OF_CATALOG\n"
            f"Ground truth prefix: {meta['gt_prefix']}\n"
            f"Target Cohort 2 Dev count: {meta['target_count']}\n"
            f"Wave: {meta['wave']}\n"
            f"Boundary confirmation status: {meta['provenance_tag']}\n"
            f"Notes: {meta['notes']}\n"
        )
        bench._atomic_write_text(folder / "FOLDER_GUIDE.txt", guide_txt)

    for sub, meta in AMBIGUOUS_SUBFOLDERS.items():
        folder = external_root / "ambiguous-unreadable" / sub
        folder.mkdir(parents=True, exist_ok=True)
        guide_txt = (
            f"Evaluability: {meta['evaluability']} (expected ASK / DEFER_AMBIGUOUS)\n"
            f"Target Cohort 2 Dev count: {meta['target_count']}\n"
            f"Wave: {meta['wave']}\n"
            f"Notes: {meta['notes']}\n"
        )
        bench._atomic_write_text(folder / "FOLDER_GUIDE.txt", guide_txt)

    guide_md = _render_capture_and_labeling_guide()
    wave_md = _render_wave_collection_plan()
    template_manifest = _build_template_manifest()
    intake_csv = _build_intake_template_csv()
    registry_csv = _build_person_registry_template_csv()

    readme_ext = (
        "# Cohort 2 Dev Collection Workspace (Ngoài Git)\n\n"
        "- **Mục đích:** Thu thập bộ `Cohort 2 Dev` (`280` ảnh mục tiêu: `220` Known 22 lớp + `40` OOC + `20` Ambiguous/Unreadable).\n"
        "- **Tuyệt đối không** đưa ảnh thô hoặc `private-metadata/person-consent-registry.csv` vào Git.\n"
        "- **Giao diện nhập & review mù offline:** `review/cohort2-intake-review-ui.html`\n"
        "- **Hướng dẫn chụp & gán nhãn:** `docs/CAPTURE-AND-LABELING-GUIDE.md`\n"
        "- **Kế hoạch thu thập theo đợt:** `docs/WAVE-COLLECTION-PLAN.md`\n"
        "- **Manifest mẫu:** `manifests/cohort2-dev-manifest.template.json`\n"
        "- **Cảnh báo provenance:** `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`; không tuyên bố đã loại hết trùng nguồn khi chưa có tập train để đối chiếu.\n"
    )

    bench._atomic_write_text(external_root / "docs/CAPTURE-AND-LABELING-GUIDE.md", guide_md)
    bench._atomic_write_text(external_root / "docs/WAVE-COLLECTION-PLAN.md", wave_md)
    bench._atomic_write_text(external_root / "docs/README-COHORT2.md", readme_ext)
    bench._atomic_write_json(external_root / "manifests/cohort2-dev-manifest.template.json", template_manifest)
    bench._atomic_write_text(external_root / "review/cohort2-intake.template.csv", intake_csv)
    bench._atomic_write_text(external_root / "private-metadata/person-consent-registry.template.csv", registry_csv)

    # Repo metadata-only copies (NO raw images, NO PII, NO host paths in manifest)
    repo_report_dir.mkdir(parents=True, exist_ok=True)
    bench._atomic_write_text(repo_report_dir / "CAPTURE-AND-LABELING-GUIDE.md", guide_md)
    bench._atomic_write_text(repo_report_dir / "WAVE-COLLECTION-PLAN.md", wave_md)
    bench._atomic_write_json(repo_report_dir / "cohort2-dev-manifest.template.json", template_manifest)
    bench._atomic_write_text(repo_report_dir / "cohort2-intake.template.csv", intake_csv)

    status_obj = scan_cohort2_workspace(external_root=external_root, repo_report_dir=repo_report_dir)

    repo_readme = "\n".join(
        [
            "# Chuẩn Bị Thu Thập Cohort 2 Dev (`cohort2-dev-collection-20261202`)",
            "",
            "> **Hiện trạng thực nhận:** `0` ảnh thực nhận (`0/280`), `0` nhãn đã review.  ",
            "> **Trạng thái cấu hình:** Giữ `H1` (`arm-a-v2.1-h1`) và `IMAGE-001` nguyên trạng; **chưa** thu thập hoặc mở Verification Holdout; **chưa** chạy model hoặc gọi API trả phí.",
            "",
            "## Thành phần đã chuẩn bị",
            "",
            "1. **Cấu trúc thư mục ngoài Git (`D:\\Projects\\cohort2-dev-collection-20261202\\`):**",
            "   - `known/` (`22` thư mục con tương ứng đủ 22 nhãn chuẩn, mỗi lớp mục tiêu 10 ảnh)",
            "   - `ooc/` (`side-plank`, `gym-near-variants/*`, `yoga-mat-non-catalog/*`, `non-exercise-idle`)",
            "   - `ambiguous-unreadable/` (`7` nhóm lỗi mờ/che khuất/ẩn góc ghế/high-plank vs push-up/crop/đa người/collage)",
            "   - `private-metadata/person-consent-registry.template.csv` (lưu mapping `person_code` ↔ `consent_reference` **ngoài Git**, không đưa danh tính vào report công khai)",
            "   - `review/cohort2-intake-review-ui.html` (giao diện nhập ảnh local + review mù 2 chuyên gia + xuất CSV/Manifest offline)",
            "2. **Tài liệu hướng dẫn & kế hoạch trong repo (metadata-only, không chứa ảnh/PII):**",
            "   - [CAPTURE-AND-LABELING-GUIDE.md](CAPTURE-AND-LABELING-GUIDE.md)",
            "   - [WAVE-COLLECTION-PLAN.md](WAVE-COLLECTION-PLAN.md)",
            "   - [cohort2-dev-manifest.template.json](cohort2-dev-manifest.template.json)",
            "   - [cohort2-intake.template.csv](cohort2-intake.template.csv)",
            "   - [intake-status.json](intake-status.json)",
            "",
            "## Giới hạn & kiểm soát bắt buộc",
            "",
            f"- `trainProvenanceStatus`: `{status_obj['trainProvenanceStatus']}` — không có tập train `IMAGE-001` để kiểm tra nên **không tuyên bố đã loại hết trùng nguồn**.",
            "- Cấm dùng dự đoán `IMAGE-001` hoặc LLM làm ground truth; toàn bộ ảnh cùng `person_code` / `source_group` / cụm `dHash <= 6` phải đi cùng nhau khi chia tập.",
            "",
        ]
    )
    bench._atomic_write_text(repo_report_dir / "README.md", repo_readme)

    return {
        "external_root": str(external_root),
        "repo_report_dir": str(repo_report_dir),
        "status": status_obj,
    }


def verify_group_coherent_split(cases: list[dict[str, Any]]) -> None:
    """Verify every person_code, source_group, and exact image_sha256 belongs to exactly one split."""
    by_person: dict[str, set[str]] = collections.defaultdict(set)
    by_group: dict[str, set[str]] = collections.defaultdict(set)
    by_sha: dict[str, set[str]] = collections.defaultdict(set)
    for idx, c in enumerate(cases, start=1):
        _validate_no_pii_or_prediction_columns(c, row_label=f"Case #{idx}")
        split = str(c.get("split", "")).strip()
        if split not in ("dev", "holdout"):
            raise ValueError(f"Case #{idx}: invalid split {split!r}")
        pcode = str(c.get("person_code", "")).strip()
        sgrp = str(c.get("source_group", "")).strip()
        sha = str(c.get("image_sha256", "")).strip().lower()
        if pcode:
            by_person[pcode].add(split)
        if sgrp:
            by_group[sgrp].add(split)
        if sha:
            by_sha[sha].add(split)

    bad_persons = {k: sorted(v) for k, v in by_person.items() if len(v) > 1}
    bad_groups = {k: sorted(v) for k, v in by_group.items() if len(v) > 1}
    bad_shas = {k: sorted(v) for k, v in by_sha.items() if len(v) > 1}
    if bad_persons or bad_groups or bad_shas:
        raise ValueError(
            f"Group-coherent split violated: persons={bad_persons}, source_groups={bad_groups}, sha256={bad_shas}"
        )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Cohort 2 Dev collection workspace & offline intake tools")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init-workspace", help="Create Cohort 2 Dev external directories, guides, template manifest, and review UI")
    p_init.add_argument("--external-root", type=Path, default=DEFAULT_EXTERNAL_ROOT)
    p_init.add_argument("--repo-report-dir", type=Path, default=DEFAULT_REPO_REPORT_DIR)

    p_scan = sub.add_parser("scan-intake", help="Offline scan of external Cohort 2 Dev folders & optional CSV/train overlap check")
    p_scan.add_argument("--external-root", type=Path, default=DEFAULT_EXTERNAL_ROOT)
    p_scan.add_argument("--repo-report-dir", type=Path, default=DEFAULT_REPO_REPORT_DIR)
    p_scan.add_argument("--fitness-coco-train-dir", type=Path, default=None)
    p_scan.add_argument("--train-manifest", type=Path, default=None)
    p_scan.add_argument("--intake-csv", type=Path, default=None)
    p_scan.add_argument("--wave-a-manifest", type=Path, default=None)

    args = parser.parse_args(argv)
    if args.cmd == "init-workspace":
        res = init_cohort2_workspace(external_root=args.external_root, repo_report_dir=args.repo_report_dir)
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "scan-intake":
        res = scan_cohort2_workspace(
            external_root=args.external_root,
            repo_report_dir=args.repo_report_dir,
            fitness_coco_train_dir=args.fitness_coco_train_dir,
            train_manifest_path=args.train_manifest,
            intake_csv_path=args.intake_csv,
            existing_cohort_manifest_path=args.wave_a_manifest,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
