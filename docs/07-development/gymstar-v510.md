# GymStar v5.10 · Draft PR 230

Nhánh codex/gymstar-v56-ui-qa, tiếp nối 4c266858, main 23b404d6. Bản kiểm tra ngày 14/12/2026. Chưa nghiệm thu toàn bộ.

## Kết quả theo nhóm

| Mục | Thay đổi và bằng chứng | Còn phải kiểm tra |
| --- | --- | --- |
| P01 | Cá nhân hóa trước đây chỉ đọc lịch mới. Đã đọc thêm đổi, hủy và định kỳ theo kỳ huấn luyện, lọc học viên và HLV, loại trùng theo đích. Web thấy lịch mới, đổi và định kỳ trong Đã xử lý. | Tạo mới đủ bốn loại và kiểm tra quyết định, nhiều trang, đổi kỳ. |
| P02 | Chu kỳ cũ 15 giây. Một đồng hồ 4 giây lọc theo màn và tuổi dữ liệu. Bỏ qua truy vấn đang tải hoặc nền. | Đo các loại đề xuất còn lại và chi phí tải lại khi có nhiều trang lịch sử. |
| P03 | Ẩn nội dung trước đây vẫn giữ component. Tháo thẻ khi thu hồi, kiểm tra quyền mỗi 3,5 giây khi đang mở để dự phòng mất sự kiện. | Còn tệp, âm thanh, mất mạng, tạm dừng và kết thúc quan hệ. |
| P04 | Trang Cá nhân thiếu lối vào, thư viện chỉ hiện metadata. Thêm lối vào, hai ảnh gần nhất, phóng to và giải phóng bản sao khi rời màn. | Camera thật, mất mạng và đổi quyền giữa lúc tải, thử lại với HLV, thư viện lớn. |
| P05 | API thiếu gramWeight. Đọc trường đã lưu, ưu tiên đơn vị có căn cứ, để trống định lượng chưa biết. Không sửa bản ghi hay tính lại năng lượng. | Rà dữ liệu lịch sử đủ các nguồn trên UI. |
| P06 | Nhật ký HLV nhóm món theo bữa, hiển thị giờ theo múi giờ đã chọn và cho tổng chất xuống dòng. | Đối chiếu ngày qua nửa đêm và cách hiển thị tổng thiếu dữ liệu. |
| P07 | Số thập phân dùng dấu phẩy. API trả targetValue hoặc khoảng min/max nhưng màn chỉ đọc targetNumericValue. Kiểm lại ở 360 × 590 đã thấy 76 kg và 10/11/2026 → 31/12/2026 thay cho dấu gạch và ngày ISO. | Chưa hoàn tất thiết kế lại nhật ký số đo. |
| P08 | Đổi ngày ISO thành ngày/tháng/năm, mặc định hiện hai đề xuất và cho mở rộng. | Kiểm tra mục tiêu dài trên máy thật. |
| P09 | Rút gọn tiêu đề, nhấn cả thẻ, bỏ thanh cuộn ngang mặc định, gọi thời điểm gốc là lịch ban đầu. | Còn bộ lọc phụ và thống nhất múi giờ trên mọi chi tiết. |
| P10 | Bỏ hai đoạn giải thích dài khi duyệt lịch mới. | Rà các hộp xác nhận khác. |
| P11 | Màn học viên thiếu nút tạo khi đi từ Home do thiếu studentId. Kiểm tra quan hệ active, thêm nút và tách yêu cầu với lịch hẹn. | Đã xác minh tên HLV ngay trên form của học viên. Còn hoàn thiện bộ lọc. |
| P12 | Lỗi bước kinh nghiệm lặp ở banner. Bỏ trùng, giữ alert tại trường và lỗi xác minh, xử lý yêu cầu quyền camera thất bại. | Chưa chạy trọn vòng hồ sơ tổng hợp và Admin qua UI. |
| P13 | Đối chiếu Home, Cá nhân, InBody, tin nhắn, Cá nhân hóa, lịch tháng, Kho và chi tiết lịch định kỳ trước sửa. | Chưa đủ mọi màn ở mọi kích thước. |
| P14 | Chạy kiểm thử trọng tâm, kiểm tra contract và dữ liệu dưới đây. | Xem CI theo commit của PR. |

## Browser và độ trễ

Hai phiên riêng QA58 trong @Browser, không tải lại màn nhận. Ngày 31/12/2026, giờ Việt Nam. Hai yêu cầu thử đã từ chối, không sinh lịch xác nhận.

- 360 × 540. Cá nhân có trạng thái chưa có ảnh, mở được hộp thêm ảnh. Phát hiện hộp tối trên trang sáng, đã kiểm lại nền sáng và vai trò hai nút. Xem tất cả mở đúng Tiến độ.
- 390 × 844. Cá nhân hóa có 0 chờ duyệt. Đã xử lý hiển thị tên buổi, giờ, HLV và trạng thái.
- 430 × 750. Lịch hẹn học viên mở được form tạo. Yêu cầu 11:20 hiện ở HLV sau 2,238 giây. Hai bên thấy kết quả từ chối nhưng lần đo chiều về đầu tiên hết thời gian chờ bộ chọn.
- Desktop mặc định. Yêu cầu 10:35 hiện sau 4,019 giây. Từ lúc HLV xác nhận từ chối đến chi tiết học viên đổi trạng thái mất 1,777 giây. Các mẫu này không bảo đảm độ trễ cho luồng khác.

## Chia sẻ khi người nhận đang xem

- Hai phiên QA58. Từ khi gửi đến khi nhận giáo án mẫu mất 2,137 giây. HLV mở chi tiết. Sau khi học viên xác nhận thu hồi, modal và thẻ mất sau 2,473 giây. Kiểm lại danh sách tài nguyên, hai tin hợp lệ và giáo án gốc vẫn còn.
- Chỉ số ngày 12/12. Sau khi xác nhận thu hồi mất 2,853 giây để nội dung biến mất bên HLV. Nháp giữ nguyên qua cả nhận và thu hồi. Đã xóa nháp thử. API chi tiết của cả hai tin đều trả 410 cho HLV.
- CI phát hiện hồi quy khi API nhật ký trả 409 và khi đọc nhãn chất dinh dưỡng. Đã tự mở lại bộ chọn theo lỗi, cho phép đóng và ghép nhãn với giá trị. Hai suite liên quan đạt 13 test.

## Kiểm thử và bảo toàn

- Mobile 23 suite, 153 test đạt. TypeScript, ESLint các tệp thay đổi, Redocly 2.53.3 đạt.
- Backend 98 test đạt thuộc NutritionBasic, CoachingSharing, MeasurementApi, AdminTrainerApplication và TrainerApplication. JAR mặc định bị khóa lúc đóng gói. Đã đóng gói riêng backend-qa510.jar.
- gymstar_v59_media trên 18159, tệp giả PNG 400, PNG tổng hợp 201, đọc 200, ẩn danh 401, xóa 204, đọc lại 404. Đã dừng API media để giải phóng RAM. Chưa xác minh riêng nhật ký scanner.
- Demo trước và sau giữ nguyên. Active 5 học viên, 71 buổi, 426 hiệp, 45 quyền. Paused 1 học viên, 13 buổi, 156 hiệp, 7 quyền.

## Mở bản QA

Worktree gymstar-v56-ui-qa/gymstar. Trong apps/mobile dùng npm run metro:status -- --port 18153. Phiên 35213 chạy bằng npm run metro:start -- --port 18153 với CI=1. Khi thay mã cần dừng đúng phiên, kiểm tra status rồi chạy lại.

- Web http://localhost:18153 dùng http://127.0.0.1:18155/api/v1 trên gymstar_qa58_matrix, phiên 47265. API cũ trên loopback 18152 vẫn riêng biệt.
- Expo Go exp://192.168.1.6:18153 dùng http://192.168.1.6:18152/api/v1, phiên 62437. Health hai API trả 200 từ máy phát triển. Điện thoại cùng mạng chưa kiểm tra.
- Admin http://127.0.0.1:18154 trả 200. Kiểm tra đích API trước mọi quyết định.
