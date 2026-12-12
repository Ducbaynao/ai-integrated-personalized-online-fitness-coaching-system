# CV-05 · Ghép dữ liệu

1. Context builder lấy profile, goal, lịch, bằng chứng cơ thể, khả năng tập và dữ liệu dinh dưỡng theo phạm vi hiện hành. Không coi null là 0 hay UNKNOWN là không dị ứng.
2. Tách temporaryGoal khỏi mục tiêu hồ sơ. Giữ thông tin phiên trong draft. Trường đã có được duy trì nếu patch không đề cập. Tần suất và phút thay theo yêu cầu mới, nguồn REQUEST_PROVIDED. Không ghi thay đổi vào bảng hồ sơ.
3. HOME/GYM độc lập với equipment. Có tạ ghi DUMBBELL, dumbbellQuantity và weightPerDumbbellKg theo từng quả. excludedEquipment loại đúng thiết bị bị phủ định. Không suy bodyweight từ vị trí. Không tạo catalog. Form sử dụng allowlist công khai như trước, text đi qua overload nội bộ. Các giá trị cùng ý nghĩa được kiểm bởi cùng validator khi CLARIFY. 
4. Dị ứng và kiêng tách biệt theo MealPlanChatPreferences. “Không ăn được” hỏi lại. Ràng buộc đã xác nhận được hợp nhất, không tự xóa dị ứng trước đó. Đau đầu gối khi squat là mô tả tự báo cáo, không chẩn đoán. Không có dấu hiệu xác nhận thì trạng thái dị ứng vẫn chưa biết.
5. Kỳ mới đi vào builder trước khi sinh. Giữ phần dinh dưỡng cũ khi kỳ không đổi và không có dữ liệu ăn uống mới. Không nâng UNVERIFIED. Thiếu phần ăn vẫn NEEDS_INPUT. Chính sách xác minh và ACCEPT giữ nguyên.

Chưa có bằng chứng chất lượng nội dung do model làm theo mọi sở thích. Dữ liệu gửi đi là ràng buộc đề xuất, không đảm bảo giờ từng buổi, an toàn lâm sàng hay thay đổi lịch thật.
