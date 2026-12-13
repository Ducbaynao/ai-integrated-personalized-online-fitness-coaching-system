# M4.2I-D • Controlled Live • 13/12/2026

CV-13 IN_REVIEW. Phiên cv13-m42id-19 dừng đúng FIRST_ERROR_OR_PARTIAL tại IB02. 1/19 đã chạy, 0 VALID, 1 PARTIAL, 0 REJECTED, 0 TECHNICAL_FAILURE và 18 NOT_RUN. Không retry. Không mở phiên mới. Hai POST HTTP 200, completed, gpt-6-luna default, decoder và schema OK. Không mutation, không dùng model vào workflow tương tác.

Luna sau kiểm tra giữ CREATE, MEALS, CREATE, PLAN và cờ cần hỏi. Không giữ được hai slot bắt buộc. 0/1 khớp đầy đủ sau validation. Không có căn cứ chấm giá trị thô. Parser hiểu 9 ngày. Hybrid D chọn ASK trước khi tích hợp duration. Chưa đủ bằng chứng đổi model.

## Tổng hợp IB01–IB20

Cùng hợp đồng semantic cv13-r2, cùng prompt và schema, nhưng IB01 là trường hợp đã dùng để sửa Hybrid. Không dùng làm holdout. Hai lượt quan sát đều PARTIAL, 18 trường hợp chưa chạy. IB01 từ ledger Recovery 2 giữ GAIN, HOME, 3 buổi. Hybrid D bổ sung 35 ngày, hỏi ngày bắt đầu. IB02 không khôi phục 9 ngày ở nhánh ASK. Không gộp điểm hai nhóm, không tính lại chi phí IB01.

Xem [ma trận](live-case-matrix.md), [bằng chứng lọc](evidence.json), [so sánh](semantic-vs-parser.md), [khuyến nghị](architecture-recommendation.md).
