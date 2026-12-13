# Kiến trúc

Giữ model trong giai đoạn chẩn đoán. Ưu tiên nhận diện tiếng Việt theo đơn vị, số viết bằng chữ và đoạn chứng cứ chứa tên loại thực đơn. Kiểm tra đầu vào “Mình cần” cùng domain và trạng thái trống trước khi quyết định ASK. Giữ các candidate độc lập tạm thời khi hỏi lại, không liên kết bản nháp trước khi xác nhận. Không tự khôi phục chế độ ăn từ giá trị provider bị loại.

Ưu tiên thống nhất snapshot đánh giá với snapshot Backend hoặc tách rõ hai nhóm. Tách kiểm đếm semantic khỏi cách render câu hỏi. Nếu đã chứng minh cả hai dữ kiện bằng code offline, câu hỏi gợi ý là “Bạn muốn bắt đầu thực đơn chay 9 ngày từ ngày nào?”. Đây là đề xuất cải thiện, không phải kết quả chạy. Không đổi routing hay prompt phiên đã khóa.
