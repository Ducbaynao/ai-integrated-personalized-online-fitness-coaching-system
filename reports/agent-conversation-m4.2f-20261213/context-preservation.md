# Context và hợp đồng

Một Shadow cho một bộ actor/conversation/subject. Host tuần tự hóa lượt, cung cấp revision snapshot, thời điểm, hạn và tập draft đã được cấp quyền. Từ chối danh tính khác, revision thấp hoặc chọn ngoài tập. Revision mới, tập draft khác hoặc hết hạn xóa state tạm. Không thay thế kiểm quyền Backend. @A/B trong fixture là sự kiện chọn tin cậy, không phải chuỗi do model tạo.

State theo draft và một yêu cầu chưa chọn. Chuyển yêu cầu chờ target khi chọn. Thay session, món hoặc ngày bỏ tham số cục bộ phụ thuộc. Hỏi kiến thức không ghi state. Bận/rảnh lưu calendar riêng, không dời lịch. Không lưu hồ sơ, dị ứng hay dữ liệu nghiệp vụ. Không có persistence hoặc khôi phục qua restart. Chưa xử lý nhiều yêu cầu chưa chọn đồng thời, nhiều thay đổi cùng slot trong một câu hoặc tự khôi phục sau đổi revision. Chọn đúng draft khác với xác định được buổi trong draft.
