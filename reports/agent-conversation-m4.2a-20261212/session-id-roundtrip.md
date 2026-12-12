# Liên kết buổi tập

Draft range đã tạo sessionId. Trước đây bị bỏ ở PlanRangeAcceptHandler, PlannerExerciseSnapshot, MonthlyPlannerService.Exercise và workflowDayToPlannerDayDraft. Đã chuyển trường tùy chọn qua các constructor, mapper read/write/normalize, PlanDayPatchAcceptHandler, Mobile types và contracts/openapi/monthly-planner.yaml. JSON lưu trong cấu trúc ngày hiện có. Không migration. Dữ liệu cũ không có trường vẫn đọc được. Không tự nhóm các dòng phẳng.

HTTP A/D kiểm sessionId từ draft qua Save, GET template, Apply và GET hai tháng. ScopedPlanEditTest kiểm dịch giờ giữ offset và từ chối nguồn cũ mơ hồ. plannerSessionId.test.ts kiểm mapping và timeline sau chỉnh sửa. templateSessionRoundTrip kiểm ghi lại ba bài qua PUT, Apply và GET. Phép cộng một giờ trong test PUT do client test cung cấp. Không có lệnh chat mới tự chỉnh template đã lưu. Dashboard thật và đóng mở thiết bị NOT RUN.
