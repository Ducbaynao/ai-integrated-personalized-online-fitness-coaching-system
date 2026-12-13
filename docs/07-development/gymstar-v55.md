# GymStar v5.5 · PR 226

Mốc đầu 1e52c69a. Kiểm tra từng phần trên clone QA, không dùng tài khoản demo để ghi nghiệp vụ.

## Phạm vi và kết quả
- CoachApplicationPreview và CoachIdentityVerificationSection bỏ tiêu đề lặp và CTA trùng. Nút gửi trước đây chỉ khóa khi đang gửi. Nay cần đủ ba ID riêng, vẫn kiểm tra khi xác nhận. Backend giữ kiểm tra slot và quyền hiện có.
- ChatScreens và MessengerScreen dùng chung useChatScroll. Trước đây chỉ chuột và cảm ứng bật cờ cuộn. Web bổ sung bàn phím, giữ neo và chống gọi trùng.
- ExercisePicker, ExerciseCatalogContent, StudentLibraryScreen, ExerciseDetailScreen gọn hơn. Giữ nguyên dữ liệu và viewer Dev A.
- TrainerWorkoutScheduleScreen dùng tháng địa phương, đầu tháng sau là cận loại trừ. Dấu lịch dựa trên các trang đã tải. TrainerChangeProposalsScreen rút gọn CTA, bộ lọc xuống hàng. WorkoutPlanBuilderScreen ẩn nút di chuyển không khả dụng.
- AttentionReviewScreen chuyển bằng chứng sang bảng chọn có tìm ngày, thu gọn thao tác tín hiệu, xóa bản nhập khi đổi ngữ cảnh.

## Bằng chứng
9 bộ Jest, 108 test đạt. TypeScript đạt. DB, storage và scanner UP. SQL theo HLV demo trả 5 học viên, 71 buổi, 426 hiệp.
Browser v5.5 đã thấy đăng nhập và thư viện 360×400, Trang chủ 360×780, lọc Ngực 390×844, chi tiết 430×932, quay lại giữ lọc 360×540. Desktop 1366×768 nhấn Home tải 30 lên 60 tin, chiều cao tăng 2700 px, vị trí sau chèn 2714 px. Marker gymstar-unified-20261212-v5.5.
Sau sửa chip học viên và lịch tháng, kết nối Browser mất. Chưa xác nhận hai thay đổi này bằng ảnh.

## NOT RUN và việc còn mở
Chưa kiểm trực tiếp bộ chọn HLV, bảng bằng chứng, lịch tháng, hồ sơ, PageUp độc lập, Admin và luồng ghi hai chiều với fixture riêng. Cần tiếp tục lịch hẹn, lịch lặp, đổi/hủy, tiến độ, số đo, InBody, dinh dưỡng, phiên bản, cá nhân hóa, kiểm tra thu hồi quyền và Expo Go trên thiết bị. Không dùng kết quả CI thay kiểm thử trực quan.
