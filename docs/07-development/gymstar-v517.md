# GymStar v5.17 · PR #230

## Từ bạn bè đến huấn luyện · 15/12/2026

- Học viên vào Cá nhân → Huấn luyện viên của tôi. HLV vào Trang chủ → Học viên của tôi → Lời mời. Vai trò đang dùng quyết định chiều thao tác, kể cả khi tài khoản có hai vai trò.
- Tin nhắn → Bạn bè và lời mời → chọn tên bạn đã kết nối. Với chat SOCIAL trực tiếp, mở Chi tiết cuộc trò chuyện → Thông tin bạn bè. Xem hồ sơ không tạo hội thoại. Nhóm và chat huấn luyện không có lối vào này.
- GET /api/v1/coaching/friends/{peerId}?role=STUDENT hoặc TRAINER chỉ đọc một cặp bạn hợp lệ, trả vai trò, trạng thái và ID quan hệ của cặp nếu có. READY cho phép xác nhận gửi. UNAVAILABLE và ASSIGNED không cho gửi. PENDING mở yêu cầu, ACTIVE và PAUSED mở chi tiết. Không trả thông tin HLV khác hoặc số đo.
- Client dùng ID tài khoản, commandKey và fromFriend=true với hai lệnh B03 hiện có. Backend kiểm tra lại kết bạn và trạng thái trước khi ghi. Khi kết quả chưa rõ, nút thử lại dùng cùng lệnh. Quyết định chấp nhận, từ chối, hủy và cấp quyền vẫn theo B03. QR F12/D08 giữ hợp đồng cũ. Bộ đếm trong Tin nhắn chỉ tính lời mời kết bạn đến.
- Nghiệm thu hai chiều cần tài khoản thử độc lập và hai phiên đăng nhập. Không thay HLV hiện có để thử. Chạy chiều HLV mời và từ chối hoặc hủy trước khi chấp nhận chiều học viên gửi nếu dùng chung một cặp.

## Bỏ ảnh tiến độ theo quyết định ngày 15/12/2026

Cá nhân bỏ thẻ ảnh sau BMI. Học viên và HLV dùng bảng tiến độ chung cho mục tiêu, số đo, biểu đồ và lịch sử. Liên kết cũ /progress?section=photos mở bảng chung sau đăng nhập. Không còn thao tác ảnh hay mục chia sẻ ảnh.

Đã gỡ GET danh sách, POST tải lên, DELETE theo ID và GET tệp dưới /api/v1/measurements/progress-photos khỏi Spring và OpenAPI. GET và DELETE số đo theo ID chỉ nhận đường dẫn UUID. JDBC loại quyền ảnh cũ trước khi phân trang, tổng hợp hoặc tra theo ID. Lịch sử đã cấu hình vẫn ngăn cấp quyền xem mặc định, kể cả khi chỉ có quyền ảnh. BODY_METRICS giữ kiểm tra riêng và thời hạn.

Giữ nguyên V1, V6, bản ghi, tệp và quyền lịch sử. Khi xóa tài khoản, hệ thống vẫn xử lý trường số đo cũ và kiểm tra tham chiếu chéo trước khi xóa phương tiện. Không khôi phục ảnh cũ. Vấn đề ba ảnh xác minh HLV trong [bàn giao Admin](gymstar-v517-admin-media.md) vẫn mở.

Mốc trước 68291f34. Thay đổi lịch d2bef40f, giao diện d7a5457d. Giữ Draft.

## F38–39 · Lịch cá nhân

Lỗi cũ HTTP 403 MONTHLY_PLANNER_403, requestId 5122b6ef-9ee7-441b-a69d-d022f824c573. requireSelfDirected chặn cả người sở hữu. Học viên có hồ sơ hoạt động được chỉnh lịch riêng khi có HLV. Không đổi mode, không tạo yêu cầu phê duyệt. HLV đọc lịch tập bằng quyền WORKOUT_PLAN VIEW, không có quyền ghi qua endpoint này. Kho riêng, bữa ăn và tiêu đề ngày không đi kèm.

Trên gymstar_qa58_matrix, Browser đăng nhập học viên ACTIVE HUMAN_COACH, chọn QA516 và áp dụng một lần. Đối chiếu preview, PostgreSQL, GET tháng, Cá nhân hóa, Trang chủ và GET của HLV sau khởi động lại.

| Ngày | Bài | Giờ | Kết quả |
| --- | --- | --- | --- |
| 29/12/2026 | Bird-dog | 07:00 | Khớp |
| 30/12/2026 | Bò gấu | 08:00 | Khớp |

Tháng từ phiên bản 0 lên 1, một selection. Sau đăng nhập lại vẫn có dấu lịch cả hai ngày. Bốn bản ghi đã đổi và hủy giữ nguyên trạng thái. Lịch tập đơn thuần giữ bữa ăn. REPLACE_ALL với nguồn có bữa thay cả hai phần theo cảnh báo. FROM_TODAY giữ ngày tuyệt đối. Chọn ngày mới dời theo độ lệch. Buổi HLV không bị tự hủy. Bài cá nhân chỉ có giờ bắt đầu, kiểm tra giờ này trong khoảng buổi đã xác nhận, kể cả khi nhận đề xuất sau đó. Không tự suy diễn thời lượng.

## F40–49

- Thư viện dùng hàng ngang, lọc nhóm cơ và thiết bị. Chi tiết gom thông tin và ẩn nhãn bắt buộc cho trọng lượng cơ thể.
- Giáo án có ngày được kéo dài đến 90 ngày. Hủy trả lại khoảng ban đầu. Tách tên học viên khỏi tiêu đề lịch. Đề xuất cho biết khoảng nghỉ đến buổi đầu.
- Dashboard phân biệt thiếu dữ liệu với thay đổi bằng 0. Gallery hai cột, giờ theo tài khoản, menu xóa có xác nhận.
- Có 39 lần cân USER_SCALE ngày 12/12, 14 lần cùng phút. Không đủ dữ liệu xác định nguồn từng lần. Trước đây thả thước gọi lưu. Nay chỉ mở giá trị nháp để xác nhận. Chia sẻ ưu tiên mới nhất từng loại trong các trang đã tải. InBody dùng thời điểm riêng. Bộ chọn ngày giữ hàng xác nhận ngoài vùng cuộn.

## F50 · Bằng chứng và giới hạn

- Backend 101/101 và 26/26 ca CoachingLifecycleIntegrationTest qua. MockMvc và PostgreSQL xác nhận tạo bản nháp cá nhân trả 201, chủ sở hữu STUDENT, giữ kỳ hiện tại, tài khoản học viên khác nhận 403. Mobile 231/231 trong 29 bộ, TypeScript qua. ESLint có hai cảnh báo hook tải lại ảnh. Thêm 7/7 ca chia sẻ số đo sau khi sửa test thu gọn. Web, Android và iOS trả bundle HTTP 200. Xem CI đúng HEAD cho bản cuối.
- Browser 390×844 áp dụng, kiểm hai ngày và Trang chủ. 360×400 và 360×540 kiểm preview. 360×400 kéo dài đến 31/12 rồi hủy, lọc Ngực và Tạ đơn còn 2, đặt lại 40, tìm rỗng, mở Bird-dog. 360×780 và 430×932 kiểm preview. 1366×768 kiểm chi tiết đã áp dụng. Mất kết nối Browser khi nạp lại bản bổ sung lịch HLV. Chưa kiểm bằng mắt bản cuối của bộ chọn ngày, chi tiết bài, tiến độ hay giao diện HLV.
- Chưa chạy trọn ma trận hai phiên, tạm dừng và kết thúc, tài khoản tự tập, đăng ký và duyệt, chat, dinh dưỡng, lỗi scanner, thu hồi ảnh hoặc thiết bị thật. Không gửi tin demo, không đổi môi trường ngoài QA, không xóa ảnh, không reset hay seed.
- Web http://localhost:18153, Admin http://127.0.0.1:18154, API 18155 và 18152, Expo Go exp://192.168.1.6:18153.

## Kiểm tra bổ sung F44 sau mốc 26d1670d

Với đề xuất tạo từ Kho, ngày bắt đầu là giới hạn dưới của từng buổi. Bộ chọn khóa các ngày trước mốc. Nếu nháp chứa ngày sớm hơn, màn soạn giữ giá trị, báo lỗi tại ngày sai và chặn xem trước. Đề xuất cũ vẫn dùng quy tắc tuần của phiên bản gốc.

Màn soạn và xem trước lấy thời điểm địa phương hợp lệ sớm nhất, đếm ngày theo lịch. Danh sách giữ thứ tự nguồn để mỗi khóa ngày của mẫu luôn đi cùng bài và giờ đã chọn. API nhận mã và phiên bản mẫu cùng các khung giờ, không nhận mốc bắt đầu riêng.

- Trước sửa có 4 ca thất bại. Sau sửa, 71/71 test trong 10 bộ qua, gồm kiểm tra payload bằng mock, nháp sai mốc một và hai buổi, quay lại sửa và cập nhật đề xuất cũ. TypeScript và ESLint theo phạm vi qua.
- Browser 430×932, mẫu hhh bắt đầu 29/12/2026. Sau khi đổi Bird-dog sang 17/01/2027, Chống đẩy quỳ gối vẫn ở 16/01. Cả hai giữ 07:00–08:00. Soạn và xem trước báo 16/01, nghỉ 18 ngày.
- Browser 390×844, quay lại sửa giữ ngày, 28/12 bị khóa, 29/12 chọn được. Hai buổi trùng giờ bị chặn. 360×400, bỏ buổi 16/01 còn 17/01 và 19 ngày nghỉ. Bộ chọn vẫn khóa 28/12, cuộn tới 29/12 và xác nhận được, không còn dòng ngày nghỉ khi tập ngay ngày đầu. Quay lại đúng học viên.
- Cá nhân hóa đọc thêm lịch cá nhân qua studentWorkouts nên thấy cả hai bài QA516. Lịch tập đã xác nhận chỉ đọc các buổi huấn luyện qua listForTrainer. Sau khi tải đủ 24 buổi, 29/12 trống, 30/12 có hai buổi đã đổi và hai buổi đã hủy. Giữ nguyên hai phạm vi và quyền.
- Không áp dụng lại QA516, không gửi thật, không kiểm Expo Go trên thiết bị trong lượt này.

## Sau F44 · QA Web 15/12/2026 · thay phạm vi màn lịch HLV ở trên

Mốc đối chiếu a36739f4. Chủ dự án đã duyệt lịch học viên thống nhất.

- Từ Học viên của tôi, Lịch tập học viên đọc các trang huấn luyện và tháng cá nhân qua studentWorkouts như Cá nhân hóa. Cần kỳ HUMAN_COACH đang hoạt động, quan hệ và quyền WORKOUT_PLAN. Khóa truy vấn phân biệt phiên, vai trò, quan hệ, kỳ, quyền, học viên, tháng và múi giờ. Kiểm tra lại khi quay về. Khi một nguồn lỗi, ẩn kết quả và cho thử lại.
- Đếm bản ghi huấn luyện theo tổng API, ngày tập cá nhân theo ngày dân sự có bài. Dấu lịch xét buổi còn hiệu lực trong các trang đã tải và ngày cá nhân. Đã đổi và đã hủy vẫn xem được. Chỉ hiển thị giờ bắt đầu và thông số bài cá nhân. Bộ chọn đổi hoặc hủy vẫn chỉ có buổi huấn luyện hợp lệ.
- Ngày đi từ lịch qua danh sách đến màn tạo trong cùng quan hệ. Chỉ khởi tạo một lần theo ngày ISO hợp lệ. Giữ kiểm tra thời điểm tương lai, 90 ngày và quy tắc sửa đề xuất cũ.
- Preview áp dụng dùng readOnlyTimeline như chi tiết. Giờ gợi ý chỉ dùng hiển thị. Không thay thứ tự nguồn hay lệnh ghi. Bộ chọn giờ có nút xác nhận ngoài vùng cuộn.
- Chat tính số ẩn sau khi giữ các lần đo đã chọn. InBody kiểm tra dữ liệu nhập mới và lịch sử nháp, mở nhóm có lỗi đầu tiên và cuộn tới phản hồi. Sửa dữ liệu sẽ xóa phản hồi cũ. PDF vẫn dùng số đo đã lưu.

### Bằng chứng

Trước sửa, 7 ca thất bại trên 6 bộ gồm lịch và quyền đọc nguồn thứ hai, ngày tạo, thứ tự preview, số ẩn, bản nhập trống và vị trí nút giờ. Sau sửa, Jest trọng tâm 99/99 trên 14 bộ. Có kiểm tra ca qua đêm 31/12, tải lỗi và thử lại, lịch sử InBody thu gọn, giữ lựa chọn cũ, giờ trùng và thiếu giờ. Không thay backend, hợp đồng hoặc dữ liệu mẫu.

Web localhost:18153, API loopback 18155 trên gymstar_qa58_matrix, Admin loopback 18154. Sau khi dịch vụ bị gián đoạn đã chạy lại PostgreSQL, storage và scanner QA với volume hiện có, API health UP. Browser mở được màn đăng nhập. Chưa có phiên HLV nên chưa nghiệm thu các luồng sau đăng nhập ở 360×400, 360×540, 390×844, 430×932 và desktop. Chưa kiểm thiết bị thật, hai phiên, thu hồi quyền thực tế hoặc thao tác ghi. Không gửi tin, gửi đề xuất hay áp lại mẫu.

## Admin, kiểm kê ảnh và rà màn cũ · 15/12/2026

Xem [ma trận theo vai trò, bằng chứng QA và phương án khôi phục](gymstar-v517-admin-media.md).
Admin còn tối đa năm mục theo quyền. Sáu tệp cũ còn ở kho cũ, chưa di chuyển.
Giữ tính năng mobile chờ duyệt và bổ sung truyền ngày ở lối tạo đề xuất trực tiếp từ bộ chọn đổi hoặc hủy.
