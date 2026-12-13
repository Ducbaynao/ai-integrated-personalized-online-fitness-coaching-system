# Chạy lại trong QA cô lập

Không tạo JAR triển khai. ContextHost và ContextTestConfiguration chỉ nằm trong test classpath. JAR đơn lẻ không có interactive QA. Không thêm cờ vào Backend 8080.

1. Chuẩn bị Docker với image PostgreSQL pgvector:pg18 đã cache, JDK 21, Maven offline cache và venv services/ai-service/.venv. Từ services/backend dùng mvnw.cmd -o -B với -Dmaven.compiler.fork=true, -Duser.timezone=UTC, -Dqa.hybrid=true, -Dqa.context.test=true, -Dai.workflow.hybrid-mode=SHADOW và -Dtest=AiPlanRangeAcceptIntegrationTest#conversationalContext,ContextBoundaryTest rồi test. Trên PowerShell đặt từng đối số -D trong dấu nháy.
2. Spring profile test và semantic-qa chạy cổng ngẫu nhiên. ContextHost.start khởi chạy host.py bằng python -I, bind 127.0.0.1 cổng tự cấp. Credential nội bộ sinh ngẫu nhiên truyền qua stdin, không dùng key provider. Không chạy host trên interface công cộng. Dùng OFF và chọn riêng conversationalContext để kiểm đối chứng không gọi.
3. Nhánh tương tác là exercise trong test, không phải ASSIST. Không cho phép người dùng thật truy cập. Tắt test host để rollback. Không có thay đổi DB dev hoặc cấu hình app cần phục hồi.
4. Muốn kết nối điện thoại sau này cần runtime QA riêng được phê duyệt với tài khoản tổng hợp, mạng và URL Spring đã kiểm tra. Mobile chỉ trỏ Spring. Xác minh từ request thực tế và dùng lại URL cũ khi rollback. Chưa có URL QA ổn định để nhập vào Mobile.
