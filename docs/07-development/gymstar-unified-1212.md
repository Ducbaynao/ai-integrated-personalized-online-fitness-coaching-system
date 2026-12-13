# GymStar · Tài khoản huấn luyện viên · 12/12/2026

Khi tiếp tục QA, đọc [bàn giao Metro](metro-qa.md). Cặp cổng của phiên này là API 18102 và Metro 18103. Xác minh lại trước khi chạy. Dùng terminal tại `apps/mobile` và kiểm tra bằng `npm run metro:status` trước.

Nhánh dựa trên 184bf98e của PR #225, main 17e612c4. Không thay đổi triển khai Cá nhân hóa, Kho hay mô hình giáo án của Dev A. Không migration, không đổi DTO.

## Phạm vi và bằng chứng

| Tài khoản | Hành vi cần kiểm tra | Bằng chứng hiện có |
|---|---|---|
| A–C học viên, chờ duyệt, bị từ chối | Mục tiêu cá nhân, nộp lại, không tự cấp quyền | TrainerApplicationIntegrationTest, AdminTrainerApplicationIntegrationTest |
| D–F vừa duyệt, chỉ HLV, hai hồ sơ | Không đổi tài khoản. HLV cũ mở bổ sung hồ sơ hoặc để sau. Chỉ có hồ sơ cá nhân mới dùng API tự tập | AuthContext, routeGuard, StudentOnboardingScreen, cần kiểm tra tương tác |
| G–H không nhận thêm, tạm ngưng | Tách trạng thái nhận mới và quyền. Khi đổi capability xóa cache phiên | Cần kiểm tra thu hồi khi đang xem |
| I–J đang huấn luyện, tạm dừng, kết thúc | Kiểm tra từng chủ thể và kỳ, giữ lịch sử theo quyền | AppointmentHttpIntegrationTest, coachingScreens |

| Nhóm chức năng | Học viên | HLV |
|---|---|---|
| Nhật ký, cân nặng, dinh dưỡng, năng lượng, tiến độ, InBody, BMI và số đo | Chính mình | Chính mình khi đã kích hoạt hồ sơ |
| Thư viện, buổi tập, lịch sử, kế hoạch, ChatGiHiHi | Quyền cá nhân | Cùng giao diện theo quyền cá nhân. Không cấp quyền bằng UI |
| Bạn bè, chat, media, giáo án, chỉ số, thông báo | SOCIAL và COACHING theo quyền | Thêm lọc học viên và bạn bè. Giữ riêng hai kênh |
| Hồ sơ, đăng xuất | Hồ sơ cá nhân và mục tiêu | Thêm nghề nghiệp, nhận học viên. Ẩn mục tiêu khi canCoach |
| Học viên và lịch hẹn | Lịch của bản thân | Quản lý từ Trang chủ. Lịch theo hai vai trò, lọc lịch phụ trách ở lịch tháng |

Thước cũ dịch vạch theo cả giá trị preview và translation. MetricRuler dùng chung một bước làm tròn 0,1 kg cho vị trí vạch và commit. Test component và MockMvc/PostgreSQL riêng biệt cho 70,0 / 76,6 / 80,0 / 80,1 / 90,0 kg. Chưa chứng minh thao tác vật lý xuyên suốt đến mở lại ứng dụng.

Ba tệp hợp lệ có ID khác nhau và checksum giống nhau đi qua kiểm tra kỹ thuật để Admin duyệt. Không tìm thấy AI ra quyết định ở bước này. Không dùng giấy tờ thật để kiểm thử.

Kiểm tra thủ công còn cần thực hiện trên Web 360/390/430, 360×540/400 và Expo Go. Dùng hai tài khoản thử riêng để đối chiếu đổi lịch, hủy lịch, refetch, bàn phím, avatar, giới hạn chia sẻ và quyền bị thu hồi. Dữ liệu giả trong Testcontainers không chứng minh camera, storage hoặc UI thiết bị thật.

## Kết quả HTTP riêng trên bản sao QA

Với tài khoản synthetic, kích hoạt StudentProfile từ HLV giữ nguyên canCoach. Tắt nhận mới vẫn đủ điều kiện huấn luyện, bật lại thành công. Ghi từng giá trị cân nặng ở trên, kiểm tra đúng chủ thể trong phản hồi, đọc numeric_value theo ID trong PostgreSQL và lấy lại đúng bản ghi qua API. Chưa kiểm tra kéo tay trên máy thật.

HLV gửi đề xuất 15 giờ Việt Nam ngày 31/12/2026. Retry giữ cùng yêu cầu. Server từ chối người đề xuất tự xác nhận. Học viên xác nhận, từ chối đổi lịch rồi chấp nhận đổi sang ngày 01/01/2027. Sau khi hủy, cả hai danh sách API đều trả trạng thái đã hủy. Chưa kiểm chứng hiển thị trên thiết bị.

## Lịch sử tập luyện của học viên · 12/12/2026

Đính chính báo cáo ban đầu. Main `17e612c4` và `e71998c6` đều có `GET /api/v1/workout-executions?studentId={studentId}&page=0&size=20`. Trước đây client mobile chỉ truyền page và size. Bỏ qua studentId sẽ đọc lịch sử của người đăng nhập.

- Mở Trang chủ → Học viên của tôi → chọn học viên → Lịch sử tập luyện. Lịch sử quan hệ là mục riêng. Ứng dụng lấy chủ thể từ quan hệ đang hoạt động, xác nhận kỳ huấn luyện và quyền WORKOUT_HISTORY, rồi dùng lại danh sách và chi tiết ở chế độ chỉ xem. Backend quyết định quyền VIEW và khoảng thời gian theo thời điểm bắt đầu thực tế.
- Khóa truy vấn HLV chứa người xem, học viên, quan hệ, kỳ, quyền, phiên bản và giới hạn thời gian. Màn hình kiểm tra lại khi lấy nét và mỗi 10 giây, ngừng hiển thị khi mất quyền hoặc không cập nhật quyền trong 30 giây. Không giữ cache sau khi rời màn.
- Tái hiện với tài khoản thử riêng trên DB QA. Học viên đọc lịch sử cá nhân trả 200. HLV có quyền gọi danh sách size=30 và chi tiết đều trả 500. Log Spring và PostgreSQL xác nhận SQLSTATE 25006 tại SELECT FOR SHARE trên student_profiles. Hai phương thức đọc dùng giao dịch READ COMMITTED cho phép khóa chia sẻ đến hết giao dịch, đọc lại quyết định đã commit sau khi chờ khóa.
- Sau sửa, HTTP trả đúng 3/5 buổi trong [historyFrom, historyUntil), phân trang 2 + 1. Chi tiết đầu khoảng trả 200, cuối khoảng trả 404. Chưa chia sẻ, thu hồi, tạm dừng, kết thúc hoặc đình chỉ đều trả danh sách rỗng và 404 khi mở chi tiết. Tài khoản hai vai trò vẫn đọc đúng buổi tập của mình.
- Kiểm thử đồng thời giữ khóa hồ sơ thử, xếp yêu cầu thu hồi trước hai GET. PostgreSQL ghi nhận ba truy vấn chờ. Sau khi nhả khóa, thu hồi trả 200, danh sách 200 rỗng và chi tiết 404. Testcontainers cũng xác nhận truy vấn đang chờ đọc được quyền sau khi thu hồi.

## Tìm học viên

`GET /api/v1/coaching/relationships/me` nhận thêm `studentName` tùy chọn, tìm chuỗi con không phân biệt hoa thường trong tên hiển thị của học viên mà HLV còn được phép xem. SQL lọc trước LIMIT/OFFSET, giữ tóm tắt theo lô. Mobile đợi 300 ms và tách khóa theo người tìm và từ khóa.

HTTP thực tế với 26 quan hệ thử tìm thấy người ở trang hai ngay trong trang đầu kết quả. Ký tự % và _ được tìm theo nghĩa đen. 25 kết quả cùng từ khóa phân thành 20 và 5. HLV khác không thấy kết quả, HLV đình chỉ nhận 403. Chưa nghiệm thu trực quan các màn mới trên Web hoặc thiết bị thật.

## V5 · Không gian huấn luyện trên Mobile

- Tiến độ mở số đo qua `/coaching/[relationshipId]/measurements`. Màn này xác minh quan hệ, kỳ và BODY_METRICS trước khi đọc theo studentId. Chỉ xem. Tải ảnh lên cần PROGRESS_PHOTOS ở mức Đóng góp hoặc Quản lý. Tóm tắt AI đi theo cùng quan hệ.
- Khi mở chi tiết, danh sách buổi tập vẫn theo dõi quyền của đúng học viên. Rời tuyến lịch sử, đưa app về nền hoặc mất quyền sẽ bỏ dữ liệu. Test component giữ cùng ScrollView và 35 bản ghi sau khi quay lại, chỉ gọi hai trang. Cần kiểm tra vị trí thực trên Web và thiết bị.
- Tên người nhận đi cùng form và bước xác nhận lịch hẹn. Chọn học viên trong sheet. Nhật ký tự tải theo ngày và múi giờ của mục tiêu nếu có. Danh mục loại mục tiêu trên bản sao QA đang trống, nên không thể tạo đề xuất. Migration V16 tạo bảng, không cung cấp dữ liệu danh mục. Không tự thêm loại.
- Tài khoản HLV có thể chỉnh sửa thông tin nghề nghiệp khi chưa có hồ sơ học viên. Để sau có hiệu lực trong phiên của tài khoản. Màn trạng thái tách xác minh, quyền và nhận học viên.
- QA đọc trên bản sao xác nhận 5 học viên đang hoạt động có 71 buổi, 426 hiệp và chưa có số đo. Không tác động quan hệ hay gửi yêu cầu cho tài khoản demo. Chưa nghiệm thu các màn đăng nhập trên Browser và Expo Go thật. Lối vào quản lý học viên còn lại trên Cá nhân hóa thuộc Dev A.

## V5.1 · Danh mục dinh dưỡng và kiểm tra lịch hẹn

### Khởi tạo và dữ liệu

V16 tạo bảng loại mục tiêu. Sáu mã chuẩn chỉ có trong dev_seed.sql, trong khi các fixture kiểm thử từng tự thêm GENERAL_HEALTH. DB QA khởi tạo bằng Flyway đến V91 có 0 loại, 4 chất dinh dưỡng. Cả hai vai trò đọc được API với cùng số lượng. Năm quan hệ đang hoạt động đều có quyền đề xuất.

V92 bổ sung mã thiếu từ danh mục chuẩn, không đổi ID, tên tùy chỉnh hay trạng thái tắt. Không chạy lại dev_seed.sql. Trong QA, chạy riêng SQL của V92 hai lần thêm lần lượt 6 và 0 hàng, sau đó để Flyway quản lý phiên bản khi khởi động backend. GET /api/v1/nutrition/strategy/goal-types trả 6 loại cho cả hai tài khoản. Client dịch nhãn gốc theo mã và tên, giữ nguyên lựa chọn và đơn vị do API trả.

### Kiểm tra hồi quy

- NutritionStrategyIntegrationTest dùng PostgreSQL tạm, không cần seed loại mục tiêu. Kiểm tra dữ liệu khi tạo mới, giữ tên và trạng thái khi chạy lại, đề xuất, gửi lại, chấp nhận, từ chối và thu hồi quyền. Đề xuất chờ không thay đổi mục tiêu đã áp dụng.
- AppointmentHttpIntegrationTest dùng cặp tài khoản riêng trong Testcontainers. Kiểm tra giờ quá khứ, giờ Việt Nam, gửi lại, xác nhận, đổi, hủy và đọc lại từ hai phía. Chặn thời gian đã qua sau khi kiểm tra yêu cầu gửi lại và trước khi ghi yêu cầu mới.
- API QA đọc lần lượt 5 học viên, xác minh mỗi trang đúng người và không trùng. Số buổi lần lượt theo thứ tự giảm dần là 35 (20 + 15), 12, 10, 8, 6. Chi tiết mẫu có 2 bài và 6 hiệp. Không dùng tài khoản này để ghi mục tiêu hoặc lịch hẹn thử.
- Kiểm tra UI với marker `gymstar-unified-20261212-v5.1` ở 360×780, 390×844, 430×932, 360×540, 360×400 và desktop. Đối chiếu Trang chủ, hồ sơ, lịch sử, số đo, mục tiêu, chia sẻ, lịch hẹn và chat. Đăng nhập từng tab sau khi nạp lại trang. Chỉ ghi PASS khi đã thao tác trên đúng bundle. Kết quả thực tế cập nhật trong PR #226.
- Kiểm tra bàn phím, safe area và thước cân trên thiết bị Expo Go riêng. Build bundle không xác nhận hành vi cảm ứng.

### Kết quả Browser v5.1 ngày 12/12

Đã đo khung hiển thị tại 360×780, 390×844, 430×932, 360×540, 360×400 và 1366×768. Kiểm tra kích thước và nội dung tại mỗi cỡ, thao tác theo luồng ở các cỡ đại diện.

- Trang chủ, tìm kiếm và đổi học viên, quyền, tiến độ, số đo trống, nhật ký, lịch sử đều mở được. Ở 360×780, tải 20 lên 35 buổi, mở chi tiết và quay lại giữ 1.888 px. Mở được thời gian từng hiệp.
- Đã sửa và kiểm lại tên người nhận ở lịch hẹn riêng và xem trước dinh dưỡng, thông báo lỗi gần nút xem trước, trạng thái chưa có hồ sơ khi chia sẻ chỉ số. Bản xem trước lịch hẹn 45 phút hiển thị đúng 09:30–10:15 giờ Việt Nam. Màn thấp cuộn tới nút gửi và hủy được.
- Hội thoại HLV đã tạm dừng chỉ cho đọc. Tải 30 lên 60 tin, chiều cao và vị trí cuộn cùng tăng 2.700 px. Hội thoại bạn bè giữ bản nháp, mở chia sẻ lịch 23 giây, đổi giáo án và xem trước chỉ số. Không gửi dữ liệu.
- Đã hủy và mở lại form hồ sơ. Giá trị cân giữ nguyên khi đổi kích thước. Kiểm tra kéo chậm, nhanh, giới hạn và thả lệch bằng component test vì thả thước ghi số đo ngay.
- Chưa nghiệm thu ghi hồ sơ, gửi và phản hồi đề xuất, đổi hoặc hủy lịch qua Browser, chat hai chiều trong kỳ đang hoạt động có dữ liệu, cử chỉ trên thiết bị thật. Không thay đổi tài khoản hoặc quyền quan hệ để thử.

## V5.2 · 13/12/2026

Bản này dùng Metro 18113, API 18112 và bản sao riêng gymstar_v52_clone. Giữ nguyên dịch vụ 18102 và DB cũ. Trước khi chạy cần phân biệt V92 chính thức của main (planner_nutrition_selection) với V92 thử nghiệm (nutrition_goal_type_reference). V93 bổ sung giờ bữa ăn. V94 bổ sung sáu mã mục tiêu còn thiếu, không cập nhật cấu hình Admin. Không áp dụng quy trình clone cho DB theo main.

### Đường nâng cấp đã thử riêng cho snapshot v5.1

1. Dùng pg_dump -Fc, sao lưu ngoài container và pg_restore -e vào DB clone mới. Dừng nếu lịch sử có lỗi, thiếu mốc, có phiên bản khác sau V91 hoặc nội dung V92 không khớp V94. Không chạy backend mới trên bản gốc.
2. Chỉ trên clone chưa có kết nối ứng dụng, trong một giao dịch kiểm tra tên DB, 94 hàng lịch sử, rank cuối 93, script thử nghiệm và checksum -2099934683. Lưu nguyên bảng flyway_schema_history vào schema qa52_archive. Tạo bảng cùng tên trong fitness bằng LIKE INCLUDING ALL rồi chép đủ 93 hàng trước rank 93. Giữ cả sáu hàng danh mục. Không sửa checksum hay tắt validation.
3. Khởi động Spring Boot với Flyway mặc định. Kiểm tra V92, V93, V94 thành công. Đối chiếu sáu mã, 35/12/10/8/6 buổi và 426 hiệp. Trước khi thêm dữ liệu QA, so sánh tập ID giáo án và tin nhắn cũ. Nếu bất kỳ bước nào sai, giữ bản gốc ở 18102 và ngừng sử dụng clone.

### Phạm vi kiểm tra

- Hai vai trò dùng cùng Trang chủ, timeline có lịch hẹn, Cá nhân hóa, Kho, AI, nhật ký, số đo, tiến độ, tin nhắn và Cá nhân. PersonalScope cần hồ sơ học viên. HLV thiếu hồ sơ có thể để sau.
- HLV mở danh sách từ Trang chủ, chọn học viên, kiểm tra quyền, lịch sử, tiến độ, số đo, dinh dưỡng, chương trình và lịch hẹn. Chương trình gồm sheet quyền, lịch đã xác nhận, đề xuất, đổi hoặc hủy lịch, tạo, chi tiết, lịch sử và gợi ý AI.
- Kiểm tra chuyển từ học viên về dữ liệu của mình, quyền bị thu hồi, quay lại, tải thêm, sheet chọn tệp, liên kết, lịch và chỉ số, bản nháp qua polling và trạng thái nhận học viên. Chỉ thử ghi trên cặp QA 52 riêng. Không dùng dữ liệu demo để thử ghi.

### QA 52 · Kết quả trên clone

- PostgreSQL có đủ sáu loại mục tiêu sau V94. Hai bản có cùng tập ID của 70 tin và 4 giáo án trước khi thêm fixture. Backend chạy 36 test MonthlyPlanner và NutritionStrategy. Từng kiểm tra chỉ áp dụng cho đúng lớp đã chạy.
- API dùng cặp QA 52 ACTIVE. Đã xác nhận đề xuất chưa áp dụng trước khi học viên chấp nhận, retry không trùng, một phiên bản sau duyệt. Lịch hẹn có nhận, từ chối, đề xuất đổi và chấp nhận đổi, đối chiếu 17 giờ Việt Nam. PNG tải lại đúng byte và retry trả cùng tin. HLV áp giáo án cá nhân, ghi một buổi ngoài lịch và một bữa, học viên không nhận các bản ghi này.
- Browser mở hai tab demo và hai tài khoản QA. Đã kiểm chương trình và sheet liên kết ở 360×780, 390×844, 430×932, 360×540, 360×400 và 1366×768. Sau đăng nhập lại, kinh nghiệm và trạng thái nhận học viên của HLV QA được giữ, quyền huấn luyện không đổi.
- Từ hồ sơ học viên, route chat mới bỏ qua lịch sử và thay màn khi gửi liên kết. Đã sửa bằng tra đúng kỳ trước khi mở, giữ draft trong route theo phiên và người nhận. Browser xác nhận tin cũ hiện ngay, phản hồi hai chiều, giữ draft qua gửi liên kết, đổi giáo án và gửi giáo án. Ở 360 px bốn ô chia sẻ đã nằm cùng hàng. Phát hiện thêm nút mở tệp và liên kết chìm trên nền tím bên gửi, chuyển sang thẻ sáng.
- Chưa có bằng chứng thiết bị Expo Go thật. Không suy rộng kiểm tra giao diện từ HTTP, kích thước khung hay kết quả CI.

- Kiểm lại hai phía trong Browser. Thẻ tệp và liên kết đọc được. Học viên mở giáo án thấy 07:30 và 17:00. Thu hồi hai số đo trả HTTP 410, giao diện ẩn dữ liệu. Chia sẻ lại chỉ cân nặng hiện đúng 80 kg. Kéo thước 80 → 81,5 → 80 kg và đối chiếu bản ghi sau khi thả.
- Ngày 23 có hẹn lúc 17:00 nhưng lịch tháng báo chưa có lịch. Đã bổ sung nhãn lịch hẹn theo múi giờ, giữ quyền chọn ngày khi lịch hẹn lỗi. Dùng chung tiêu đề điều hướng cho danh sách, yêu cầu và chi tiết lịch hẹn.
- Browser trên 0238003f xác nhận ngày 23 có hẹn, mở lịch sử, hủy có lý do và kiểm tra cả hai lịch tháng. Ngày 25 vẫn có Phở và Squat của HLV. HLV gửi yêu cầu ngày 24 lúc 17:00 trong màn thấp, học viên mở từ chi tiết hội thoại → hồ sơ → lịch hẹn và chấp nhận. Tab người gửi giữ trạng thái chờ do chỉ đọc một lần. Đã bổ sung kiểm tra mỗi 15 giây khi yêu cầu còn chờ, dừng khi có quyết định hoặc lỗi. Giữ version cho lệnh ghi, bỏ số version khỏi thẻ.
- Browser trên f56837e5. Học viên từ chối đề xuất ngày 26. Tab HLV đang mở tự đổi sang Đã từ chối sau khoảng 9 giây, lịch ngày 24 còn nguyên. Lịch sử HLV 20 → 35 buổi, mở hiệp và quay lại giữ 1.888 px. Lúc kiểm tra lại quyền đã lưu tạm, chi tiết thoáng báo thiếu quyền. Đổi sang trạng thái đang tải, vẫn chờ xác minh trước khi hiển thị dữ liệu. Chat chỉ đọc 390 px tự tải từ ngày 16 về ngày 1, 60 tin khác nhau, không cuộn xuống cuối.
- Browser trên 81eb6292 xác nhận mở ba buổi liên tiếp không còn cảnh báo sai. HLV QA gửi đề xuất đổi chỉ tiêu 2.150 kcal, bản hiện tại vẫn 2.100 kcal trong lúc chờ. Bổ sung lối nhận ở Tin nhắn → chi tiết hội thoại → Xem hồ sơ → Mục tiêu dinh dưỡng cho chính học viên có kỳ huấn luyện đang hoạt động. Dùng tiêu đề chung có quay lại cả khi lỗi hoặc đang tải.
