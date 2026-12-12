# Tương thích

Không migration. Dùng PLAN_SOURCE v1, ai_workflow_drafts và quan hệ source_turn_id hiện có. Không đổi public API, Mobile, model, cap, Save hay Apply. Port classifier cũ vẫn biên dịch nhưng route ngoài đọc/hỏi lại bị chặn. Không thay đổi cấu hình production. Không thực hiện ghi DB dev, restart 8080 hay deploy.

Candidate services/backend/target/m2c/backend-0.0.1-SNAPSHOT.jar SHA256 4a240000649aadea209d13028b1d84170d854896cf04392854c996052a780d68. So khớp bytecode sáu class production M2 trong BOOT-INF/classes với target/m2c/classes. Không khởi động candidate. Giữ nguyên JAR M1 target/m1b SHA256 8234a3dc8a4aa3b998ec258ad8bef79d57157222d949bb4682b75314407f7632. Nếu triển khai sau phê duyệt, rollback bằng artifact trước đó và cấu hình cũ. Không có thao tác đảo schema. Chưa thử rollback runtime.
