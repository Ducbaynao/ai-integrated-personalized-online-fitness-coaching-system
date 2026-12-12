# Checkpoint giáo án thống nhất

Chưa cập nhật runtime. Không chạy migration trên dev, không dùng lịch thật. Bản đang chạy chưa được chứng minh tương thích. Chưa nghiệm thu thiết bị.

Đã kiểm thử việc lưu một lần sau xác nhận, nâng cấp thực đơn V93 cùng UUID khi chỉnh sửa, xác nhận thay thế cả hai loại kế hoạch trong khoảng ngày, kiểm tra version và receipt. Backend chạy bằng POM tạm chỉ thay build.directory để tránh class cũ do môi trường IDE. Không dùng clean trên target hiện hữu.

QA còn lại cần kiểm tra trên bản dev đã cập nhật đồng bộ. Chọn một tài khoản thử nghiệm riêng. Yêu cầu giáo án chung 7 ngày, trả lời câu hỏi về tập và ăn, xem ngày nghỉ, bổ sung và đổi món rồi lưu. Mở lại kho, thay giờ, kéo ngày và thêm bài. Apply vào khoảng trống xuyên tháng trong tài khoản thử nghiệm. Đối chiếu GET lịch, dashboard, lịch sử và mở lại ứng dụng. Không thực hiện trên tài khoản người dùng thật.

## Phần cần kiểm tra tiếp

- Chưa dùng provider trả phí. Các bài kiểm thử 7/28 ngày chạy bằng bộ sinh giả lập và kiểm từng tầng. Chưa đo mức giới hạn token thật cho 28 ngày.
- Lệnh sửa bằng chat là mẫu tiếng Việt có giới hạn. Đã thử chuyển buổi tập ngày thứ 2 sang 18 giờ, đổi món ngày thứ 3 và thêm bữa sau tập khi có một buổi rõ ràng, đủ giờ, thời lượng, món và khối lượng. Ví dụ “Thêm bữa phụ sau khi tập ngày thứ 2 gồm 150 g chuối”. Khi thiếu thông tin cần gửi lại câu đầy đủ. Chưa kiểm mọi cách diễn đạt, nhiều buổi hoặc cập nhật qua chat sau khi đã lưu.
- Khi đổi món trong kho, số liệu hết căn cứ bị loại khỏi tổng. Các bữa nhập tay theo mẫu cũ giữ dạng văn bản. Chưa đối chiếu mọi biến thể dữ liệu thực tế và nguồn gốc trên DB dev. Không mặc định 9 mẫu kiểm thử là 9 giáo án cụ thể trong tài khoản thực.
- Không xác nhận giao diện màn hình nhỏ, chữ lớn hoặc việc mở lại app trên điện thoại. Không xác nhận E2E trên dịch vụ dev hoặc CI GitHub.

## Chuyển phiên bản

Giữ nguyên các bản chạy. Candidate đặt riêng tại services/backend/target/unified-candidate/backend-0.0.1-SNAPSHOT.jar. Kiểm tra vùng cấu hình cho phép sinh và lưu cả hai phần, URL thực trong bundle, tên DB và V93 trước khi đổi phiên bản. Backend 8080, Mobile qua Metro 8081 và AI Service có thay đổi nguồn. Không đổi schema hoặc tự chuyển dữ liệu trong lúc khởi động. Phải đồng bộ client khi đổi phạm vi Apply. Xem migration-and-compatibility.md để sao lưu, thử khôi phục và quay lại. Chưa tạo bản sao DB dev trong lượt này.

## Kết quả Backend

Lượt hồi quy đầy đủ trên snapshot trước các chỉnh sửa cuối chạy 2.505 test, 2 lỗi, 5 bỏ qua. AiAgentConversationTimeContextTest dùng ví dụ cũ cần hỏi lại. V59BackupRestoreDrillIntegrationTest không tìm thấy Get-FileHash trong PowerShell con. Đã sửa dữ liệu thử và đặt PSModulePath của riêng tiến trình Maven chạy lại về thư mục Modules của Windows PowerShell. Cả hai cùng các lớp liên quan đã qua trong 47 test. Lượt đóng gói kiểm 30 test, có chồng lặp. Không cộng số lượng này và không xem là full suite mới đã xanh. Năm test bỏ qua thuộc ClamAV và embedding thật.

Maven dùng bản sao pom.xml chỉ thay build.directory để tránh class cũ ở target. POM kiểm thử đã cất ở services/backend/target/pom-unified-qa.xml. Nếu cần chạy lại, đặt bản sao cạnh pom.xml. Từ services/backend chạy .\mvnw.cmd -f pom-unified-qa.xml -B "-Duser.timezone=UTC" test với provider giả lập và PSModulePath trỏ thư mục Modules của Windows PowerShell. Không chạy clean trên target chứa JAR cũ.

## Bằng chứng tự động

Mobile chạy npm --prefix apps/mobile test -- --runInBand qua 209 suite, 1.996 test sau khi tách ca điều hướng dài. Các lần chạy trước có timeout hoặc bị dừng khi chẩn đoán. npm run typecheck:mobile qua, npm run lint:mobile có 31 cảnh báo và 0 lỗi. AI Service chạy Ruff và pytest offline, 259 qua, 1 bỏ qua, 2 cảnh báo. OpenAPI, migration trên PostgreSQL dùng riêng và git diff --check qua. Xem verification.json để tra cứu tệp thay đổi, trạng thái Git, log và SHA-256. Danh sách bao gồm thay đổi đã có từ trước.
