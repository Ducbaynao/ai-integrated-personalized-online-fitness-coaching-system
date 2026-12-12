# CV-13 · TODO · Chờ phê duyệt riêng

CV-01 và CV-03 DONE. CV-02, CV-04 đến CV-12 IN_REVIEW. CV-13 và CV-14 TODO.

## Thứ tự đề nghị

1. Đọc [các giới hạn](known-issues.md) và [ma trận](acceptance-matrix-c01-c16.md). Hoàn tất C03, C05, C13, C14 cùng các lỗi blind trước khi đánh giá hành vi tương ứng trên người dùng thật.
2. Sau duyệt môi trường cô lập, kiểm [JAR m41f và manifest](candidate-and-rollback.md). Chạy Backend và PostgreSQL QA riêng, AI Service có internal_intent.py, main.py và config.py đúng hash. So health và hash tiến trình với artifact. Dùng bundle QA riêng từ apps/mobile với InlineWorkflowCard đúng manifest. Kiểm Metro URL và đích request thực tế trên client. Không chạm vào 8080 hoặc app đang dùng.
3. Kiểm đường Spring tới FastAPI mô phỏng, xác thực service, timeout, READ, mất quyền, không ghi và cờ tắt. Chỉ bật ai.workflow.semantic-classifier-enabled khi SEMANTIC_CLASSIFIER_PROVIDER=simulated trên QA. Kiểm tra tài khoản mới, gián đoạn dài, lịch có xung đột và lịch trống. Không sử dụng dữ liệu khách hàng.
4. Xin duyệt riêng model sinh, giá, trần chi phí, tối đa 8 request gồm retry theo [kế hoạch](model-evaluation-plan.md). Chưa có adapter semantic thật. Giữ cờ tắt trong thử nghiệm generator. Dừng khi quyền, đích, budget hoặc telemetry sai.
5. Xin duyệt bundle và thiết bị riêng theo [checklist](device-uat-checklist.md), ghi bằng chứng từng bước, hoàn tác theo hướng dẫn candidate. Chưa nghiệm thu trên thiết bị.
