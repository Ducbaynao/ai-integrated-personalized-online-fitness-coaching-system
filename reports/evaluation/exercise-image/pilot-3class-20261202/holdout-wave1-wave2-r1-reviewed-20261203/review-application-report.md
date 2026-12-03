# Gộp review R1 Wave 1 + Wave 2 — 03/12/2026

Đã nhận đủ 12 dòng review R1 Wave 2 từ `holdout-reviewed-r1 (2).csv`, kiểm tra đúng audit `24a8e2dafc3403838196319768064644fd05dd7829640fb8f60206e32396154f`. Chủ dự án chọn **5 plank và 7 OUT_OF_SCOPE**, không có dòng chưa review.

## Bản review gộp

| Nhóm | Wave 1 đã xác nhận | Wave 2 | Tổng |
|---|---:|---:|---:|
| Plank | 26 | 5 | 31 |
| Push-up | 11 | 0 | 11 |
| Squat | 30 | 0 | 30 |
| OUT_OF_SCOPE | 49 | 7 | 56 |
| Tổng | 116 | 12 | 128 |

Bảy dòng OUT_OF_SCOPE chưa có tên bài. Đây là xác nhận hợp lệ về trạng thái ngoài phạm vi; lưu `OUT_OF_SCOPE:unspecified`, không suy diễn là yoga hoặc yêu cầu reviewer nhập lại chỉ để tính OOC tổng. Chưa thể kết luận đạt lát cắt 6 yoga. ASK tiếp tục hoãn.

## Toàn vẹn và provenance

- Giữ nguyên cả 116 record Wave 1 và file Wave 1 đã có 20 sửa nhãn được chủ dự án xác nhận.
- UI Wave 2 dùng lại ID `holdout-cand-0001..0012`; trong bản gộp đổi sang `holdout-w2-cand-0001..0012`, giữ `original_wave_case_id` và CSV gốc để truy vết.
- Khôi phục source_group từ audit theo hash; không tạo source group giả từ trường trống.
- Đối chiếu đủ 12 ID/URI/hash audit và hash ảnh Wave 2. Kiểm tra lại hash ảnh của toàn bộ 128 record, không trùng ID/SHA/source group. Các kiểm tra gần trùng từ audit Wave 2 đã dùng chỉ mục gộp tuning + Wave 1; không tuyên bố việc này chứng minh độc lập train/người/nguồn.
- Ruff script áp dụng đạt; đã đọc lại JSON sau ghi, so sánh toàn bộ record và kiểm tra file Wave 1 không đổi.
- CSV Wave 2 SHA `48053749f148ecb89d33a36860d21cf8c2c8c168739786bf8130cbaa8745bbee`.
- JSON gộp SHA `d505433c02cead7a69a9e4c2de98a8235504073b5130d8e2a4325d1addfd2764`.

## Trạng thái và bước tiếp

**R1_REVIEW_APPLIED_NOT_FROZEN**. Có một reviewer R1, chưa có R2 độc lập. Không chạy model/API, mở valid/test, sửa taxonomy/prompt/schema/routing hoặc policy sản phẩm. Chưa quyết định ngưỡng chấp nhận hoặc quy ước ảnh xoay; gate release giữ OPEN.

Nếu giữ mục tiêu 30 ảnh mỗi bài, còn thiếu **19 push-up**; thêm đủ sẽ thành **147 ảnh** nếu giữ tất cả ảnh đã review (vì plank và OOC đã vượt số lượng tổng đề xuất). Mục tiêu 145 là thiết kế đề xuất, không phải số lượng bắt buộc. Có thể chốt một đợt đánh giá trên **128 ảnh hiện có** trước khi gọi model, với 11 push-up là lát cắt nhỏ và chưa đo ASK. Không tự giảm/lựa ảnh theo kết quả nhận diện.

[Bản review gộp](holdout-wave1-wave2-r1-reviewed-draft.json) · [Receipt](application-receipt.json) · [CSV gốc Wave 2](submitted-wave2-r1.csv).
