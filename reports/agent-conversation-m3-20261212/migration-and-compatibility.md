# Candidate M3

services/backend/target/m3/backend-0.0.1-SNAPSHOT.jar SHA256 33bf62ba359077e94d4232213865910cef4556f47ad09e7bb6e2ddae333ac7d3. So khớp bytecode 6 class chính với output Maven. Không đổi schema, public DTO, endpoint, model, cap hoặc cấu hình provider. Không migration. Không restart 8080.

Đã đối chiếu M1 8234a3dc8a4aa3b998ec258ad8bef79d57157222d949bb4682b75314407f7632 và M2 4a240000649aadea209d13028b1d84170d854896cf04392854c996052a780d68, không thay thế.

Sau phê duyệt riêng, xác định PID, JAR thực tế, cấu hình và DB đích, giữ bản đang chạy cùng backup. Chỉ chuyển 8080 sang candidate trong cửa sổ đã duyệt với cấu hình cũ, kiểm health và đọc lại draft thử. Nếu lỗi, chạy lại đúng JAR trước cùng cấu hình. Không đảo schema hoặc xóa dữ liệu. Chưa khởi động candidate hoặc diễn tập rollback.
