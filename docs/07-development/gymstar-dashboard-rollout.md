# GymStar · Kế hoạch triển khai trang chủ và chuyển giáo án

Ngày 20/12/2026 · Nhánh làm việc codex/personalization-calendar. Tài liệu này phân biệt mục tiêu đã thống nhất, quyết định triển khai và bằng chứng kiểm thử. Danh sách dưới đây là phạm vi kế hoạch, chưa phải biên bản nghiệm thu.

## Học viên đăng ký trở thành HLV

- Khi chờ duyệt, học viên vẫn tập với HLV hiện tại. Khi duyệt thành công, hệ thống kết thúc quan hệ đang hoạt động hoặc tạm dừng, thu hồi quyền chia sẻ, đóng yêu cầu và lời mời đang chờ ở phía học viên và chuyển về tự tập. Các thay đổi này cùng giao dịch với quyết định duyệt.
- Người đã được duyệt làm HLV không thể nhận HLV khác. Hồ sơ cá nhân, số đo, lịch ăn và tập, ngày đã tập, kho giáo án và giáo án đã chọn vẫn được giữ nguyên.

- Bắt đầu bằng hồ sơ học viên. Từ tab Cá nhân, chọn Trở thành HLV. Tạo hồ sơ chuyên môn và gửi đơn vẫn giữ không gian cá nhân. Chỉ khi máy chủ trả về `canCoach` mới mở thêm Huấn luyện.
- Tài khoản HLV cũ thiếu hồ sơ học viên được hướng dẫn hoàn thiện thông tin khi vào ứng dụng. Có thể tạo hồ sơ với các trường tùy chọn để trống. Không tự điền dữ liệu thể chất hay cấp lại vai trò đã bị thu hồi.
- Hai chế độ trên trang chủ dùng chung tài khoản. Lịch của tôi và số đo luôn thuộc về chính chủ. Lịch học viên và lịch sử xác nhận cần quyền chia sẻ tương ứng.
- Kiểm thử local với học viên có lịch hai buổi, một ngày đã tập và hai số đo. Qua API nộp đơn với ảnh kiểm thử và duyệt bằng tài khoản quản trị QA tạm thời. So sánh hồ sơ, lịch tháng, kết quả ngày và số đo trước và sau duyệt. Thử thêm số đo, sửa lịch riêng, gửi đề xuất cho học viên thứ hai và kiểm tra quyền xem lịch sử.

## EXP

Quy tắc này thay thế cửa sổ ghi bù bảy ngày của V103. Từ khi triển khai, học viên chỉ xác nhận hoặc hoàn tác ngày có lịch tập hôm nay theo múi giờ hồ sơ. Ngày đã qua bị khóa. HLV không thể ghi thay hoặc xem EXP của học viên.

- Mỗi ngày được 10 EXP nếu phiên bản cuối cùng trong `fitness.daily_workout_checkins` là `DONE`. Nhiều buổi cùng ngày chỉ được tính một lần. Hoàn tác trước khi hết ngày hủy điểm chờ. Lịch dự kiến, nhật ký chi tiết và phản hồi AI không tự tạo EXP.
- Máy chủ chốt khi ngày đã qua trong múi giờ hồ sơ và đã đến mốc kết thúc ngày lưu lúc xác nhận. Đổi múi giờ không làm mốc này đến sớm hơn. Ứng dụng dùng `nextRolloverAt` để tải lại dữ liệu, không tự cộng điểm sau 24 giờ.
- V105 cộng bù một lần cho mọi ngày đã qua có xác nhận hợp lệ, kể cả xác nhận cũ được gộp từ V102. Điểm này có trong lịch sử với `backfill=true`. Không gửi thông báo cho các hạng đã đạt trước đợt triển khai.
- Khi bật tác vụ EXP, máy chủ quét lúc khởi động và mỗi phút. Đọc tổng điểm, lịch sử hoặc sự kiện lên hạng cũng xử lý ngày còn tồn. Khi qua nhiều mốc, mỗi hạng mới có một sự kiện theo thứ tự đạt được. Đánh dấu đã xem theo [hợp đồng API](../05-api/README.md#personal-exp).
- Nghỉ tập, đổi giáo án hay đổi HLV đều giữ nguyên điểm. Hạng cao nhất vẫn tích lũy EXP.

| Hạng | Tổng EXP tối thiểu | Số ngày được tính |
| --- | ---: | ---: |
| Đồng | 0 | 0 |
| Bạc | 100 | 10 |
| Vàng | 300 | 30 |
| Bạch kim | 600 | 60 |
| Kim cương | 1.200 | 120 |
| Huyền thoại | 2.400 | 240 |

## V103 · Xác nhận theo ngày trước khi có EXP

Phần này thay thế quy tắc xác nhận từng buổi của V102 bên dưới. Triển khai backend và cập nhật ứng dụng cùng đợt vì đường dẫn và cấu trúc phản hồi đã thay đổi.

- Học viên có lịch tập xác nhận một lần cho ngày hôm nay hoặc bảy ngày liền trước, tính theo múi giờ hồ sơ. Được tập sớm và hoàn tác trong cùng cửa sổ. Ngày nghỉ không góp vào mẫu số. Chưa xác nhận không có nghĩa là vắng tập.
- GET `/api/v1/planner/daily-checkins` trả một dòng cho mỗi ngày có lịch, kèm danh sách buổi. POST nhận `day`, `revision`, `result` và `commandId`. Kết quả hợp lệ là `DONE` hoặc `UNCONFIRMED`. Học viên chỉ ghi cho chính mình. HLV xem theo quyền kế hoạch và lịch sử, không xác nhận thay.
- V103 giữ bảng V102. Trong từng buổi chỉ xét bản ghi mới nhất, sau đó gộp các buổi còn trạng thái DONE theo học viên và ngày. Giữ thời điểm đầu tiên còn hiệu lực. Mỗi lần thay đổi sau chuyển đổi tạo một phiên bản mới theo ngày. Không tạo nhật ký thực hiện hoặc đánh dấu mọi bài tập đã xong.
- Đã kiểm tra trên PostgreSQL local, hai tài khoản QA qua Expo Web và API. Kiểm tra ba buổi trong hai ngày, hoàn tác, ghi bù, thu hồi và cấp lại quyền, chuyển giáo án qua tháng, hủy và giữ ngày đã tập. Chưa kiểm tra rung và nhận push trên thiết bị thật.

## Kế hoạch ban đầu và lịch sử V102

### Trải nghiệm ban đầu

- Học viên mở ứng dụng biết việc tiếp theo. Tài khoản mới có lời chào, lựa chọn buổi đầu tiên, ghi mốc cân nặng, kết nối HLV, lên thực đơn. Nếu đã theo HLV ưu tiên đề xuất và liên hệ HLV. Dữ liệu thiếu được biểu diễn bằng hành động, không tạo số giả. Một lần cân là một mốc. Nhiều mốc mới cho thấy xu hướng.
- Khi đã có lịch, ưu tiên buổi đang diễn ra, cần xác nhận hoặc tiếp theo. Giữ cân nặng, tiến độ tuần, lịch tháng, chọn ngày, timeline ăn và tập, mốc hiện tại. Thu gọn hoạt động đã qua, cho mở lại. Phân biệt ngày trống, nghỉ theo kế hoạch, tải lỗi và chưa có lịch.
- HLV mới có lối vào QR, công cụ, kho giáo án và hồ sơ ngay cả khi hoãn tạo hồ sơ tập cá nhân. Nếu chưa đủ quyền thì chỉ dẫn xác minh. HLV đang dạy xem học viên, phản hồi cần xử lý, tổng quan lịch và xác nhận trong ngày, hoạt động gần đây. Người có cả hai hồ sơ chuyển Huấn luyện / Cá nhân, ghi nhớ theo tài khoản. Không đưa lịch hẹn, quản lý nhật ký ăn hay màn tập chi tiết mới vào phạm vi.
- Học viên tự báo cáo Đã tập hoặc Bỏ qua với một lần chạm. Cho hoàn tác, ghi bù. Khi qua giờ kết thúc thì chủ động hỏi. Khi chưa trả lời giữ Chưa xác nhận. HLV chỉ đọc trong phạm vi cho phép. Kết quả có thể dùng cho tiến độ tuần, không chứng minh số hiệp thực hiện, thời lượng hay hiệu suất thực tế.
- Giáo án thay thế mặc định ngày mai, lịch đầu tiên có thể bắt đầu hôm nay. Chọn mốc tương lai thì giữ đến hết hôm trước. Thay cả ngày nghỉ trong khoảng mới. Gỡ phần đuôi của giáo án cũ sau mốc chuyển, giữ phần độc lập ngoài khoảng. Không khôi phục đuôi cũ khi giáo án mới hết hạn. Một giáo án có hiệu lực mỗi thời điểm. Phân biệt Đang dùng và Sắp áp dụng. Chuyển tự động theo ngày. Đổi hoặc hủy kế hoạch tương lai cần xem trước ảnh hưởng.
- Giữ tông tím, xanh mint, cam cho bữa ăn. Thanh dưới có nhãn, thao tác chính nổi bật, vùng chạm đủ lớn. Chuông lắc ngắn khi có tin mới, số chưa đọc, xem nhanh tối đa ba tin, xem tất cả, lọc, đánh dấu tất cả đã đọc, bánh răng trên đầu. Tùy chọn tách nhắc trong app và thông báo đẩy. Chọn loại rồi xác nhận múi giờ, giờ yên tĩnh, xin quyền khi bật. Ẩn hẹn. Giữ thông tin gửi trong chi tiết phụ.
- Sau khi có dữ liệu thật mới làm chuỗi tuần, huy hiệu, tổng kết và nhắc xác nhận. Hỗ trợ giảm chuyển động. Chỉ chúc mừng khi sự kiện mới thành công. AI gợi ý theo ngữ cảnh, người dùng vẫn quyết định.

## Trình tự triển khai và tiêu chí hoàn thành

### G1 · Bảo vệ lịch và chuyển giao

1. Rà các đường áp dụng trong MonthlyPlannerService, PersonalScheduleReplacementService và Kho giáo án. Tách mốc chọn khỏi ngày tập đầu. Dùng ngày địa phương và khoảng có đầu, không bao gồm ngày kết thúc. Tính đồng nhất cho mẫu thường, mẫu có ngày, mẫu nhận từ HLV và mẫu được tạo từ AI khi cùng đi qua kho.
2. Khóa theo chủ lịch, so phiên bản và mã lệnh. Giới hạn thao tác gỡ của cả lịch cá nhân lẫn buổi đã lập. Bảo vệ quá khứ, phần trước ngày chuyển, buổi đã thực hiện hoặc xác nhận. Nếu không thể thay an toàn thì từ chối cả thao tác và hướng dẫn chọn mốc sau. Không xóa mẫu gốc, lịch sử, số đo hoặc log.
3. Ví dụ A đến 15/02, chọn B từ 01/01 trong 14 ngày. Ngày 31/12 giữ A, 01–14/01 theo B kể cả ngày nghỉ, 15/01 không tự quay lại A. Đổi tiếp C, áp dụng lại cùng mẫu, ranh giới tháng/năm, ngày 29/02, ngày 31, hai thiết bị và lệch múi giờ đều phải có ca kiểm tra.

### G2 · Ghi nhận một chạm

1. Xác định từng buổi bằng chủ lịch, ngày, nguồn và định danh buổi. Tách bài rời và nhóm nhiều bài cùng buổi. Không dùng tên bài làm khóa. Mẫu sao chép không chứa kết quả. Kết quả được lưu bền vững. Hoàn tác có dấu vết và chống gửi trùng.
2. Backend kiểm tra chủ sở hữu, thời điểm bắt đầu và phiên bản khi ghi. Chặn học viên khác, HLV ghi hộ, buổi đã bị thay và buổi tương lai. Đọc HLV qua kiểm tra quan hệ đang hiệu lực. Không suy diễn hoàn thành cho buổi cần chuyên môn giám sát. Nếu có log thực hiện thật, ưu tiên log và tránh đếm đôi.
3. Kiểm thử hai buổi cùng ngày, qua nửa đêm, hôm trước ghi bù, đổi giáo án, hoàn tác, cạnh tranh, mất kết nối và chuyển tài khoản. Không mở lại quyền sửa ngày đã khóa.

### G3 · Trang chủ học viên

1. Kết nối API với bộ nhớ đệm theo người, vai trò, ngày. Cập nhật thẻ, chi tiết ngày và tuần sau khi máy chủ xác nhận. Lỗi giữ dữ liệu hợp lệ kèm Thử lại. Không nhầm lỗi mạng với số 0.
2. Kiểm tra người mới, có lịch chưa cân, đang tập, đã tập, bỏ qua, trống, ngày tương lai và nhiều buổi. Tử số chỉ đếm đã tập. Mẫu số là số buổi theo lịch hợp lệ. Chưa có buổi thì không vẽ thanh rỗng.
3. Giữ đường đến lịch đầy đủ và chi tiết buổi. Xử lý màn thấp, tên dài, cỡ chữ, thứ tự đọc và nhấn nhanh nhiều lần.

### G4 · Trang chủ huấn luyện

1. Phân biệt vai trò phiên và hồ sơ cá nhân bên trong khu vực dùng chung. HLV chưa có hồ sơ cá nhân chọn Để sau vẫn có nội dung. Nút quản lý học viên phải tới đúng màn.
2. Tận dụng nguồn danh sách HLV có quyền, giới hạn truy vấn, tránh tải lịch từng người khi danh sách dài. Mỗi hàng phản hồi mở đúng người. Tách số học viên khỏi số buổi. Hiển thị thiếu dữ liệu rõ ràng. Thu hồi quyền phải làm mất dữ liệu học viên trên màn.
3. Kiểm tra đủ và thiếu điều kiện, 0/1/nhiều học viên, đổi hồ sơ liên tiếp, quyền hết hạn. Không lộ dữ liệu giữa tài khoản.

### G5 · Thông báo

1. Thống nhất khóa cache chuông, xem nhanh và hộp thư. Đọc tất cả phải bao gồm trang chưa tải và bảo toàn tin mới đến sau mốc thao tác. Không ghi đọc khi chỉ mở bảng xem nhanh.
2. Thay nút cuối danh sách bằng cài đặt trên đầu. Mỗi loại push giữ cấu hình riêng, tắt được khi thiết bị không cấp quyền. Thông báo trong ứng dụng hoạt động độc lập.
3. Kiểm tra 0, 1, trên 20, 99+, hai thiết bị, tin mới trong lúc mở danh sách, mất mạng, đổi vai trò, giờ yên tĩnh qua đêm, từ chối quyền và web không nhận push.

### G6 · Đánh giá lại và mở rộng

- So với bản mẫu 7 trạng thái. Kiểm tra 360, 390, 430 px, màn thấp và web rộng. Xem ảnh thật từng trạng thái, bỏ phần trùng và hiệu ứng thừa. Chỉ ôn lại thành tích từ dữ liệu đã xác nhận, tôn trọng tuần nghỉ. Dấu tích tháng là phần mở rộng sau chi tiết ngày.
- Kiểm tra TypeScript, Jest, ESLint cho phần sửa, Maven, Flyway trên PostgreSQL cô lập, tích hợp phân quyền, hợp đồng API và git diff --check. Tách kiểm thử web mô phỏng khỏi kiểm thử thiết bị và API thật. Không tự động cập nhật CSDL dùng chung.
- Phát hành backend trước mobile. Khi cần lùi phiên bản, giữ dữ liệu lịch sử, tắt đường ghi mới, không hạ schema bằng cách xóa bảng. Không chạy lại thao tác ghi đè đã thực hiện.

## Bản đã triển khai ngày 20/12/2026

| Giai đoạn | Hành vi đã có trong mã | Điểm cần lưu ý |
| --- | --- | --- |
| G1 | Kho giáo án hiển thị khoảng hiệu lực, cho chọn ngày chuyển, áp dụng lại và hủy lựa chọn tương lai mới nhất. Dữ liệu lịch đã gắn với từng ngày, không cần tác vụ chuyển giáo án lúc nửa đêm. | Khi đổi giáo án đang dùng, mặc định chuyển ngày mai. Nếu mở lại chính giáo án đã hẹn áp dụng thì giữ mốc đã chọn. Hủy chỉ gỡ phần đã lên kế hoạch, không phục hồi phần lịch cũ từng bị thay. |
| G2 | V102 lưu lịch sử tự xác nhận. API nhận mã buổi, ngày địa phương, phiên bản lịch, phiên bản xác nhận và mã lệnh. Đã tập, Bỏ qua và Hoàn tác đều kiểm tra phiên bản. | Buổi phải có giờ bắt đầu hợp lệ. Buổi yêu cầu giám sát hoặc có log thực hiện đi theo luồng thực hiện sẵn có. HLV cần quyền xem cả kế hoạch và lịch sử. |
| G3 | Trang chủ có lối bắt đầu khi chưa có dữ liệu, chuyển sang đề xuất khi đã có HLV. Có thẻ buổi ưu tiên, xác nhận, tiến độ tuần, ghi cân nặng, chọn ngày và mở lại hoạt động đã qua. | Chỉ đánh dấu ngày đã tập đủ khi mọi buổi hợp lệ trong ngày đều đã tập. Dấu tích có trên lịch tháng ở trang chủ và lịch cá nhân. Học viên có thể ghi bù từ tuần hoặc ngày. |
| G4 | HLV có trang riêng, mã QR, lời mời đến, công cụ, số buổi trong ngày và kết quả tuần theo học viên. Tài khoản kép có thể chuyển chế độ và lưu lựa chọn trên thiết bị. | Mỗi nhóm tối đa 6 liên hệ. Số buổi tính theo nhóm đang xem và phần có quyền đọc. Hàng thiếu dữ liệu được ghi rõ. Hoạt động gần đây lấy tối đa 3 xác nhận có mốc thời gian trong tuần. |
| G5 | Chuông có chuyển động ngắn, xem nhanh 3 tin, xem tất cả, lọc, đánh dấu tất cả đã đọc và mở cài đặt. Tùy chọn đẩy theo loại có giờ yên tĩnh, múi giờ, thao tác bật hoặc tắt riêng. | Đánh dấu đã đọc lấy mốc của tin mới nhất đang hiển thị. Tin đến sau mốc vẫn giữ nguyên. Các loại lịch hẹn không xuất hiện trong giao diện mới. |
| G6 | Thẻ chuyển tông mint sau khi máy chủ ghi nhận. Tiến độ tính từ số buổi đã tập. Thẻ thành tích xem tối đa 4 tuần liên tiếp, bắt đầu hiện từ 2 tuần tập đủ. | Chưa có bộ huy hiệu lưu dài hạn hoặc tác vụ gửi push mới sau mỗi buổi. Lời nhắc xác nhận hiện trong ứng dụng. Lối vào trợ lý dùng chức năng sẵn có. |

### Ví dụ nghiệm thu khi chuyển giáo án

Giả sử hôm nay là 20/12, giáo án A đang áp dụng đến 15/02 và người dùng chọn B từ 01/01 trong 14 ngày.

| Mốc | Kết quả |
| --- | --- |
| 20–31/12 | Giữ lịch như trước và giữ các xác nhận. Nếu dùng ngày mặc định 21/12 thay cho 01/01 thì lịch mới bắt đầu từ 21/12. |
| 01–14/01 | B thay lịch trong khoảng đã xác nhận. Ngày nghỉ của B cũng thay nội dung cũ. Gặp buổi đã bắt đầu cần bảo vệ thì thao tác bị từ chối và người dùng cần chọn mốc muộn hơn. |
| Từ 15/01 | Không tự quay lại A. Giữ các mục cá nhân độc lập bên ngoài phạm vi thay thế. |
| Hủy B trước 01/01 | B được gỡ. Phần A trước 01/01 vẫn còn. Đuôi A không tự xuất hiện lại. Muốn tiếp tục A, áp dụng lại mẫu và chọn ngày. |

### Kiểm chứng

- 148 ca backend đạt trong 4 lớp kiểm thử, tính theo lần chạy cuối của từng lớp. MonthlyPlannerIntegrationTest có 46 ca, MonthlyPlannerApplyEndToEndIntegrationTest có 12, ScheduleProposalIntegrationTest có 61 và ChatNotificationIntegrationTest có 29. Maven dùng thư mục build tách riêng để tránh lớp biên dịch cũ trong target. PostgreSQL 18 tạm qua Testcontainers và Flyway áp dụng đến V102. Có ca HTTP qua MockMvc cho ghi bù, gửi trùng, hoàn tác, từ chối ghi chéo tài khoản và kiểm tra không tạo log chi tiết.
- 342 ca Jest đạt trong 42 bộ kiểm thử liên quan. TypeScript toàn ứng dụng, ESLint theo danh sách tệp liên quan, OpenAPI và git diff --check đều đạt. Không suy rộng kết quả sang toàn bộ kiểm thử của kho mã.
- Expo Web chạy trên Chromium với phản hồi API giả lập và đồng hồ tiến theo thời gian. Đã mở các trạng thái mới, có HLV, có lịch, nhiều buổi, chuỗi tuần, lỗi tải kết quả, HLV mới và tài khoản kép ở 360, 390, 430 px. Có thêm màn hình rộng 1.024 px, giảm chuyển động, xem nhanh, hộp thư, giờ yên tĩnh, xác nhận và hoàn tác. Bản xem cục bộ GymStar-Dashboard-Review.html gồm 36 ảnh nhúng, 20 trạng thái, đã kiểm tra mở độc lập.

### Trước khi phát hành

1. Áp dụng migration theo quy trình phát hành trên môi trường kiểm thử riêng, xác minh phiên bản schema, thử chuyển giáo án giữa hai tháng, hủy lựa chọn tương lai và đối chiếu lịch cũ. Chạy lại với hai tài khoản thật dành riêng cho kiểm thử trên cùng backend.
2. Trên iOS và Android, kiểm tra giờ địa phương sát nửa đêm, mất mạng khi đang lưu, quay lại ứng dụng sau giờ kết thúc, cỡ chữ lớn, đọc màn hình và quyền thông báo bị từ chối. Kiểm tra push thực qua thiết bị, cả hai phía của khung giờ yên tĩnh. Kiểm tra thu hồi quyền khi HLV đang xem kết quả và đổi tài khoản trên cùng máy.
3. Theo dõi thời gian đáp ứng khi nhiều HLV đồng thời xem nhóm học viên. Trang chủ tải kết quả theo từng người trong nhóm. Nếu chi phí truy vấn cao, gom theo nhóm ở máy chủ và giữ nguyên kiểm tra quyền riêng của từng người.
4. Phát hành backend trước mobile sau khi các bước trên đạt. Phiên làm việc này chưa triển khai lên hệ thống dùng chung.

### Kiểm thử local ngày 20/12/2026

- Sao lưu PostgreSQL trước khi chạy Flyway từ V96 qua V102. Kiểm tra cả sáu phiên bản thành công và bảng `fitness.workout_checkins` đã tồn tại.
- Dùng hai tài khoản QA trên Expo Web và API thật. Kiểm tra kết nối, cấp quyền, xác nhận, hoàn tác, bỏ qua, thống kê tuần và dấu hoàn thành trên lịch. Ngày có hai buổi chỉ hoàn thành một buổi vẫn chưa được đánh dấu tập đủ.
- Sửa lỗi HTTP 500 do khóa đọc quyền trên PostgreSQL trong giao dịch chỉ đọc. Khi thu hồi quyền, API trả 403 và màn chi tiết HLV tự ẩn kết quả sau khoảng 4 giây trong lần kiểm tra. Cấp lại quyền cho phép xem tiếp.
- Chuyển giáo án từ 01/01/2027 giữ lịch tháng 12. Hủy giáo án mới không khôi phục phần đã bị thay thế. Thử lại trên giao diện với mẫu 01–04/01, áp dụng cho 21–24/12 rồi hủy, đối chiếu với API.
- Kiểm tra chuông, hộp thư, đánh dấu đã đọc và lưu tùy chọn từng nhóm thông báo, khung giờ yên tĩnh. Việc nhận push trên thiết bị thật và các kiểm tra native ở mục trước vẫn cần thực hiện.
- Hai kiểm thử tích hợp backend liên quan và 82 kiểm thử mobile thuộc 8 bộ đều đạt. TypeScript và ESLint đạt trong phạm vi đã chạy.
