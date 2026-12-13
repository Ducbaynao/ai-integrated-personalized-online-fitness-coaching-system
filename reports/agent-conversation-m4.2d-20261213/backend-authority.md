# Quyền quyết định của Backend

API nội bộ QA cần xác thực service. Java chỉ gọi 127.0.0.1, không proxy, không redirect. Không truyền model output tới writer. ASSIST không quyết định ID, quyền, save, apply, delete, approve, mục tiêu, Food Log hay coaching period. TemporaryGoal chỉ là tham số của đề xuất.

Sau khi nhận response, nạp lại quyền và trạng thái run trước khi dùng proposal, đối chiếu snapshot. Lifecycle hiện hành chịu trách nhiệm transaction, revision, idempotency và xác nhận. Khi hủy hoặc thu hồi quyền, bỏ kết quả. Khi target xuất hiện trong lúc chờ, hỏi lại.

Bằng chứng trong AiPlanRangeAcceptIntegrationTest gồm hybridRace với latch hủy, thu hồi và gắn draft hợp lệ vào conversation ở Testcontainers. Ca thứ ba mô phỏng cạnh tranh tại DB, không phải tương tác thật trên điện thoại. shadowNeverWaitsForProposal giữ provider, kiểm tra trả lời trước khi nhả latch. chatMergesWithoutChangingIdentityOrAllowingStaleForm kiểm tra form cũ và chat. Không coi các test này là chứng minh mọi race đã được loại trừ.
