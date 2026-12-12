# QA quản lý món trong bữa

PASS theo cấp kiểm thử ghi ở từng dòng. Không coi các kiểm thử rời là một lượt E2E trên điện thoại. QA-18 gọi service đọc tháng trên PostgreSQL thật trong Testcontainers, chưa gọi HTTP GET từ app. QA-19 dùng cùng component nội dung bữa với Dashboard ở chế độ thu gọn.

| QA | Ca | Trạng thái | Bằng chứng |
|---|---|---|---|
| 01 | Tạo bữa ăn một món. | PASS | unifiedPlanner, mapper và JSON |
| 02 | Tạo bữa ăn ba món. | PASS | unifiedPlanner, mapper và JSON |
| 03 | Tạo bữa ăn nhiều hơn năm món. | PASS | unifiedPlanner, mapper và JSON |
| 04 | Thêm món vào bữa ăn AI. | PASS | unifiedPlanner, mapper và JSON |
| 05 | Thêm món vào bữa ăn tự tạo. | PASS | unifiedPlanner, mapper và JSON |
| 06 | Thêm món vào giáo án cũ chỉ có food string. | PASS | unifiedPlanner, mapper và JSON |
| 07 | Xóa món đầu tiên. | PASS | unifiedPlanner, mapper và JSON |
| 08 | Xóa món ở giữa. | PASS | unifiedPlanner, mapper và JSON |
| 09 | Xóa món cuối cùng. | PASS | unifiedPlanner, mapper và JSON |
| 10 | Xóa toàn bộ món rồi thêm lại. | PASS | plannerLibraryNavigation, thao tác form hoặc thử lại khi lưu lỗi |
| 11 | Đổi tên một món không làm thay đổi món khác. | PASS | unifiedPlanner, mapper và JSON |
| 12 | Đổi số lượng và đơn vị. | PASS | unifiedPlanner, mapper và JSON |
| 13 | Đổi giờ không mất món. | PASS | plannerMealTimes, component và hàm dùng trong ứng dụng |
| 14 | Hủy chỉnh sửa khôi phục dữ liệu cũ. | PASS | plannerMealTimes, component và hàm dùng trong ứng dụng |
| 15 | Lưu và mở lại giáo án. | PASS | MonthlyPlannerIntegrationTest.multipleFoodsKeepIdsAndUnitsThroughTemplateAndShiftedMonth, PostgreSQL |
| 16 | Đóng và mở lại app. | NOT RUN | Không có thiết bị Android kết nối |
| 17 | Apply sang ngày bắt đầu mới. | PASS | MonthlyPlannerIntegrationTest.multipleFoodsKeepIdsAndUnitsThroughTemplateAndShiftedMonth, PostgreSQL |
| 18 | GET lịch tháng trả đủ từng món. | PASS | MonthlyPlannerIntegrationTest.multipleFoodsKeepIdsAndUnitsThroughTemplateAndShiftedMonth, PostgreSQL |
| 19 | Dashboard hiển thị đúng khẩu phần. | PASS | plannerMealTimes, component và hàm dùng trong ứng dụng |
| 20 | Cá nhân hóa mở lại editor vẫn đủ dữ liệu. | PASS | plannerMealTimes, component và hàm dùng trong ứng dụng |
| 21 | Món ngoài catalog. | PASS | unifiedPlanner, mapper và JSON |
| 22 | Món thiếu dữ liệu dinh dưỡng. | PASS | unifiedPlanner, mapper và JSON |
| 23 | Nhiều món cùng tên nhưng itemId khác nhau. | PASS | unifiedPlanner, mapper và JSON |
| 24 | Không giữ kcal cũ khi thay đổi làm mất căn cứ tính. | PASS | unifiedPlanner, mapper và JSON |
| 25 | API lỗi không làm mất draft. | PASS | plannerLibraryNavigation, thao tác form hoặc thử lại khi lưu lỗi |
| 26 | Retry không tạo món trùng. | PASS | MonthlyPlannerIntegrationTest.multipleFoodsKeepIdsAndUnitsThroughTemplateAndShiftedMonth, PostgreSQL |
| 27 | Không ảnh hưởng đến bài tập cùng ngày. | PASS | MonthlyPlannerIntegrationTest.multipleFoodsKeepIdsAndUnitsThroughTemplateAndShiftedMonth, PostgreSQL |
| 28 | Không thay đổi Food Log và Nutrition Target. | PASS | AiNutritionMealPlanSaveIntegrationTest, kiểm tra hồi quy Apply với dữ liệu được bảo vệ |
| 29 | Không làm mất dữ liệu khi kéo thả ngày. | PASS | plannerMealTimes, component và hàm dùng trong ứng dụng |
| 30 | Không làm mất dữ liệu khi lưu lịch hiện tại vào kho. | PASS | plannerMealTimes, snapshot normalizeTemplateDay như SavePlannerTemplateButton, chưa thao tác UI tới HTTP |
