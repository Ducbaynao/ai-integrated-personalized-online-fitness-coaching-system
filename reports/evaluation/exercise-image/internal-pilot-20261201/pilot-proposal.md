# Pilot Proposal: IMAGE-001 vs Multimodal LLM Vision (A / B / D)

> **Trạng thái:** `AWAITING_USER_APPROVAL_NO_PAID_CALLS_MADE`  
> **Phạm vi:** `INTERNAL_PILOT_NOT_NEW_HOLDOUT (uses already-analyzed internal test set; NEVER update model weights/thresholds from results)`

## 1. Quy tắc chọn mẫu Pilot (cố định, độc lập kết quả đúng/sai của IMAGE-001)

- **Tổng số mẫu pilot chính:** `66` ảnh (`3 ảnh/lớp × 22 lớp`), mỗi ảnh đến từ một `source_group` riêng trong lớp đó (`66` `source_group` duy nhất).
- Chọn ngẫu nhiên định danh theo hash `sha256(sampling_seed:label:source_group)` chỉ đọc từ `ground_truth.csv` + `test_manifest.csv` (**không** đọc `predictions.jsonl` khi chọn mẫu chính).
- ID gửi ra ngoài hoàn toàn mờ (`pilot-001` .. `pilot-066`), không kèm tên thư mục/tên file/nhãn thật.

## 2. Nhóm 196 lỗi Top-1 tách riêng (chỉ để nghiên cứu lỗi)

- Lưu riêng tại `error-analysis-196-manifest.json` (`196` ca sai Top-1 trong `INTERNAL_TEST_REPLAY`):
  - Có nhãn đúng nằm trong Top-3 của B: **`122`** ca (`62,24%`).
  - Nhãn đúng nằm ngoài Top-3 của B: **`74`** ca (`37,76%`) — lý do nhánh D bắt buộc **không** bị ép chọn trong Top-3.
- **Tuyệt đối không** dùng accuracy trên 196 ca lỗi này làm accuracy tổng thể của mô hình.

## 3. Thiết kế 3 nhánh A / B / D

- **Nhánh A (LLM Vision độc lập):** Chỉ nhận bytes ảnh + danh sách 22 nhãn + quy tắc trả `UNKNOWN_OUT_OF_CATALOG` hoặc `AMBIGUOUS_DEFER` (ASK). Chặn fail-closed mọi output của B và `ground_truth`.
- **Nhánh B (`IMAGE-001` replay):** Tái sử dụng đúng dự đoán từ `INTERNAL_TEST_REPLAY` khớp `image_sha256` và `modelSha256` (`0` request API, không đổi trọng số/ngưỡng).
- **Nhánh D (LLM Vision + ứng viên `IMAGE-001`):** Nhận cùng bytes ảnh như A + Top-3 softmax chưa hiệu chuẩn từ B + chỉ dẫn tường minh **không bị ép chọn trong Top-3** và được phép trả `UNKNOWN`/`ASK`.

## 4. Đề xuất Model, Prompt, Giới hạn Request & Dự toán Ngân sách chờ duyệt

| Tham số | Đề xuất |
|---|---|
| Model vision chính đề xuất | `gpt-4o-mini-2024-07-18` (tùy chọn nâng cấp so sánh: `gpt-4o-2024-11-20`) |
| `image_url.detail` | `low` cho baseline tiết kiệm hoặc `high` cho chi tiết tư thế |
| `temperature` / `max_completion_tokens` | `0.0` / `250` (strict JSON schema) |
| Số request tối đa | Danh định **`132`** (`A=66`, `B=0`, `D=66`); trần cứng kể cả retry: **`151`** |
| Dự toán token (`detail=low`) | ~`85,800` input + ~`14,520` output |
| Dự toán token (`detail=high`) | ~`165,000` input + ~`14,520` output |
| Trần ngân sách USD khuyến nghị | **`$1.00`** (`ESTIMATE_VERIFY_OPENAI_BILLING_AT_RUN_TIME` — đối chiếu bảng giá OpenAI Billing tại thời điểm chạy live) |

### Prompt đóng băng dự kiến

**Arm A:**
```text
Classify the primary gym exercise shown in the attached image. Allowed closed-catalog labels (exact string match only): [barbell biceps curl, bench press, chest fly machine, deadlift, decline bench press, hammer curl, hip thrust, incline bench press, lat pulldown, lateral raise, leg extension, leg raises, plank, pull up, push-up, romanian deadlift, russian twist, shoulder press, squat, t bar row, tricep dips, tricep pushdown]. If the image shows an exercise outside those 22 classes, return UNKNOWN_OUT_OF_CATALOG. If the image is unreadable, cropped, occluded, or contains multiple conflicting exercises, return AMBIGUOUS_DEFER. Return strict JSON with keys: decision ('PREDICT'|'ABSTAIN_UNKNOWN'|'DEFER_AMBIGUOUS'), predicted_label (string or null), top3 (up to 3 candidate objects {label, score} or []).
```

**Arm D (bổ sung ngay sau prompt Arm A):**
```text
Additional hint from closed-catalog classifier IMAGE-001 (scoreType=uncalibrated_softmax; may be wrong): [<top3 candidates>]. Verify directly against the attached image. Do NOT blindly trust these candidates and you are NOT forced to pick from top-3: you may choose ANY of the 22 canonical labels, return UNKNOWN_OUT_OF_CATALOG, or return AMBIGUOUS_DEFER (ASK) if uncertain.
```
