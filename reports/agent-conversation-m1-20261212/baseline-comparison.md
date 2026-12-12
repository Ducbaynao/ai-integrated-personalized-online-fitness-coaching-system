# M0 → M1, cùng bộ 49 ca

[Dataset](../../services/backend/src/test/resources/conversation-m0.json) SHA256 2dd03465ca7834e688da124164d8e67a5108bb33f9a55dbda8e07dab4b3467fa. [M0](../agent-conversation-m0-20261212/baseline-results.json) giữ nguyên. [M1 và X10 bổ sung](baseline-results.json). Mỗi ca đọc lại draft qua service, đối chiếu hành vi kỳ vọng, không lấy exit code Maven làm điểm. Cùng đồng hồ 12/12/2026, Asia/Ho_Chi_Minh, tuần từ thứ Hai, JVM UTC. Các lượt step ≤ 0 dựng fixture, linked là số thứ tự draft trong conversation độc lập. route none có thể là xử lý sớm, không phải mất liên kết nếu linked còn đúng.

| Phép đo | M0 | M1 |
|---|---:|---:|
| PASS |10/49|43/49|
| FAIL |36/49|3/49|
| BLOCKED |3/49|3/49|
| 14 ngày và combined |3/8|8/8|
| Hỏi lại kỳ đã biết |4/8|0/8|
| Thời gian T |2/14|14/14|
| Follow-up X1–12 |3/12|10/12|
| Chuỗi A–D |0/4|3/4|

- BLOCKED → PASS (2) — P1, P4
- FAIL → PASS (32) — P2, P3, P5, P6, P8, A, B, C, T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T14, X1, X4, X5, X6, X7, X9, X11, X12, X18, C03, C04, C05
- PASS → PASS (9) — P7, T12, T13, X2, X3, X15, X17, F14, F28
- FAIL → BLOCKED (1) — D
- FAIL → FAIL (3) — X8, X13, X14
- PASS → BLOCKED (1) — X10
- BLOCKED → BLOCKED (1) — X16

Không có PASS → FAIL. X10 chuyển từ PASS sang BLOCKED ở replay nguyên bản. Setup “Thêm thực đơn vào giáo án này” không còn gây tạo nhầm PLAN_DAY_PATCH. Thử riêng với yêu cầu tạo lịch 7 ngày từ mai, xác nhận 2 draft trước câu trả lời, nhận WF_AMBIGUOUS_DRAFT_TARGET, cả hai revision giữ nguyên. Không cộng kết quả này vào điểm chính.

A một draft rev 1–5, combined, WEIGHT_LOSS, 14–27/12, endExclusive 28/12, HOME, DUMBBELL 2 × 5 kg, 4 buổi/tuần. B phục hồi sau FAILED có chủ đích, không tạo draft mới. C giữ cùng draft, thêm yêu cầu ăn, kiêng hải sản và giờ ưu tiên 18:00. C chấm mức context theo dataset, chưa sinh/xác thực thực đơn thật. D khôi phục đúng draft sau câu hỏi xen ngang và đổi sang 14/12, nhưng simulated không trả lời được câu kiến thức. T9 hỏi lại cuối tuần. C05 nhận 18:00 khi chưa có danh sách buổi. X18 tạo đúng draft mới và bảo toàn tần suất draft cũ.

M2 xử lý X13, X14 và đánh giá D với mock tri thức có bằng chứng. X8 cần chỉnh đúng buổi ở M3. X16 chỉ kiểm route, mock dinh dưỡng tắt. Không đổi kỳ vọng, không suy tỷ lệ sản phẩm thật hay chất lượng model. 95 turn ghi nhận 0 modelCalls. Có 13 request generator cục bộ, bao gồm setup và lỗi chủ đích. Các turn không tạo receipt ACCEPT. Không đo trực tiếp mọi bảng domain.
