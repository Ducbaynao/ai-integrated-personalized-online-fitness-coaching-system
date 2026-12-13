# Thời gian và lịch rảnh

PlanAvailability phân tách thứ trong tuần khỏi ngày, buổi và tuần thứ n của giáo án. Hỗ trợ tiếng Việt không dấu, T2 đến T7, CN, cuối tuần. Mỗi Window giữ evidence, trạng thái và relativeWeek. Chỉ tính ngày khi tuần đã rõ, qua AgentDateResolver theo AgentTimeContext. Tuần bắt đầu thứ hai. Test với JVM UTC, Asia/Ho_Chi_Minh cho thứ tư tuần sau từ 28/12/2026 ra 06/01/2027. Retry qua nửa đêm dùng lại lượt gốc.

Trong Q3, thứ tư tuần sau bận, thứ năm rảnh nhưng chưa rõ có cùng tuần. Không ép thứ năm vào tuần sau, không tạo startDate hoặc dayOrdinal. Hỏi người dùng muốn ghi nhận lịch rảnh hay điều chỉnh buổi nào. Khi câu hỏi pending thực sự hỏi ngày rảnh, chỉ nhận thứ lặp lại rõ ràng, không mâu thuẫn và không có draft. Không đổi ngày cụ thể thành sở thích hằng tuần. Đường pending này kiểm tra ở unit, workflow thường hỏi kỳ hoặc ngày bắt đầu. Khi có lệnh chuyển buổi nhưng ordinal và thứ đích chưa đủ rõ, hỏi lại.
