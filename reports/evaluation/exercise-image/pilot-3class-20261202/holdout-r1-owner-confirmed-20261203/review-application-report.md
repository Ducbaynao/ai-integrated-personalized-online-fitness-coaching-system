# Đã áp dụng xác nhận 20 nhãn holdout R1 — 03/12/2026

Áp dụng đúng xác nhận trực tiếp của chủ dự án:

- `holdout-cand-0105` → `OUT_OF_SCOPE:crunches`.
- `holdout-cand-0068..0082` (15 ảnh) → `OUT_OF_SCOPE:side_plank`.
- `holdout-cand-0107..0110` (4 ảnh) → `OUT_OF_SCOPE:reverse_plank`.

Không dùng nhãn tuyển chọn sơ bộ để tự sửa ground truth. CSV gốc giữ nguyên; lịch sử trước/sau của 20 ca được lưu theo xác nhận chủ dự án. Ánh xạ chính tả `push up` → `push-up`, `Crunch` → `crunches` không đổi ý nghĩa; giữ nguyên chuỗi gốc trong `original_r1_row`. Phần source_group để trống được lấy từ audit đã đối chiếu hash.

## Số lượng sau xác nhận

| Nhóm | Hiện có | Mục tiêu đề xuất | Còn thiếu |
|---|---:|---:|---:|
| Plank | 26 | 30 | 4 |
| Push-up | 11 | 30 | 19 |
| Squat | 30 | 30 | 0 |
| Ngoài phạm vi | 49 | 55 | 6 yoga OOC |
| Tổng | 116 | 145 | 29 |

OOC gồm 15 side plank, 12 lunge, 6 jumping jacks, 6 crunches, 4 reverse plank và 6 bài gym khác. ASK tiếp tục hoãn theo quyết định trước.

## Kiểm chứng và trạng thái

Đủ 116 ID duy nhất, hash audit, protected URI và hash ảnh thực tế đều khớp. Mỗi status/label hợp lệ trong phạm vi ba bài đã chốt; ghi chính xác một reviewer R1 và các xác nhận bổ sung của cùng chủ dự án, không coi đây là review độc lập thứ hai. Ruff script áp dụng đạt; bản JSON đã lưu được đọc lại và đối chiếu số record/corrections/counts/hash receipt.

Trạng thái **R1_CONFIRMED_NOT_FROZEN**. Chưa chốt tiêu chí đạt hoặc quy ước hướng ảnh, chưa chứng minh độc lập train/người/nguồn, chưa có manifest train IMAGE-001 để đối chiếu đầy đủ. Không chạy model, gọi API, mở valid/test hoặc đổi cấu hình ứng viên/policy sản phẩm. Gate release giữ OPEN.

Chứng cứ: [bản review R1 sau xác nhận](holdout-wave1-r1-reviewed-draft.json), [receipt](application-receipt.json), [CSV gốc](submitted-r1-original.csv).
