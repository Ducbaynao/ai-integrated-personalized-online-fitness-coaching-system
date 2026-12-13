# Parser và Luna • Đối chiếu sau v2

Chạy evaluator offline trên ba output đã lưu, parser xuất từ M4.2C và fixture gốc. Không thay expected. Phân biệt khác biệt từ vựng với sai nghĩa.

|Ca|Parser|Luna|Nhận định|
|---|---|---|---|
|1 v1|UPDATE, WORKOUT|CREATE, BOTH|Parser đúng domain. Luna đúng intent và bổ sung buổi tối, tạ, số lượng 2, khối lượng 5 kg. Không có yêu cầu ăn uống.|
|2 v2|UPDATE, WORKOUT, PLAN, phủ định và đính chính đúng|UPDATE, WORKOUT, WORKOUT, đính chính đúng, phủ định toàn lượt sai|Cùng giữ 3 buổi, không có tạ, có dây. Parser dùng enum thiết bị chuẩn, Luna dùng tiếng Việt. Scope của Luna hẹp hơn fixture.|
|3 v2|UPDATE, WORKOUT, PLAN. Suy ra ngày bắt đầu, 1 ngày và thứ năm. Không hỏi ở tầng parser.|UPDATE, UNKNOWN, UNKNOWN, đính chính sai. Có hỏi lại nhưng nhầm hai thứ với dayOrdinal.|Cả hai suy UPDATE. Workflow cũ đã có guard hỏi lại trong test offline.|

Logic kết hợp chỉ thay UNKNOWN giữ cả ba UPDATE. Ba câu không đủ đo độ chính xác tổng thể hay tác động nhân quả của v2. Chưa kiểm thử hiểu lịch sử hội thoại nhiều lượt.

## Lịch sử trước phiên cv13-v2

# Parser và Luna • Bằng chứng hiện có

|Ca|Parser M4.2C|Luna live|Nhận định|
|---|---|---|---|
|1|UPDATE, WORKOUT, PLAN|CREATE, BOTH, PLAN|Luna đúng intent, parser đúng domain. Cả hai nhận giảm cân, 14 ngày, 3 buổi/tuần, ở nhà.|
|2|UPDATE, WORKOUT, PLAN. Nhận sửa sai, phủ định tạ, giữ dây và 3 buổi|Bị từ chối sau kiểm schema|Không có dữ liệu để so sánh ngữ nghĩa.|
|3|UPDATE, suy ngày, không hỏi ở parser. Workflow hỏi lại|Chưa gửi|Không thể chấm khả năng tránh tự ý chuyển lịch của Luna.|

Câu 1 Luna bổ sung buổi tối, tạ, số lượng 2 và 5 kg, không tự suy giờ cụ thể. Tám slot có evidence, confidence tự báo 0,99. Không có bằng chứng yêu cầu bữa ăn cho BOTH. Tên thiết bị còn ở dạng tiếng Việt. Không suy độ chính xác chung hoặc năng lực phủ định, đính chính, xử lý mơ hồ của model từ dữ liệu này. Xem [1](q1-live-result.md), [2](q2-live-result.md), [3](q3-live-result.md).
