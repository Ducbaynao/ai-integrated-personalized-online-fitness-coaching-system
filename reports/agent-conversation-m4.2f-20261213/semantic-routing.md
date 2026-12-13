# Định tuyến QA

extract gắn LOCAL, MULTI, NEGATION, TIME, ASCII, RETURN, TOPIC và CORRECTION. Shadow bổ sung TOPIC_CHANGE, CONTEXT_CONFLICT, DURATION và UNRESOLVED_EDIT. Các tín hiệu cho phép gọi adapter được tiêm dù chưa có plan. Không có adapter thì chạy luật, không gọi mạng. READ, LOG, PAUSE và CANCEL đi thẳng. Câu ngắn như “ở nhà” không cần semantic. Câu “3 buổi” có thể kích hoạt LOCAL dù đơn giản, chưa tối ưu chi phí. QA18/21/39 đều vào validation với fake trong test_real_validator_fake_transport. Chưa thay trigger của HybridPlan.
