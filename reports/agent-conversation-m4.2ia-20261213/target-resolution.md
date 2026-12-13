# Phân giải đích

QaTargets đọc bản DRAFT_READY hiện hành qua cặp draft_id và current_revision. Kiểm actor, subject, chat, loại PLAN_RANGE_CREATE, erased_at và expires_at. Kho theo owner và lịch ACTIVE trong khoảng ngày địa phương chỉ cho chủ thể tự xem. Dùng nội dung snapshot, không dùng model chọn UUID.

Sắp ngày rồi order. Gom sessionId trong từng ngày. Không đếm ngày nghỉ. Lưu khóa plan và Target gồm scope, ngày, cha, ID, tên, thứ tự. “Buổi 2” → s24, cuối → s77. Thứ tư → s77, thứ năm là ngày đích. Phân biệt thứ và số ngày theo các nhánh riêng. Kiểm tra trùng bài, trùng món, món thứ hai, cha sai, xóa và ngày tương đối trong CheckTargets. WED từng so với WEDNESDAY gây bỏ sót, đã chuẩn hóa.

Giới hạn còn lại gồm ngày dạng legacy chưa có lịch tuyệt đối, thứ tự thiếu hoặc trùng, dạng bữa chỉ có chuỗi food không có items, các cặp MOVE khác thứ tư → thứ năm và phân giải mọi thuộc tính tự do. Chưa chứng minh kho, active hoặc mọi dạng payload thực tế qua API. Không áp dụng proposal.
