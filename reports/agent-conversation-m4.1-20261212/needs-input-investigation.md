# Điều tra NEEDS_INPUT

Hai lần đầu m41-ad và m41-flows tái hiện trên HTTP. Cùng prompt, thiết bị và xác nhận không hạn chế. Với workout COMPLETED ngày 04/01/2026 trước khi sinh, cả 7, 14, 28 ngày đều HTTP 200 nhưng revision 2 NEEDS_INPUT. Cả ba trả duy nhất WF22_PROLONGED_INACTIVITY_GUIDANCE_REQUIRED. Khi ghi lịch sử ngay trước Apply, cùng chuỗi qua.

Progress Engine phân loại PROLONGED_INACTIVITY. PlanRangeDomainValidator yêu cầu hướng dẫn tái thích nghi. Stub sinh lịch không đưa hướng dẫn vào metadata. Đây là yêu cầu hợp lệ, thiếu nội dung của đề xuất. PlanRangeGenerationService nay gắn hướng dẫn rõ ràng vào limitations trước validation và giữ qua revision. InlineWorkflowCard hiển thị một dòng. Không sửa validator hay giới hạn 3 buổi/tuần và 3 hiệp/bài khi gián đoạn kéo dài.

historyMatrix dùng cùng câu tăng cơ 7 ngày, cùng hồ sơ và nutrition target nền. Tất cả ban đầu có một thông tin chờ, PROVIDE_RANGE_PREFERENCES. Sau cung cấp thông tin, context READY và một lần sinh mỗi ca.

|Ca|Khác biệt|Kết quả sau clarify|
|---|---|---|
|A|Không có lịch|DRAFT_READY|
|B|Lịch tập|DRAFT_READY|
|C|Lịch ăn|DRAFT_READY|
|D|Cả tập và ăn|DRAFT_READY|
|E|Workout log COMPLETED cũ|DRAFT_READY có hướng dẫn|
|F|Meal và Food Log|DRAFT_READY|
|G|Đã Apply template|DRAFT_READY|
|H|Ba template|DRAFT_READY|
|I|Một bản nháp đang chờ ở conversation khác|DRAFT_READY|
|J|Khai báo hạn chế vận động|NEEDS_INPUT với WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW|
|K|Lịch, log, template, lựa chọn active, draft khác|DRAFT_READY có hướng dẫn|

GET tháng, kho, active-selection trước và sau bằng nhau. Kiểm số Food Log và trạng thái log đã hoàn thành. Xem history-trace.txt. Ca A là tài khoản không lịch đã có mục tiêu nền, không đại diện tài khoản chưa onboarding. Ca I không thay cho X10 cùng conversation. Nguyên nhân generator lịch sử M0 vẫn UNKNOWN.
