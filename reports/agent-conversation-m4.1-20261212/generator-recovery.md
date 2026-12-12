# CV-09 · Phục hồi có giới hạn

NutritionMealPlanService chỉ giữ tập con ngày đã chuẩn hóa nếu không rỗng, không blocker, không unresolved và không yêu cầu hành động. AiWorkflowCommandService lưu snapshot cùng partialRevision. Chỉ thử lại theo yêu cầu, đúng revision, không kèm đổi sở thích. AiAgentConversationService gọi một lần từ ngày thiếu đầu tiên đến hết ngày thiếu cuối cùng, chỉ lấy đúng khóa còn thiếu rồi kiểm toàn kỳ. Giữ nguyên phần tập và ngày hợp lệ nằm giữa hai lỗ hổng. Không commit khi không có kết quả phục hồi hợp lệ. CANCELLED trả BLOCKED/CANCELLED thay vì PROCESSING_ERROR.

|Tình huống|Cách xử lý|Bằng chứng|
|---|---|---|
|Một ngày ăn thiếu|Một ngày|repairsOnlyOneDay 7, 14, 28|
|Thiếu ngày 3 và 5|Một lần yêu cầu 3 ngày, không thay ngày 4|repairsSeparatedDays 7, 14, 28. So sánh toàn bộ các ngày giữ lại|
|Thiếu một ngày tập, ngày trùng, sai thứ tự, ngoài kỳ, giờ tập sai, ngày nghỉ có bài|Từ chối đầu ra|PlanRangeGenerationServiceTest HTTP stub trên 3 độ dài|
|Giờ ăn sai, ngày trống, bữa rỗng|Từ chối trước khi coi đủ kỳ|PlanGenerationGuard.completeMeals|
|Tập đúng, ăn lỗi|Retry phần ăn, không sinh lại tập|httpB|
|Hủy khi đang sửa|Không ghi đè kết quả muộn|httpE, flowE|
|Thiếu nhiều ngày tập hoặc hai phần cùng lỗi|Không khẳng định phục hồi cục bộ|Chưa có đủ ma trận từng độ dài. Cần yêu cầu lại phần lỗi toàn kỳ nếu không xác định được phạm vi an toàn|
|Phần ăn hợp lệ, tập lỗi|Có đường giữ nutritionPlan khi kỳ và nguồn phù hợp|Chưa đủ bằng chứng HTTP cho mọi tổ hợp|

Không tăng deadline, token hay retry. Không tạo giờ, món hoặc bài để lấp chỗ trống. Chưa có dữ liệu mới để kết luận nguyên nhân lỗi lịch sử của generator.
