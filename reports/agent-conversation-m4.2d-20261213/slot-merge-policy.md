# Hợp nhất có kiểm tra

Fact lưu key, value, source, evidence, negated, correction, status trong bộ nhớ lượt QA. Context ghi prior, parser giữ dữ liệu đã biết, semantic chỉ bổ sung trường thiếu từ nguồn. Không log Fact. Không dùng confidence làm quyền ghi. Bằng chứng của parser có thể là cả câu, evidence của slot semantic phải có trong lời gốc.

- Đối chiếu mục tiêu, thời lượng theo ngày hoặc tuần, số buổi, nơi tập. Cùng giá trị không nhân đôi. WORKOUT rõ ràng có thể thắng BOTH quá rộng. Domain khác chưa giải quyết được sẽ hỏi.
- Chỉ ghép đôi tạ khi loại, số lượng và khối lượng cùng khớp cụm gốc. Đơn vị KG thể hiện bằng weightPerDumbbellKg. Không suy tổng cân, không đổi buổi tối thành giờ cụ thể.
- Khi đã có draft, không gửi proposal để thay slot đã xác nhận. Dùng PlanReply.merge cho đính chính trực tiếp. Loại dụng cụ bị phủ định và lượng cũ, giữ thiết bị có thật. Thích hay không thích không tự sửa dị ứng.
- Không chấp nhận slot lạ, thiếu, trùng, phủ định trái ngược, giá trị bịa hoặc conflict chưa giải quyết. Hỏi lại khi thiếu thông tin quan trọng. Chưa hỗ trợ model bổ sung cho bữa ăn hoặc các chỉnh sửa cục bộ.
