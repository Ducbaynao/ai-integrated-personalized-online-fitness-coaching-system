# Spring HTTP Flow A–E

AiPlanRangeAcceptIntegrationTest chạy RANDOM_PORT với Java HttpClient, JWT HS256 ký cho user vừa tạo, role STUDENT, PostgreSQL 18 Testcontainers và Flyway trên DB cô lập. Không bỏ qua authorization. Tài khoản, catalog và lịch sử seed bằng JDBC. Các lượt chat, GET, clarify, decision, template, PUT tháng, Apply và GET hai tháng đi qua Spring HTTP. Không mock câu trả lời cuối workflow. Stub HTTP thay generator tập. Meal provider được điều khiển ở biên proposeAndCompute và gọi NutritionMealPlanService.revalidateEditedDraft thật, kể cả A và D. Kiến thức C là fixture. Không có cuộc gọi model thật.

|Flow|Chuỗi trên cùng một draft|Kết quả|
|---|---|---|
|A|Giảm cân 2 tuần, bắt đầu tuần sau, tại nhà, hai tạ 5kg, 4 buổi/tuần, xác nhận không hạn chế. Sửa giờ toàn lịch, buổi đầu, món ngày 3. ACCEPT, mở kho, Apply, GET 14 ngày.|PASS. Kiểm một ID, revision tăng, 4 buổi mỗi tuần, giờ, món. Slot tạ và địa điểm còn có assertion trực tiếp ở flowA service.|
|B|Thất bại phần ăn → GET NEEDS_INPUT → retry cùng operationKey → giữ nguyên 7 ngày tập → 07:30 → Save và mở lại.|PASS. Không tạo lại turn khi retry.|
|C|Squat → tiếp tục đúng ID → buổi thứ hai 06:00 → Protein → bữa tối ngày 2 19:00 → GET.|PASS. Hai revision thay đổi, không đổi tập qua lượt ăn.|
|D|7, 14, 28 ngày × log COMPLETED trước sinh hoặc trước Apply. Tạo lịch trùng ngày 29 và lịch ngoài phạm vi ngày 12. Save và Apply mỗi lệnh gọi hai lần cùng key. GET tháng 1 và tháng 2/2027.|PASS 6 biến thể. Đọc từng ngày, 19:00 buổi đầu, 18:00 các buổi còn lại, 12:45 và 20:00 bữa ăn. Kiểm ngày 3 có gà, ngày khác giữ Rice, Beans. Log còn COMPLETED.|
|E|Hai client GET cùng draft, A clarify, B stale 409, tài khoản khác GET 403. B hủy khi A đang retry tại latch. Xác nhận validator hoàn thành sau khi nhả latch, GET CANCELLED.|PASS. Trả BLOCKED/CANCELLED, không nutritionPlan mới hoặc template.|

[Trace HTTP đã lọc](http-trace.txt) giữ nhãn, method, path, mã HTTP, UUID fixture, revision, trạng thái và reason. Dấu - hoặc -1 là trường không có tại cấp JSON đó. Dữ liệu response khác được assert trong test thay vì chép vào báo cáo. Không token, không nội dung chat. Cùng nhãn là cùng trường hợp, E-A và E-B là hai client cùng chủ thể. [Đối chứng lịch sử](history-trace.txt).
