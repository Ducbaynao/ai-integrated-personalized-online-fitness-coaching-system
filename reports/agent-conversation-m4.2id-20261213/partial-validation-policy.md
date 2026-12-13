# PARTIAL và điều kiện sử dụng

Giữ nguyên semanticStatus của từng lượt. PARTIAL không tự động chuyển thành CONFLICT. Nếu window tùy chọn bị từ chối, không thêm giờ, không dùng nó để suy ra thời lượng. Trường cần thiết thiếu thì QaDialogue hỏi theo bước. Thiếu dị ứng, hạn chế, phủ định, giữ nguyên hoặc thao tác chưa rõ chặn phần liên quan. Xung đột thời gian có hai giá trị được hỏi theo lựa chọn. Điều kiện sai envelope, scope, quyền và stale vẫn chặn.

Trong chuỗi giả, ở lượt cuối bộ kiểm R2 ghi PARTIAL vì thiếu observation phủ định. Parser có bằng chứng trực tiếp “không tập được thứ tư”, giữ busy WED. Chỉ giải quyết thiếu phủ định cho dạng phủ định thứ cụ thể. Không nâng semantic thành VALID. Memory.executable=false trong mọi trường hợp.
