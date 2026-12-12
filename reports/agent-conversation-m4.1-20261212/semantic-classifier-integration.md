# CV-07 · Đường phân loại

AgentWorkflowRouter nhận WorkflowIntentFallbackClassifier qua ObjectProvider. HttpStructuredIntentClassifier triển khai StructuredIntentClassifier khi ai.workflow.semantic-classifier-enabled=true. Khi tắt không có bean này. FastAPI đăng ký POST /internal/v1/workflows/intent/classify sau verify_internal_service_key. SEMANTIC_CLASSIFIER_PROVIDER mặc định disabled, chỉ simulated có implementation. Không nối model tổng quát có quyền gọi công cụ vào đường này.

Chỉ gửi message đã chuẩn hóa và remainingMs, không kèm hồ sơ, ID, lịch sử hay tool. Câu người dùng có thể chứa thông tin cá nhân nên chưa cấp đường ra nhà cung cấp ngoài. Giới hạn 1.200 ký tự, thời gian còn lại tối thiểu 100ms, tối đa 2.500ms cho adapter, không retry. Budget kiểm trước, bao ngoài bởi deadline của router. Không thay model hay token cap. Chỉ READ với evidence khớp, confidence tối thiểu 0,85 và schema hợp lệ có thể sang KNOWLEDGE_QUERY. Không tự quyết định UPDATE, CREATE, RESUME, CANCEL, Save hoặc Apply.

PlanIntent, PendingPlan, sửa draft mở và route rõ chạy trước. Câu mơ hồ có clarification cục bộ không cần gọi classifier. Kiểm quyền sau phản hồi LLM trước khi xuống luồng khác, thêm lần kiểm cuối lượt.

SemanticClassifierIntegrationTest chạy Spring ApplicationContextRunner và JDK HTTP server. OFF không bean. ON có đúng một bean. Một câu rõ và một lượt hết budget đều 0 request. 8 request gồm 1 READ, 5 đầu ra sai hoặc vượt quyền, 1 lỗi 503 và 1 timeout. 7 kết quả yêu cầu làm rõ, không có targetDraftId. semanticRevocation gửi JWT tới Spring cổng ngẫu nhiên, khóa phản hồi ở biên HTTP, đình chỉ tài khoản thử rồi nhả latch. Kết quả WF_ACCESS_DENIED, không có answer, citations, draft hoặc truy xuất tri thức. Lần đầu thiếu internal key trong profile test, đã cấp riêng key tổng hợp tại test.

test_internal_intent.py kiểm HTTP FastAPI qua TestClient gồm 401, 503, READ, UNKNOWN, từ chối trường lạ. Hai đầu được kiểm riêng. Chưa chạy chung JVM → FastAPI thật cho classifier và chưa có bộ phân loại model thật. Không có bằng chứng hiệu quả semantic ngoài dữ liệu giả lập.
