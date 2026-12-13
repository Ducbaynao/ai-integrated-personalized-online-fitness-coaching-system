# Replay offline

Đọc ledger SEALED mode ro immutable. Dùng Replay.java với lớp đã biên dịch của chat-qa-f97fe42da96a.jar cho PlanIntent và HybridPlan SHADOW. Hybrid lịch sử không gọi semantic, reason UPDATE_WITHOUT_TARGET. Không thay đáp án bằng fake. Probe tạm services/backend/target/IdLiveProbe.java chỉ sử dụng IB02 và Result2 đã lưu. HTTP loopback trả kết quả khi Snapshot bằng JSON khóa, assert Answer trùng. ContextInterpreter.route SEMANTIC_REQUIRED, fields rỗng, blocker NONE.

QaEvidence.candidates khi có phạm vi kế hoạch lấy days=9. QaEvidence.decide không nhận “Mình cần” là bằng chứng khởi tạo. CREATE không có đối tượng, thiếu tín hiệu explicit nên ASK. QaPreview theo nhánh này chưa gọi QaMerge. QaDialogue.clarify cho “Bạn muốn tạo mới hay chỉnh giáo án hiện tại?”. Đây là replay thành phần với đúng snapshot đánh giá.

Giới hạn quan trọng. QaPreview tự xây snapshot với domain từ PlanIntent là MEALS, trong khi snapshot đánh giá là UNKNOWN. Không dùng output đã lưu để giả một lượt live với context khác. Spring end-to-end NOT_REPLAYABLE với dữ liệu này. Không có kết luận về ảnh hưởng nhân quả của context. [Dữ liệu](replay.json).
