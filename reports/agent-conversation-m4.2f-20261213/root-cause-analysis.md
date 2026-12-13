# Tách đường chạy và bằng chứng

Spring AiAgentConversationService đọc lịch sử có giới hạn và PlanIntent.parse. Nhánh Hybrid chỉ có profile semantic-qa, mode khác OFF, workflowDraftService và intent. loadOpenDraftIds, PendingPlan.load ràng buộc người thực hiện, cuộc trò chuyện, subject, kỳ và thời gian. Một draft duy nhất mới được đọc qua workflowDraftService.getDraft. HybridPlan.interpret có guard READ/CANCEL/RESUME và ngân sách riêng. HybridHttpProvider chỉ cho loopback. FastAPI internal_interpretation.interpret yêu cầu môi trường qa và synthetic_interpreter. SHADOW bỏ kết quả. Backend vẫn quyết định workflow, quyền, kiểm revision và tạo draft. Không có đường từ sealed hoặc scoring41 đến workflow.

Đường V4.1 tách biệt. runner41.canonical chỉ có message, pending, domain và version. scoring41.prepare/route21 gọi adaptive21.route. inspect_answer → fields._inspect → projection → combine21 → grade. Cờ hỏi mô phỏng không chứng minh người dùng đã nhận câu hỏi. Cụm “mức” dưới đây là rủi ro nếu dùng kết quả, chưa xác nhận sự cố production. Đối chiếu [ma trận gốc](../agent-conversation-m4.2e-v41-live-20261213/live-case-matrix.md).

|Ca|Cần hiểu|Quan sát và vị trí|Mức|Sửa QA và phép thử|
|---|---|---|---|---|
|02|quay lại tập nhẹ tuần tới|B RESUME, inspect_answer loại return do evidence|cao|extract phân biệt hoạt động với draft, replay kiểm 3 slot|
|10|kiến thức duy trì|B READ, fields loại explicitAction, cờ hỏi thừa|vừa|READ độc lập, chuỗi 5/9|
|01|ba tối, đôi tạ|B thiếu count, nhãn HOME không chắc từ nơi cất tạ, grade|vừa|test_topic_and_location giữ 2, không suy HOME|
|04|tăng ca thứ tư|B có weekday, status xung đột tại inspect_answer|cao|AVAILABILITY và hỏi, test_pending_and_observation|
|18|buổi 2 lúc 6h|route21 CONTEXT, A chỉ giờ, B có cả hai, grade đòi WORKOUT|cao|SESSION, chuỗi 5|
|17|ăn chay, hỏi đơn vị|B thiếu vegetarian, thời lượng bị lọc tại projection|vừa|MEALS, chuỗi 9|
|21|chỉ buổi cuối|route21 CONTEXT bỏ last của B|cao|cấm WEEK, test_outcomes|
|20|bỏ thứ ba|B hai thứ, combine21 mất Thursday của A|cao|negative theo giá trị, test_local|
|26|giảm cơm trưa|B UPDATE nhưng không khớp lunch sau kiểm, route21 CONTEXT|cao|DISH và giữ tối, test_scope|
|28|12:35 cho đối tượng cũ|canonical thiếu antecedent dù B có giờ|cao|chuỗi 7 và hỏi target nếu độc lập|
|31|bỏ phô mai đúng bữa|canonical thiếu ngày 2 và sáng, projection không phục hồi được|cao|giữ phủ định, thiếu liên kết vẫn hỏi, cần replay có lịch sử|
|32|ngày cuối|canonical không đủ target|cao|DAY LAST, chuỗi 11 kiểm chọn đích, chưa có replay thật của đại từ|
|40|hai tuần tránh Chủ nhật|projection giữ 14, chưa giải quyết mốc cuối tháng|vừa|giữ 14 và rest, hỏi ngày, test_outcomes|
|39|trưa ngày 4 120g đậu|route21 CONTEXT, B WORKOUT, không khớp lunch|cao|chuỗi 7 kiểm món, ngày, lượng|
|38|quay lại sau nghỉ, tránh chạy nhảy|inspect_answer loại restriction và inactivity, không thể tách lỗi prompt với model|cao|test_outcomes giữ giới hạn|
|45|tiếp tục đề xuất|runner41 generation HTTP 400, không có prediction|chặn|[đối chiếu digest](qa45-http400-investigation.md), test_diagnostics|

Giới hạn thật trong source là parser không phải bộ hiểu hội thoại tổng quát và PendingPlan chỉ cung cấp context giới hạn. Không có trace runtime cho từng ca. Lỗi combine21, grade và HTTP 400 trong QA không chứng minh production đã mutation hay trả lời sai.
