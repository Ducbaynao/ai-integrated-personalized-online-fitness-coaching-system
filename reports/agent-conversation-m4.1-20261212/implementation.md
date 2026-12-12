# M4.1 · CV-12 · 12/12/2026

Thực hiện QA tích hợp trong working tree kế thừa 133 mục thay đổi. Không cập nhật môi trường 8080, không thay bundle điện thoại, không Git write. Không mở CV mới. CV-12 IN_REVIEW.

## Phát hiện và thay đổi

1. Lịch sử có gián đoạn dài yêu cầu hướng dẫn trong đề xuất. Bổ sung ở PlanRangeGenerationService trước khi kiểm tra và hiển thị một lần trên InlineWorkflowCard. Không giảm kiểm tra an toàn. [Ma trận lịch sử](needs-input-investigation.md).
2. Tạo HttpStructuredIntentClassifier và tuyến FastAPI nội bộ có kiểm khóa riêng, mặc định tắt. AiAgentConversationService kiểm quyền sau phân loại trước thao tác kế. [Phạm vi](semantic-classifier-integration.md).
3. Hủy giữa lượt đã chặn ghi muộn nhưng trả PROCESSING_ERROR. Khi catch AiRunLifecycleConflictException, đọc lại qua service có kiểm quyền và phân biệt CANCELLED, revision đổi và lỗi khác. [HTTP](http-end-to-end.md).
4. Sửa parser PlanIntent cho yêu cầu nghỉ ngày cụ thể. PlanTime loại số thứ tự của buổi, tuần, ngày hoặc bản khỏi lịch thứ trong tuần. Câu thay hàng loạt chưa đủ căn cứ hoặc khẩu phần không quy đổi được yêu cầu làm rõ. Đổi món có số g/ml rõ ràng cập nhật lượng và đơn vị trước validator. [Rủi ro còn lại](known-issues.md).
5. Mở rộng phục hồi ngày ăn rời rạc với một lần gọi trên khoảng tối thiểu, giữ ngày hợp lệ ở giữa. [Recovery](generator-recovery.md).
6. Mở rộng hợp đồng public cho draft GET, PATCH, clarify, decision, summary và 202. [Mobile](api-mobile-contract.md).

7. Regression Backend phát hiện hai ca AiPlanDayPatchIntegrationTest. Khi có nhiều draft, ngày trong lệnh thêm bài bị coi là câu trả lời cho draft mở. AgentWorkflowRouter và AiAgentConversationService ưu tiên lệnh thêm bài có mốc ngày rõ. Vẫn hỏi lại khi chỉ có ngày. Cả hai ca đã chạy lại thành công.

## Bằng chứng

- [Kiến trúc](architecture-readiness.md) · [C01–C16](acceptance-matrix-c01-c16.md) · [Regression](regression-results.md)
- [So sánh](baseline-comparison.md) · [Hai nhóm đánh giá](independent-evaluation-results.json) · [Candidate](candidate-and-rollback.md)
- [Bàn giao CV-13](cv13-implementation-handoff.md). Không suy chất lượng model hoặc UAT từ kiểm thử offline.
