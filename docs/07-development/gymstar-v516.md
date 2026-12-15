# GymStar v5.16 · 14/12/2026

Draft PR #230, nhánh codex/gymstar-v56-ui-qa. Mốc so sánh 43088065.

## F33 · Giữ đúng ngày áp dụng

Ở v5.15, requestApply tự đổi mốc đã qua sang hôm nay. Ví dụ với giáo án bắt đầu 01/12, khi áp dụng vào 14/12, buổi 29/12 có độ lệch 28 ngày sẽ thành 11/01. Đây là điểm sai đầu tiên khi người dùng muốn giữ ngày gốc. applyRangeAt trước đây đổi hai biên nhưng giữ nguyên khóa days. PlannerSession bỏ qua ngày nhận về, chỉ mở tháng đầu và xóa cả nháp ngoài khoảng. Chưa có dữ liệu để quy một trường hợp mất lịch cụ thể của owner cho lỗi ghi PostgreSQL.

Giữ ngày gốc của DATED_RANGE. Nếu ngày đó đã qua, khóa xác nhận cho đến khi người dùng chọn ngày mới. Mỗi buổi giữ khoảng cách tới đầu kỳ. LEGACY_30_DAY dùng số thứ tự trừ một. Ngày kết thúc hiển thị tính cả ngày cuối, endExclusive không thuộc lịch. Xem trước hiển thị buổi đầu, bài và bữa theo ngày. Trước khi gửi REPLACE_ALL, đối chiếu lịch tháng cùng các buổi đang lên lịch và nêu khoảng bị thay thế, kể cả ngày nghỉ. Đọc lại sau khi đổi mốc. Backend vẫn quyết định xung đột và phiên bản. Giữ khóa khi gửi và cùng command khi thử lại.

Cá nhân hóa mở ngày có hoạt động đầu tiên. Chỉ bỏ nháp lịch riêng trong khoảng thay thế. Lịch tháng được cập nhật từ phản hồi và tải lại. Trang chủ dùng chung dữ liệu lịch tháng. Đích học viên không được áp dụng trực tiếp qua kho cá nhân.

### Bằng chứng theo tầng

Fixture QA516 trong MonthlyPlannerIntegrationTest. Kiểm thử Java chạy với PostgreSQL 17 tách biệt, thay phần khởi tạo Testcontainers trong bản chạy tạm vì Docker Desktop trả 500. Giữ Testcontainers của dự án trong Git. Lưu bằng service, mở lại bằng templates, POST apply-range hai lần cùng lệnh qua MockMvc, GET months, so sánh JSONB từng ngày và kiểm tra phiên bản vẫn là 1. Dùng người dùng thử riêng, mô phỏng xác thực và các phụ thuộc ngoài planner. Không gọi API ghi của chủ tài khoản demo. PostgreSQL thử nghiệm đã dừng.

| Nguồn | Preview Mobile khi giữ / dời | startDate POST | PostgreSQL | GET tháng |
| --- | --- | --- | --- | --- |
| 28/12 nghỉ | 28/12 / 04/01 | 28/12 / 04/01 | cả hai nghỉ | khớp |
| 29/12 ngực | 29/12 / 05/01 | như trên | 29/12 / 05/01 | khớp |
| 30/12 chân | 30/12 / 06/01 | như trên | 30/12 / 06/01 | khớp |
| 31/12 nghỉ | 31/12 / 07/01 | như trên | cả hai nghỉ | khớp |
| 01/01 lưng | 01/01 / 08/01 | như trên | 01/01 / 08/01 | khớp |
| 02–03/01 nghỉ | 02–03/01 / 09–10/01 | như trên | nghỉ | khớp |

Tháng 12 thuộc 2026 và tháng 1 thuộc 2027. Preview kiểm qua hàm ánh xạ và renderer, không phải ảnh chụp Browser. Ngày nghỉ thể hiện bằng khoảng trống trong lịch. Kiểm thêm mẫu 30 ngày bắt đầu 04/12, ngày thứ 29 và 30 rơi vào 01 và 02/01. Kiểm thử Mobile riêng với mốc 01/12, ngày nhuận và múi giờ. Đã kiểm hàm tạo dấu lịch và phiên chọn ngày, chưa kiểm calendar, chi tiết và Trang chủ bằng mắt.

## F34–F36

- Chỉ nhận nhóm cơ và thiết bị. Loại bỏ bộ lọc cũ ở lúc dựng giao diện, mở bộ lọc và trước khi gọi truy vấn. Không hiển thị độ khó ở danh sách, chi tiết và biến thể.
- Icon lọc kèm số điều kiện, tên thẻ tối đa hai dòng, tổng số theo API, nút cuộn nhóm cơ khi tràn. Giữ fallback ảnh, tải tiếp, tìm kiếm, bỏ từng điều kiện và đặt lại.
- Nháp theo khoảng đã có hoạt động được kéo dài ngày kết thúc tối đa 90 ngày. Bảo toàn ngày bắt đầu và loại lịch để tránh đổi khóa dữ liệu. Muốn dời cả lịch thì chọn mốc khi áp dụng. Không sửa ngầm bản nguồn hoặc các lịch đã áp dụng.
- Không đổi backend production, migration, quyền, dữ liệu, logo, ảnh hoặc AI. Giữ chức năng v5.14–15 về đồng bộ, đổi giờ, chat, xác minh, ảnh và Admin.

## F37 · Trạng thái kiểm thử

197 ca Mobile trong 22 bộ qua tại máy với giới hạn 20 giây riêng cho lệnh Jest. Không chỉnh timeout dự án. Xem CI đúng HEAD để đối chiếu full suite. Tài liệu chuẩn, skill digital-fitness-ui và checklist đã cập nhật.

Browser báo Local browser access is unavailable for this chat khi khởi tạo và khi mở tab. Không dùng điều khiển desktop thay thế. Tại cả 360×400, 360×540, 360×780, 390×844, 430×932 và 1366×768, tất cả các nhóm dưới đây đều BLOCKED.

- Kho, tìm kiếm, menu, tạo, chỉnh, hủy, áp dụng, chuyển tháng, trở về Cá nhân hóa, chi tiết từng ngày, Trang chủ, mở lại ứng dụng.
- Học viên và HLV, chuyển đối tượng, bữa ăn nhiều món, chọn bài, nhập tay và lỗi validation.
- Đăng ký HLV, ChatGiHiHi, tin nhắn, tạo nhóm, QR.
- Admin hồ sơ, nhật ký và tri thức.

NOT RUN trên thiết bị thật. Chưa giả lập lỗi scanner, storage, thu hồi quyền ảnh, hồ sơ biến thể trên dữ liệu chạy thực. Không thao tác hai ảnh fixture v5.14. Không reset hoặc seed dữ liệu. Web http://localhost:18153, Admin http://127.0.0.1:18154, Expo Go exp://192.168.1.6:18153. Hai API 18155 và 18152 trỏ gymstar_qa58_matrix.
