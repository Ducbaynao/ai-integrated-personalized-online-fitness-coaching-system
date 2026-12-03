# Kiểm tra review holdout R1

Đã xác minh đủ 116 ID, hash audit và hash ảnh trên đĩa. Chưa chạy model hoặc khóa holdout.

## Mục cần xử lý

- {"case_id": "holdout-cand-0105", "status": "SUPPORTED", "rawLabel": "Crunch", "reason": "SUPPORTED label outside the three supported classes"}

Có 19 ca R1 gán plank nhưng phân nhóm tuyển chọn sơ bộ là side/reverse plank; cần xác nhận theo ảnh và taxonomy đã chốt.
Phân nhóm tuyển chọn không phải ground truth; không tự thay nhãn R1.

- `holdout-cand-0068`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0069`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0070`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0071`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0072`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0073`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0074`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0075`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0076`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0077`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0078`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0079`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0080`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0081`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0082`: intake `ooc_side_plank` / R1 `plank`.
- `holdout-cand-0107`: intake `ooc_reverse_plank` / R1 `plank`.
- `holdout-cand-0108`: intake `ooc_reverse_plank` / R1 `plank`.
- `holdout-cand-0109`: intake `ooc_reverse_plank` / R1 `plank`.
- `holdout-cand-0110`: intake `ooc_reverse_plank` / R1 `plank`.

CSV để trống source_group ở cả 116 dòng; đã đối chiếu và khôi phục nguồn từ audit gắn hash, không yêu cầu reviewer nhập lại.
Chuẩn hóa chính tả push up → push-up chỉ là ánh xạ nhãn, không đổi ý nghĩa. Giữ nguyên toàn bộ CSV gốc.
Chỉ có R1, chưa có R2 độc lập hoặc adjudication. Chưa chốt lại gap theo nhãn vì còn ca cần làm rõ.
