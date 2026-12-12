# M4.1 · Candidate QA cô lập

Đường dẫn tương đối từ root. Đã so từng byte của 1962 file class trong output javac với BOOT-INF/classes. Manifest nguồn tại candidate-inputs.sha256.

- `services/backend/target/m1b/backend-0.0.1-SNAPSHOT.jar` SHA256 `8234a3dc8a4aa3b998ec258ad8bef79d57157222d949bb4682b75314407f7632`
- `services/backend/target/m2c/backend-0.0.1-SNAPSHOT.jar` SHA256 `4a240000649aadea209d13028b1d84170d854896cf04392854c996052a780d68`
- `services/backend/target/m3/backend-0.0.1-SNAPSHOT.jar` SHA256 `33bf62ba359077e94d4232213865910cef4556f47ad09e7bb6e2ddae333ac7d3`
- `services/backend/target/m31/backend-0.0.1-SNAPSHOT.jar` SHA256 `fb7e3e93ba0cdc5f767aa33c813be6cbb7cf68c95c4d425d447fc4f3725019b1`
- `services/backend/target/m41f/backend-0.0.1-SNAPSHOT.jar` SHA256 `adec018a3ff41a9ced2ec5d7e9629cb2c5f45690240a240192739795cb61a4e0`

Runtime đang phục vụ chưa thay đổi. Giữ nguyên JAR cũ, tắt cờ semantic mặc định. Nếu CV-13 được duyệt, khởi động riêng bằng JAR m41f sau khi kiểm hash và health. Nếu có lỗi, dừng instance cô lập, khóa egress, chuyển client thử nghiệm về cấu hình cũ và kiểm tra health. Không sửa DB dùng chung. Không dùng lịch sử migration làm công cụ rollback.
