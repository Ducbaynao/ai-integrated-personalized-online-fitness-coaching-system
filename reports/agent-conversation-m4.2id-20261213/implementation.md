# M4.2I-D • CV-13 IN_REVIEW • 13/12/2026

Đã tái hiện trước sửa và kiểm tra bằng chính Result2 của Recovery 2, không gọi provider. [Đối chiếu](ib01-before-after-replay.md) và [sáu lượt bổ sung](multi-turn-results.md). Trạng thái semantic vẫn PARTIAL. Memory dùng để hỏi tiếp, không cho phép mutation.

Source mới ở services/backend/src/qa-id/java trong package ai.application.service. Build và kiểm tra tại services/backend/qa/{build_id.py,check_id.py,QaMergeChecks.java,replay_id.py,replay_service_id.py}. Runner dự kiến tách tại services/ai-service/app/qa/id19, test tại tests/test_id19_guards.py. Không đổi source khóa R2. Không sửa thuật toán production, không dùng key hay gọi model.

Các vấn đề tìm thấy khi kiểm tra gồm guard ISO của Snapshot2, nhầm chữ k đầu từ với phủ định, thiếu thứ tư bị loại, khóa domain UNKNOWN quá sớm và bỏ yêu cầu đổi giờ khi người dùng chọn lại draft. Các bản sửa thuộc QA. Đọc [chính sách merge](field-merge-policy.md), [giới hạn](next-implementation-handoff.md) và [đề nghị phiên tiếp](ib02-ib20-readiness.md).
