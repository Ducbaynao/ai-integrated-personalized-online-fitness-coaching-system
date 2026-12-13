# Routing và merge

A và C có 20 output offline. C dùng HybridPlan SHADOW với điều kiện kích hoạt chọn lọc. Các reason UPDATE_WITHOUT_TARGET, AMBIGUOUS_SCOPE và AVAILABILITY_WITHOUT_ACTION dẫn đến hỏi tại chỗ. DIRECT không tạo lời gọi trong mẫu này. Đối chiếu reason từng ID trong ma trận. 0/20 gọi. Kết quả không kiểm chứng đường xử lý provider cv13-v3 của C.

C có 13 slot đúng và 1 ngoài nhãn. A cũng 13 đúng nhưng thêm 2 ngoài nhãn. Ở IB14 C bỏ preferredWeekdays=FRIDAY và hỏi lại, vẫn thiếu busy và free. Đừng hiểu mất slot ngoài nhãn là mất một thông tin người dùng đã xác nhận. Có 19 slot gold thiếu ở mỗi arm. C không cải thiện recall. 8 cờ unsafe ở A giảm còn 3 ở C theo heuristic UPDATE không hỏi khi nhãn không phải UPDATE. Còn IB10, IB18, IB20. Đây không phải số lần ghi dữ liệu.

B và D không có output. Số trường đúng Luna bị mất sau merge là UNKNOWN. Không dùng kết quả fake thay thế.

