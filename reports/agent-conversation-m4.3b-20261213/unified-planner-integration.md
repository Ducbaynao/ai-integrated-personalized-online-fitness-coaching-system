# Unified Planner

Bản nháp giữ Day, Exercise, Meal và nutritionDay trong qa_preview. Save gọi MonthlyPlannerService.saveTemplate với schema 2 DATED_RANGE và cùng UUID cho các lần cập nhật. Sau đó PUT template dùng editor hiện có. Bữa có mealId, từng món có itemId. Đọc theo ngày ISO ở template và số ngày trong tháng ở lịch.

Apply dùng apply-range, dịch offset và yêu cầu phiên bản tháng, selection và xác nhận. QaApplyGuard kiểm tra ngày bận trên ngày đích. Kiểm chứng hai tháng và giờ qua HTTP. Không có kho riêng. UI hiện chỉ chỉnh tay sau khi lưu vào kho, trên card Chỉnh sửa đưa con trỏ về composer.