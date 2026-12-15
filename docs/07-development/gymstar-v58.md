# GymStar v5.8 · Draft PR 230

Mốc đầu fb7a3815, nhánh codex/gymstar-v56-ui-qa. Không thay đổi chính sách cấp quyền, schema hay dữ liệu demo.

## Phát hiện và thay đổi

| Mục | Nguyên nhân và xử lý | Cần kiểm chứng trên giao diện |
| --- | --- | --- |
| P01 | Màn lịch sử và số đo đòi mã quyền và phiên bản ngay cả khi API trả quyền mặc định. Chấp nhận VIEW không có cả hai trường nếu thời điểm hiệu lực và đầu lịch sử trùng đầu kỳ, đúng chủ thể và quan hệ. Giữ null trong khóa bộ nhớ đệm. | Mở danh sách rồi chi tiết, đổi người khi phản hồi đang về, thu hồi khi đang đọc. |
| P02–03 | Cập nhật sau thao tác chỉ làm mới bộ nhớ đệm phía thực hiện. Danh sách còn gắn trong ngăn điều hướng có thể giữ dữ liệu cũ. Làm mới truy vấn đang hoạt động khi đổi đường dẫn, trở lại ứng dụng và theo chu kỳ 15 giây. Bỏ lượt định kỳ nếu dữ liệu mới trong 10 giây hoặc truy vấn đang chạy. Ràng buộc xác nhận với phiên bản đã xem. | Đo hai phiên riêng, thời gian thực tế chưa có. Đối chiếu trang chủ, lịch tháng, yêu cầu, lịch sử, chi tiết và danh sách sau Back. |
| P04–05 | Form cũ mở trống và yêu cầu chọn cả hai độ lệch giờ. Điền thời gian từ lịch cũ, tự chọn khi duy nhất, hỏi khi giờ lặp, giữ ngày mới nếu qua nửa đêm. Thêm 30/45/60 phút, so sánh trước và sau, giữ liên kết lịch gốc. | Thử xung đột, đổi giờ mùa hè, ngày cuối năm, đổi và hủy một buổi. |
| P06–07 | Giảm thông tin kỹ thuật trong đề xuất, đưa quyết định lên trước danh sách, dùng dòng ngày giờ và thời lượng. Định dạng lại thời gian trong bản chụp chỉ số mà không sửa nội dung lưu. | Rà các màn còn lại, thời gian khác múi giờ và danh sách dài. |
| P08 | Form từng dùng lời hướng dẫn của học viên cho cả HLV. Gắn tên học viên, tách quyền xem và tải, gắn lại màn khi quan hệ thay đổi. API kiểm quyền ghi ảnh riêng trong giao dịch và lưu theo studentId. | Chưa xác minh kho riêng, không tải ảnh. Kiểm người sở hữu, người tải, scanner và mất quyền trong lúc tải. |
| P09–10 | Thêm tên, avatar đối phương từ quan hệ đã tải. Nếu thiếu tên dùng vai trò. Sửa xác nhận lịch hẹn và nhãn Back theo vai trò trong chat. | Kiểm danh sách phân trang, đối phương cũ, lịch cũ và mới, tiêu điểm khi đóng bảng. |
| P11 | Chưa ghi vào môi trường của owner. | Chạy lại các ca hai chiều trên bản sao và tách kho trước thử tệp. |

## Bằng chứng và giới hạn

- Kiểm thử mobile theo nhóm gồm lịch, chat, tiến độ, quyền, hồi quy thời gian và điều hướng. 150 ca đạt trong 15 nhóm. Sau khi CI phát hiện thiếu độ lệch giờ lịch sử của Auckland, bổ sung kiểm tra chuyển giờ theo năm sự kiện. Chạy lại 20 ca liên quan đều đạt, có trùng với nhóm trước.
- PostgreSQL Testcontainers và MockMvc đạt 6 ca hợp đồng đọc, 8 ca chia sẻ. Thêm 7 ca đơn vị về quyền. Kiểm quyền đọc mặc định không tạo bản ghi quyền. Chưa đo trên hai phiên trình duyệt.
- Demo gymstar_v52_clone có 5 học viên đang tập, 71 buổi, 426 hiệp, 45 quyền. Tạm dừng 1 người, 13 buổi, 156 hiệp, 7 quyền. Không có tài khoản QA58. QA dùng gymstar_qa58_matrix trên 18152 và Web 18153.
- Browser mất kết nối sau khi mở trang đầu. Chưa nghiệm thu 360×780, 390×844, 430×932, 360×540, 360×400, 1366×768 hay Expo Go thật. Không dùng kết quả kiểm thử tự động thay cho nghiệm thu UI.

## Checklist khi tiếp tục

1. Xác nhận tên QA58 trong hai phiên độc lập, đúng cơ sở dữ liệu và API. Không ghi sang demo.
2. So sánh quan hệ không cấu hình, chỉ có lịch sử tập và có cấu hình riêng. Không hiển thị lỗi quyền cho danh sách trống. Kiểm thêm tài khoản không đủ điều kiện và quan hệ tạm dừng hoặc đã kết thúc.
3. Ghi giờ thao tác và giờ thấy thay đổi ở mỗi phía. So sánh chi tiết, Back, refocus và mở lại sau từng quyết định. Kiểm luôn bản nháp, vị trí cuộn và nút đã mất hiệu lực.
4. Chỉ mở chọn độ lệch giờ khi có hai thời điểm hợp lệ. Xác minh ngày qua năm, ngày trống và giờ không tồn tại.
5. Dùng kho QA và dữ liệu tổng hợp riêng cho ảnh, chat, tệp và đăng ký HLV. Không dùng giấy tờ thật.
