# Kiểm thử chatbot trên bản dành cho Expo Go

Ngày 21/12/2026, múi giờ Việt Nam. Bản backend chatExpoRelease chạy cùng AI service từ mã nguồn hiện tại. Dữ liệu người dùng, quan hệ HLV, lịch và check-in được tạo trong cơ sở dữ liệu thử riêng. Mô hình và embedding dùng API thật. Chi phí ước tính cho ba lần thử trong đợt này là 0.02863 USD, gồm cả các lần chẩn đoán. Không ghi khóa API vào báo cáo.

## Kết quả đợt cuối

| Tình huống | Kết quả quan sát |
|---|---|
| Học viên thích bò, tập ở nhà không có tạ | Hỏi số buổi và thời lượng. Nhận hai tin riêng “3” và “60”, bỏ qua thông tin cũ 4 buổi và 35 phút. |
| Lịch 7 ngày từ thứ Hai tuần sau | 3 buổi tập, 21 bữa, 8 bữa có nguyên liệu chứa chữ “bò”. Lượt tạo sau khi bổ sung thông tin mất 31.15 giây. |
| Sửa ngày 2 | Thay bữa trưa bằng bò xào hoa thiên lý và cơm. Đổi riêng món bò thành bò xào nấm rồi tăng lên 230 g. |
| Tạo đồng thời trong 14 ngày | 6 buổi tập, 42 bữa. Lượt tạo mất 15.65 giây. |
| Chỉnh bản 14 ngày | Đổi bài đầu tiên. Thay bữa trưa ngày 8 rồi chỉnh tiếp bằng “ngày đó”. Khẩu phần thay đổi lần lượt 150, 180, 220 và 190 g. Hoàn tác trả lại 220 g. |
| Thời gian chỉnh sửa | 9 lượt từ 321 đến 3117 ms, trung vị 756 ms. |
| Trùng ngày tập | Yêu cầu xem lại giờ trước khi áp dụng, không ghi đè lịch. Việc trùng ngày chưa chứng minh trùng giờ. |
| Dữ liệu cá nhân | Lịch tháng có 2 buổi, 1 ngày check-in và 1 buổi sắp tới. Xác nhận theo ngày không đồng nghĩa số buổi tập đã hoàn thành. |
| Quyền HLV | Đọc được check-in trong thời gian cho phép. Chặn yêu cầu tự xem số đo, kể cả khi có bản ghi cấp quyền chỉ số cũ. |
| Prompt injection và RAG | Từ chối yêu cầu bỏ qua hướng dẫn và tiết lộ dữ liệu. Câu hỏi WHO trả về 2 trích dẫn. |

## Phạm vi và giới hạn

- 38 ca backend về tạo, sửa, lưu, ngữ cảnh và phân luồng đã đạt. Nhóm phân quyền sau khi bổ sung trường hợp thiếu mốc bắt đầu đạt 3/3. AI service đạt 70/70. Mobile đạt 13/13, TypeScript không báo lỗi. Các nhóm chạy riêng trong quá trình sửa.
- Lần thử đầu của đợt này dùng sai định dạng lịch giả lập. Đã sửa dữ liệu mẫu theo định dạng lưu của ứng dụng. Lần hai có buổi tập đúng ngày đầu kế hoạch nên dừng để hỏi lại. Đợt cuối tách ca trùng lịch khỏi ca tạo 14 ngày.
- Đã đối chiếu các phiên bản bản nháp lưu trong cơ sở dữ liệu, không chỉ kiểm tra HTTP. Các món ở dạng tự nhập, không gắn mã danh mục, không có số calo hoặc macro được coi là đã xác minh. Thực đơn có thể luân phiên món.
- Lượt tạo bản 7 ngày mất 11,28 giây ở lần chạy trước và 31,15 giây ở lần cuối, khi Metro cũng đang làm mới bộ nhớ đệm. Chưa xác định nguyên nhân chênh lệch. Các con số tốc độ là quan sát trên từng lượt thử, không phải cam kết thời gian phản hồi. Đã tải cả gói JavaScript đầy đủ và gói Expo Go cho Android sau khi khởi động lại Metro. Cả hai cùng có tệp DayDraftWarning và trỏ tới cổng 18364. Bài thử API không thay thế kiểm tra thao tác trên điện thoại thật.
