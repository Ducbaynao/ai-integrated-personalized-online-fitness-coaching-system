# Kiểm tra CSV review v4-dev

Chưa áp dụng v4; cần làm rõ các mục sau:

- `p3ask-024`: {"case_id": "p3ask-024", "type": "INCOMPLETE_OR_INVALID_LABEL", "status": "UNREVIEWED", "label": ""}
- `c2cand-010`: {"case_id": "c2cand-010", "type": "TAXONOMY_LABEL_CONFLICT", "taxonomyKey": "wall_plank", "taxonomyChoice": "OUT_OF_SCOPE:wall_plank", "rowChoice": "SUPPORTED:plank"}
- `p3ask-021`: {"case_id": "p3ask-021", "type": "TAXONOMY_LABEL_CONFLICT", "taxonomyKey": "wall_push_up", "taxonomyChoice": "OUT_OF_SCOPE:wall_push_up", "rowChoice": "SUPPORTED:push-up"}

Đã kiểm tra đủ 35 ID duy nhất, hash ảnh, source group, hash manifest v3, hash proposals và nhãn gốc.
34 dòng có status/label hợp lệ; 1 dòng chưa review. Hai dòng có nhãn hợp lệ nhưng mâu thuẫn taxonomy.
Không coi khác biệt với nhãn AI đề xuất là lỗi. Không tự thay lựa chọn của chủ dự án.
Không tạo manifest v4, gọi API, mở valid/test hoặc sửa policy. V3 và kết quả pilot cũ giữ nguyên.
