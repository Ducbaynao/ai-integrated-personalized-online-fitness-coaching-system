"""Offline v4-dev review preparation, forearm-plank/ASK inventory, v2 draft prompt/schema & A/B/A2/C protocol.

Hard boundaries:
- Zero paid API calls, zero retraining, zero valid/test split access, zero product/API edits.
- Keeps manifest v3-dev, frozen v1 runner/protocol configs, and live-abc-gpt41mini-20261202 completely untouched.
- Never treats AI outputs (A/B/C) as confirmed ground truth; keeps blind predictions hidden in HTML review UI.
"""

from __future__ import annotations

import argparse
import csv
import json
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

_TOOLS_DIR = Path(__file__).resolve().parent
_REPO_ROOT = _TOOLS_DIR.parent
if str(_TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(_TOOLS_DIR))

import cohort2_candidates as c2c
import exercise_image_benchmark as bench
import pilot_3class as p3

DEFAULT_V3_MANIFEST = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v3-dev.json"
DEFAULT_V4_PREP_OUT_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "v4-dev-review-prep-20261202"
DEFAULT_V4_EXTERNAL_REVIEW_DIR = Path(
    r"D:\Projects\cohort2-dev-collection-20261202\pilot-3class-v4-review"
)

V4_OWNER_TAXONOMY_DECISIONS: list[dict[str, Any]] = [
    {
        "decision_key": "reverse_plank",
        "title": "Reverse plank (nằm ngửa hướng bụng lên trần, tay chống sau lưng)",
        "affected_case_ids": ["c2cand-003"],
        "recommended_option": "OUT_OF_SCOPE:reverse_plank",
        "options": [
            {
                "value": "OUT_OF_SCOPE:reverse_plank",
                "label": "OUT_OF_SCOPE:reverse_plank (Khuyến nghị — giữ plank chỉ cho tư thế nằm sấp prone)",
            },
            {
                "value": "SUPPORTED:plank",
                "label": "SUPPORTED:plank (Mở rộng plank sang cả tư thế ngửa người)",
            },
        ],
        "rationale": "Taxonomy hiện hành định nghĩa plank là nằm sấp hướng mặt/ngực/bụng xuống sàn; reverse plank chưa được liệt kê tường minh.",
    },
    {
        "decision_key": "wall_plank",
        "title": "Wall plank (đứng chống hai bàn tay vào tường)",
        "affected_case_ids": ["c2cand-010"],
        "recommended_option": "OUT_OF_SCOPE:wall_plank",
        "options": [
            {
                "value": "OUT_OF_SCOPE:wall_plank",
                "label": "OUT_OF_SCOPE:wall_plank (Khuyến nghị — chỉ hỗ trợ plank trên sàn/thảm)",
            },
            {
                "value": "SUPPORTED:plank",
                "label": "SUPPORTED:plank (Chấp nhận biến thể tựa tường)",
            },
        ],
        "rationale": "Hiện taxonomy quy định plank là tư thế nằm sấp hướng xuống mặt đất.",
    },
    {
        "decision_key": "wall_push_up",
        "title": "Wall push-up (đứng chống tay đẩy vào tường/cột dọc)",
        "affected_case_ids": ["p3ask-021"],
        "recommended_option": "OUT_OF_SCOPE:wall_push_up",
        "options": [
            {
                "value": "OUT_OF_SCOPE:wall_push_up",
                "label": "OUT_OF_SCOPE:wall_push_up (Khuyến nghị — giữ push-up trên sàn hoặc incline thấp)",
            },
            {
                "value": "SUPPORTED:push-up",
                "label": "SUPPORTED:push-up (Mở rộng push-up sang cả wall push-up)",
            },
        ],
        "rationale": "Thuộc danh sách biên giới §4.2 cần chủ dự án chốt để đồng nhất dữ liệu và prompt.",
    },
    {
        "decision_key": "static_high_plank_vs_top_pushup",
        "title": "Ảnh tĩnh tay thẳng nằm sấp (high plank vs đỉnh push-up không thấy nhịp gập khuỷu)",
        "affected_case_ids": [
            "c2cand-002",
            "c2cand-014",
            "c2cand-023",
            "c2cand-016",
            "c2cand-019",
            "c2cand-020",
            "c2cand-021",
            "p3ask-001",
            "p3ask-017",
            "p3ask-022",
        ],
        "recommended_option": "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
        "options": [
            {
                "value": "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
                "label": "Chuyển ASK nếu ảnh tĩnh tay thẳng không có dấu hiệu khuỷu gập/đẩy hoặc nhãn ngữ cảnh phân biệt (Khuyến nghị nhất quán ảnh tĩnh)",
            },
            {
                "value": "STRAIGHT_ARM_STATIC_TO_PLANK",
                "label": "Nằm sấp tay duỗi thẳng hoàn toàn -> plank; push-up chỉ khi thấy khuỷu gập/hạ đẩy rõ",
            },
            {
                "value": "MANUAL_PER_IMAGE_ONLY",
                "label": "Không áp quy tắc cứng; giữ/chỉnh theo từng ảnh trong lưới review bên dưới",
            },
        ],
        "rationale": "Trên ảnh tĩnh đơn khung hình, đỉnh push-up khi khóa khuỷu trùng hình học với high plank; c2cand-002/014 đang gắn plank trong khi c2cand-016/019/020/021/023/p3ask-017 đang gắn push-up.",
    },
]


# Visual proposals derived offline for v4-dev review.
# IMPORTANT: proposal_reason describes ONLY visual image evidence & taxonomy boundaries (never AI predictions)
# so the HTML review UI remains blind and unbiased.
V4_PROPOSED_CASE_REVISIONS: list[dict[str, Any]] = [
    # --- PLANK (all 14 cases in v3-dev) ---
    {
        "case_id": "c2cand-002",
        "proposal_category": "TAXONOMY_OWNER_DECISION_NEEDED",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:high_plank_vs_pushup_unclear",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Ảnh tĩnh góc ngang nằm sấp chống 2 bàn tay thẳng trên sàn; trên 1 khung hình tĩnh khó phân biệt chắc chắn static high plank với đỉnh push-up.",
    },
    {
        "case_id": "c2cand-003",
        "proposal_category": "TAXONOMY_OWNER_DECISION_NEEDED",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:reverse_plank",
        "taxonomy_decision_key": "reverse_plank",
        "visual_evidence_reason": "Người tập nằm ngửa hướng mặt và bụng lên trần, chống tay phía sau lưng (reverse plank), khác tư thế nằm sấp prone plank hiện hành.",
    },
    {
        "case_id": "c2cand-004",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:side_plank",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh thật thể hiện người tập xoay nghiêng thân sang một bên trụ 1 cẳng tay (knee side plank, tay trên giơ cao), thuộc ngoại lệ side_plank của taxonomy.",
    },
    {
        "case_id": "c2cand-005",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:yoga_pose",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Poster yoga xoay 90° ghi rõ chữ 'PURVOTTANASANA - UPWARD PLANK POSE' (tư thế yoga ngửa người), không phải prone plank.",
    },
    {
        "case_id": "c2cand-006",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:handstand",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Người tập giữ cân bằng thẳng đứng bằng tay/đầu (handstand / headstand), không phải plank nằm sấp.",
    },
    {
        "case_id": "c2cand-007",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:side_plank",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Người tập xoay nghiêng hông 90° tì 1 bên cẳng tay/bàn tay trên sàn và giơ tay còn lại lên cao (lateral side plank).",
    },
    {
        "case_id": "c2cand-008",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:side_plank",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Người tập xoay nghiêng toàn thân trụ trên 1 bàn tay thẳng, tay kia giơ lên trần (full side plank).",
    },
    {
        "case_id": "c2cand-009",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:bird_dog",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Động tác chống 1 tay và 1 đầu gối dưới cỏ, duỗi tay và chân đối diện (bird-dog balance pose), không phải plank.",
    },
    {
        "case_id": "c2cand-010",
        "proposal_category": "TAXONOMY_OWNER_DECISION_NEEDED",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:wall_plank",
        "taxonomy_decision_key": "wall_plank",
        "visual_evidence_reason": "Ảnh đồ họa 'Yoga Poses Asana' đứng chống hai tay vào tường (wall plank / wall push-up); cần chủ dự án chốt có gộp vào floor-prone plank hay loại.",
    },
    {
        "case_id": "c2cand-011",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:yoga_pose",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Tư thế yoga/giãn cơ nằm úp thân sát sàn, nâng chân và đưa tay ra sau (locust/bow stretch), không chống khuỷu/bàn tay tạo plank.",
    },
    {
        "case_id": "c2cand-012",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:side_plank",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh xoay 90° cho thấy rõ tư thế side plank trên 1 cẳng tay kèm nâng 1 chân lên cao.",
    },
    {
        "case_id": "c2cand-013",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:handstand",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh đồ họa chữ 'F.S.P.Y' chống tay thẳng trên sàn, đặt 2 bàn chân vuông góc lên tường (wall L-handstand / inverted hold).",
    },
    {
        "case_id": "c2cand-014",
        "proposal_category": "TAXONOMY_OWNER_DECISION_NEEDED",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:high_plank_vs_pushup_unclear",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Ảnh tĩnh nằm sấp chống 2 tay thẳng trên thảm xanh; thiếu bằng chứng tĩnh phân biệt với đỉnh push-up nếu chưa chốt chính sách high plank.",
    },
    {
        "case_id": "p3ask-001",
        "proposal_category": "KEEP_SUPPORTED_CONFIRM_BOUNDARY",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "plank",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Hình minh họa Verywell ghi rõ nhãn hướng dẫn 'PLANK POSE' (nằm sấp giữ thẳng tay — static high plank rõ ràng nhờ ngữ cảnh hướng dẫn).",
    },
    # --- SQUAT (13 cases with label/evidence/boundary questions) ---
    {
        "case_id": "c2cand-031",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:standing_idle",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Frame chụp nam đứng thẳng hoàn toàn hai gối duỗi, cầm chai/vật nhỏ trước ngực, chưa thấy gập hông-gối của squat.",
    },
    {
        "case_id": "c2cand-041",
        "proposal_category": "LIKELY_MISLABELED_IN_SOURCE",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:rotated_orientation_unclear",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh xoay ngang 90° có dây kháng lực ở đùi; mất tham chiếu mặt sàn khiến dáng người trông giống nằm/ngồi nâng chân hoặc squat xoay khung.",
    },
    {
        "case_id": "c2cand-043",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:dumbbell_squat_vs_deadlift_unclear",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Minh họa cầm 2 tạ đơn dọc hai bên đùi ở góc tĩnh với thân hơi gập tới trước; dễ chồng lấn thị giác giữa dumbbell squat và dumbbell deadlift.",
    },
    {
        "case_id": "c2cand-044",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:dumbbell_squat_vs_deadlift_unclear",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh chụp chính diện nam cầm 2 tạ đơn hai bên đùi; thiếu góc nghiêng quỹ đạo hông-gối để phân biệt dứt khoát dumbbell squat và RDL/deadlift.",
    },
    {
        "case_id": "p3ask-002",
        "proposal_category": "QUALITY_CHECK_KEEP_OR_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:motion_blur_or_low_light",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Frame quay rộng trong phòng gym hơi mờ nhòe nhưng dáng ngồi xổm hai chân mở vẫn nhận diện được; cần chủ dự án quyết định giữ 'squat' hay chuyển 'ASK'.",
    },
    {
        "case_id": "p3ask-004",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:motion_blur_or_low_light",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Frame có motion blur rõ ở khuôn mặt và cánh tay nhưng tư thế hạ thấp hông-gối tương đối rõ; cân nhắc giữ 'squat' hoặc chuyển 'ASK'.",
    },
    {
        "case_id": "p3ask-007",
        "proposal_category": "QUALITY_CHECK_KEEP_OR_ASK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "squat",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh hơi thiếu sáng góc cửa nhưng đường nét cơ thể gập hông-gối squat khá rõ; đưa vào review để đối chiếu ngưỡng ASK về độ tối.",
    },
    {
        "case_id": "p3ask-008",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:distant_or_small_crop",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Camera an ninh góc rất cao và xa trong phòng gym đông người; nhân vật góc phải dưới nhỏ và dễ nhìn nhầm thành ngồi sát sàn.",
    },
    {
        "case_id": "p3ask-010",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:distant_or_small_crop",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Cảnh phòng tối và xa, nhân vật nhỏ bên phải chỉ hơi chùng gối (quarter-squat / chuyển pha đứng), thiếu bằng chứng định danh squat.",
    },
    {
        "case_id": "p3ask-011",
        "proposal_category": "QUALITY_CHECK_KEEP_OR_ASK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "squat",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ngược sáng cửa sổ và hơi mờ nhẹ ở phòng khách nhưng nhìn rõ hai đùi/gối mở tư thế squat; xem đối chiếu ngưỡng mờ với p3ask-002/004.",
    },
    {
        "case_id": "p3ask-014",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:motion_blur_or_low_light",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Frame thiếu sáng nghiêm trọng (gần như tối đen); không đủ ánh sáng xác minh chắc chắn động tác.",
    },
    {
        "case_id": "p3ask-023",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:rotated_orientation_unclear",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh xoay ngang 90°, người tập nhỏ và mờ ở góc khung hình, không thấy rõ trụ hai chân cân bằng vs bước chéo.",
    },
    {
        "case_id": "p3ask-024",
        "proposal_category": "INSUFFICIENT_EVIDENCE_CANDIDATE_ASK",
        "proposed_pilot_status": "ASK",
        "proposed_pilot_label": "ASK:rotated_orientation_unclear",
        "taxonomy_decision_key": None,
        "visual_evidence_reason": "Ảnh xoay ngang 90°, góc rất xa và tối, nhân vật cầm tạ trông gần như đứng thẳng hoặc nghỉ giữa rep.",
    },
    # --- PUSH-UP (8 boundary cases: wall push-up + straight-arm top-of-push-up static frames) ---
    {
        "case_id": "p3ask-021",
        "proposal_category": "TAXONOMY_OWNER_DECISION_NEEDED",
        "proposed_pilot_status": "OUT_OF_SCOPE",
        "proposed_pilot_label": "OUT_OF_SCOPE:wall_push_up",
        "taxonomy_decision_key": "wall_push_up",
        "visual_evidence_reason": "Ảnh minh họa rõ động tác đẩy tay vào tường/cột dọc (wall push-up); cần chủ dự án chốt thuộc SUPPORTED:push-up hay OUT_OF_SCOPE:wall_push_up.",
    },
    {
        "case_id": "c2cand-023",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Ảnh tĩnh nằm sấp chống 2 bàn tay gần như khóa thẳng ở điểm cao nhất; cần đối chiếu nhất quán với quyết định #4 (giữ push-up hay chuyển ASK cùng c2cand-002/014).",
    },
    {
        "case_id": "c2cand-016",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Frame cắt từ chuỗi push-up ở vị trí đỉnh tay duỗi thẳng; kiểm tra sự nhất quán với quy tắc ảnh tĩnh high plank vs đỉnh push-up.",
    },
    {
        "case_id": "c2cand-019",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Ảnh ngoài trời tay duỗi thẳng hoàn toàn trên cỏ; kiểm tra sự nhất quán với quy tắc high plank vs đỉnh push-up.",
    },
    {
        "case_id": "c2cand-020",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Frame tay duỗi thẳng tương đồng c2cand-019; kiểm tra sự nhất quán với quyết định #4.",
    },
    {
        "case_id": "c2cand-021",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Frame đánh số '1' trong phòng gym ở vị trí tay duỗi thẳng chống thảm; kiểm tra nhất quán với quyết định #4.",
    },
    {
        "case_id": "p3ask-017",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Frame vị trí đỉnh tay duỗi thẳng trong gym (cùng bộ với chuỗi hạ người push-up); kiểm tra nhất quán quyết định #4.",
    },
    {
        "case_id": "p3ask-022",
        "proposal_category": "BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK",
        "proposed_pilot_status": "SUPPORTED",
        "proposed_pilot_label": "push-up",
        "taxonomy_decision_key": "static_high_plank_vs_top_pushup",
        "visual_evidence_reason": "Ảnh sân thượng ghi nhãn chữ 'PROTRACTION / DEPRESSION' (scapular push-up ở vị trí tay thẳng trên đỉnh); cần kiểm tra có giữ trong push-up không.",
    },
]

# ==============================================================================
# DRAFT V2 Prompt, Schema & A/B/A2/C Protocol (NOT active in frozen v1 runner)
# ==============================================================================

PILOT_3CLASS_V2_DRAFT_SYSTEM_PROMPT = (
    "You are an objective computer-vision verifier for a 3-exercise fitness pilot "
    "(plank, push-up, squat). First inspect body orientation (prone/supine/lateral/upright), "
    "joint angles (elbows, hips, knees), support points (forearms, hands, feet), and image clarity "
    "(blur/darkness/distance/crop). Output strict JSON in exact schema order so your brief "
    "reasoning precedes the final decision. Never fabricate certainty on unclear images."
)

PILOT_3CLASS_V2_DRAFT_RESPONSE_SCHEMA: dict[str, Any] = {
    "name": "exercise_image_3class_pilot_v2_draft_prediction",
    "strict": True,
    "schema": {
        "type": "object",
        "properties": {
            "observed_exercise": {"type": "string"},
            "reasoning_brief": {"type": "string"},
            "decision": {
                "type": "string",
                "enum": ["SUPPORTED", "OUT_OF_SCOPE", "ASK"],
            },
            "predicted_label": {
                "type": ["string", "null"],
                "enum": ["plank", "push-up", "squat", None],
            },
            "out_of_scope_detail": {"type": ["string", "null"]},
            "ask_reason": {"type": ["string", "null"]},
            "top3": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "label": {"type": "string"},
                        "score": {"type": "number"},
                    },
                    "required": ["label", "score"],
                    "additionalProperties": False,
                },
            },
        },
        "required": [
            "observed_exercise",
            "reasoning_brief",
            "decision",
            "predicted_label",
            "out_of_scope_detail",
            "ask_reason",
            "top3",
        ],
        "additionalProperties": False,
    },
}


def build_pilot_3class_v2_draft_shared_rules(
    *,
    reverse_plank_ooc: bool = True,
    wall_plank_ooc: bool = True,
    wall_pushup_ooc: bool = True,
    high_plank_policy: Literal[
        "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
        "STRAIGHT_ARM_STATIC_TO_PLANK",
        "ALLOW_WITH_CONTEXT",
    ] = "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
) -> str:
    """Shared taxonomy & boundary block identical across Stage 1, A2 (blind verify), and C (Reconcile)."""
    rev_txt = "reverse plank (facing upward) is OUT_OF_SCOPE" if reverse_plank_ooc else "reverse plank is included in 'plank'"
    wplank_txt = "wall plank is OUT_OF_SCOPE" if wall_plank_ooc else "wall plank is included in 'plank'"
    wpush_txt = "wall push-up is OUT_OF_SCOPE" if wall_pushup_ooc else "wall push-up is included in 'push-up'"
    if high_plank_policy == "STRAIGHT_ARM_STATIC_TO_PLANK":
        hp_rule = (
            "Static prone straight-arm hold facing downward belongs to 'plank'; classify as 'push-up' "
            "only when elbows are clearly bent or lowering/pressing."
        )
    elif high_plank_policy == "ALLOW_WITH_CONTEXT":
        hp_rule = (
            "Prone static straight-arm hold with explicit plank posture/instructional cue belongs to 'plank'; "
            "when genuinely indistinguishable between static high plank and top of push-up, set decision='ASK'."
        )
    else:
        hp_rule = (
            "If a straight-arm prone image shows clear static plank context/cue, use 'plank'; "
            "if it clearly belongs to an active push-up lowering/pressing context, use 'push-up'; "
            "if a single frame with locked elbows lacks discriminating cues between static high plank and top of push-up, set decision='ASK'."
        )

    return (
        f"Classify the primary gym exercise under 3-class pilot taxonomy {p3.PILOT_3CLASS_TAXONOMY_VERSION} (v2 draft).\n"
        "Supported product classes (exact strings only): [plank, push-up, squat].\n"
        "1) 'plank': prone body (chest/abdomen/hips/toes facing downward toward the floor) holding straight alignment "
        "on two forearms (forearm plank) OR static straight arms (high plank). Side camera angles (45-90 deg) of a "
        f"prone plank STILL belong to 'plank' even when the far arm is partially occluded. ({hp_rule} {rev_txt}; {wplank_txt}).\n"
        "2) 'push-up': prone hands supporting torso with visibly bent elbows or clear pressing/lowering chest phase "
        f"(includes standard, knee, incline hands push-up; {wpush_txt}).\n"
        "3) 'squat': bilateral hip-and-knee flexion with both feet planted on the floor. INCLUDES ALL DEPTHS AND WEIGHTED "
        "SQUAT VARIANTS: bodyweight squat, deep/mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, "
        "and barbell back / front squat.\n"
        "OUT_OF_SCOPE vs ASK boundaries:\n"
        "- Set decision='OUT_OF_SCOPE', predicted_label=null, fill out_of_scope_detail ONLY when a movement/pose is "
        "CLEARLY identifiable as an unsupported exercise (e.g. lateral side plank rotated ~90 deg onto ONE forearm/hand, "
        "lunge/split squat, crunches, jumping jacks, yoga poses such as upward plank/Purvottanasana or locust/cobra/child, "
        "handstand/inverted hold, bird-dog, dumbbell deadlift hip-hinge, or clearly upright standing idle).\n"
        "- Set decision='ASK', predicted_label=null, fill ask_reason when visual evidence is insufficient to tell reliably "
        "(severe darkness/underexposure, motion blur, tiny/distant subject, sideways 90deg orientation ambiguity, heavy occlusion, "
        "or ambiguous static high-plank vs top-of-push-up / dumbbell squat vs deadlift). NEVER downgrade an unreadable/dark/blurry "
        "image into OUT_OF_SCOPE unless a different unsupported exercise is clearly visible.\n"
        "Note on sideways orientation or multi-panel collages: if the exercise itself is unmistakable (e.g. a rotated photo clearly "
        "showing bilateral squat, or a multi-frame push-up sequence), classify it as that exercise rather than rejecting for layout alone."
    )


def build_pilot_3class_v2_draft_stage1_prompt(
    *,
    reverse_plank_ooc: bool = True,
    wall_plank_ooc: bool = True,
    wall_pushup_ooc: bool = True,
    high_plank_policy: Literal[
        "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
        "STRAIGHT_ARM_STATIC_TO_PLANK",
        "ALLOW_WITH_CONTEXT",
    ] = "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
) -> str:
    """Draft Stage-1 prompt (= Arm A v2), independent of classifier B."""
    rules = build_pilot_3class_v2_draft_shared_rules(
        reverse_plank_ooc=reverse_plank_ooc,
        wall_plank_ooc=wall_plank_ooc,
        wall_pushup_ooc=wall_pushup_ooc,
        high_plank_policy=high_plank_policy,
    )
    return (
        f"{rules}\n\n"
        "First state what posture/joints you observe in observed_exercise and reasoning_brief, then emit decision and predicted_label "
        "in strict JSON matching schema exercise_image_3class_pilot_v2_draft_prediction."
    )


def build_pilot_3class_v2_draft_stage2_pair(
    stage1_rec: dict[str, Any],
    b_rec: dict[str, Any] | None = None,
    *,
    reverse_plank_ooc: bool = True,
    wall_plank_ooc: bool = True,
    wall_pushup_ooc: bool = True,
    high_plank_policy: Literal[
        "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
        "STRAIGHT_ARM_STATIC_TO_PLANK",
        "ALLOW_WITH_CONTEXT",
    ] = "PER_IMAGE_ASK_WHEN_INDISTINGUISHABLE",
) -> tuple[str, str]:
    """Return matched Stage-2 prompts (prompt_a2_without_b, prompt_c_with_b) sharing identical rules & Stage-1 text."""
    rules = build_pilot_3class_v2_draft_shared_rules(
        reverse_plank_ooc=reverse_plank_ooc,
        wall_plank_ooc=wall_plank_ooc,
        wall_pushup_ooc=wall_pushup_ooc,
        high_plank_policy=high_plank_policy,
    )
    s1_str = (
        f"decision={stage1_rec.get('decision')}, predicted_label={stage1_rec.get('predicted_label')}, "
        f"observed_exercise={stage1_rec.get('observed_exercise') or 'unknown'}"
    )
    common_prefix = (
        f"{rules}\n\n"
        f"Independent Step-1 visual assessment: [{s1_str}].\n"
        "Second-pass verification instruction (same across Arms A2 and C): Re-inspect the ORIGINAL IMAGE carefully against the rules above. "
        "Correct Step-1 if an included variant (such as deep squat, wide-stance/sumo/plie squat, dumbbell/barbell squat, "
        "or prone straight-arm high plank) was mistakenly excluded, OR if an unclear dark/blurry frame needs 'ASK'. "
    )
    common_suffix = (
        "\nFirst write observed_exercise and reasoning_brief, then emit decision and predicted_label in strict JSON matching "
        "schema exercise_image_3class_pilot_v2_draft_prediction."
    )

    prompt_a2 = (
        f"{common_prefix}"
        "No external classifier output is provided in this control arm."
        f"{common_suffix}"
    )

    b_data = b_rec or {}
    top3_str = ", ".join(
        f"{item['label']}:{round(float(item['score']), 4)}"
        for item in b_data.get("raw_22_top3", [])
    )
    b_scope = (
        f"scope_decision={b_data.get('scope_decision')}, "
        f"scope_predicted_label={b_data.get('scope_predicted_label')}, "
        f"raw_top1_outside_3class={b_data.get('raw_22_outside_3class_label')}"
    )
    prompt_c = (
        f"{common_prefix}"
        f"Auxiliary local classifier IMAGE-001 (frozen 22-class EfficientNet-B0, top-3 scoreType=uncalibrated_softmax): [{top3_str}]; "
        f"3-class raw mapping: [{b_scope}]. "
        "CRITICAL GUARD: IMAGE-001 cannot output OUT_OF_SCOPE or ASK and suffers severe domain shift/OOC overconfidence. "
        "Trust DIRECT VISUAL EVIDENCE in the original image over IMAGE-001. Never change an unreadable/dark 'ASK' image into "
        "OUT_OF_SCOPE solely because IMAGE-001 predicted one of its 22 gym classes."
        f"{common_suffix}"
    )
    return prompt_a2, prompt_c


def _dhash8_file(img_path: Path) -> tuple[int, ...]:
    hashes, _ = c2c._dihedral_dhash8(img_path)
    return hashes


def _min_dihedral_dist(h_a: tuple[int, ...], h_b: tuple[int, ...]) -> int:
    return min((a ^ b).bit_count() for a in h_a for b in h_b)


def inventory_missing_forearm_plank_and_ask(
    *,
    v3_manifest_path: Path = DEFAULT_V3_MANIFEST,
    unseen75_manifest_path: Path = p3.DEFAULT_P2_COHORT1_V2_MANIFEST,
    ext70_manifest_path: Path = p3.DEFAULT_EXT70_REVIEWED_MANIFEST,
    wave_a_inventory_path: Path = Path(
        "reports/evaluation/exercise-image/cohort2-dev-collection-20261202/"
        "wave-a-candidates-20261202/inventory-and-overlap-summary.json"
    ),
    d1_root: Path = c2c.DEFAULT_D1_ROOT,
    d2_root: Path = c2c.DEFAULT_D2_ROOT,
    prev_coco_root: Path = c2c.DEFAULT_PREV_COCO_ROOT,
    wave_a_external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    ask_external_review_dir: Path | None = p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Offline inventory of remaining forearm-plank and ASK candidates across permitted train sources."""
    v3_obj = json.loads(v3_manifest_path.resolve().read_bytes().decode("utf-8"))
    v3_cases = list(v3_obj.get("cases", []))
    v3_shas = {str(c["image_sha256"]).lower() for c in v3_cases}
    v3_groups = {str(c["source_group"]) for c in v3_cases}
    v3_dhashes: dict[str, tuple[int, ...]] = {}
    for c in v3_cases:
        img_p = p3._resolve_case_disk_image_path(
            c,
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=wave_a_external_review_dir,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=ask_external_review_dir,
        )
        if img_p is not None and img_p.is_file():
            v3_dhashes[str(c["case_id"])] = _dhash8_file(img_p)

    # Check reviewed PREV/train planks from unseen75 & ext70 (dev-only history, zero overlap with holdout claims)
    prev_train_dir = prev_coco_root.resolve() / "train"
    prev_plank_pool: list[dict[str, Any]] = []
    seen_prev_shas: set[str] = set()
    for src_name, man_path in (
        ("unseen75_cohort1_h1_reviewed", unseen75_manifest_path.resolve()),
        ("ext70_pilot_reviewed", ext70_manifest_path.resolve()),
    ):
        if not man_path.is_file():
            continue
        m_cases = list(json.loads(man_path.read_bytes().decode("utf-8")).get("cases", []))
        for c in m_cases:
            gt = c.get("v2_reviewed_ground_truth") or c.get("ground_truth")
            if gt != "plank":
                continue
            sha = str(c["image_sha256"]).lower()
            uri = str(c.get("protected_uri", ""))
            disk_p = prev_train_dir / uri
            if not disk_p.is_file():
                continue
            cand_dh = _dhash8_file(disk_p)
            min_v3_dist = min(_min_dihedral_dist(cand_dh, h) for h in v3_dhashes.values()) if v3_dhashes else 64
            prev_plank_pool.append(
                {
                    "source_manifest": src_name,
                    "original_case_id": c["case_id"],
                    "source_group": c.get("source_group"),
                    "protected_uri": f"PREV/train/{uri}",
                    "image_sha256": sha,
                    "sha_overlap_with_v3": sha in v3_shas,
                    "sha_overlap_with_earlier_prev": sha in seen_prev_shas,
                    "min_dhash_distance_to_v3": min_v3_dist,
                    "near_duplicate_dhash_le_6": min_v3_dist <= 6,
                    "note": "PREV/train user-reviewed plank (dev-only; used in Cohort 1 tuning; verify forearm vs high plank visually).",
                }
            )
            seen_prev_shas.add(sha)

    clean_prev_planks = [
        item
        for item in prev_plank_pool
        if not item["sha_overlap_with_v3"]
        and not item["sha_overlap_with_earlier_prev"]
        and not item["near_duplicate_dhash_le_6"]
    ]

    inv_summary = json.loads(wave_a_inventory_path.resolve().read_bytes().decode("utf-8"))
    d2_plank_clean_total = int(inv_summary["cleanSourceGroupsByProposedLabel"].get("plank", 0))
    d2_plank_used_in_v3 = sum(
        1
        for c in v3_cases
        if c.get("pilot_label") == "plank" and str(c.get("protected_uri", "")).startswith("D2/train/")
    )
    d2_plank_remaining_unreviewed = max(0, d2_plank_clean_total - d2_plank_used_in_v3)

    # Proposal impact projection on v3 (NOT ground truth)
    prop_counts = {
        "v3_plank_total": sum(1 for c in v3_cases if c.get("pilot_label") == "plank"),
        "v3_forearm_plank_confirmed_count_observed": 0,
        "v3_ask_total": sum(1 for c in v3_cases if c.get("pilot_status") == "ASK"),
        "v4_proposed_keep_plank": sum(1 for r in V4_PROPOSED_CASE_REVISIONS if r["proposed_pilot_label"] == "plank"),
        "v4_proposed_to_ask_count": sum(1 for r in V4_PROPOSED_CASE_REVISIONS if r["proposed_pilot_status"] == "ASK"),
        "v4_proposed_to_ooc_count": sum(1 for r in V4_PROPOSED_CASE_REVISIONS if r["proposed_pilot_status"] == "OUT_OF_SCOPE"),
    }

    target_forearm_plank_min = 12
    target_ask_min = 15
    target_ask_max = 20
    projected_ask = prop_counts["v4_proposed_to_ask_count"]

    return {
        "schemaVersion": "pilot-3class-v4-forearm-plank-and-ask-inventory-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "scope": "OFFLINE_TRAIN_AND_EXISTING_DEV_ONLY (valid/test unopened; 0 external downloads; 0 paid APIs; specialist NOT mandatory)",
        "currentV3AndProposalProjection": prop_counts,
        "forearmPlankGapAndSupply": {
            "targetForearmPlankMin": target_forearm_plank_min,
            "currentForearmPlankObservedInV3": 0,
            "shortfall": target_forearm_plank_min,
            "availableReviewedPrevTrainPlanks": {
                "totalFoundOnDisk": len(prev_plank_pool),
                "cleanAfterShaAndDhashCheck": len(clean_prev_planks),
                "nearDuplicateOrOverlapCount": len(prev_plank_pool) - len(clean_prev_planks),
                "candidates": prev_plank_pool,
            },
            "remainingD2TrainPlankGroupsUnselectedInV3": d2_plank_remaining_unreviewed,
            "d2Warning": "Wave A inspection showed 9/14 sampled D2/plank groups were side_plank/yoga/handstand/bird-dog; any selection from D2 remaining 98 groups MUST pass owner visual review first.",
        },
        "askGapAndSupply": {
            "currentAskInV3": 0,
            "targetAskRange": [target_ask_min, target_ask_max],
            "projectedAskIfProposalsAccepted": projected_ask,
            "remainingNewAskNeededMin": max(0, target_ask_min - projected_ask),
            "remainingNewAskNeededMax": max(0, target_ask_max - projected_ask),
            "nonSpecialistSupplementChecklist": [
                {
                    "bucket": "motion_blur_or_low_light",
                    "target_add": "2-4",
                    "how_to_source": "Ảnh tự chụp bằng điện thoại trong điều kiện thiếu sáng/chuyển động nhẹ hoặc lọc ngưỡng mờ/tối từ phần chưa dùng của D1/D2/PREV train (lưu ngoài Git tại D:\\Projects\\cohort2-dev-collection-20261202\\ambiguous-unreadable\\).",
                },
                {
                    "bucket": "heavy_occlusion",
                    "target_add": "2-3",
                    "how_to_source": "Chụp góc bị bàn tập/tạ/đồ vật che khớp khuỷu/vai/hông-gối (>50% khớp chính bị khuất).",
                },
                {
                    "bucket": "extreme_crop_or_distant",
                    "target_add": "2-3",
                    "how_to_source": "Crop mất chi/khớp chính hoặc quay xa phòng rộng.",
                },
                {
                    "bucket": "multi_person_conflicting",
                    "target_add": "2",
                    "how_to_source": "Ảnh có >=2 người tập các bài khác nhau trong cùng khung hình (không có khung chọn người chính).",
                },
            ],
        },
        "v3SourceGroupCount": len(v3_groups),
    }


def _build_v4_blind_review_html(
    *,
    v3_manifest_sha256: str,
    proposals_sha256: str,
    review_items: list[dict[str, Any]],
    taxonomy_decisions: list[dict[str, Any]],
) -> str:
    """Build blind v4-dev HTML review UI (hides all AI predictions; supports SUPPORTED/OUT_OF_SCOPE/ASK + 4 owner policy choices)."""
    ooc_options = [
        "OUT_OF_SCOPE:side_plank",
        "OUT_OF_SCOPE:reverse_plank",
        "OUT_OF_SCOPE:wall_plank",
        "OUT_OF_SCOPE:wall_push_up",
        "OUT_OF_SCOPE:yoga_pose",
        "OUT_OF_SCOPE:handstand",
        "OUT_OF_SCOPE:bird_dog",
        "OUT_OF_SCOPE:standing_idle",
        "OUT_OF_SCOPE:lunge",
        "OUT_OF_SCOPE:crunches",
        "OUT_OF_SCOPE:jumping_jacks",
        "OUT_OF_SCOPE:superman",
        "OUT_OF_SCOPE:other",
    ]
    ask_options = [
        "ASK:motion_blur_or_low_light",
        "ASK:distant_or_small_crop",
        "ASK:rotated_orientation_unclear",
        "ASK:high_plank_vs_pushup_unclear",
        "ASK:dumbbell_squat_vs_deadlift_unclear",
        "ASK:occlusion_or_other",
    ]
    payload = {
        "v3ManifestSha256": v3_manifest_sha256,
        "proposalsSha256": proposals_sha256,
        "proposalStatus": "PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT",
        "supportedLabels": list(p3.PILOT_3CLASS_LABELS),
        "oocLabels": ooc_options,
        "askLabels": ask_options,
        "taxonomyDecisions": taxonomy_decisions,
        "pages": [
            {"id": "ALL", "title": f"Tất cả ({len(review_items)})"},
            {"id": "plank", "title": f"Plank ({sum(1 for x in review_items if x['current_pilot_label']=='plank')})"},
            {"id": "squat", "title": f"Squat ({sum(1 for x in review_items if x['current_pilot_label']=='squat')})"},
            {"id": "push-up", "title": f"Push-up ({sum(1 for x in review_items if x['current_pilot_label']=='push-up')})"},
        ],
        "cases": review_items,
    }
    embedded_json = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pilot 3-Class — Review v4-dev (Blind AI Predictions)</title>
<style>
  :root {{ --bg:#f1f5f9; --card:#fff; --ink:#0f172a; --muted:#475569; --border:#cbd5e1; --blue:#1d4ed8; --green:#15803d; --amber:#b45309; --red:#b91c1c; --purple:#6d28d9; }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--ink); }}
  header {{ position:sticky; top:0; z-index:20; background:#0f172a; color:#fff; padding:12px 20px; box-shadow:0 2px 8px rgba(0,0,0,.15); }}
  .banner {{ background:#fef3c7; color:#78350f; border-bottom:1px solid #f59e0b; padding:9px 20px; font-size:13px; line-height:1.45; }}
  .policy-panel {{ background:#eff6ff; border-bottom:2px solid #93c5fd; padding:14px 20px; }}
  .policy-grid {{ display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:12px; margin-top:10px; }}
  .policy-card {{ background:#fff; border:1px solid #bfdbfe; border-radius:8px; padding:10px 12px; font-size:12.5px; }}
  .toolbar {{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; padding:10px 20px; background:#fff; border-bottom:1px solid var(--border); }}
  .tabs {{ display:flex; flex-wrap:wrap; gap:6px; }}
  .tab {{ border:1px solid var(--border); background:#fff; padding:6px 10px; border-radius:6px; cursor:pointer; font-size:13px; }}
  .tab.active {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn {{ border:1px solid var(--border); background:#fff; padding:7px 12px; border-radius:6px; cursor:pointer; font-size:13px; font-weight:600; }}
  .btn.primary {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn.danger {{ color:var(--red); border-color:#fecaca; }}
  .grid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(380px, 1fr)); gap:16px; padding:18px 20px; }}
  .card {{ background:var(--card); border:2px solid var(--border); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }}
  .card.status-SUPPORTED {{ border-color:#22c55e; }}
  .card.status-OUT_OF_SCOPE {{ border-color:#f59e0b; }}
  .card.status-ASK {{ border-color:#8b5cf6; }}
  .img-wrap {{ background:#111827; display:flex; align-items:center; justify-content:center; height:320px; cursor:zoom-in; }}
  .img-wrap img {{ width:100%; height:100%; object-fit:contain; }}
  .meta {{ padding:12px; display:flex; flex-direction:column; gap:8px; font-size:12.5px; }}
  .row-top {{ display:flex; justify-content:space-between; align-items:center; font-weight:700; font-size:13px; }}
  .badge {{ font-size:11px; padding:2px 7px; border-radius:999px; font-weight:700; display:inline-block; }}
  .b-cur {{ background:#e2e8f0; color:#334155; }}
  .b-prop {{ background:#dbeafe; color:#1e40af; }}
  .reason-box {{ background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:7px 9px; color:#334155; line-height:1.4; }}
  .choices {{ display:grid; grid-template-columns:repeat(3, 1fr); gap:6px; }}
  .cbtn {{ border:1px solid var(--border); background:#f8fafc; padding:7px 4px; border-radius:6px; cursor:pointer; font-size:12px; font-weight:700; text-align:center; }}
  .cbtn.sel-SUPPORTED {{ background:#16a34a; color:#fff; border-color:#16a34a; }}
  .cbtn.sel-OUT_OF_SCOPE {{ background:#d97706; color:#fff; border-color:#d97706; }}
  .cbtn.sel-ASK {{ background:#7c3aed; color:#fff; border-color:#7c3aed; }}
  .quick-row {{ display:flex; gap:6px; }}
  .quick-row button {{ flex:1; font-size:11.5px; padding:4px 6px; border:1px solid var(--border); background:#fff; border-radius:5px; cursor:pointer; }}
  select, input[type="text"] {{ width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:5px; font-size:12px; }}
  .modal {{ position:fixed; inset:0; background:rgba(0,0,0,.85); display:none; align-items:center; justify-content:center; z-index:50; padding:24px; }}
  .modal.open {{ display:flex; }}
  .modal img {{ max-width:92vw; max-height:88vh; background:#fff; border-radius:8px; }}
</style>
</head>
<body>
<header>
  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
    <div>
      <strong>Pilot 3-Class — Giao Diện Review Chỉnh Nhãn & Ranh Giới cho v4-dev</strong>
      <span style="opacity:.8;font-size:12px;margin-left:8px;">v3 SHA: {v3_manifest_sha256[:12]} | Proposals SHA: {proposals_sha256[:12]}</span>
    </div>
    <div id="progressText" style="font-size:13px;font-weight:700;">Đã chốt: 0 / {len(review_items)}</div>
  </div>
</header>
<div class="banner">
  <strong>Chế độ MÙ dự đoán AI (Offline):</strong> Toàn bộ kết quả đúng/sai và nhãn dự đoán của Arm A / B / C được <strong>ẩn hoàn toàn</strong>.
  Các đề xuất dưới đây ở trạng thái <code>PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT</code> — <strong>không</strong> coi là ground truth cho tới khi bạn chốt và xuất CSV.
  Giữ nguyên manifest v3 và cấu hình cũ đã đóng băng.
</div>

<section class="policy-panel">
  <strong>4 Quyết Định Taxonomy Cần Chủ Dự Án Chốt (tách riêng trước khi áp dụng v4-dev):</strong>
  <div class="policy-grid" id="policyGrid"></div>
</section>

<div class="toolbar">
  <div class="tabs" id="pageTabs"></div>
  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
    <select id="catFilter" style="width:auto;">
      <option value="ALL">Tất cả loại đề xuất</option>
      <option value="UNREVIEWED">Chỉ ca chưa chốt</option>
      <option value="LIKELY_MISLABELED_IN_SOURCE">Sai nhãn nguồn rõ</option>
      <option value="TAXONOMY_OWNER_DECISION_NEEDED">Cần chốt taxonomy</option>
      <option value="INSUFFICIENT_EVIDENCE_CANDIDATE_ASK">Thiếu bằng chứng (ASK)</option>
      <option value="BOUNDARY_TOP_PUSHUP_VS_HIGH_PLANK">Ranh giới đỉnh push-up / high plank</option>
    </select>
    <button class="btn" id="acceptAllProposalsBtn">Điền nhanh theo nhãn đề xuất (ca chưa chốt)</button>
    <button class="btn primary" id="exportCsvBtn">Xuất CSV v4-reviewed</button>
    <button class="btn" id="exportJsonBtn">Xuất JSON</button>
    <button class="btn danger" id="resetBtn">Đặt lại</button>
  </div>
</div>

<main class="grid" id="cardGrid"></main>
<div class="modal" id="zoomModal"><img id="zoomImg" alt="zoom"></div>

<script>
const DATA = {embedded_json};
const STORE_KEY = "pilot3_v4_review_" + DATA.proposalsSha256;
let state = {{ policies: {{}}, cases: {{}} }};
try {{
  const parsed = JSON.parse(localStorage.getItem(STORE_KEY) || "{{}}");
  if (parsed && parsed.cases) state = parsed;
}} catch {{}}
let activeTab = "ALL";
let activeCat = "ALL";

function saveState() {{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }}
function esc(s) {{ return String(s || "").replace(/[&<>"]/g, c => ({{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}}[c])); }}
function getCaseState(cid) {{ return state.cases[cid] || {{ status: "", label: "", include: "YES", note: "" }}; }}

function renderPolicies() {{
  const grid = document.getElementById("policyGrid");
  grid.innerHTML = "";
  for (const d of DATA.taxonomyDecisions) {{
    const curVal = state.policies[d.decision_key] || d.recommended_option;
    if (!state.policies[d.decision_key]) state.policies[d.decision_key] = curVal;
    const card = document.createElement("div");
    card.className = "policy-card";
    const opts = d.options.map(o => `<option value="${{esc(o.value)}}" ${{curVal===o.value?"selected":""}}>${{esc(o.label)}}</option>`).join("");
    card.innerHTML = `
      <div><strong>${{esc(d.title)}}</strong></div>
      <div style="color:#475569;margin:4px 0;">Ca liên quan: <code>${{esc(d.affected_case_ids.join(", "))}}</code></div>
      <div style="color:#334155;margin-bottom:6px;">${{esc(d.rationale)}}</div>
      <select data-pol="${{esc(d.decision_key)}}">${{opts}}</select>
    `;
    card.querySelector("select").onchange = (e) => {{
      state.policies[d.decision_key] = e.target.value;
      saveState();
    }};
    grid.appendChild(card);
  }}
  saveState();
}}

function renderTabs() {{
  const el = document.getElementById("pageTabs");
  el.innerHTML = "";
  for (const t of DATA.pages) {{
    const b = document.createElement("button");
    b.className = "tab" + (activeTab === t.id ? " active" : "");
    b.textContent = t.title;
    b.onclick = () => {{ activeTab = t.id; renderTabs(); renderCards(); }};
    el.appendChild(b);
  }}
}}

function updateProgress() {{
  let done = 0, sup = 0, ooc = 0, ask = 0;
  for (const c of DATA.cases) {{
    const r = getCaseState(c.case_id);
    if (r.status) done++;
    if (r.status === "SUPPORTED") sup++;
    if (r.status === "OUT_OF_SCOPE") ooc++;
    if (r.status === "ASK") ask++;
  }}
  document.getElementById("progressText").textContent =
    `Đã chốt: ${{done}} / ${{DATA.cases.length}} (SUPPORTED: ${{sup}}, OOC: ${{ooc}}, ASK: ${{ask}})`;
}}

function renderCards() {{
  const grid = document.getElementById("cardGrid");
  grid.innerHTML = "";
  for (const c of DATA.cases) {{
    if (activeTab !== "ALL" && c.current_pilot_label !== activeTab) continue;
    const r = getCaseState(c.case_id);
    if (activeCat === "UNREVIEWED" && r.status) continue;
    if (activeCat !== "ALL" && activeCat !== "UNREVIEWED" && c.proposal_category !== activeCat) continue;

    const card = document.createElement("div");
    card.className = "card" + (r.status ? " status-" + r.status : "");
    let subOpts = [];
    if (r.status === "SUPPORTED") subOpts = DATA.supportedLabels;
    else if (r.status === "OUT_OF_SCOPE") subOpts = DATA.oocLabels;
    else if (r.status === "ASK") subOpts = DATA.askLabels;

    const defaultSub = r.label || (r.status === c.proposed_pilot_status ? c.proposed_pilot_label : (subOpts[0] || ""));
    const subSelectHtml = r.status
      ? `<select data-sub="${{esc(c.case_id)}}">${{subOpts.map(l => `<option value="${{esc(l)}}" ${{defaultSub===l?"selected":""}}>${{esc(l)}}</option>`).join("")}}</select>`
      : "";

    card.innerHTML = `
      <div class="img-wrap"><img src="${{esc(c.rel_image_path)}}" alt="${{esc(c.case_id)}}"></div>
      <div class="meta">
        <div class="row-top">
          <span>${{esc(c.case_id)}} <small style="font-weight:400;color:#64748b;">(${{esc(c.source_group)}})</small></span>
          <span class="badge b-cur">v3: ${{esc(c.current_pilot_status)}} / ${{esc(c.current_pilot_label)}}</span>
        </div>
        <div>
          <span class="badge b-prop">Đề xuất: ${{esc(c.proposed_pilot_status)}} / ${{esc(c.proposed_pilot_label)}}</span>
          <small style="color:#475569;margin-left:4px;">[${{esc(c.proposal_category)}}]</small>
        </div>
        <div class="reason-box"><strong>Lý do trực quan / taxonomy:</strong> ${{esc(c.visual_evidence_reason)}}</div>
        <div class="quick-row">
          <button type="button" data-qprop="${{esc(c.case_id)}}">Chọn theo đề xuất</button>
          <button type="button" data-qkeep="${{esc(c.case_id)}}">Giữ nhãn v3</button>
        </div>
        <div class="choices">
          <div class="cbtn ${{r.status==="SUPPORTED"?"sel-SUPPORTED":""}}" data-st="SUPPORTED">SUPPORTED</div>
          <div class="cbtn ${{r.status==="OUT_OF_SCOPE"?"sel-OUT_OF_SCOPE":""}}" data-st="OUT_OF_SCOPE">OUT_OF_SCOPE</div>
          <div class="cbtn ${{r.status==="ASK"?"sel-ASK":""}}" data-st="ASK">ASK</div>
        </div>
        ${{subSelectHtml}}
        <div style="display:flex;gap:8px;align-items:center;">
          <label style="font-size:12px;white-space:nowrap;">
            <input type="checkbox" data-inc="${{esc(c.case_id)}}" ${{r.include!=="NO"?"checked":""}}> Giữ trong v4
          </label>
          <input type="text" placeholder="Ghi chú reviewer (tùy chọn)" value="${{esc(r.note)}}" data-note="${{esc(c.case_id)}}">
        </div>
      </div>
    `;
    card.querySelector(".img-wrap").onclick = () => {{
      document.getElementById("zoomImg").src = c.rel_image_path;
      document.getElementById("zoomModal").classList.add("open");
    }};
    card.querySelector("[data-qprop]").onclick = () => {{
      state.cases[c.case_id] = {{ ...r, status: c.proposed_pilot_status, label: c.proposed_pilot_label }};
      saveState(); renderCards(); updateProgress();
    }};
    card.querySelector("[data-qkeep]").onclick = () => {{
      state.cases[c.case_id] = {{ ...r, status: c.current_pilot_status, label: c.current_pilot_label }};
      saveState(); renderCards(); updateProgress();
    }};
    card.querySelectorAll(".cbtn").forEach(btn => {{
      btn.onclick = () => {{
        const st = btn.getAttribute("data-st");
        let lbl = "";
        if (st === c.proposed_pilot_status) lbl = c.proposed_pilot_label;
        else if (st === c.current_pilot_status) lbl = c.current_pilot_label;
        else if (st === "SUPPORTED") lbl = "plank";
        else if (st === "OUT_OF_SCOPE") lbl = DATA.oocLabels[0];
        else lbl = DATA.askLabels[0];
        state.cases[c.case_id] = {{ ...r, status: st, label: lbl }};
        saveState(); renderCards(); updateProgress();
      }};
    }});
    const subEl = card.querySelector("[data-sub]");
    if (subEl) {{
      subEl.onchange = () => {{
        state.cases[c.case_id] = {{ ...getCaseState(c.case_id), label: subEl.value }};
        saveState();
      }};
    }}
    card.querySelector("[data-inc]").onchange = (e) => {{
      state.cases[c.case_id] = {{ ...getCaseState(c.case_id), include: e.target.checked ? "YES" : "NO" }};
      saveState();
    }};
    card.querySelector("[data-note]").oninput = (e) => {{
      state.cases[c.case_id] = {{ ...getCaseState(c.case_id), note: e.target.value }};
      saveState();
    }};
    grid.appendChild(card);
  }}
}}

document.getElementById("zoomModal").onclick = () => document.getElementById("zoomModal").classList.remove("open");
document.getElementById("catFilter").onchange = (e) => {{ activeCat = e.target.value; renderCards(); }};
document.getElementById("acceptAllProposalsBtn").onclick = () => {{
  for (const c of DATA.cases) {{
    const r = getCaseState(c.case_id);
    if (!r.status) {{
      state.cases[c.case_id] = {{ ...r, status: c.proposed_pilot_status, label: c.proposed_pilot_label }};
    }}
  }}
  saveState(); renderCards(); updateProgress();
}};
document.getElementById("resetBtn").onclick = () => {{
  if (confirm("Xóa toàn bộ lựa chọn review tạm trên trình duyệt?")) {{
    state = {{ policies: {{}}, cases: {{}} }};
    saveState(); renderPolicies(); renderCards(); updateProgress();
  }}
}};

function download(name, text, mime) {{
  const blob = new Blob([text], {{ type: mime }});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}}

document.getElementById("exportCsvBtn").onclick = () => {{
  const cols = [
    "case_id","source_group","image_sha256","v3_manifest_sha256","proposals_sha256",
    "current_pilot_status","current_pilot_label","proposed_pilot_status","proposed_pilot_label",
    "reviewed_status","reviewed_label","include_in_v4","reviewer_note","taxonomy_decisions_json"
  ];
  const polJson = JSON.stringify(state.policies);
  const lines = [cols.join(",")];
  for (const c of DATA.cases) {{
    const r = getCaseState(c.case_id);
    const vals = [
      c.case_id, c.source_group, c.image_sha256, DATA.v3ManifestSha256, DATA.proposalsSha256,
      c.current_pilot_status, c.current_pilot_label, c.proposed_pilot_status, c.proposed_pilot_label,
      r.status || "UNREVIEWED", r.label || "", r.include || "YES", r.note || "", polJson
    ].map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"');
    lines.push(vals.join(","));
  }}
  download("pilot-3class-v4-reviewed.csv", lines.join("\\n"), "text/csv;charset=utf-8");
}};

document.getElementById("exportJsonBtn").onclick = () => {{
  download("pilot-3class-v4-reviewed.json", JSON.stringify({{
    v3ManifestSha256: DATA.v3ManifestSha256,
    proposalsSha256: DATA.proposalsSha256,
    taxonomyDecisions: state.policies,
    cases: DATA.cases.map(c => ({{ ...c, review: getCaseState(c.case_id) }})),
  }}, null, 2), "application/json;charset=utf-8");
}};

renderPolicies();
renderTabs();
renderCards();
updateProgress();
</script>
</body>
</html>
"""


def build_aba2c_protocol_draft(
    *,
    inventory: dict[str, Any],
) -> dict[str, Any]:
    """Build A/B/A2/C comparative protocol spec where A2 and C share identical trigger & instructions (only B differs)."""
    s1_prompt = build_pilot_3class_v2_draft_stage1_prompt()
    a2_sample, c_sample = build_pilot_3class_v2_draft_stage2_pair(
        {"decision": "ASK", "predicted_label": None, "observed_exercise": "dark squatting silhouette"},
        {
            "scope_decision": "OUT_OF_SCOPE",
            "scope_predicted_label": None,
            "raw_22_outside_3class_label": "russian twist",
            "raw_22_top3": [{"label": "russian twist", "score": 0.9395}],
        },
    )
    return {
        "schemaVersion": "pilot-3class-aba2c-protocol-draft-v2",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "status": "DRAFT_PROPOSED_NOT_ACTIVE_AND_NOT_EXECUTED",
        "paidApiCalled": False,
        "armsDefinition": {
            "A": {
                "role": "Baseline Independent Vision LLM (Stage 1, v2 schema/prompt)",
                "seesClassifierB": False,
                "llmCalls": "N (executed once and reused by A, A2, and C)",
            },
            "B": {
                "role": "IMAGE-001 Frozen CPU Baseline (22-class EfficientNet-B0 mapped to 3-class scope)",
                "llmCalls": 0,
            },
            "A2": {
                "role": "Matched 2-Turn LLM Control WITHOUT Classifier B",
                "routingTrigger": "EXACT SAME subset k where consensus_skip(Stage1, B) == False",
                "seesClassifierB": False,
                "promptRuleParity": "EXACT SAME rules, Stage-1 summary, and verification instruction as Arm C; omits ONLY IMAGE-001 outputs",
                "llmCallsIncrementalOverA": "k (<= N)",
            },
            "C": {
                "role": "Two-Step Vision-Reconcile WITH Classifier B",
                "routingTrigger": "EXACT SAME subset k where consensus_skip(Stage1, B) == False",
                "seesClassifierB": True,
                "llmCallsIncrementalOverA": "k (<= N)",
            },
        },
        "consensusSkipCondition": (
            "Stage1.terminal_status == 'OK' and Stage1.decision == 'SUPPORTED' "
            "and B.operational_status == 'OK' and B.scope_decision == 'SUPPORTED' "
            "and Stage1.predicted_label == B.scope_predicted_label"
        ),
        "primaryHypothesisTests": {
            "A2_minus_A": "Pure effect of 2nd-pass visual re-inspection without classifier B.",
            "C_minus_A2": "ISOLATED causal effect of IMAGE-001 classifier signals (equal passes, equal routing subset k, equal base prompt).",
            "C_minus_A": "End-to-end hybrid gain over single-pass LLM (must be decomposed into [A2 - A] + [C - A2]).",
        },
        "draftPromptsAndSchemaHashes": {
            "v2SystemPromptSha256": bench.sha256_hex(PILOT_3CLASS_V2_DRAFT_SYSTEM_PROMPT.encode("utf-8")),
            "v2SchemaName": PILOT_3CLASS_V2_DRAFT_RESPONSE_SCHEMA["name"],
            "v2SchemaSha256": bench.sha256_hex(
                json.dumps(PILOT_3CLASS_V2_DRAFT_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")
            ),
            "v2Stage1PromptSha256": bench.sha256_hex(s1_prompt.encode("utf-8")),
            "v2SchemaFieldOrder": PILOT_3CLASS_V2_DRAFT_RESPONSE_SCHEMA["schema"]["required"],
        },
        "samplePrompts": {
            "stage1_arm_a_v2": s1_prompt,
            "stage2_arm_a2_without_b_example": a2_sample,
            "stage2_arm_c_with_b_example": c_sample,
        },
        "datasetReadinessSummary": {
            "currentV3Shortfalls": {
                "forearmPlankObserved": 0,
                "askTotal": 0,
            },
            "proposedInventoryFromTrain": {
                "cleanReviewedPrevPlanksAvailableForDev": inventory["forearmPlankGapAndSupply"]["availableReviewedPrevTrainPlanks"]["cleanAfterShaAndDhashCheck"],
                "remainingD2PlankGroupsNeedingVisualFilter": inventory["forearmPlankGapAndSupply"]["remainingD2TrainPlankGroupsUnselectedInV3"],
                "remainingNewAskNeededMinMax": [
                    inventory["askGapAndSupply"]["remainingNewAskNeededMin"],
                    inventory["askGapAndSupply"]["remainingNewAskNeededMax"],
                ],
            },
        },
    }


def prepare_3class_v4_review(
    *,
    v3_manifest_path: Path = DEFAULT_V3_MANIFEST,
    out_dir: Path = DEFAULT_V4_PREP_OUT_DIR,
    external_review_dir: Path = DEFAULT_V4_EXTERNAL_REVIEW_DIR,
    unseen75_manifest_path: Path = p3.DEFAULT_P2_COHORT1_V2_MANIFEST,
    ext70_manifest_path: Path = p3.DEFAULT_EXT70_REVIEWED_MANIFEST,
    wave_a_inventory_path: Path = Path(
        "reports/evaluation/exercise-image/cohort2-dev-collection-20261202/"
        "wave-a-candidates-20261202/inventory-and-overlap-summary.json"
    ),
    d1_root: Path = c2c.DEFAULT_D1_ROOT,
    d2_root: Path = c2c.DEFAULT_D2_ROOT,
    prev_coco_root: Path = c2c.DEFAULT_PREV_COCO_ROOT,
    wave_a_external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    ask_external_review_dir: Path | None = p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Generate complete offline v4-dev review package without modifying v3 or frozen configs."""
    v3_path = v3_manifest_path.resolve()
    v3_bytes = v3_path.read_bytes()
    v3_sha = bench.sha256_hex(v3_bytes)
    v3_obj = json.loads(v3_bytes.decode("utf-8"))
    v3_by_id = {str(c["case_id"]): c for c in v3_obj.get("cases", [])}

    out_dir = out_dir.resolve()
    ext_dir = external_review_dir.resolve()
    ext_img_dir = ext_dir / "images"
    ext_img_dir.mkdir(parents=True, exist_ok=True)
    out_dir.mkdir(parents=True, exist_ok=True)

    proposal_items: list[dict[str, Any]] = []
    ui_items: list[dict[str, Any]] = []
    for prop in V4_PROPOSED_CASE_REVISIONS:
        cid = str(prop["case_id"])
        mc = v3_by_id.get(cid)
        if mc is None:
            raise KeyError(f"Case {cid} from V4_PROPOSED_CASE_REVISIONS missing in v3 manifest.")
        disk_p = p3._resolve_case_disk_image_path(
            mc,
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=wave_a_external_review_dir,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=ask_external_review_dir,
        )
        if disk_p is None or not disk_p.is_file():
            raise FileNotFoundError(f"Image on disk missing for {cid}")
        if bench.sha256_hex(disk_p.read_bytes()) != str(mc["image_sha256"]).lower():
            raise ValueError(f"Disk SHA-256 mismatch for {cid}")

        ext = disk_p.suffix.lower() or ".jpg"
        dst_p = ext_img_dir / f"{cid}{ext}"
        shutil.copy2(disk_p, dst_p)

        rec = {
            "case_id": cid,
            "source_group": mc["source_group"],
            "protected_uri": mc.get("protected_uri"),
            "image_sha256": mc["image_sha256"],
            "current_pilot_status": mc["pilot_status"],
            "current_pilot_label": mc["pilot_label"],
            "proposed_pilot_status": prop["proposed_pilot_status"],
            "proposed_pilot_label": prop["proposed_pilot_label"],
            "proposal_category": prop["proposal_category"],
            "taxonomy_decision_key": prop["taxonomy_decision_key"],
            "visual_evidence_reason": prop["visual_evidence_reason"],
            "proposalStatus": "PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT",
        }
        proposal_items.append(rec)
        ui_items.append({**rec, "rel_image_path": f"images/{cid}{ext}"})

    proposals_obj = {
        "schemaVersion": "pilot-3class-v4-label-proposals-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "proposalStatus": "PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT",
        "sourceManifestFile": v3_path.name,
        "sourceManifestSha256": v3_sha,
        "v3UnmodifiedCasesPreserved": len(v3_by_id) - len(proposal_items),
        "reviewCandidatesCount": len(proposal_items),
        "ownerTaxonomyDecisions": V4_OWNER_TAXONOMY_DECISIONS,
        "proposals": proposal_items,
    }
    proposals_json_text = json.dumps(proposals_obj, indent=2, ensure_ascii=False)
    proposals_sha = bench.sha256_hex(proposals_json_text.encode("utf-8"))
    bench._atomic_write_text(out_dir / "v4-dev-label-proposals.json", proposals_json_text)

    # Save CSV of proposals
    csv_cols = [
        "case_id",
        "source_group",
        "current_pilot_status",
        "current_pilot_label",
        "proposed_pilot_status",
        "proposed_pilot_label",
        "proposal_category",
        "taxonomy_decision_key",
        "visual_evidence_reason",
        "proposalStatus",
    ]
    with (out_dir / "v4-dev-label-proposals.csv").open("w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=csv_cols)
        w.writeheader()
        for r in proposal_items:
            w.writerow({k: r[k] for k in csv_cols})

    # Blind HTML UI outside Git
    ui_html = _build_v4_blind_review_html(
        v3_manifest_sha256=v3_sha,
        proposals_sha256=proposals_sha,
        review_items=ui_items,
        taxonomy_decisions=V4_OWNER_TAXONOMY_DECISIONS,
    )
    review_html_path = ext_dir / "review-ui.html"
    bench._atomic_write_text(review_html_path, ui_html)
    bench._atomic_write_text(ext_dir / "v4-dev-label-proposals.json", proposals_json_text)

    # Inventory forearm plank & ASK
    inv_obj = inventory_missing_forearm_plank_and_ask(
        v3_manifest_path=v3_path,
        unseen75_manifest_path=unseen75_manifest_path,
        ext70_manifest_path=ext70_manifest_path,
        wave_a_inventory_path=wave_a_inventory_path,
        d1_root=d1_root,
        d2_root=d2_root,
        prev_coco_root=prev_coco_root,
        wave_a_external_review_dir=wave_a_external_review_dir,
        ask_external_review_dir=ask_external_review_dir,
    )
    bench._atomic_write_json(out_dir / "forearm-plank-and-ask-inventory.json", inv_obj)

    fp = inv_obj["forearmPlankGapAndSupply"]
    ak = inv_obj["askGapAndSupply"]
    inv_md = [
        "# Kiểm Kê `forearm plank` và `ASK` Còn Thiếu cho `v4-dev` (`0` Paid API)",
        "",
        "> **Phạm vi:** chỉ đọc `train/` và các manifest đã mở; chưa mở `valid/`/`test/`, **chưa tự tải ảnh ngoài**, **không yêu cầu bắt buộc chuyên gia**.",
        "",
        "## 1. Khoảng trống `forearm plank`",
        "",
        "- **`forearm plank` thực tế trong `v3-dev`:** **`0`** (nếu áp dụng đề xuất `v4-dev`, chỉ còn `1` `p3ask-001` là `high plank` có nhãn chữ, cộng `2` ca `c2cand-002/014` đang chờ quyết định #4).",
        f"- **Mục tiêu tối thiểu đề xuất cho `v4-dev`:** **`{fp['targetForearmPlankMin']}`** ảnh `forearm plank` rõ (chống 2 cẳng tay úp sấp, đa góc trước/chéo/ngang).",
        f"- **Nguồn đã có sẵn trên đĩa (`PREV/train` từ `unseen75` + `ext70`, đã user-reviewed = `plank`):** tìm thấy **`{fp['availableReviewedPrevTrainPlanks']['totalFoundOnDisk']}`** ảnh (`0` trùng SHA-256 với `v3-dev`); sau lọc chặt `SHA-256` + `dHash <= 6` còn **`{fp['availableReviewedPrevTrainPlanks']['cleanAfterShaAndDhashCheck']}`** ảnh sạch (bỏ `{fp['availableReviewedPrevTrainPlanks']['nearDuplicateOrOverlapCount']}` near-duplicate). *Lưu ý:* đây là nguồn dev từng dùng ở Cohort 1, **chỉ dùng cho `v4-dev`, không dùng cho Verification Holdout**.",
        f"- **Nguồn `D2/train/plank` chưa dùng tới:** còn **`{fp['remainingD2TrainPlankGroupsUnselectedInV3']}`** nhóm sạch chưa đưa vào `v3-dev`. Tuy nhiên do mẫu Wave A cho thấy `9/14` ảnh `D2/plank` lẫn side_plank/yoga/handstand, bất kỳ bổ sung nào từ `98` nhóm này đều **cần xem ảnh & lọc trực tiếp** trước khi nhận.",
        "",
        "## 2. Khoảng trống `ASK` (`AMBIGUOUS` / `UNREADABLE`)",
        "",
        "- **`ASK` hiện có trong `v3-dev`:** **`0`** (`askTotal=0`).",
        f"- **Dự kiến nếu duyệt các ca đề xuất chuyển `ASK` trong `v4-dev`:** ~**`{ak['projectedAskIfProposalsAccepted']}`** ca (gồm `p3ask-004, 008, 010, 014, 023, 024`, cùng các ca cân nhắc `c2cand-002, 014, 041, 043, 044, p3ask-002`).",
        f"- **Cần bổ sung thêm để đạt `15–20` `ASK`:** thêm **`{ak['remainingNewAskNeededMin']}–{ak['remainingNewAskNeededMax']}`** ảnh `ASK` thật (chưa tự tải ảnh ngoài; ưu tiên ảnh tự chụp/thu thập vào `D:\\Projects\\cohort2-dev-collection-20261202\\ambiguous-unreadable\\`).",
        "",
        "### Danh sách bổ sung đề xuất (không yêu cầu bắt buộc chuyên gia)",
        "",
        "| Hạng mục | Số lượng bổ sung | Hướng dẫn chuẩn bị |",
        "|---|---:|---|",
    ]
    for item in ak["nonSpecialistSupplementChecklist"]:
        inv_md.append(f"| `{item['bucket']}` | {item['target_add']} | {item['how_to_source']} |")
    inv_md.append("")
    bench._atomic_write_text(out_dir / "forearm-plank-and-ask-inventory.md", "\n".join(inv_md))

    # Protocol A/B/A2/C & v2 draft spec
    proto_obj = build_aba2c_protocol_draft(inventory=inv_obj)
    bench._atomic_write_json(out_dir / "prompt-schema-v2-and-aba2c-protocol.json", proto_obj)

    proto_md = [
        "# Bản Nháp Prompt / Schema `v2` & Protocol `A / B / A2 / C` (`Chưa Chạy Live`)",
        "",
        "> **Trạng thái:** **`DRAFT_PROPOSED_NOT_ACTIVE`** — cấu hình `v1` đang đóng băng tại [frozen-runner-config.json](../frozen-abc-runner/frozen-runner-config.json) giữ nguyên hoàn toàn. `paidApiCalled = false`.",
        "",
        "## 1. Thay đổi trong Bản Nháp Schema & Prompt `v2`",
        "",
        f"- **Schema `v2` (`{proto_obj['draftPromptsAndSchemaHashes']['v2SchemaName']}`, SHA `{proto_obj['draftPromptsAndSchemaHashes']['v2SchemaSha256'][:12]}`):** đảo thứ tự `required` thành **`{' -> '.join(proto_obj['draftPromptsAndSchemaHashes']['v2SchemaFieldOrder'])}`**, buộc model mô tả khớp/góc và lý do ngắn TRƯỚC khi xuất `decision` (khắc phục lỗi như `c2cand-042`).",
        "- **Prompt nhất quán Stage 1 (`Arm A`), `Arm A2`, và Stage 2 (`Arm C`):** dùng chung cùng khối quy tắc phân loại (`build_pilot_3class_v2_draft_shared_rules`), đồng bộ biến thể `plank` (`forearm plank` + `static high plank` theo chính sách chủ dự án chốt) & `squat` (`bodyweight`, `deep`, `wide/sumo/plié`, `dumbbell/goblet`, `barbell`).",
        "- **Guard cho Reconcile `C`:** không hạ ảnh tối/mờ `ASK` sang `OUT_OF_SCOPE` chỉ theo nhãn `IMAGE-001`; ưu tiên bằng chứng ảnh gốc.",
        "",
        "## 2. Protocol `A / B / A2 / C` (Tách Tác Dụng Riêng của `IMAGE-001`)",
        "",
        "| Nhánh | Đầu vào nhìn thấy | Routing kích hoạt | Mục đích đo |",
        "|---|---|---|---|",
        "| **`A`** (`Stage 1`) | Ảnh gốc + Prompt/Schema `v2` (KHÔNG thấy B) | Toàn bộ `N` ảnh (chạy 1 lần, chia sẻ cho A, A2, C) | Baseline LLM 1 lượt |",
        "| **`B`** (`CPU`) | Ảnh gốc → EfficientNet-B0 22 lớp | Toàn bộ `N` ảnh offline (`0` LLM call) | Tín hiệu classifier nhỏ |",
        "| **`A2`** (**Đối chứng mới**) | Ảnh gốc + `Stage-1 summary` + cùng hướng dẫn verify `v2` (**KHÔNG thấy B**) | **Đúng cùng `k` ca bất đồng** (`consensus_skip == False`) như `C` | Đo tác dụng thuần của **lượt LLM thứ 2** (`A2 - A`) |",
        "| **`C`** (`Reconcile`) | Giống **100%** `A2` **CỘNG THÊM** `IMAGE-001` `top3` & scope mapping | **Đúng cùng `k` ca bất đồng** như `A2` | Đo **`C - A2`** = tác dụng **RIÊNG của `IMAGE-001`** |",
        "",
        "### Prompt Stage 1 (`Arm A` v2 draft)",
        "```text",
        proto_obj["samplePrompts"]["stage1_arm_a_v2"],
        "```",
        "",
        "### Prompt `Arm A2` (Blind 2nd-Pass WITHOUT B)",
        "```text",
        proto_obj["samplePrompts"]["stage2_arm_a2_without_b_example"],
        "```",
        "",
        "### Prompt `Arm C` (Vision-Reconcile WITH B — cùng routing & cùng hướng dẫn với A2)",
        "```text",
        proto_obj["samplePrompts"]["stage2_arm_c_with_b_example"],
        "```",
        "",
    ]
    bench._atomic_write_text(out_dir / "prompt-schema-v2-and-aba2c-protocol.md", "\n".join(proto_md))

    summary_md = [
        "# Chuẩn Bị Bộ Review `v4-dev` Hoàn Toàn Offline (`0` Paid API)",
        "",
        f"> **v3 Manifest:** `pilot-3class-manifest-v3-dev.json` (`N = {len(v3_by_id)}`, SHA `{v3_sha}`)  ",
        f"> **Proposals SHA-256:** `{proposals_sha}` | **`proposalStatus = PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT`**",
        "",
        "## 1. Thành phần đã chuẩn bị",
        "",
        f"- **Giao diện review mù ngoài Git:** `{review_html_path}` (`{len(ui_items)}` ảnh có dấu hiệu sai nhãn / thiếu bằng chứng / ranh giới taxonomy, **ẩn toàn bộ dự đoán AI A/B/C**, chọn trực tiếp `SUPPORTED / OUT_OF_SCOPE / ASK` và 4 quyết định taxonomy của chủ dự án).",
        f"- **Bản đề xuất chỉnh nhãn riêng (`{len(proposal_items)}` ca, giữ `70` ca còn lại của `v3` nguyên trạng):** `v4-dev-label-proposals.json` & `v4-dev-label-proposals.csv`.",
        f"- **Kiểm kê & danh sách bổ sung `forearm plank` & `ASK`:** `forearm-plank-and-ask-inventory.md` & `.json` (`30` `PREV/train` plank đã review với `{fp['availableReviewedPrevTrainPlanks']['cleanAfterShaAndDhashCheck']}` ca qua `dHash>6`; `{fp['remainingD2TrainPlankGroupsUnselectedInV3']}` nhóm `D2/train/plank` còn dư cần lọc mắt; thiếu `{ak['remainingNewAskNeededMin']}–{ak['remainingNewAskNeededMax']}` `ASK` bổ sung để đạt `15–20`).",
        "- **Bản nháp Prompt/Schema `v2` & Protocol `A/B/A2/C`:** `prompt-schema-v2-and-aba2c-protocol.md` & `.json` (nhất quán Stage 1 / A2 / C; chưa thay cấu hình `v1`).",
        "",
        "## 2. Bốn quyết định taxonomy cần chủ dự án chốt",
        "",
    ]
    for td in V4_OWNER_TAXONOMY_DECISIONS:
        summary_md.append(
            f"- **`{td['decision_key']}`** (ca `{', '.join(td['affected_case_ids'])}`): khuyến nghị `{td['recommended_option']}` — {td['rationale']}"
        )
    summary_md.append("")
    bench._atomic_write_text(out_dir / "v4-dev-review-summary.md", "\n".join(summary_md))

    return {
        "v3ManifestSha256": v3_sha,
        "proposalsSha256": proposals_sha,
        "reviewCandidatesCount": len(proposal_items),
        "v3UnmodifiedCasesPreserved": len(v3_by_id) - len(proposal_items),
        "externalReviewUiPath": str(review_html_path),
        "outDir": str(out_dir),
        "forearmPlankInventory": {
            "cleanPrevTrainPlanksAvailable": fp["availableReviewedPrevTrainPlanks"]["cleanAfterShaAndDhashCheck"],
            "remainingD2PlankGroups": fp["remainingD2TrainPlankGroupsUnselectedInV3"],
        },
        "askInventory": {
            "projectedAskFromProposals": ak["projectedAskIfProposalsAccepted"],
            "remainingNewAskNeededRange": [ak["remainingNewAskNeededMin"], ak["remainingNewAskNeededMax"]],
        },
        "v2DraftSchemaSha256": proto_obj["draftPromptsAndSchemaHashes"]["v2SchemaSha256"],
    }


DEFAULT_V4_MANIFEST = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "pilot-3class-manifest-v4-dev.json"
DEFAULT_V4_SUPPLEMENT_PREP_OUT_DIR = p3.DEFAULT_PILOT_3CLASS_OUT_DIR / "v4-dev-supplement-prep-20261202"
DEFAULT_V4_SUPPLEMENT_EXTERNAL_DIR = Path(
    r"D:\Projects\cohort2-dev-collection-20261202\pilot-3class-v4-supplement-review"
)

# Visually screened 18 clear multi-angle forearm planks from PREV/train (unseen75 + ext70).
# Every item has 0 SHA overlap and dHash8 > 6 against v4 manifest and internally.
V4_SUPPLEMENT_PLANK_CANDIDATES: list[dict[str, Any]] = [
    {
        "cand_id": "v4sp-plank-001",
        "origin_case_id": "extdev-028",
        "source_group": "fitcoco_src_0050",
        "protected_uri": "PREV/train/plank004_jpg.rf.88eb450cc1fe202ebd9198f6bb19d622.jpg",
        "camera_angle_or_issue": "front_oblique_forearm",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Ảnh chụp chính diện/xiên trước rõ người chống 2 cẳng tay giữ thân thẳng nằm sấp trên thảm (forearm plank rõ nét).",
    },
    {
        "cand_id": "v4sp-plank-002",
        "origin_case_id": "extdev-051",
        "source_group": "fitcoco_src_0077",
        "protected_uri": "PREV/train/plank056_jpg.rf.56e9a7b0a7d22991c8bbab95e29f6080.jpg",
        "camera_angle_or_issue": "front_oblique_forearm_gym",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc chính diện/chéo trong phòng gym, 2 cẳng tay đặt trên sàn và trục thân úp sấp rõ ràng.",
    },
    {
        "cand_id": "v4sp-plank-003",
        "origin_case_id": "extdev-032",
        "source_group": "fitcoco_src_0064",
        "protected_uri": "PREV/train/plank027_png.rf.9abfdeb8fb98cf5d3deb4a9003479817.jpg",
        "camera_angle_or_issue": "oblique_45_forearm_gym",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc xiên ~45° trong gym thấy rõ 2 cẳng tay chống thảm, lưng và hông giữ thẳng.",
    },
    {
        "cand_id": "v4sp-plank-004",
        "origin_case_id": "extdev-035",
        "source_group": "fitcoco_src_0070",
        "protected_uri": "PREV/train/plank035_jpg.rf.4289c9f301b9589c2a9bdf5ef477d8d3.jpg",
        "camera_angle_or_issue": "front_oblique_forearm_mat",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc xiên phía trước trên thảm tím thấy rõ cả hai vai và cẳng tay chống sàn.",
    },
    {
        "cand_id": "v4sp-plank-005",
        "origin_case_id": "p2dev-032",
        "source_group": "fitcoco_src_0069",
        "protected_uri": "PREV/train/plank034_jpg.rf.4170caccc68e1379461db684eb74df57.jpg",
        "camera_angle_or_issue": "oblique_45_forearm_blue_mat",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 P2/H1 dev tuning; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Góc chéo ~45° từ phía trước trên thảm xanh, cẳng tay và bàn chân chống úp sấp rõ nét.",
    },
    {
        "cand_id": "v4sp-plank-006",
        "origin_case_id": "p2dev-038",
        "source_group": "fitcoco_src_0058",
        "protected_uri": "PREV/train/plank018_jpg.rf.3b97dfed7bb90f807776ccc8bdbcd14c.jpg",
        "camera_angle_or_issue": "oblique_45_forearm_indoor",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 P2/H1 dev tuning; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Góc chéo phía trước trong phòng khách thấy rõ hai cẳng tay chống thảm xanh.",
    },
    {
        "cand_id": "v4sp-plank-007",
        "origin_case_id": "extdev-012",
        "source_group": "fitcoco_src_0063",
        "protected_uri": "PREV/train/plank026_png.rf.9b3a2586fefed52a5eb68b81baebc25a.jpg",
        "camera_angle_or_issue": "oblique_side_forearm_home",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc chéo thân ngang sáng rõ, chống 2 cẳng tay trên thảm tập.",
    },
    {
        "cand_id": "v4sp-plank-008",
        "origin_case_id": "extdev-023",
        "source_group": "fitcoco_src_0073",
        "protected_uri": "PREV/train/plank052_png.rf.346f5927ac0f7d28e778977cad23a810.jpg",
        "camera_angle_or_issue": "oblique_rear_side_forearm",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc chéo ~60°, chống 2 cẳng tay đan tay trên thảm tím, ngực bụng hướng sàn.",
    },
    {
        "cand_id": "v4sp-plank-009",
        "origin_case_id": "extdev-047",
        "source_group": "fitcoco_src_0076",
        "protected_uri": "PREV/train/plank055_jpg.rf.316d2acc46d9ac8fc513d4990c5dede8.jpg",
        "camera_angle_or_issue": "elevated_oblique_forearm",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc chụp cao chéo xuống thảm tím, hai cẳng tay và thân thẳng úp sấp rõ ràng.",
    },
    {
        "cand_id": "v4sp-plank-010",
        "origin_case_id": "p2dev-010",
        "source_group": "fitcoco_src_0057",
        "protected_uri": "PREV/train/plank017_jpg.rf.174d7aa43342b8004a61c845b72e11fa.jpg",
        "camera_angle_or_issue": "side_90_forearm_wood_floor",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 H1 plank; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Góc ngang 90° sáng nét trên sàn gỗ, cẳng tay vuông góc chống mặt sàn.",
    },
    {
        "cand_id": "v4sp-plank-011",
        "origin_case_id": "p2dev-017",
        "source_group": "fitcoco_src_0072",
        "protected_uri": "PREV/train/plank051_jpg.rf.3430b3e97c174fce6267776d9ec77ed1.jpg",
        "camera_angle_or_issue": "side_90_forearm_gym",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 P2/H1 dev tuning; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Góc ngang phòng gym trên sàn cao su đen, chống cẳng tay giữ thân thẳng.",
    },
    {
        "cand_id": "v4sp-plank-012",
        "origin_case_id": "p2dev-030",
        "source_group": "fitcoco_src_0052",
        "protected_uri": "PREV/train/plank009_png.rf.06cf69b7101d1ef10341e7d5aefafc01.jpg",
        "camera_angle_or_issue": "side_90_forearm_pink_mat",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 P2/H1 dev tuning; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Góc ngang sáng rõ trên thảm hồng, chống cẳng tay giữ đường thẳng vai-hông-gót chân.",
    },
    {
        "cand_id": "v4sp-plank-013",
        "origin_case_id": "p2dev-036",
        "source_group": "fitcoco_src_0065",
        "protected_uri": "PREV/train/plank029_jpg.rf.76876e5939923f723ed80b857abf04e7.jpg",
        "camera_angle_or_issue": "side_90_forearm_white_bg",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 H1 plank; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Ảnh studio nền trắng góc ngang 90°, tách rõ khớp vai, cẳng tay và tư thế úp sấp.",
    },
    {
        "cand_id": "v4sp-plank-014",
        "origin_case_id": "p2dev-041",
        "source_group": "fitcoco_src_0068",
        "protected_uri": "PREV/train/plank033_jpg.rf.569bdf7fab7ac4ba20b956cd4884b194.jpg",
        "camera_angle_or_issue": "side_90_forearm_room",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 P2/H1 dev tuning; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Góc ngang trong phòng ánh sáng tốt, cẳng tay và mũi chân trụ trên thảm mỏng.",
    },
    {
        "cand_id": "v4sp-plank-015",
        "origin_case_id": "p2dev-055",
        "source_group": "fitcoco_src_0060",
        "protected_uri": "PREV/train/plank022_jpg.rf.4e3cd0009a932c4d6e7b2f57bbff150c.jpg",
        "camera_angle_or_issue": "side_90_forearm_pink_mat_white_bg",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 H1 plank; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Ảnh nền trắng góc ngang trên thảm hồng thấy rõ mặt, thân úp sấp và cẳng tay chống sàn.",
    },
    {
        "cand_id": "v4sp-plank-016",
        "origin_case_id": "p2dev-070",
        "source_group": "fitcoco_src_0056",
        "protected_uri": "PREV/train/plank016_jpg.rf.18b0ba051127c5fafde78c34ff489b54.jpg",
        "camera_angle_or_issue": "side_90_forearm_gray_bg",
        "prior_usage_history": "PREV/train -> unseen-train-holdaside-75 (Cohort 1 P2/H1 dev tuning; DEV_ONLY, NOT unseen holdout)",
        "visual_evidence_reason": "Nền xám sạch góc ngang, forearm plank rõ cẳng tay và bàn tay nắm trước mặt.",
    },
    {
        "cand_id": "v4sp-plank-017",
        "origin_case_id": "extdev-006",
        "source_group": "fitcoco_src_0049",
        "protected_uri": "PREV/train/plank002_jpg.rf.0077b72abd78b17687797bc1a1f75210.jpg",
        "camera_angle_or_issue": "side_90_forearm_light_room",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Góc ngang phòng sáng, forearm plank rõ nét từ đầu tới mũi chân.",
    },
    {
        "cand_id": "v4sp-plank-018",
        "origin_case_id": "extdev-070",
        "source_group": "fitcoco_src_0071",
        "protected_uri": "PREV/train/plank050_jpg.rf.1cd5186813a4af3a542a8aeed49f066c.jpg",
        "camera_angle_or_issue": "side_90_forearm_outdoor",
        "prior_usage_history": "PREV/train (fitness.v1i.coco/train) -> external-dev-pilot-20261202 (DEV_ONLY; NOT unseen holdout)",
        "visual_evidence_reason": "Ảnh ngoài trời nền cỏ xanh góc ngang, đa dạng bối cảnh ngoài phòng tập cho forearm plank.",
    },
]

# Visually screened 11 genuine ASK candidates from permitted train datasets (0 video/SHA/dHash overlap with v4).
# Excludes sharp/clear-exercise frames even on dark gym backgrounds.
V4_SUPPLEMENT_ASK_CANDIDATES: list[dict[str, Any]] = [
    {
        "cand_id": "v4sp-ask-001",
        "source_group": "v4supp_ask_000005",
        "protected_uri": "D2/train/000005-frame-at-0m1s_jpg.rf.49bc5e32c8c45131a9e9cacce60ae9f7.jpg",
        "camera_angle_or_issue": "blur_and_partial_wall_occlusion",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Khung hình video tối mờ (sluma=32, slap=62) gần góc tường kèm che khuất một phần người tập, khó xác minh tư thế khớp gối/hông.",
    },
    {
        "cand_id": "v4sp-ask-002",
        "source_group": "v4supp_ask_000074",
        "protected_uri": "D2/train/000074-frame-at-0m2s_jpg.rf.1d50e248b6dfeffefa335bda07c71e4f.jpg",
        "camera_angle_or_issue": "severe_motion_blur",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ảnh mờ nhòe chuyển động mạnh toàn khung (slap=62.6) và xoay lệch khung nhìn, không đủ chi tiết khớp để chốt bài.",
    },
    {
        "cand_id": "v4sp-ask-003",
        "source_group": "v4supp_ask_000079",
        "protected_uri": "D2/train/000079-frame-at-0m9s_jpg.rf.c18f85396357d8e9c8d179d58aa56a53.jpg",
        "camera_angle_or_issue": "underexposed_blur_and_furniture_occlusion",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Frame rất tối (sluma=12.3), mờ (slap=64.1) và bị bàn/đồ vật che khuất phần thân dưới.",
    },
    {
        "cand_id": "v4sp-ask-004",
        "source_group": "v4supp_ask_000048",
        "protected_uri": "D2/train/000048-frame-at-0m1s_jpg.rf.a762dc9048d956b7524bdc738d46b8fc.jpg",
        "camera_angle_or_issue": "dark_hallway_and_blur",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Hành lang tối và mờ nhòe (sluma=25.7, slap=80.7), vùng chân/gối mất chi tiết đáng kể.",
    },
    {
        "cand_id": "v4sp-ask-005",
        "source_group": "v4supp_ask_000076",
        "protected_uri": "D2/train/000076-frame-at-0m2s_jpg.rf.41ca8241bb0bfd56f7d5c0d69a9abcaf.jpg",
        "camera_angle_or_issue": "dark_distant_corner",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Phòng tối (sluma=44.6) và người tập nhỏ ở góc khuất xa, chỉ thấy lờ mờ dáng cầm vật ở tay.",
    },
    {
        "cand_id": "v4sp-ask-006",
        "source_group": "v4supp_ask_000058",
        "protected_uri": "D2/train/000058-frame-at-0m0s_jpg.rf.85aa7a71a071f6789d4ce6582585c8a6.jpg",
        "camera_angle_or_issue": "low_light_and_backlit_blur",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ngược sáng cửa sổ khiến bóng người tối mờ ở góc phòng (sluma=35.8, slap=93.7), không rõ khớp gối/hông.",
    },
    {
        "cand_id": "v4sp-ask-007",
        "source_group": "v4supp_ask_pexels_7690457",
        "protected_uri": "D1/train/squat/pexels-photo-7690457_jpg.rf.72f26d3e4da09a1ee12debd1f4d1916f.jpg",
        "camera_angle_or_issue": "severe_underexposure_missing_lower_body",
        "prior_usage_history": "D1/train (fitness coach.v4i.folder/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ảnh cực tối vùng thân dưới (sluma=13.2), mất hoàn toàn biên dạng chân/gối để phân biệt squat vs deadlift hay đứng cầm tạ.",
    },
    {
        "cand_id": "v4sp-ask-008",
        "source_group": "v4supp_ask_000087",
        "protected_uri": "D2/train/000087-frame-at-0m3s_jpg.rf.71ba0bb2745e785c6962b8da8ecbe48a.jpg",
        "camera_angle_or_issue": "rotated_90_dark_cropped_subject",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ảnh xoay ngang 90°, tối (sluma=29.6) và cắt khuất phần hông/chân cạnh đồ đạc trong phòng.",
    },
    {
        "cand_id": "v4sp-ask-009",
        "source_group": "v4supp_ask_00000210",
        "protected_uri": "D2/train/00000210_jpg.rf.9c72d46bc6cd42135acd1d262d279b04.jpg",
        "camera_angle_or_issue": "upside_down_180_low_contrast",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ảnh bị lộn ngược 180° kèm logo ngược và bóng tối che phần thân trên, làm mất tham chiếu trọng lực sàn để phân biệt chắc chắn.",
    },
    {
        "cand_id": "v4sp-ask-010",
        "source_group": "v4supp_ask_00000305",
        "protected_uri": "D2/train/00000305_jpg.rf.55478043d128d5396af91f3d9dd84cf3.jpg",
        "camera_angle_or_issue": "multi_pose_conflicting_high_plank_vs_side_plank",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ảnh ghép 2 tư thế khác nhau kích thước tương đương (nửa trên là prone high plank, nửa dưới là lateral side plank) không có chỉ dấu chọn người/tư thế chính.",
    },
    {
        "cand_id": "v4sp-ask-011",
        "source_group": "v4supp_ask_00000282",
        "protected_uri": "D2/train/00000282_jpg.rf.c5ef1531c35f7a2741db7e9a26d840b9.jpg",
        "camera_angle_or_issue": "static_high_plank_vs_top_pushup_unclear",
        "prior_usage_history": "D2/train (Common Fitness Workouts.v16i.coco/train, unused in v1..v4; DEV_ONLY)",
        "visual_evidence_reason": "Ảnh tĩnh đơn khung hình chống thẳng hai tay úp sấp trên thảm hồng, không có góc gập khuỷu hay nhãn chữ để phân biệt high plank vs đỉnh push-up.",
    },
]


def _uri_video_cluster(protected_uri: str) -> str:
    parts = protected_uri.split("/")
    ds = parts[0]
    fname = parts[-1]
    base_prefix = Path(fname).stem.split(".rf.")[0]
    vf = c2c._video_family_key(ds, base_prefix)
    if vf:
        return f"{vf[0]}:{vf[1]}"
    if base_prefix.startswith("Copy-of-"):
        return f"{ds}:{base_prefix.split('_mp4')[0]}"
    return f"{ds}:{base_prefix}"


def _build_v4_supplement_blind_review_html(
    *,
    v4_manifest_sha256: str,
    candidates_sha256: str,
    items: list[dict[str, Any]],
) -> str:
    """Blind HTML review UI for v4-dev supplement candidates (hides all AI predictions; never treats agent notes as GT)."""
    ooc_options = [
        "OUT_OF_SCOPE:side_plank",
        "OUT_OF_SCOPE:reverse_plank",
        "OUT_OF_SCOPE:yoga_pose",
        "OUT_OF_SCOPE:lunge",
        "OUT_OF_SCOPE:crunches",
        "OUT_OF_SCOPE:jumping_jacks",
        "OUT_OF_SCOPE:standing_idle",
        "OUT_OF_SCOPE:other",
    ]
    ask_options = [
        "ASK:motion_blur_or_low_light",
        "ASK:heavy_occlusion",
        "ASK:extreme_crop_or_distant",
        "ASK:rotated_or_inverted_orientation",
        "ASK:multi_person_or_pose_conflicting",
        "ASK:high_plank_vs_pushup_unclear",
        "ASK:static_posture_insufficient_evidence",
    ]
    n_plank = sum(1 for x in items if x["batch_role"] == "forearm_plank_supplement")
    n_ask = sum(1 for x in items if x["batch_role"] == "ask_supplement")
    payload = {
        "v4ManifestSha256": v4_manifest_sha256,
        "candidatesSha256": candidates_sha256,
        "proposalStatus": "PROPOSED_BY_AGENT_NOT_CONFIRMED_GT",
        "supportedLabels": list(p3.PILOT_3CLASS_LABELS),
        "oocLabels": ooc_options,
        "askLabels": ask_options,
        "tabs": [
            {"id": "ALL", "title": f"Tất cả ({len(items)})"},
            {"id": "forearm_plank_supplement", "title": f"Forearm Plank đề xuất ({n_plank})"},
            {"id": "ask_supplement", "title": f"Ứng viên ASK đề xuất ({n_ask})"},
        ],
        "cases": items,
    }
    embedded_json = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")

    return f"""<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pilot 3-Class — Review Đợt Bổ Sung Cho v4-dev (Blind AI)</title>
<style>
  :root {{ --bg:#f1f5f9; --card:#fff; --ink:#0f172a; --border:#cbd5e1; --blue:#1d4ed8; --red:#b91c1c; }}
  * {{ box-sizing:border-box; }}
  body {{ margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--ink); }}
  header {{ position:sticky; top:0; z-index:20; background:#0f172a; color:#fff; padding:12px 20px; box-shadow:0 2px 8px rgba(0,0,0,.15); }}
  .banner {{ background:#fef3c7; color:#78350f; border-bottom:1px solid #f59e0b; padding:9px 20px; font-size:13px; line-height:1.45; }}
  .toolbar {{ display:flex; flex-wrap:wrap; gap:10px; align-items:center; justify-content:space-between; padding:10px 20px; background:#fff; border-bottom:1px solid var(--border); }}
  .tabs {{ display:flex; flex-wrap:wrap; gap:6px; }}
  .tab {{ border:1px solid var(--border); background:#fff; padding:6px 10px; border-radius:6px; cursor:pointer; font-size:13px; }}
  .tab.active {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn {{ border:1px solid var(--border); background:#fff; padding:7px 12px; border-radius:6px; cursor:pointer; font-size:13px; font-weight:600; }}
  .btn.primary {{ background:var(--blue); color:#fff; border-color:var(--blue); }}
  .btn.danger {{ color:var(--red); border-color:#fecaca; }}
  .grid {{ display:grid; grid-template-columns:repeat(auto-fill, minmax(375px, 1fr)); gap:16px; padding:18px 20px; }}
  .card {{ background:var(--card); border:2px solid var(--border); border-radius:10px; overflow:hidden; display:flex; flex-direction:column; }}
  .card.st-SUPPORTED {{ border-color:#22c55e; }}
  .card.st-OUT_OF_SCOPE {{ border-color:#f59e0b; }}
  .card.st-ASK {{ border-color:#8b5cf6; }}
  .card.st-EXCLUDE {{ border-color:#ef4444; opacity:.72; }}
  .img-wrap {{ background:#111827; display:flex; align-items:center; justify-content:center; height:310px; cursor:zoom-in; }}
  .img-wrap img {{ width:100%; height:100%; object-fit:contain; }}
  .meta {{ padding:12px; display:flex; flex-direction:column; gap:7px; font-size:12.5px; }}
  .row-top {{ display:flex; justify-content:space-between; align-items:center; font-weight:700; font-size:13px; }}
  .badge {{ font-size:11px; padding:2px 7px; border-radius:999px; font-weight:700; display:inline-block; }}
  .b-role {{ background:#e0e7ff; color:#3730a3; }}
  .b-prop {{ background:#dbeafe; color:#1e40af; }}
  .hist-box {{ background:#f8fafc; border:1px solid #e2e8f0; border-radius:6px; padding:6px 8px; color:#334155; font-size:11.5px; line-height:1.35; }}
  .choices {{ display:grid; grid-template-columns:repeat(4, 1fr); gap:5px; }}
  .cbtn {{ border:1px solid var(--border); background:#f8fafc; padding:7px 2px; border-radius:6px; cursor:pointer; font-size:11.5px; font-weight:700; text-align:center; }}
  .cbtn.sel-SUPPORTED {{ background:#16a34a; color:#fff; border-color:#16a34a; }}
  .cbtn.sel-OUT_OF_SCOPE {{ background:#d97706; color:#fff; border-color:#d97706; }}
  .cbtn.sel-ASK {{ background:#7c3aed; color:#fff; border-color:#7c3aed; }}
  .cbtn.sel-EXCLUDE {{ background:#dc2626; color:#fff; border-color:#dc2626; }}
  select, input[type="text"] {{ width:100%; padding:6px 8px; border:1px solid var(--border); border-radius:5px; font-size:12px; }}
  .modal {{ position:fixed; inset:0; background:rgba(0,0,0,.85); display:none; align-items:center; justify-content:center; z-index:50; padding:24px; }}
  .modal.open {{ display:flex; }}
  .modal img {{ max-width:92vw; max-height:88vh; background:#fff; border-radius:8px; }}
</style>
</head>
<body>
<header>
  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
    <div>
      <strong>Pilot 3-Class — Review Bổ Sung Forearm Plank &amp; ASK Cho v4-dev (Blind AI)</strong>
      <span style="opacity:.8;font-size:12px;margin-left:8px;">v4 SHA: {v4_manifest_sha256[:12]} | Batch SHA: {candidates_sha256[:12]}</span>
    </div>
    <div id="progressText" style="font-size:13px;font-weight:700;">Đã chốt: 0 / {len(items)}</div>
  </div>
</header>
<div class="banner">
  <strong>Lưu ý quan trọng:</strong> Toàn bộ dự đoán A / B / C bị <strong>ẩn hoàn toàn</strong>.
  Mọi nhãn hiển thị dưới đây chỉ là <code>PROPOSED_BY_AGENT_NOT_CONFIRMED_GT</code> — <strong>không</strong> phải ground truth cho tới khi bạn xem ảnh, xác nhận nhãn (<code>SUPPORTED</code> / <code>OUT_OF_SCOPE</code> / <code>ASK</code>) hoặc chọn <code>LOẠI (NO)</code> và xuất CSV.
  Manifest v4 hiện tại và các cấu hình đã đóng băng giữ nguyên không thay đổi.
</div>

<div class="toolbar">
  <div class="tabs" id="tabBar"></div>
  <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
    <select id="statusFilter" style="width:auto;">
      <option value="ALL">Hiện tất cả</option>
      <option value="UNREVIEWED">Chỉ chưa review</option>
      <option value="INCLUDED">Đã chọn giữ (YES)</option>
      <option value="EXCLUDED">Đã chọn loại (NO)</option>
    </select>
    <button class="btn primary" id="exportCsvBtn">Xuất CSV v4-supplement-reviewed</button>
    <button class="btn" id="exportJsonBtn">Xuất JSON</button>
    <button class="btn danger" id="resetBtn">Đặt lại</button>
  </div>
</div>

<main class="grid" id="cardGrid"></main>
<div class="modal" id="zoomModal"><img id="zoomImg" alt="zoom"></div>

<script>
const DATA = {embedded_json};
const STORE_KEY = "pilot3_v4_supp_" + DATA.candidatesSha256;
let state = {{}};
try {{ state = JSON.parse(localStorage.getItem(STORE_KEY) || "{{}}"); }} catch {{ state = {{}}; }}
let activeTab = "ALL";
let activeFilter = "ALL";

function saveState() {{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }}
function esc(s) {{ return String(s || "").replace(/[&<>"]/g, c => ({{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}}[c])); }}
function getRec(cid) {{ return state[cid] || {{ decision: "", label: "", include: "", note: "" }}; }}

function renderTabs() {{
  const bar = document.getElementById("tabBar");
  bar.innerHTML = "";
  for (const t of DATA.tabs) {{
    const b = document.createElement("button");
    b.className = "tab" + (activeTab === t.id ? " active" : "");
    b.textContent = t.title;
    b.onclick = () => {{ activeTab = t.id; renderTabs(); renderCards(); }};
    bar.appendChild(b);
  }}
}}

function updateProgress() {{
  let done = 0, inc = 0, exc = 0, plankCnt = 0, askCnt = 0;
  for (const c of DATA.cases) {{
    const r = getRec(c.cand_id);
    if (r.decision) done++;
    if (r.include === "YES") {{
      inc++;
      if (r.decision === "SUPPORTED" && r.label === "plank") plankCnt++;
      if (r.decision === "ASK") askCnt++;
    }} else if (r.include === "NO") {{
      exc++;
    }}
  }}
  document.getElementById("progressText").textContent =
    `Đã review: ${{done}}/${{DATA.cases.length}} | Nhận: ${{inc}} (plank=${{plankCnt}}, ASK=${{askCnt}}) | Loại: ${{exc}}`;
}}

function renderCards() {{
  const grid = document.getElementById("cardGrid");
  grid.innerHTML = "";
  for (const c of DATA.cases) {{
    if (activeTab !== "ALL" && c.batch_role !== activeTab) continue;
    const r = getRec(c.cand_id);
    if (activeFilter === "UNREVIEWED" && r.decision) continue;
    if (activeFilter === "INCLUDED" && r.include !== "YES") continue;
    if (activeFilter === "EXCLUDED" && r.include !== "NO") continue;

    const card = document.createElement("div");
    let stClass = "";
    if (r.include === "NO") stClass = " st-EXCLUDE";
    else if (r.decision) stClass = " st-" + r.decision;
    card.className = "card" + stClass;

    let subOpts = [];
    if (r.decision === "SUPPORTED") subOpts = DATA.supportedLabels;
    else if (r.decision === "OUT_OF_SCOPE") subOpts = DATA.oocLabels;
    else if (r.decision === "ASK") subOpts = DATA.askLabels;

    const subHtml = (r.include !== "NO" && subOpts.length)
      ? `<select data-sub="${{esc(c.cand_id)}}">${{subOpts.map(l => `<option value="${{esc(l)}}" ${{(r.label||"")===l?"selected":""}}>${{esc(l)}}</option>`).join("")}}</select>`
      : "";

    card.innerHTML = `
      <div class="img-wrap"><img src="${{esc(c.rel_image_path)}}" alt="${{esc(c.cand_id)}}"></div>
      <div class="meta">
        <div class="row-top">
          <span>${{esc(c.cand_id)}} <small style="font-weight:400;color:#64748b;">(${{esc(c.source_group)}})</small></span>
          <span class="badge b-role">${{esc(c.camera_angle_or_issue)}}</span>
        </div>
        <div>
          <span class="badge b-prop">Đề xuất: ${{esc(c.proposed_pilot_status)}} / ${{esc(c.proposed_pilot_label)}}</span>
          <small style="color:#475569;margin-left:4px;">v4 min dHash=${{c.min_dhash_to_v4}} (${{esc(c.closest_v4_case_id)}})</small>
        </div>
        <div class="hist-box">
          <div><strong>Nguồn &amp; lịch sử:</strong> ${{esc(c.prior_usage_history)}}</div>
          <div style="margin-top:3px;"><strong>Lý do đề xuất:</strong> ${{esc(c.visual_evidence_reason)}}</div>
        </div>
        <div class="choices">
          <div class="cbtn ${{r.include==="YES"&&r.decision==="SUPPORTED"?"sel-SUPPORTED":""}}" data-act="SUPPORTED">SUPPORTED</div>
          <div class="cbtn ${{r.include==="YES"&&r.decision==="OUT_OF_SCOPE"?"sel-OUT_OF_SCOPE":""}}" data-act="OUT_OF_SCOPE">OUT_OF_SCOPE</div>
          <div class="cbtn ${{r.include==="YES"&&r.decision==="ASK"?"sel-ASK":""}}" data-act="ASK">ASK</div>
          <div class="cbtn ${{r.include==="NO"?"sel-EXCLUDE":""}}" data-act="EXCLUDE">LOẠI (NO)</div>
        </div>
        ${{subHtml}}
        <input type="text" placeholder="Ghi chú reviewer (góc/chất lượng/lý do loại)" value="${{esc(r.note)}}" data-note="${{esc(c.cand_id)}}">
      </div>
    `;
    card.querySelector(".img-wrap").onclick = () => {{
      document.getElementById("zoomImg").src = c.rel_image_path;
      document.getElementById("zoomModal").classList.add("open");
    }};
    card.querySelectorAll(".cbtn").forEach(btn => {{
      btn.onclick = () => {{
        const act = btn.getAttribute("data-act");
        if (act === "EXCLUDE") {{
          state[c.cand_id] = {{ ...r, decision: "EXCLUDE", label: "EXCLUDED", include: "NO" }};
        }} else {{
          let lbl = (act === c.proposed_pilot_status) ? c.proposed_pilot_label
            : (act === "SUPPORTED" ? "plank" : (act === "OUT_OF_SCOPE" ? DATA.oocLabels[0] : DATA.askLabels[0]));
          state[c.cand_id] = {{ ...r, decision: act, label: lbl, include: "YES" }};
        }}
        saveState(); renderCards(); updateProgress();
      }};
    }});
    const subEl = card.querySelector("[data-sub]");
    if (subEl) {{
      subEl.onchange = () => {{
        state[c.cand_id] = {{ ...getRec(c.cand_id), label: subEl.value }};
        saveState(); updateProgress();
      }};
    }}
    card.querySelector("[data-note]").oninput = (e) => {{
      state[c.cand_id] = {{ ...getRec(c.cand_id), note: e.target.value }};
      saveState();
    }};
    grid.appendChild(card);
  }}
}}

document.getElementById("zoomModal").onclick = () => document.getElementById("zoomModal").classList.remove("open");
document.getElementById("statusFilter").onchange = (e) => {{ activeFilter = e.target.value; renderCards(); }};
document.getElementById("resetBtn").onclick = () => {{
  if (confirm("Xóa toàn bộ lựa chọn review tạm trên trình duyệt?")) {{
    state = {{}}; saveState(); renderCards(); updateProgress();
  }}
}};

function download(name, text, mime) {{
  const blob = new Blob([text], {{ type: mime }});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
}}

document.getElementById("exportCsvBtn").onclick = () => {{
  const cols = [
    "cand_id","batch_role","source_group","image_sha256","protected_uri",
    "v4_manifest_sha256","candidates_sha256","proposed_pilot_status","proposed_pilot_label",
    "reviewed_status","reviewed_label","include_in_v4","reviewer_note"
  ];
  const lines = [cols.join(",")];
  for (const c of DATA.cases) {{
    const r = getRec(c.cand_id);
    const vals = [
      c.cand_id, c.batch_role, c.source_group, c.image_sha256, c.protected_uri,
      DATA.v4ManifestSha256, DATA.candidatesSha256, c.proposed_pilot_status, c.proposed_pilot_label,
      r.decision || "UNREVIEWED", r.label || "", r.include || "UNREVIEWED", r.note || ""
    ].map(v => '"' + String(v ?? "").replace(/"/g, '""') + '"');
    lines.push(vals.join(","));
  }}
  download("pilot-3class-v4-supplement-reviewed.csv", lines.join("\\n"), "text/csv;charset=utf-8");
}};

document.getElementById("exportJsonBtn").onclick = () => {{
  download("pilot-3class-v4-supplement-reviewed.json", JSON.stringify({{
    v4ManifestSha256: DATA.v4ManifestSha256,
    candidatesSha256: DATA.candidatesSha256,
    cases: DATA.cases.map(c => ({{ ...c, review: getRec(c.cand_id) }})),
  }}, null, 2), "application/json;charset=utf-8");
}};

renderTabs();
renderCards();
updateProgress();
</script>
</body>
</html>
"""


def prepare_3class_v4_supplement(
    *,
    v4_manifest_path: Path = DEFAULT_V4_MANIFEST,
    out_dir: Path = DEFAULT_V4_SUPPLEMENT_PREP_OUT_DIR,
    external_review_dir: Path = DEFAULT_V4_SUPPLEMENT_EXTERNAL_DIR,
    d1_root: Path = c2c.DEFAULT_D1_ROOT,
    d2_root: Path = c2c.DEFAULT_D2_ROOT,
    prev_coco_root: Path = c2c.DEFAULT_PREV_COCO_ROOT,
    wave_a_external_review_dir: Path | None = c2c.DEFAULT_EXTERNAL_REVIEW_DIR,
    ask_external_review_dir: Path | None = p3.DEFAULT_ASK_EXTERNAL_REVIEW_DIR,
) -> dict[str, Any]:
    """Prepare offline supplement batch (multi-angle forearm plank + strict ASK candidates) without touching v4 manifest."""
    v4_path = v4_manifest_path.resolve()
    v4_bytes = v4_path.read_bytes()
    v4_sha = bench.sha256_hex(v4_bytes)
    v4_obj = json.loads(v4_bytes.decode("utf-8"))
    v4_cases = list(v4_obj.get("cases", []))
    v4_excluded = list(v4_obj.get("excludedCases", []))

    v4_shas = {str(c["image_sha256"]).lower() for c in v4_cases + v4_excluded}
    v4_groups = {str(c["source_group"]) for c in v4_cases + v4_excluded}
    v4_clusters = {_uri_video_cluster(str(c.get("protected_uri", ""))) for c in v4_cases + v4_excluded if c.get("protected_uri")}

    v4_dhashes: list[tuple[str, tuple[int, ...]]] = []
    for c in v4_cases + v4_excluded:
        img_p = p3._resolve_case_disk_image_path(
            c,
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=wave_a_external_review_dir,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=ask_external_review_dir,
        )
        if img_p is not None and img_p.is_file():
            v4_dhashes.append((str(c["case_id"]), _dhash8_file(img_p)))

    combined_specs = [
        {**c, "batch_role": "forearm_plank_supplement", "proposed_pilot_status": "SUPPORTED", "proposed_pilot_label": "plank"}
        for c in V4_SUPPLEMENT_PLANK_CANDIDATES
    ] + [
        {**c, "batch_role": "ask_supplement", "proposed_pilot_status": "ASK", "proposed_pilot_label": f"ASK:{c['camera_angle_or_issue']}"}
        for c in V4_SUPPLEMENT_ASK_CANDIDATES
    ]

    ext_dir = external_review_dir.resolve()
    ext_img_dir = ext_dir / "images"
    ext_img_dir.mkdir(parents=True, exist_ok=True)
    out_dir = out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    seen_cand_shas: set[str] = set()
    seen_cand_groups: set[str] = set()
    seen_cand_clusters: set[str] = set()
    cand_dhashes: list[tuple[str, tuple[int, ...]]] = []
    prepared_items: list[dict[str, Any]] = []

    for spec in combined_specs:
        cid = str(spec["cand_id"])
        uri = str(spec["protected_uri"])
        sg = str(spec["source_group"])
        cl = _uri_video_cluster(uri)
        disk_p = p3._resolve_case_disk_image_path(
            {"case_id": cid, "protected_uri": uri},
            d1_root=d1_root,
            d2_root=d2_root,
            external_review_dir=None,
            prev_coco_root=prev_coco_root,
            ask_external_review_dir=None,
        )
        if disk_p is None or not disk_p.is_file():
            raise FileNotFoundError(f"Supplement candidate image missing on disk: {cid} ({uri})")
        raw_bytes = disk_p.read_bytes()
        sha = bench.sha256_hex(raw_bytes)
        if sha in v4_shas or sha in seen_cand_shas:
            raise ValueError(f"Duplicate SHA-256 detected for supplement candidate {cid}: {sha}")
        if sg in v4_groups or sg in seen_cand_groups:
            raise ValueError(f"Duplicate source_group detected for {cid}: {sg}")
        if cl in v4_clusters or cl in seen_cand_clusters:
            raise ValueError(f"Video cluster overlap detected for {cid}: {cl}")

        dh = _dhash8_file(disk_p)
        v4_closest_id, v4_min_d = min(
            ((vcid, _min_dihedral_dist(dh, vdh)) for vcid, vdh in v4_dhashes),
            key=lambda x: x[1],
        ) if v4_dhashes else ("none", 64)
        if v4_min_d <= 6:
            raise ValueError(f"Near-duplicate dHash ({v4_min_d} <= 6) vs v4 case {v4_closest_id} for {cid}")

        seen_cand_shas.add(sha)
        seen_cand_groups.add(sg)
        seen_cand_clusters.add(cl)
        cand_dhashes.append((cid, dh))

        ext = disk_p.suffix.lower() or ".jpg"
        shutil.copy2(disk_p, ext_img_dir / f"{cid}{ext}")

        ds_prefix = uri.split("/")[0]
        consent_ref = {
            "PREV": "ROBOFLOW_CC_BY_4_0_FITNESS_V1I_COCO_TRAIN_ORIGIN_UNVERIFIED",
            "D2": "ROBOFLOW_CC_BY_4_0_D2_TRAIN_ORIGIN_UNVERIFIED",
            "D1": "ROBOFLOW_CC_BY_4_0_D1_TRAIN_ORIGIN_UNVERIFIED",
        }.get(ds_prefix, "UNVERIFIED")

        prepared_items.append(
            {
                "cand_id": cid,
                "batch_role": spec["batch_role"],
                "origin_case_id": spec.get("origin_case_id"),
                "source_group": sg,
                "video_cluster_key": cl,
                "protected_uri": uri,
                "image_sha256": sha,
                "usage_permission": consent_ref,
                "train_provenance_status": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
                "prior_usage_history": spec["prior_usage_history"],
                "camera_angle_or_issue": spec["camera_angle_or_issue"],
                "min_dhash_to_v4": v4_min_d,
                "closest_v4_case_id": v4_closest_id,
                "proposed_pilot_status": spec["proposed_pilot_status"],
                "proposed_pilot_label": spec["proposed_pilot_label"],
                "visual_evidence_reason": spec["visual_evidence_reason"],
                "proposalStatus": "PROPOSED_BY_AGENT_NOT_CONFIRMED_GT",
                "rel_image_path": f"images/{cid}{ext}",
            }
        )

    # Compute internal pairwise min dHash among prepared candidates
    for i, item in enumerate(prepared_items):
        cid_i, dh_i = cand_dhashes[i]
        others = [
            (cand_dhashes[j][0], _min_dihedral_dist(dh_i, cand_dhashes[j][1]))
            for j in range(len(cand_dhashes))
            if j != i
        ]
        closest_int_id, min_int_d = min(others, key=lambda x: x[1]) if others else ("none", 64)
        if min_int_d <= 6:
            raise ValueError(f"Internal near-duplicate dHash ({min_int_d} <= 6) between {cid_i} and {closest_int_id}")
        item["min_dhash_internal"] = min_int_d
        item["closest_internal_cand_id"] = closest_int_id

    v4_counts = dict(v4_obj.get("counts", {}))
    cur_ask = int(v4_counts.get("askTotal", 0))
    ask_cands_cnt = sum(1 for x in prepared_items if x["batch_role"] == "ask_supplement")
    plank_cands_cnt = sum(1 for x in prepared_items if x["batch_role"] == "forearm_plank_supplement")
    target_ask_min, target_ask_max = 15, 20
    need_add_min = max(0, (target_ask_min - cur_ask) - ask_cands_cnt)
    need_add_max = max(0, (target_ask_max - cur_ask) - ask_cands_cnt)

    # Inspect external ambiguous-unreadable intake dir count (0 downloads)
    ext_intake_dir = Path(r"D:\Projects\cohort2-dev-collection-20261202\ambiguous-unreadable")
    ext_intake_imgs = (
        sum(1 for p in ext_intake_dir.rglob("*") if p.is_file() and p.suffix.lower() in (".jpg", ".jpeg", ".png"))
        if ext_intake_dir.is_dir()
        else 0
    )

    supp_obj = {
        "schemaVersion": "pilot-3class-v4-supplement-candidates-v1",
        "generatedAtUtc": datetime.now(UTC).isoformat(),
        "proposalStatus": "PROPOSED_BY_AGENT_NOT_CONFIRMED_GT",
        "paidApiCalled": False,
        "validTestOpened": False,
        "externalImagesDownloaded": False,
        "v4ManifestFile": v4_path.name,
        "v4ManifestSha256": v4_sha,
        "v4ManifestUntouched": True,
        "deduplicationChecks": {
            "duplicateSha256WithV4": 0,
            "duplicateSha256Internal": 0,
            "duplicateSourceGroups": 0,
            "duplicateVideoClusters": 0,
            "minDhashToV4AllCandidates": min(x["min_dhash_to_v4"] for x in prepared_items),
            "minDhashInternalAllCandidates": min(x["min_dhash_internal"] for x in prepared_items),
        },
        "countsSummary": {
            "forearmPlankCandidatesPrepared": plank_cands_cnt,
            "askCandidatesPreparedFromPermittedTrain": ask_cands_cnt,
            "totalCandidatesPrepared": len(prepared_items),
            "currentV4AskTotal": cur_ask,
            "targetAdditionalAskNeededRange": [14, 19],
            "remainingNewAskShortfallEvenIfAllAccepted": [need_add_min, need_add_max],
            "externalAmbiguousIntakeFolderCount": ext_intake_imgs,
        },
        "candidates": prepared_items,
    }
    supp_json = json.dumps(supp_obj, indent=2, ensure_ascii=False)
    supp_sha = bench.sha256_hex(supp_json.encode("utf-8"))
    bench._atomic_write_text(out_dir / "v4-supplement-candidates.json", supp_json)

    csv_cols = [
        "cand_id",
        "batch_role",
        "source_group",
        "image_sha256",
        "protected_uri",
        "camera_angle_or_issue",
        "usage_permission",
        "train_provenance_status",
        "prior_usage_history",
        "min_dhash_to_v4",
        "closest_v4_case_id",
        "min_dhash_internal",
        "closest_internal_cand_id",
        "proposed_pilot_status",
        "proposed_pilot_label",
        "visual_evidence_reason",
        "proposalStatus",
    ]
    with (out_dir / "v4-supplement-candidates.csv").open("w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=csv_cols)
        w.writeheader()
        for it in prepared_items:
            w.writerow({k: it[k] for k in csv_cols})

    ui_html = _build_v4_supplement_blind_review_html(
        v4_manifest_sha256=v4_sha,
        candidates_sha256=supp_sha,
        items=prepared_items,
    )
    review_html_path = ext_dir / "review-ui.html"
    bench._atomic_write_text(review_html_path, ui_html)
    bench._atomic_write_text(ext_dir / "v4-supplement-candidates.json", supp_json)

    gap_md = [
        "# Chuẩn Bị Đợt Bổ Sung Cho `v4-dev` — Hoàn Toàn Offline (`0` Paid API)",
        "",
        f"> **v4 Manifest giữ nguyên:** `pilot-3class-manifest-v4-dev.json` (`N = {len(v4_cases)}`, SHA `{v4_sha}`)  ",
        f"> **Batch SHA-256:** `{supp_sha}` | **`proposalStatus = PROPOSED_BY_AGENT_NOT_CONFIRMED_GT`**",
        "",
        "## 1. Tổng hợp ứng viên đã kiểm tra trực quan & lọc trùng",
        "",
        f"- **Ứng viên `forearm plank` rõ, đa góc từ `PREV/train`:** **`{plank_cands_cnt}`** ca (vượt ngưỡng tối thiểu `12` ngay cả khi người dùng lọc lại; gồm 4 chính diện/xiên trước, 5 chéo 45–60°, 9 ngang 90° đa bối cảnh). Tất cả đều được kiểm tra trực tiếp từng ảnh.",
        f"- **Ứng viên `ASK` thật từ `D2/train` (`10` ca) & `D1/train` (`1` ca):** **`{ask_cands_cnt}`** ca (mờ/tối nặng, cắt/che khuất, xoay/lộn ngược thiếu tham chiếu, ghép 2 bài xung đột, và ảnh tĩnh `high plank` vs `top of push-up`). **Không** lấy ảnh khó mà vẫn rõ bài.",
        f"- **Kiểm trùng `SHA-256` & gần trùng `dHash`:** `0` trùng `SHA-256`, `0` trùng `source_group`, `0` trùng cụm video với `v4`; `min_dhash_to_v4 = {supp_obj['deduplicationChecks']['minDhashToV4AllCandidates']}` (`> 6`), `min_dhash_internal = {supp_obj['deduplicationChecks']['minDhashInternalAllCandidates']}` (`> 6`).",
        "- **Nguồn, quyền sử dụng & lịch sử đã dùng:**",
        "  - `PREV/train` (`18` ca `forearm plank`): `ROBOFLOW_CC_BY_4_0_FITNESS_V1I_COCO_TRAIN_ORIGIN_UNVERIFIED`, `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`; từng dùng trong Cohort 1 (`unseen75`/`ext70`) — **CHỈ DÙNG CHO `dev`, KHÔNG DÙNG CHO HOLDOUT**.",
        "  - `D2/train` (`10` ca `ASK`) & `D1/train` (`1` ca `ASK`): `ROBOFLOW_CC_BY_4_0_*_TRAIN_ORIGIN_UNVERIFIED`, `trainProvenanceStatus = UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST`; chưa từng chạy trong pilot A/B/C (`v1..v4`).",
        "",
        "## 2. Báo cáo phần ảnh CÒN THIẾU (cần chủ dự án bổ sung thêm)",
        "",
        f"- **Mục tiêu `ASK` bổ sung:** `14–19` ảnh để đạt `15–20` `ASK` (hiện `v4` có `{cur_ask}` `ASK`).",
        f"- **Sau khi quét sạch các nguồn `train/` được phép dùng mà không ép ảnh rõ:** mới thu được **`{ask_cands_cnt}`** ứng viên `ASK` chân thật; thư mục thu thập ngoài Git `ambiguous-unreadable/` hiện có **`{ext_intake_imgs}`** ảnh.",
        f"- **Số ảnh `ASK` CÒN THIẾU ngay cả khi giữ cả {ask_cands_cnt} ứng viên này:** **`{need_add_min}–{need_add_max}` ảnh `ASK` mới** (nếu người dùng loại bớt ở bước review thì cộng thêm đúng số đã loại).",
        "",
        "| Loại ảnh `ASK` cần bổ sung thêm | Số lượng đề xuất | Đặc tả trực quan cần chụp / cung cấp |",
        "|---|---:|---|",
        "| `heavy_occlusion` | **2–4** | Bài `plank` / `push-up` / `squat` bị tạ, bục tập, người khác hoặc vật dụng che >= 50% khớp vai/khuỷu hoặc hông/gối. |",
        "| `motion_blur_or_low_light` | **1–2** | Ảnh `plank` hoặc `push-up` rung chuyển động rõ rệt hoặc rất thiếu sáng (không phải nền đen tường tối nhưng người rõ). |",
        "| `multi_person_conflicting` | **0–2** | Ảnh >= 2 người cạnh nhau tập các bài khác nhau mà không có khung chỉ định người tập chính. |",
        "",
        "## 3. Giao diện review mù",
        "",
        f"- Mở trình duyệt kiểm tra trực quan: `{review_html_path}` (ẩn toàn bộ dự đoán A/B/C, cho xác nhận nhãn `SUPPORTED / OUT_OF_SCOPE / ASK` hoặc `LOẠI (NO)` và xuất `pilot-3class-v4-supplement-reviewed.csv`).",
        "",
    ]
    bench._atomic_write_text(out_dir / "v4-supplement-gap-report.md", "\n".join(gap_md))

    return {
        "v4ManifestSha256": v4_sha,
        "candidatesSha256": supp_sha,
        "forearmPlankCandidatesPrepared": plank_cands_cnt,
        "askCandidatesPrepared": ask_cands_cnt,
        "totalPrepared": len(prepared_items),
        "remainingAskShortfallRange": [need_add_min, need_add_max],
        "deduplicationChecks": supp_obj["deduplicationChecks"],
        "externalReviewUiPath": str(review_html_path),
        "outDir": str(out_dir),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Offline v4-dev review prep, inventory & A/B/A2/C v2 draft spec")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_v4 = sub.add_parser("prepare-v4-review", help="Create blind v4 review UI, proposals, inventory & v2 A/B/A2/C draft")
    p_v4.add_argument("--v3-manifest", type=Path, default=DEFAULT_V3_MANIFEST)
    p_v4.add_argument("--out-dir", type=Path, default=DEFAULT_V4_PREP_OUT_DIR)
    p_v4.add_argument("--external-review-dir", type=Path, default=DEFAULT_V4_EXTERNAL_REVIEW_DIR)

    p_sup = sub.add_parser("prepare-v4-supplement", help="Prepare offline forearm-plank & ASK supplement candidates for v4-dev")
    p_sup.add_argument("--v4-manifest", type=Path, default=DEFAULT_V4_MANIFEST)
    p_sup.add_argument("--out-dir", type=Path, default=DEFAULT_V4_SUPPLEMENT_PREP_OUT_DIR)
    p_sup.add_argument("--external-review-dir", type=Path, default=DEFAULT_V4_SUPPLEMENT_EXTERNAL_DIR)

    args = parser.parse_args(argv)
    if args.cmd == "prepare-v4-review":
        res = prepare_3class_v4_review(
            v3_manifest_path=args.v3_manifest,
            out_dir=args.out_dir,
            external_review_dir=args.external_review_dir,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    if args.cmd == "prepare-v4-supplement":
        res = prepare_3class_v4_supplement(
            v4_manifest_path=args.v4_manifest,
            out_dir=args.out_dir,
            external_review_dir=args.external_review_dir,
        )
        print(json.dumps(res, indent=2, ensure_ascii=False))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
