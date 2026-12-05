# Đề Xuất & Đóng Băng Pilot External-Dev A / B / D (`fitness.v1i.coco/train`)

> **Trạng thái:** `FROZEN_AWAITING_BUDGET_AND_LABEL_CONFIRMATION_NO_PAID_CALLS_MADE`  
> **Phạm vi:** `EXTERNAL_DEV_PILOT_PROVISIONAL (fitness.v1i.coco/train ONLY; valid/test UNOPENED; provisional 1-reviewer labels; 47 NEEDS_USER_CONFIRMATION groups excluded)`  
> **Chính sách ngân sách:** `NONE_SEPARATE_BUDGET_REQUIRED (does NOT inherit remaining balance from internal-pilot-20261201)`

## 1. Quy tắc chọn mẫu & tách nhóm tranh cãi

- **Tổng mẫu pilot:** **`70`** ảnh (`30` Known [`15` `plank` + `15` `squat`] + `40` Out-of-Catalog [`10` `side_plank` + `10` `child_pose` + `10` `cobra_pose` + `10` `superman`]).
- **Độc lập nguồn:** Đúng `1` đại diện / `source_group` (`70` `source_group` duy nhất).
- **Tách nhóm tranh cãi:** `47` nhóm `NEEDS_USER_CONFIRMATION` đã tách riêng khỏi tập đánh giá chính (`excluded-controversial-47-manifest.json`).
- **Không chọn theo kết quả `IMAGE-001`:** Chọn bằng hash cố định `sha256('extdev-pilot-20261202-v1:' + class + ':' + source_group)` chỉ từ manifest cấu trúc (`dev-manifest-full-851.json`, không chứa prediction).
- **Trạng thái nhãn:** `PROVISIONAL_SINGLE_REVIEWER` (mời review thêm qua [label-confirmation-table.md](label-confirmation-table.md) trước khi mở live run).

## 2. Cấu hình A / B / D & Hash đã đóng băng trước Live Run

| Thành phần | SHA-256 đóng băng |
|---|---|
| `pilot-manifest.json` (`70` ca) | `adfd93c0f665a0450ab3af022f01cd29319687148f060f4581a1a3f7dc48cf49` |
| `excluded-controversial-47-manifest.json` (`47` nhóm tách riêng) | `d1b4e0cdb82285aa4fa49e7cf2cde1b2e039ec27d5aa7826781e99f5e8eecba7` |
| `arm-b-replay-predictions.jsonl` (`IMAGE-001` CPU verified) | `47f5c8a24f7f7b1f98fd25f536c9c70fc95933c1ae6c4d4ef2dd2a1be5b18ccd` |
| `prompt_a` (`arm-a-v1`) | `a6175854804aaec90c34dac4d75498a55df244525f15cc09f7e3fba99ae147c1` |
| `prompt_d_template` (`arm-d-v1`) | `945b4e80270ab56dd535c32c112529438458b5522b8092166cdafc84e4d6883b` |
| `system_prompt` | `287663f7f7ed5442e0ee94cca55256639c9a4b3be7d4df7ef13b2cb32891d448` |
| `response_format` (`PILOT_LIVE_RESPONSE_SCHEMA`) | `0898267abdcbbd340c715e6368f78fda7a5f9e3204b19632a8dea91feda0ce08` |
| `IMAGE-001` model weights | `d03ac6524cf19d48c79c0fc16cce6e226c0d23ac1d4a085d0f2602230f483507` |

- **Nhánh A (LLM Vision độc lập):** Nhận bytes ảnh + 22 nhãn + quyền trả `UNKNOWN_OUT_OF_CATALOG` hoặc `AMBIGUOUS_DEFER`; chặn fail-closed `ground_truth`, tên file và output B.
- **Nhánh B (`IMAGE-001`):** Tái sử dụng đúng dự đoán `top1_argmax` đã kiểm chứng parity/SHA-256 (0 request API, không chỉnh threshold hay retrain).
- **Nhánh D (LLM Vision + Top-3 `IMAGE-001`):** Nhận cùng bytes ảnh như A + Top-3 softmax chưa hiệu chuẩn từ B; **không bị ép chọn trong Top-3** và được phép trả `UNKNOWN_OUT_OF_CATALOG` hoặc `AMBIGUOUS_DEFER` (`ASK`).

## 3. Dự toán chi phí & giới hạn Request (Xin ngân sách riêng — Không kế thừa pilot trước)

| Tham số | Giá trị đề xuất |
|---|---|
| Model vision chính đề xuất | `gpt-4o-mini-2024-07-18` *(lưu ý: deprecated 14/10/2026, shutdown 14/01/2027; khớp pilot nội bộ để so sánh trực tiếp)* |
| `temperature` / `max_completion_tokens` | `0.0` / `250` (`strict json_schema`, `store=false`) |
| Kích thước ảnh đầu vào | `640x640` |
| Số request danh định | **`140`** (`A=70`, `B=0`, `D=70`) |
| **Trần request cứng (gồm retry <=15%)** | **`161`** |
| **Dự toán `detail=high` (Khuyến nghị)** | `25,501` image tok/call; danh định ~`3,623,060` in + ~`9,100` out → kỳ vọng **`~$0.5489`**, reserve danh định **`$0.5670`**, trần tuyệt đối tại `161` req = **`$0.6521`** |
| **Ngân sách riêng đề xuất (`detail=high`)** | **`$1.00` USD** *(xin cấp mới hoàn toàn, không kế thừa số dư pilot trước)* |
| Phương án tiết kiệm `detail=low` | `2,833` image tok/call → kỳ vọng **`~$0.0729`**, tối đa `161` req = **`$0.1046`** (trần đề xuất **`$0.25` USD**) |

### Prompt đóng băng Arm A (`arm-a-v1`)
```text
Classify the primary gym exercise shown in the attached image. Allowed closed-catalog labels (exact string match only): [barbell biceps curl, bench press, chest fly machine, deadlift, decline bench press, hammer curl, hip thrust, incline bench press, lat pulldown, lateral raise, leg extension, leg raises, plank, pull up, push-up, romanian deadlift, russian twist, shoulder press, squat, t bar row, tricep dips, tricep pushdown]. If the image shows an exercise outside those 22 classes, return UNKNOWN_OUT_OF_CATALOG. If the image is unreadable, cropped, occluded, or contains multiple conflicting exercises, return AMBIGUOUS_DEFER. Return strict JSON with keys: decision ('PREDICT'|'ABSTAIN_UNKNOWN'|'DEFER_AMBIGUOUS'), predicted_label (string or null), top3 (up to 3 candidate objects {label, score} or []).
```

### Prompt đóng băng Arm D (`arm-d-v1`)
```text
Classify the primary gym exercise shown in the attached image. Allowed closed-catalog labels (exact string match only): [barbell biceps curl, bench press, chest fly machine, deadlift, decline bench press, hammer curl, hip thrust, incline bench press, lat pulldown, lateral raise, leg extension, leg raises, plank, pull up, push-up, romanian deadlift, russian twist, shoulder press, squat, t bar row, tricep dips, tricep pushdown]. If the image shows an exercise outside those 22 classes, return UNKNOWN_OUT_OF_CATALOG. If the image is unreadable, cropped, occluded, or contains multiple conflicting exercises, return AMBIGUOUS_DEFER. Return strict JSON with keys: decision ('PREDICT'|'ABSTAIN_UNKNOWN'|'DEFER_AMBIGUOUS'), predicted_label (string or null), top3 (up to 3 candidate objects {label, score} or []). Additional hint from closed-catalog classifier IMAGE-001 (scoreType=uncalibrated_softmax; may be wrong): [<top3_candidates>]. Verify directly against the attached image. Do NOT blindly trust these candidates and you are NOT forced to pick from top-3: you may choose ANY of the 22 canonical labels, return UNKNOWN_OUT_OF_CATALOG, or return AMBIGUOUS_DEFER (ASK) if uncertain.
```
