# Build độc lập

stage_r2.py trước đây chèn DTO confidence null, kiểm verified, bật creating, gán PARTIAL thành CONFLICT và chèn câu hỏi vào source tạm. File cũ giữ nguyên để tái hiện. build_id.py sao chép src/main và src/qa vào thư mục tạm rồi phủ source Java tường minh từ src/qa-id/java. Không còn thay chuỗi Java lúc build. Chỉ thay cấu hình entrypoint QA trong POM tạm.

ContextInterpreter, QaPreview và QaDialogue là bản riêng có thể review. QaEvidence và QaMerge là module mới. check_id.py trích class và thư viện từ đúng JAR có tên theo SHA, biên dịch kiểm tra QaMergeChecks.java với -ea. Bản production không đưa source set này vào build. Cần rà soát đồng bộ các lớp dùng chung khi upstream thay đổi.
