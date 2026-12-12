# Thứ tự

1. Lưu nguyên văn, đóng băng thời gian và kiểm quyền như M1. Tin có media giữ nhánh riêng.
2. READ bỏ qua tiếp tục draft và ghi pending. Knowledge simulated lấy đoạn tài liệu từ retrieval mock. Trong production vẫn dùng agent và kiểm quyền hiện có.
3. CREATE rõ ràng qua router. Yêu cầu combined trùng mục tiêu và thời lượng với một draft, không có ngày mới hoặc yêu cầu tạo khác, được nhắc lại theo guard M1. Không suy mọi câu gần nghĩa là trùng.
4. UPDATE bổ sung slot cho đích xác định. Chặn sửa cục bộ thành giờ toàn cục. Các dạng chỉnh chi tiết đã hỗ trợ đi qua editProposedPlan. Pending trước draft vẫn dùng context M1 có hạn. Pending và draft cùng phù hợp thì hỏi lại.
5. RESUME ưu tiên mục tiêu duy nhất hoặc thứ tự qua source_turn_id và turn_index, kiểm tra lại tập mở của actor và conversation. Không giữ một lựa chọn ngầm cho lượt kế khi có nhiều draft. Không dùng UUID do classifier đưa ra.
6. CANCEL hủy yêu cầu hoặc đề xuất qua command. Tạm dừng và quay lại bước trước giữ dữ liệu, hỏi tiếp thay vì xóa lịch hoặc hoàn tác revision. UNKNOWN mơ hồ hỏi lại, các câu chung còn lại dùng router hiện hữu.
