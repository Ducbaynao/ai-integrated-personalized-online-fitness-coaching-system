# Đã áp dụng review v4-dev — quyết định A

Chủ dự án chọn **A: giữ nhãn từng ảnh**, hỗ trợ **wall plank → plank** và **wall push-up → push-up** trong taxonomy đánh giá v4. Quyết định qua hội thoại này thay thế hai giá trị OUT_OF_SCOPE ở đầu CSV; bản CSV gốc giữ nguyên. Không thay policy sản phẩm hoặc cấu hình live v1.

## Dữ liệu đã áp dụng

- Đủ 35/35 dòng review hợp lệ từ `pilot-3class-v4-reviewed (1).csv`; `p3ask-024` là `SUPPORTED:squat`.
- 11 ảnh thay nhãn so với v3; 24 ảnh review giữ nhãn. 70 ảnh ngoài danh sách review giữ nguyên toàn bộ record.
- Manifest mới: [pilot-3class-manifest-v4-dev.json](../pilot-3class-manifest-v4-dev.json).
- SHA-256 manifest: `88f327a15726cc5364adc8de6bb9479d5323b691ccab330ec4ac35a1c838c593`.
- SHA-256 CSV gốc: `98dc4289068c0b96dd64424e632a6faabce36f05e74aef5faa279b3589b18633`.

| Nhóm | Số ảnh |
|---|---:|
| Plank | 3 |
| Push-up | 23 |
| Squat | 29 |
| Tổng SUPPORTED | 55 |
| OUT_OF_SCOPE | 49 |
| ASK | 1 |
| Tổng | 105 |

## Taxonomy có hiệu lực cho bộ dev v4

- Reverse plank: **OUT_OF_SCOPE:reverse_plank**.
- Wall plank: **SUPPORTED:plank** (chốt A).
- Wall push-up: **SUPPORTED:push-up** (chốt A).
- High plank và đỉnh push-up không phân biệt được từ ảnh: **ASK khi không đủ bằng chứng**; nhãn từng ảnh đã review được giữ nguyên, không tự gán lại bằng AI.
- Giữ ba nhãn hỗ trợ `plank`, `push-up`, `squat`; IMAGE-001 vẫn có 22 lớp nội bộ.

## Kiểm chứng và giới hạn

Đã đối chiếu ID, source group, hash ảnh, nhãn gốc, hash manifest v3 và hash nội dung proposals. Hash cả 105 ảnh trên đĩa khớp; không trùng SHA/source group. Ruff đạt cho script áp dụng. Preflight v3 đạt trước và sau; manifest v3 và runner đóng băng v1 không đổi. Không API trả phí, train lại, mở valid/test, commit hoặc sửa hành vi sản phẩm.

Manifest ở trạng thái **REVIEW_APPLIED_NOT_FINAL_EXPERIMENT_FREEZE**: chưa đóng băng thí nghiệm mới và chưa chạy baseline/live trên v4. Kết quả v3 vẫn dùng ground truth v3; không coi thay nhãn là cải tiến model.

Chưa bổ sung forearm plank hoặc ASK mới. Theo kiểm kê trước đó, ba ảnh plank hiện có chưa giải quyết khoảng trống forearm plank. Cần review/bổ sung ít nhất **12 ảnh forearm plank** và thêm **14–19 ảnh ASK** để đạt mục tiêu dev 15–20 ASK. Nguồn PREV/train từng dùng ở pilot cũ chỉ dành cho dev, không phải holdout; cần xem ảnh trước khi chấp nhận.

Bản nháp prompt/schema v2 cũ cần đồng bộ với lựa chọn wall plank/wall push-up mới trước khi dùng. Việc đổi thứ tự trường schema vẫn là giả thuyết cần kiểm thử, không bảo đảm cải thiện. Giữ các gate release OPEN.

Chứng cứ: [receipt](application-receipt.json), [bản CSV gốc đã lưu](submitted-review.csv), lịch sử 35 dòng và taxonomy trước/sau trong `v4ReviewSummary` của manifest.
