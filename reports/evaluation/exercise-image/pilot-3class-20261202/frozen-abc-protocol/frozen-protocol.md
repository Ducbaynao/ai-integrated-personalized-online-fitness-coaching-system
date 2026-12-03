# Protocol Đóng Băng Cho Thí Nghiệm So Sánh A / B / C — Pilot 3 Bài (`Chưa Chạy Live`)

> **Trạng thái:** `FROZEN_NOT_EXECUTED_LIVE_ENABLED_FALSE` (`paidApiCalled = false`, chưa đổi model sản phẩm, `G-IMG0..4 OPEN`).  
> **Manifest đóng băng:** `pilot-3class-manifest-v3-dev.json` (`3class-pilot-v3-dev`, `N = 105`, `SHA-256: 78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53`).  
> **Phân bổ tập (`dev` ONLY, KHÔNG phải holdout):** `plank=14`, `push-up=23`, `squat=29`, `OUT_OF_SCOPE=39`, **`ASK=0`**.
> **Cảnh báo bắt buộc:** Tập hiện tại có **`ASK = 0`**; **chưa thể kiểm chứng hay kết luận khả năng hỏi lại (`ASK`) đã đạt** và đây là **`dev`**, không thay thế holdout độc lập.

## 1. Hashes Đóng Băng

| Thành phần | Version / ID | SHA-256 |
|---|---|---|
| Dev Manifest | `3class-pilot-v3-dev` | `78f5e36b5c764603faf3d165797a74ec9e3a976147c3889db2b15133a4e7ba53` |
| Response JSON Schema | `exercise_image_3class_pilot_v1_prediction` | `1d96584fff821452d14eab096794a793cea1d9ea190c7b08d330c3b5142eec84` |
| Arm A / C-Stage-1 Prompt (`LLM Vision` độc lập) | `arm-a-3class-v1` | `60f4e1419ec3853de609af535c8ae854ec7b6eb9d9705eb4273ff5b7b332d82c` |
| Arm C Stage-2 Reconcile Template (`C-vision`) | `arm-c-3class-vision-reconcile-v1` | `24fdd763e8ff95029fb74ede335cd06be1633232228213a64120c6bddfa3f109` |
| Classifier `IMAGE-001` weights (`B`) | `b-3class-scope-policy-no-threshold-v1` | `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` |

## 2. Kiến trúc chính xác của A / B / C, "Stage 1" & Tránh tính trùng chi phí

- **Arm A (`LLM Vision` độc lập):** nhận ảnh gốc + `arm-a-3class-v1` + `SUPPORTED`/`OUT_OF_SCOPE`/`ASK` (`N` call).
- **Arm B (`IMAGE-001` 3-class scope, CPU local):** chạy song song `0` paid LLM call trên `best_model.pt` (`d03ac652...3507`), không ngưỡng chưa duyệt, ngoài-19 map `OUT_OF_SCOPE` (trên `105` ca đạt `10/66 = 15.15%` Known acc, `22/39 = 56.41%` OOC false acceptance).
- **Arm C (`HYBRID_TWO_STEP_C_VISION_SHARED_STAGE1` — đính chính rõ vai trò Stage 1):**
  - **`Stage 1` của C là `LLM Vision` độc lập (`arm-a-3class-v1`, KHÔNG phải classifier):** chạy trước khi xem `IMAGE-001` (cùng ảnh gốc, prompt và taxonomy với Arm A).
  - **Dùng chung với Arm A (`reuseStage1AsA = True`):** `Stage 1` chỉ chạy **1 lần** (`N` call) và được **tái sử dụng làm Baseline Arm A** (lưu riêng trước bước 2; tránh lặp `2N` lần cho cùng ảnh+prompt).
  - **Cổng gọi `Stage 2 Reconcile` (`arm-c-3class-vision-reconcile-v1`):** chỉ **bỏ qua (`skip`)** khi **cả** `Stage 1` và `B` cùng trả `SUPPORTED` và trùng đúng 1 nhãn trong `{plank, push-up, squat}`; mọi ca bất đồng hoặc `OUT_OF_SCOPE`/`ASK` (`k <= N`) đều gọi `Stage 2` (nhận ảnh gốc + tóm tắt Stage 1 + top-3 `IMAGE-001`).
  - **Tổng số call thực tế trong thí nghiệm A + B + C (`N = 105`):** **`N` (Stage 1 chung A) + `k` (Stage 2) = `105..210` call LLM** (cộng `105` lượt `IMAGE-001` CPU local; **tránh gọi dư `105` call** so với chạy A tách rời `3N`).
  - **Tránh tính trùng chi phí & so với A:** `experiment_actual_cost = stage1_cost + stage2_cost`; chi phí tăng thêm của C so với A là `stage2_cost` (skip Reconcile không làm C rẻ hơn A); `C` bắt buộc phải chứng minh **giá trị tăng thêm so với `A` (`C - A`)** kèm cluster bootstrap 95% CI, không chỉ `C - B`.

## 3. Model Snapshot & Dự Toán Ngân Sách Riêng (Xin Cấp Trước Live Run)

- **Cảnh báo snapshot hiện có:** `gpt-4o-mini-2024-07-18` (snapshot đang pin trong repo cho `F01`) đã deprecated (shutdown `14/01/2027`). Chỉ dùng cho chạy đối chiếu ngắn hạn trên `dev`; **trước holdout/rollout phải chốt snapshot thay thế dài hạn** (ví dụ `gpt-4o-2024-11-20` hoặc dòng `gpt-4.1-*`, kiểm tra `GET /v1/models` và OpenAI Billing trước khi chạy).
- **Dự toán cho `gpt-4o-mini-2024-07-18` (`SHARED_STAGE1` dùng chung cho A và Bước-1 của C = `2N` request danh định + `15%` headroom):**
  - Trên `3class-pilot-v3-dev` hiện tại (`N = 105`, `detail=high`): **`210`** req danh định, trần **`242`** req, kỳ vọng **`$0.8304` USD** (trần tại cap `$0.9569` → đề xuất cap riêng **`$1.25 USD`**).
  - Trên `3class-pilot-v3-dev` (`N = 105`, `detail=low`): **`210`** req danh định, trần **`242`** req, kỳ vọng **`$0.1163` USD** (trần tại cap `$0.1341` → đề xuất cap riêng **`$0.50 USD`**).
  - Nếu bổ sung thêm `+15` ảnh `ASK` (`N = 120`, `detail=high`): **`240`** req danh định, trần **`276`** req, kỳ vọng **`$0.9490` USD** → đề xuất cap riêng **`$1.50 USD`**.
- *Lưu ý:* Số dự toán không kế thừa ngân sách từ bất kỳ workstream/pilot trước đây và phải đối chiếu OpenAI Billing tại thời điểm cấp ngân sách.

## 4. Prompts đóng băng sẵn sàng

### Arm A (`arm-a-3class-v1`)
```text
Classify the primary gym exercise shown in the attached image under taxonomy IMAGE-001-3class-pilot-v1. Supported in-scope classes (exact strings only): [plank, push-up, squat]. Category definitions: (1) 'plank': prone body facing downward toward the floor on two forearms or static straight arms (high plank); camera angle 45-90 degrees from the side where chest/abdomen/toes remain prone facing the floor IS still 'plank' even if the far arm is partially hidden by the torso/near arm. (2) 'push-up': prone hands supporting upper body with visibly bent elbows or active lowering/pressing chest position (including knee or incline hands push-up if clearly pressing). (3) 'squat': bilateral hip-and-knee flexion with both feet planted (includes bodyweight squat, goblet/dumbbell squat, barbell back/front squat). CRITICAL decision boundaries: - Set decision='OUT_OF_SCOPE', predicted_label=null, and fill out_of_scope_detail when a movement/scene IS identifiable but is NOT one of [plank, push-up, squat] — including lateral 'side plank' (torso/hips rotated sideways onto ONE forearm/hand), lunge/split squat, crunches, jumping jacks, yoga child/cobra/superman, deadlift, bench press, standing idle, or non-exercise scenes. - Set decision='ASK', predicted_label=null, and fill ask_reason when visual evidence is insufficient to tell reliably (e.g. severe motion blur, very dark/overexposed frame, heavy occlusion hiding key joints, extreme crop, multiple people doing different exercises, collage, or single-frame static high-plank vs top-of-push-up with no discriminating elbow bend/posture). Never guess or force an out-of-scope or ambiguous image into [plank, push-up, squat]. Return strict JSON matching the schema with decision, predicted_label, observed_exercise, out_of_scope_detail, ask_reason, and top3.
```

### Arm C Reconcile Template (`arm-c-3class-vision-reconcile-v1`)
```text
Verify and classify the attached image under taxonomy IMAGE-001-3class-pilot-v1. Supported product classes: [plank, push-up, squat]. Rule reminder: side-profile prone planks belong to 'plank'; lateral side planks on one forearm/hand, lunges, crunches, jumping jacks, yoga poses, or other gym exercises are 'OUT_OF_SCOPE'; insufficient visual evidence is 'ASK'. Independent Vision Step-1 assessment (made BEFORE seeing classifier): [<stage1_summary>]. Local classifier IMAGE-001 (frozen 22-class EfficientNet-B0, top-3 scoreType=uncalibrated_softmax): [<top3_candidates>], 3-class raw scope mapping: [<b_scope_mapping>]. CRITICAL WARNINGS: IMAGE-001 outputs closed-set labels across 22 exercises and CANNOT output OUT_OF_SCOPE or ASK. A high softmax score on 'plank', 'push-up', or 'squat' does NOT exclude OUT_OF_SCOPE (such as side plank, crunches, lunge, or superman), and predictions outside [plank, push-up, squat] can also occur on true plank/push-up/squat photos under domain shift. Inspect the ORIGINAL IMAGE directly alongside the prior signals; return strict JSON with decision ('SUPPORTED'|'OUT_OF_SCOPE'|'ASK'), predicted_label ('plank'|'push-up'|'squat'|null), observed_exercise, out_of_scope_detail, ask_reason, and top3.
```
