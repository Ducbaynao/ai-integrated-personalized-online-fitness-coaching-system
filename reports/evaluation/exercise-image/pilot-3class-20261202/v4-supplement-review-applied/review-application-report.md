# Áp dụng review 29 ảnh bổ sung — manifest v5-dev

Đã kiểm tra và áp dụng đủ 29 dòng của `pilot-3class-v4-supplement-reviewed.csv` theo nhãn chủ dự án chọn. Tất cả được giữ (`YES`), không có dòng chưa review. Không coi nhãn đề xuất của agent là ground truth.

## Kết quả gộp

| Nhóm | v4 | Bổ sung | v5 |
|---|---:|---:|---:|
| Plank | 3 | 21 | 24 |
| Push-up | 23 | 0 | 23 |
| Squat | 29 | 8 | 37 |
| OUT_OF_SCOPE | 49 | 0 | 49 |
| ASK | 1 | 0 | 1 |
| Tổng | 105 | 29 | 134 |

**18 ảnh từ nhóm forearm plank được xác nhận là plank**: đạt mục tiêu bổ sung ít nhất 12 ảnh. Trong 11 ứng viên ASK, chủ dự án chọn 3 plank và 8 squat; giữ nguyên lựa chọn này, không ép chuyển ASK. Vì vậy tổng ASK vẫn là **1**, còn **14–19** nếu giữ mục tiêu đề xuất 15–20 ASK.

## Toàn vẹn và nguồn

- [Manifest v5-dev](../pilot-3class-manifest-v5-dev.json), SHA-256 `100a7d1f7665416d39e03c5fd6dca9d037641c1266c60f97b8930b514a62a06d`.
- CSV SHA-256 `e22124190de0d05c66465a2602372d2f63a90709b33a9e510f4b345a2dd7c2da`.
- Đối chiếu đủ 29 ID, role, nguồn, protected URI, hash ảnh, nhãn đề xuất, hash manifest v4 và hash nội dung danh sách ứng viên. Hash nội dung candidates được tính trước khi ghi text CRLF trên Windows; lưu riêng hash file thực tế trong receipt.
- 29 hash ảnh trên đĩa khớp; không trùng SHA, source group hoặc cụm video với v4 (kể cả ảnh bị loại) hoặc nội bộ. Dùng lại kiểm tra gần trùng trong danh sách ứng viên đã xác minh hash: các khoảng cách dHash đều >6; không coi dHash là bằng chứng độc lập người/nguồn.
- Giữ nguyên 105 record v4, taxonomy đã chốt hỗ trợ wall plank và wall push-up, nhãn nguồn/quyền sử dụng và lịch sử dev từng dùng trong provenance. Các ảnh PREV từng dùng ở pilot cũ không phải holdout.
- Chưa chạy baseline/live trên v5. Không train, tải ảnh ngoài, mở valid/test, gọi API trả phí hoặc sửa policy sản phẩm. Cấu hình/pilot cũ giữ nguyên; gate release OPEN.

## Bước tiếp theo

Chưa đóng băng thí nghiệm. Cần thu thập/review ASK còn thiếu nếu tiếp tục mục tiêu 15–20 ASK, sau đó đồng bộ prompt/schema theo taxonomy đã chốt và chuẩn bị A/B/A2/C. Không so trực tiếp accuracy v3 với v5 để tuyên bố model cải tiến vì ground truth, taxonomy và số ảnh đã thay đổi.

[Receipt áp dụng](application-receipt.json) · [CSV người dùng đã gửi](submitted-review.csv).
