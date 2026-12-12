# M3.1 · Agent ChatGiHiHi · 12/12/2026

Phạm vi CV-09, CV-10 và CV-11. Working tree kế thừa thay đổi trước. Không Git write. Không bật model thật. Không chạm DB dev hoặc tiến trình 8080.

## Nguyên nhân và sửa đổi

- Ước lượng buổi theo cùng giờ có thể chia một buổi thành nhiều phần. PlanRangeGenerationService gắn membership cho draft mới. ScopedPlanEdit giữ offset, đích rõ ràng và kiểm xung đột. [Quy tắc buổi](workout-session-resolution.md).
- Sửa nội dung phải đi qua catalog và validation. PlanIntent, AiAgentConversationService, ScopedPlanEdit, ScopedMealEdit dùng snapshot tách biệt, có kiểm revision. [Bài tập](exercise-catalog-editing.md), [bữa ăn](meal-and-item-editing.md), [tham chiếu](conversation-reference.md).
- Trước đây lỗi thiếu ngày có thể loại toàn bộ phần ăn. NutritionMealPlanService và AiWorkflowCommandService giữ phần đủ điều kiện, AiAgentConversationService kiểm tra lại toàn kỳ sau khi phục hồi. [Giới hạn](generator-recovery.md).
- GET thất bại có thể để thẻ không có cách tải lại. StudentChatbotTabScreen và InlineWorkflowCard sửa khóa tải theo revision, phản hồi sau đổi quyền và thông báo lỗi mạng. [Mobile](mobile-sync.md).

## Bằng chứng

- Backend có AiPlanRangeAcceptIntegrationTest, AgentWorkflowRouterTest, ScopedPlanEditTest. Mobile có chatbotWave6 và workflowDraftPreview.
- [Regression](regression-results.md), [Flow A–E](end-to-end-results.md), [baseline](baseline-comparison.md), [kết quả độc lập](independent-evaluation-results.json), [phân loại](semantic-fallback-readiness.md).
- [Runtime và tương thích](migration-and-compatibility.md), [UAT](device-uat-checklist.md), [bàn giao](m4-implementation-handoff.md).
