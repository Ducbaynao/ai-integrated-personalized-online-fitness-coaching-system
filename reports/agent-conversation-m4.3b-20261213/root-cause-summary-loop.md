# Vì sao lặp tóm tắt

Trong candidate cũ, QaEvidence và QaMerge thu thập dữ kiện. QaDialogue.decide trả SUMMARY khi đủ thông tin. QaPreview chỉ lưu Memory rồi trả chuỗi. AiAgentConversationService biến previewText thành INFORMATION và không tiếp tục vào workflow tạo draft. ContextInterpreter còn trả SKIP cho ok. Không có thao tác nào chuyển SUMMARY sang generation.

Trên M4.3B, câu xác nhận chỉ có hiệu lực khi đang chờ tạo. Nút gửi cùng luồng chat. Câu có sửa dữ kiện phải qua bước thu thập lại. Sau khi có draft, xác nhận lặp không tạo thêm. Trong thử nghiệm đã sửa lỗi từ chối nhầm “sữa chua” vì bỏ dấu, lỗi HTTP 500 do advice xử lý 404 và HTTP 503 do cờ Apply mặc định tắt. Không chạy lại hội thoại trên điện thoại cũ, bằng chứng trước sửa là phản ánh của chủ dự án và mã nguồn.