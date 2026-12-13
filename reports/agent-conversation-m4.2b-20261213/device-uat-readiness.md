# Android · DEVICE NOT RUN

Chỉ kiểm tra adb.exe có sẵn. Không truy vấn thiết bị. Cổng dự kiến chưa phải URL đang phục vụ. Sau khi duyệt, tách DB pgvector mới ở 15442, schema và tài khoản giả, khóa tổng hợp và volume riêng. Không dùng đăng nhập thật. Backend JAR đã kiểm hash trên 18082, AI_SERVICE_BASE_URL=http://127.0.0.1:18083. FastAPI dùng ENVIRONMENT=qa, BACKEND_BASE_URL=http://127.0.0.1:18082, không dùng .env live. Kiểm /actuator/health, /health, /openapi.json, hash file đang chạy, DB đích và log request ẩn nội dung.

A. Simulated · chặn toàn bộ egress ngoài QA. Đặt F01_PROVIDER, F02_PROVIDER, PLAN_RANGE_PROVIDER, NUTRITION_MEAL_PLAN_PROVIDER, AI_EMBEDDING_PROVIDER là simulated. Tắt reranking và vision ngoài. SEMANTIC_CLASSIFIER_PROVIDER=simulated hoặc disabled. QA_SHADOW_ENABLED=false. Bật cờ sinh giáo án và meal plan chỉ trong QA. Không bật duyệt chi phí.

B. Provider thật · chưa cho phép. Chỉ sau duyệt từng task, khóa QA riêng, quota tổng và riêng, đơn giá và gateway egress. Không gửi shadow từ điện thoại. Không dùng dữ liệu người dùng hoặc token dev.

Expo Go cần bản hỗ trợ SDK 58 và client QA tách khỏi phiên thật. Chỉ sau phê duyệt thiết bị, kiểm tra cổng reverse chưa bị dùng. Ánh xạ adb reverse tcp:18082 tcp:18082 và adb reverse tcp:18084 tcp:18084. Không reverse FastAPI hay DB. Dùng bản sao bundle QA tách biệt với EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:18082/api/v1, npx expo start --localhost --port 18084 --go. Kiểm Metro /status, URL thực hiển thị và request trên Spring QA trước khi đăng nhập. Dự kiến exp://127.0.0.1:18084. Không dùng bundle đang phục vụ. Nếu không có SDK phù hợp dừng và duyệt development build riêng.

Theo [24 bước](../agent-conversation-m4.2a-20261212/device-uat-checklist.md), lưu version và ảnh đã che định danh. Khi rollback dừng riêng Metro, Spring và FastAPI QA, tháo đúng hai reverse đã tạo bằng adb reverse --remove tcp:18082 và adb reverse --remove tcp:18084. Không chạm 8080 hoặc Metro cũ.
