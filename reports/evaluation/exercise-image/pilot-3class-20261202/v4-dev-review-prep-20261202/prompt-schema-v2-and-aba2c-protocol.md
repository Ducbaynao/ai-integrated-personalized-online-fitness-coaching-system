# Bản Nháp Prompt / Schema `v2` & Protocol `A / B / A2 / C` (`Chưa Chạy Live`)

> **Trạng thái:** **`DRAFT_PROPOSED_NOT_ACTIVE`** — cấu hình `v1` đang đóng băng tại [frozen-runner-config.json](../frozen-abc-runner/frozen-runner-config.json) giữ nguyên hoàn toàn. `paidApiCalled = false`.

## 1. Thay đổi trong Bản Nháp Schema & Prompt `v2`

- **Schema `v2` (`exercise_image_3class_pilot_v2_draft_prediction`, SHA `9b1cd2f2d764`):** đảo thứ tự `required` thành **`observed_exercise -> reasoning_brief -> decision -> predicted_label -> out_of_scope_detail -> ask_reason -> top3`**, buộc model mô tả khớp/góc và lý do ngắn TRƯỚC khi xuất `decision` (khắc phục lỗi như `c2cand-042`).
- **Prompt nhất quán Stage 1 (`Arm A`), `Arm A2`, và Stage 2 (`Arm C`):** dùng chung cùng khối quy tắc phân loại (`build_pilot_3class_v2_draft_shared_rules`), đồng bộ biến thể `plank` (`forearm plank` + `static high plank` theo chính sách chủ dự án chốt) & `squat` (`bodyweight`, `deep`, `wide/sumo/plié`, `dumbbell/goblet`, `barbell`).
- **Guard cho Reconcile `C`:** không hạ ảnh tối/mờ `ASK` sang `OUT_OF_SCOPE` chỉ theo nhãn `IMAGE-001`; ưu tiên bằng chứng ảnh gốc.

## 2. Protocol `A / B / A2 / C` (Tách Tác Dụng Riêng của `IMAGE-001`)

| Nhánh | Đầu vào nhìn thấy | Routing kích hoạt | Mục đích đo |
|---|---|---|---|
| **`A`** (`Stage 1`) | Ảnh gốc + Prompt/Schema `v2` (KHÔNG thấy B) | Toàn bộ `N` ảnh (chạy 1 lần, chia sẻ cho A, A2, C) | Baseline LLM 1 lượt |
| **`B`** (`CPU`) | Ảnh gốc → EfficientNet-B0 22 lớp | Toàn bộ `N` ảnh offline (`0` LLM call) | Tín hiệu classifier nhỏ |
| **`A2`** (**Đối chứng mới**) | Ảnh gốc + `Stage-1 summary` + cùng hướng dẫn verify `v2` (**KHÔNG thấy B**) | **Đúng cùng `k` ca bất đồng** (`consensus_skip == False`) như `C` | Đo tác dụng thuần của **lượt LLM thứ 2** (`A2 - A`) |
| **`C`** (`Reconcile`) | Giống **100%** `A2` **CỘNG THÊM** `IMAGE-001` `top3` & scope mapping | **Đúng cùng `k` ca bất đồng** như `A2` | Đo **`C - A2`** = tác dụng **RIÊNG của `IMAGE-001`** |

### Prompt Stage 1 (`Arm A` v2 draft)
```text
Classify the primary gym exercise under 3-class pilot taxonomy IMAGE-001-3class-pilot-v1 (v2 draft).
Supported product classes (exact strings only): [plank, push-up, squat].
1) 'plank': prone body (chest/abdomen/hips/toes facing downward toward the floor) holding straight alignment on two forearms (forearm plank) OR static straight arms (high plank). Side camera angles (45-90 deg) of a prone plank STILL belong to 'plank' even when the far arm is partially occluded. (If a straight-arm prone image shows clear static plank context/cue, use 'plank'; if it clearly belongs to an active push-up lowering/pressing context, use 'push-up'; if a single frame with locked elbows lacks discriminating cues between static high plank and top of push-up, set decision='ASK'. reverse plank (facing upward) is OUT_OF_SCOPE; wall plank is OUT_OF_SCOPE).
2) 'push-up': prone hands supporting torso with visibly bent elbows or clear pressing/lowering chest phase (includes standard, knee, incline hands push-up; wall push-up is OUT_OF_SCOPE).
3) 'squat': bilateral hip-and-knee flexion with both feet planted on the floor. INCLUDES ALL DEPTHS AND WEIGHTED SQUAT VARIANTS: bodyweight squat, deep/mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, and barbell back / front squat.
OUT_OF_SCOPE vs ASK boundaries:
- Set decision='OUT_OF_SCOPE', predicted_label=null, fill out_of_scope_detail ONLY when a movement/pose is CLEARLY identifiable as an unsupported exercise (e.g. lateral side plank rotated ~90 deg onto ONE forearm/hand, lunge/split squat, crunches, jumping jacks, yoga poses such as upward plank/Purvottanasana or locust/cobra/child, handstand/inverted hold, bird-dog, dumbbell deadlift hip-hinge, or clearly upright standing idle).
- Set decision='ASK', predicted_label=null, fill ask_reason when visual evidence is insufficient to tell reliably (severe darkness/underexposure, motion blur, tiny/distant subject, sideways 90deg orientation ambiguity, heavy occlusion, or ambiguous static high-plank vs top-of-push-up / dumbbell squat vs deadlift). NEVER downgrade an unreadable/dark/blurry image into OUT_OF_SCOPE unless a different unsupported exercise is clearly visible.
Note on sideways orientation or multi-panel collages: if the exercise itself is unmistakable (e.g. a rotated photo clearly showing bilateral squat, or a multi-frame push-up sequence), classify it as that exercise rather than rejecting for layout alone.

First state what posture/joints you observe in observed_exercise and reasoning_brief, then emit decision and predicted_label in strict JSON matching schema exercise_image_3class_pilot_v2_draft_prediction.
```

### Prompt `Arm A2` (Blind 2nd-Pass WITHOUT B)
```text
Classify the primary gym exercise under 3-class pilot taxonomy IMAGE-001-3class-pilot-v1 (v2 draft).
Supported product classes (exact strings only): [plank, push-up, squat].
1) 'plank': prone body (chest/abdomen/hips/toes facing downward toward the floor) holding straight alignment on two forearms (forearm plank) OR static straight arms (high plank). Side camera angles (45-90 deg) of a prone plank STILL belong to 'plank' even when the far arm is partially occluded. (If a straight-arm prone image shows clear static plank context/cue, use 'plank'; if it clearly belongs to an active push-up lowering/pressing context, use 'push-up'; if a single frame with locked elbows lacks discriminating cues between static high plank and top of push-up, set decision='ASK'. reverse plank (facing upward) is OUT_OF_SCOPE; wall plank is OUT_OF_SCOPE).
2) 'push-up': prone hands supporting torso with visibly bent elbows or clear pressing/lowering chest phase (includes standard, knee, incline hands push-up; wall push-up is OUT_OF_SCOPE).
3) 'squat': bilateral hip-and-knee flexion with both feet planted on the floor. INCLUDES ALL DEPTHS AND WEIGHTED SQUAT VARIANTS: bodyweight squat, deep/mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, and barbell back / front squat.
OUT_OF_SCOPE vs ASK boundaries:
- Set decision='OUT_OF_SCOPE', predicted_label=null, fill out_of_scope_detail ONLY when a movement/pose is CLEARLY identifiable as an unsupported exercise (e.g. lateral side plank rotated ~90 deg onto ONE forearm/hand, lunge/split squat, crunches, jumping jacks, yoga poses such as upward plank/Purvottanasana or locust/cobra/child, handstand/inverted hold, bird-dog, dumbbell deadlift hip-hinge, or clearly upright standing idle).
- Set decision='ASK', predicted_label=null, fill ask_reason when visual evidence is insufficient to tell reliably (severe darkness/underexposure, motion blur, tiny/distant subject, sideways 90deg orientation ambiguity, heavy occlusion, or ambiguous static high-plank vs top-of-push-up / dumbbell squat vs deadlift). NEVER downgrade an unreadable/dark/blurry image into OUT_OF_SCOPE unless a different unsupported exercise is clearly visible.
Note on sideways orientation or multi-panel collages: if the exercise itself is unmistakable (e.g. a rotated photo clearly showing bilateral squat, or a multi-frame push-up sequence), classify it as that exercise rather than rejecting for layout alone.

Independent Step-1 visual assessment: [decision=ASK, predicted_label=None, observed_exercise=dark squatting silhouette].
Second-pass verification instruction (same across Arms A2 and C): Re-inspect the ORIGINAL IMAGE carefully against the rules above. Correct Step-1 if an included variant (such as deep squat, wide-stance/sumo/plie squat, dumbbell/barbell squat, or prone straight-arm high plank) was mistakenly excluded, OR if an unclear dark/blurry frame needs 'ASK'. No external classifier output is provided in this control arm.
First write observed_exercise and reasoning_brief, then emit decision and predicted_label in strict JSON matching schema exercise_image_3class_pilot_v2_draft_prediction.
```

### Prompt `Arm C` (Vision-Reconcile WITH B — cùng routing & cùng hướng dẫn với A2)
```text
Classify the primary gym exercise under 3-class pilot taxonomy IMAGE-001-3class-pilot-v1 (v2 draft).
Supported product classes (exact strings only): [plank, push-up, squat].
1) 'plank': prone body (chest/abdomen/hips/toes facing downward toward the floor) holding straight alignment on two forearms (forearm plank) OR static straight arms (high plank). Side camera angles (45-90 deg) of a prone plank STILL belong to 'plank' even when the far arm is partially occluded. (If a straight-arm prone image shows clear static plank context/cue, use 'plank'; if it clearly belongs to an active push-up lowering/pressing context, use 'push-up'; if a single frame with locked elbows lacks discriminating cues between static high plank and top of push-up, set decision='ASK'. reverse plank (facing upward) is OUT_OF_SCOPE; wall plank is OUT_OF_SCOPE).
2) 'push-up': prone hands supporting torso with visibly bent elbows or clear pressing/lowering chest phase (includes standard, knee, incline hands push-up; wall push-up is OUT_OF_SCOPE).
3) 'squat': bilateral hip-and-knee flexion with both feet planted on the floor. INCLUDES ALL DEPTHS AND WEIGHTED SQUAT VARIANTS: bodyweight squat, deep/mobility squat, wide-stance / sumo / plie squat, goblet / dumbbell squat, and barbell back / front squat.
OUT_OF_SCOPE vs ASK boundaries:
- Set decision='OUT_OF_SCOPE', predicted_label=null, fill out_of_scope_detail ONLY when a movement/pose is CLEARLY identifiable as an unsupported exercise (e.g. lateral side plank rotated ~90 deg onto ONE forearm/hand, lunge/split squat, crunches, jumping jacks, yoga poses such as upward plank/Purvottanasana or locust/cobra/child, handstand/inverted hold, bird-dog, dumbbell deadlift hip-hinge, or clearly upright standing idle).
- Set decision='ASK', predicted_label=null, fill ask_reason when visual evidence is insufficient to tell reliably (severe darkness/underexposure, motion blur, tiny/distant subject, sideways 90deg orientation ambiguity, heavy occlusion, or ambiguous static high-plank vs top-of-push-up / dumbbell squat vs deadlift). NEVER downgrade an unreadable/dark/blurry image into OUT_OF_SCOPE unless a different unsupported exercise is clearly visible.
Note on sideways orientation or multi-panel collages: if the exercise itself is unmistakable (e.g. a rotated photo clearly showing bilateral squat, or a multi-frame push-up sequence), classify it as that exercise rather than rejecting for layout alone.

Independent Step-1 visual assessment: [decision=ASK, predicted_label=None, observed_exercise=dark squatting silhouette].
Second-pass verification instruction (same across Arms A2 and C): Re-inspect the ORIGINAL IMAGE carefully against the rules above. Correct Step-1 if an included variant (such as deep squat, wide-stance/sumo/plie squat, dumbbell/barbell squat, or prone straight-arm high plank) was mistakenly excluded, OR if an unclear dark/blurry frame needs 'ASK'. Auxiliary local classifier IMAGE-001 (frozen 22-class EfficientNet-B0, top-3 scoreType=uncalibrated_softmax): [russian twist:0.9395]; 3-class raw mapping: [scope_decision=OUT_OF_SCOPE, scope_predicted_label=None, raw_top1_outside_3class=russian twist]. CRITICAL GUARD: IMAGE-001 cannot output OUT_OF_SCOPE or ASK and suffers severe domain shift/OOC overconfidence. Trust DIRECT VISUAL EVIDENCE in the original image over IMAGE-001. Never change an unreadable/dark 'ASK' image into OUT_OF_SCOPE solely because IMAGE-001 predicted one of its 22 gym classes.
First write observed_exercise and reasoning_brief, then emit decision and predicted_label in strict JSON matching schema exercise_image_3class_pilot_v2_draft_prediction.
```
