# Kiểm tra Mobile ngày 12/12/2026

## Nguyên nhân và thay đổi

- Dashboard đo vị trí để vẽ đè đồng hồ và phụ thuộc giờ của toàn danh sách. HomeScheduleTimeline.tsx chèn hàng theo phút, MealPlanDayTimeline.tsx thu gọn thẻ trên Home và cho mở rộng món. dailyDiaryCalendar.ts đồng bộ ngày với giờ hiển thị. StudentDailyDiaryHome.tsx và PersonalizationTabScreen.tsx dùng usePlannerClock.ts theo phút và khi trở lại ứng dụng.
- ReadOnlyScheduleCalendar.tsx thiếu trạng thái quá khứ độc lập với kéo thả. Cá nhân hóa bật phân biệt ngày thực, giữ riêng lịch mẫu.
- PlannerLibraryScreen.tsx từng quay về danh sách khi còn ở chế độ sửa. PlannerLibrary.tsx quản lý từng lớp, giữ ngày và bản trước sửa, dùng phản hồi lưu. PlannerMealTimeEditor.tsx đưa trạng thái chọn giờ về bộ điều khiển chung. GymStarSheet.tsx nhận nút sửa trên header để tránh lặp tiêu đề và thao tác.
- Test trong apps/mobile/src/__tests__ gồm gymstarV310Home, personalPlannerCalendar, plannerLibraryNavigation, planRangeWorkflowAndLibrary, savedMealPlanLibrary và plannerClock. Cập nhật docs/06-ui-ux/component-specifications.md.

## Kết quả local

- PASS nhóm liên quan 10 suite, 85 test. PASS npm --prefix apps/mobile test -- --runInBand với 207 suite, 1991 test. Sau đó thêm và chạy riêng plannerClock, PASS 1 test.
- PASS npm run typecheck:mobile và npm run lint:mobile, 31 cảnh báo, 0 lỗi. PASS git diff --check trên diff tracked.

## Ma trận QA

PASS dưới đây là kiểm thử tự động với dữ liệu mẫu và API giả lập.

| Phạm vi | PASS | NOT RUN |
| --- | --- | --- |
| Dashboard | Vị trí 05h, 07h, 13h56, 18h, 23h, trùng giờ, thiếu giờ, hôm qua/nay/mai, qua nửa đêm, foreground, bài tập và bữa CUSTOM | Đo trực quan ngày trống, một sự kiện, toàn bộ thiếu giờ, nhiều món và nhiều bài, độ chồng chữ, số trục, số thẻ mỗi màn, trạng thái hoàn thành trên máy |
| Cá nhân hóa | Lịch sử qua năm, chọn ngày, kéo thả, sao chép, bảo toàn mẫu 1–30, đồng hồ qua phút | Xem màu thực từng ô có/không lịch của hôm nay, quá khứ và tương lai, chuyển tháng và qua đêm trên máy |
| Kho | Header và Back bằng component, sửa giờ, hủy và bỏ sửa, lưu và đọc lại chi tiết, giữ draft khi lỗi phiên bản, tạo mới, Apply, đổi chủ tài khoản | Toàn bộ tổ hợp nutrition/workout/combined với X, backdrop, gesture, Back vật lý, đổi capability trực tiếp và kiểm tra lịch sau Apply trên thiết bị |

Không có thiết bị ADB kết nối. Trình duyệt cục bộ không truy cập được khi lấy ảnh. Visual QA 360/390/430 px ở chữ thường và lớn, ảnh trước/sau và Device UAT đều NOT RUN.

Khi kiểm tra trên máy, mở Dashboard với bữa thiếu giờ và buổi tập cùng ngày, chuyển nền qua phút rồi xem lịch Cá nhân hóa. Với mỗi loại giáo án, chọn ngày khác ngày đầu, thử Back từ picker, hủy rồi bỏ thay đổi, mở lại và lưu. Kiểm tra đúng ngày, đúng tên và giờ sau lưu trước khi đóng bằng X.
