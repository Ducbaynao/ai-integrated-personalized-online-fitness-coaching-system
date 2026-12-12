# Nhận diện buổi tập

PlanRangeGenerationService gán sessionId từ ngày gốc cho các bài của một buổi do Backend tạo. Contract generator hiện sinh một buổi mỗi ngày. Không dùng id do model đưa ra. ScopedPlanEdit nhóm theo ngày và sessionId, sắp xếp theo ngày và giờ sớm nhất, bỏ ngày nghỉ và bữa ăn. Dời giờ giữ chênh lệch phút, kiểm tra quá nửa đêm, chồng buổi và giờ ăn đã đặt.

ScopedPlanEditTest kiểm 18:00, 18:15, 18:30 → 19:00, 19:15, 19:30, nhiều buổi cùng ngày, thứ tự không theo mảng, đổi ngày theo thứ và lịch cũ thiếu id. Ngày chỉ có một bài vẫn xác định được. Nhiều bài không có id hoặc thứ trùng nhiều tuần cần làm rõ. Dời sang ngày nghỉ và hoán đổi hai thứ chỉ xử lý khi đích duy nhất. Chưa xử lý ghép hai buổi vào ngày bận, sao chép, sáng hôm sau không nêu giờ hoặc cuối tuần chưa rõ ngày.

Id nằm ở draft. Không giả định lịch phẳng đã lưu có thể phục dựng membership. Chưa mở rộng schema Planner để lưu id này.
