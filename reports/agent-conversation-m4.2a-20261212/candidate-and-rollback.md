# M4.2A · Candidate QA

`services/backend/target/m42qa/backend-0.0.1-SNAPSHOT.jar`

SHA256 `59ddfd2437e207a1ece6326a1f4ab816817025e3ceb27f596577445f91ca5a11`

So byte của 1962 file javac với BOOT-INF/classes. Đối chiếu hash cũ từ M1 đến M4.1. Không thay tiến trình hiện tại. JAR không bao gồm FastAPI hoặc bundle Mobile. Sau khi duyệt, chỉ chạy riêng theo qa-runtime-plan.md. Khi dừng, khóa outbound, dừng instance QA, bỏ chuyển tiếp cổng QA, kiểm tra lại endpoint client và giữ ledger cùng dữ liệu thử. Không sửa lịch sử Flyway.
