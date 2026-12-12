# CV-04 · Trạng thái chính thức

| Vòng đời | Nguồn và giới hạn |
|---|---|
| Trước draft | V85 ai_conversation_contexts, PLAN_SOURCE, source_schema_version pending-plan-v1. Dòng tham chiếu turn thành công, conversation, actor, subject và coaching period. Nội dung gồm content, duration, start, slots, waitingFor và cancelled. Intent PLAN_RANGE_CREATE gắn theo schema. Vai trò thuộc conversation, turn_index là phiên bản. Không dùng title hay assistant_message làm bộ nhớ. |
| Sau khi có draft | Một turn mới gắn workflow_draft_id chấm dứt pending trước đó. ai_workflow_drafts và revision hiện hành giữ thời gian, kỳ, mục đích tạm, preferences, preferenceSources, missingData, clarification và nguồn. Chỉ đọc NEEDS_INPUT/DRAFT_READY còn hạn theo expires_at nếu có và chưa xóa. |
| CLARIFY thất bại | V86 FAILED không phải lệnh thành công. response_json giữ RangeAttempt gồm phần nhập đã chuẩn hóa, kỳ và đồng hồ cho lần thử tiếp theo. Chỉ đọc đúng actor, draft, expected_revision. Khi revision tăng, input lỗi cũ không còn hiệu lực. Không thu hồi được lựa chọn của receipt lịch sử không có snapshot. |

Pending có hạn đọc 24 giờ kể từ cập nhật, lựa chọn kỹ thuật của M1, không thay TTL draft. Hết hạn không đồng nghĩa xóa vật lý. Lệnh hủy trước draft tạo mốc kết thúc. Sau draft gửi CANCEL qua command service. Đổi chủ đề không sửa draft, câu quay lại rõ đích có thể tiếp tục. Nhiều đích hỏi chọn. Bấm đồng ý mơ hồ không ghi. Không dùng bộ nhớ JVM.

Mỗi turn khóa conversation để cấp chỉ số và kiểm operationKey. Finalize tạo pending/draft kiểm lại lượt mới nhất và trạng thái PENDING. CLARIFY có lock, revision, receipt và kiểm tra nguồn/quyền sau generator. Không mở transaction cho HTTP. Trùng transport cùng key và fingerprint đọc lại kết quả cũ. Khi đã FAILED, “Thử lại” là turn mới với key mới. Chỉnh ngày dùng TimeContext của lượt mới. Không tự lặp vô hạn.

AiWorkflowErasureService.minimizeWorkflowData xử lý các bảng receipt, context và revision theo actor hoặc subject. Quyền đọc được kiểm tra qua conversation, draft.getDraft và authority tại lúc ghi. Không dùng dữ liệu khi sai coaching scope. Kiểm thử restart đóng Spring ApplicationContext rồi dựng mới trên cùng DB Testcontainers, không thay dịch vụ thật. Chưa đo hai điện thoại thật hoặc mọi xen kẽ hủy turn và lệnh form.
