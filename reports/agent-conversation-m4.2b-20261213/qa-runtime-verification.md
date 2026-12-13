# QA offline · 13/12/2026

Kiểm tra TCP trước và sau. 18082, 18083, 15442 và 18084 trống. Cổng 8080 vẫn lắng nghe. Test tự chọn cổng động để không sửa runtime.

- Spring RANDOM_PORT http://127.0.0.1:64613/actuator/health trả 200. API test http://127.0.0.1:64613/api/v1. JWT tổng hợp.
- FastAPI Uvicorn http://127.0.0.1:61755/health và /openapi.json trả 200. Đường shadow có mặt trên QA. Thiếu khóa 401. Token nội bộ tổng hợp. POST shadow 200 qua fake transport, output UPDATE. Băm dữ liệu trước và sau trên PostgreSQL Testcontainers không đổi ở nhóm shadow. Bảng gồm draft, workout, nutrition, goals, meals, food log và student profiles. Không lưu dữ liệu gốc.
- READ thông qua Spring → FastAPI → MockTransport có 14 request nội bộ, 10 request fake. Bao gồm disabled, simulated, READ, timeout, sai quyền, thu hồi. Shadow kiểm riêng qua HTTP trực tiếp từ test Spring, không ghép vào router. Generator, nutrition và knowledge dùng HTTP stub hoặc mock có kiểm tra tại Flow A–E. Không dùng DB dev, không kết nối nhà cung cấp thật. Không có packet capture toàn máy.
- Public OpenAPI được validate từ contract, không xác nhận Swagger public qua HTTP. Spring test chạy classpath Maven. Cổng tạm đã đóng, Testcontainers quản lý DB. Không mở Metro.

[Trace metadata](smoke.txt). Tái hiện với Python venv chạy tests/test_intent_qa.py bằng ENVIRONMENT=qa, PYTHONPATH trỏ services/ai-service, provider chính simulated và key tổng hợp. Đọc port stdout. Chạy AiPlanRangeAcceptIntegrationTest#fastApiTransport với -Dqa.intent.port theo port đó, -Dqa.shadow=true và -Dai.workflow.semantic-classifier-enabled=true. Chỉ dùng script test trên loopback, không triển khai ứng dụng test.
