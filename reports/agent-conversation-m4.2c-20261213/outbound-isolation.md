# Outbound isolation · M4.2C

Spring test dùng AI_EMBEDDING_PROVIDER=simulated, xác nhận biến key OpenAI và embedding trống. Provider giả, PostgreSQL Testcontainers. JVM test chỉ gửi ba câu bằng HTTP tới 127.0.0.1. Không bật luồng chat, retrieval hay job sinh dữ liệu trong smoke. Các bài READ và workflow chạy riêng. Không có kiểm soát egress cấp OS cho JVM, không suy ra mọi tiến trình máy đều cô lập.

Worker chạy môi trường tối thiểu với AI_TEST_MODE=true, không đọc .env, FastAPI chỉ gắn router shadow, health và tài liệu. Không gắn classifier READ, workout, nutrition, knowledge, retrieval, rerank, vision, InBody, agent/tool loop hoặc scheduler. Test từ chối chín task ngoài shadow trước reserve. HTTPX MockTransport, trust_env=False, không redirect, SDK, retry, media, công cụ hay endpoint dự phòng. Audit hook cấm DNS và socket.connect ngoài loopback, không có marker unexpected. 3 dispatch giả bình thường và 1 ở phiên race riêng. Không dùng runner này để mở mạng thật.
