# Phân loại PARTIAL

A • Có thể phục hồi days từ PlanTime nhưng D chưa thực hiện vì phân xử ASK trước merge. B • Có thể hỏi xác nhận ăn chay nếu chưa đủ chứng cứ, ưu tiên diễn giải lại thông tin đã nêu. C • Không có ID bị cấm, mutation hay thay đổi quyền. Chế độ ăn là ràng buộc phải giữ trước khi tạo. D • Xác nhận thiếu ánh xạ số chín trong normalize.measure. Cụm dài về ăn chay có thể không khớp toàn chuỗi. Chưa biết cặp value/evidence gốc, không quy lỗi cụ thể cho model.

Không nên yêu cầu Recovery live riêng để xử lý hai biểu diễn này. Sửa offline và giữ mẫu cũ làm regression. FIRST_ERROR_OR_PARTIAL đã bảo vệ phiên nhưng chỉ thu được 1/19. Đề xuất cho benchmark tương lai nếu có phê duyệt mới, tiếp tục sau PARTIAL thông thường khi envelope, usage và an toàn hợp lệ, ghi đúng slot bị loại, chặn mọi hành động. Dừng ở lỗi kỹ thuật, scope, ID, quyền, ràng buộc an toàn chưa giải quyết hoặc sau 3 PARTIAL liên tiếp. Phiên hiện tại không thay đổi chính sách.
