# Thay đổi bài tập

ScopedPlanEdit xử lý thêm vào cuối buổi, thay theo tên và buổi, bỏ theo tên, bỏ bài cuối vừa thêm, giảm số hiệp, đổi số lần và nghỉ giữa hiệp. Giảm thời lượng tính bằng giây chỉ áp dụng cho bài DURATION tên duy nhất. PlanRangeGenerationService.editCandidate tìm trong catalog thực, kiểm điều kiện thiết bị và đích duy nhất. Dùng catalogExerciseId và catalogVariationId lấy từ server. Từ chối trùng, thiếu đích hoặc xóa bài duy nhất. Đánh lại sequence sau xóa. PlanRangeDomainValidator kiểm lại toàn bộ đề xuất trước commit.

Bộ độc lập dùng cơ sở dữ liệu thử nghiệm với Row và Goblet Squat. Phạm vi còn hẹp với tên đồng nghĩa, lựa chọn thay thế theo nhóm cơ, bài nhiều biến thể và đổi loại định lượng. Bài thêm dùng thông số khởi tạo 1 hiệp, 10 lần hoặc 30 giây cho Plank, nghỉ 60 giây. Cần kiểm định riêng trước phát hành. Không sinh bài ngoài catalog từ yêu cầu mơ hồ.
