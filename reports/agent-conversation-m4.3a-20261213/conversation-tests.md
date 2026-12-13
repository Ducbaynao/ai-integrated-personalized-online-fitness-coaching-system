# Đối chiếu A–L

Kết quả dưới đây từ smoke.py, sessions.py và mobile_qa.py qua HTTP thật với fake provider. A–I dùng các chuỗi tương ứng trên backend. Cột kết quả ghi phản hồi hoặc trạng thái preview đọc được, chưa phải ảnh màn hình.

|Ca|Đầu vào theo thứ tự|Kết quả|
|---|---|---|
|A|Tạo giáo án giảm cân trong 2 tuần.|Hỏi ngày bắt đầu, LOSS, 14 ngày|
|B|Bắt đầu từ tuần sau.|Giữ 14 ngày, 14–27/12/2026 trong fixture|
|C|Tôi tập ở nhà. → Tôi có hai quả tạ 5kg.|HOME, WEIGHTS, số lượng 2, 5 kg|
|D|Đổi buổi 2 sang 6h. → Giáo án vừa tạo. → À 6h30.|Giữ buổi 2, đổi 06:00 thành 06:30|
|E|Đổi buổi cuối sang 19h. → Giáo án giảm cân. → Cái thứ hai.|Hỏi giữa 2 và 4 tuần, sau chọn có preview 19h|
|F|Đổi bữa trưa ngày 4.|Giữ ngày 4 và bữa trưa, hỏi giáo án|
|G|Thay thịt gà bằng 120g đậu phụ. → Giữ nguyên cơm. → Không đổi bữa tối. → Giáo án vừa tạo.|Preview đậu phụ 120g và giữ cơm|
|H|Thứ tư tôi bận. → Thứ năm tôi rảnh. → Chuyển buổi thứ tư sang thứ năm. → Giữ nguyên giờ. → Giáo án vừa tạo.|Hỏi trước khi chuyển, preview giữ giờ|
|I|Whey là gì? → Quay lại giáo án vừa rồi.|Trả lời kiến thức, giữ tăng cơ 21 ngày và 4 buổi|
|J|Hủy đang xử lý|Không nhận kết quả muộn|
|K–L|Tạo A, B, quay lại A|Đọc được lịch sử qua API và sau restart Spring|

Kiểm tra fingerprint dữ liệu nghiệp vụ của smoke, không Save/Apply. Các chat mới không tự có giáo án mẫu. Dùng bốn chat QA đã tạo sẵn trong menu để thử D–H.

Jest agentQaScreen dùng màn thật với HTTP giả cho A, đối chiếu payload, hai lần bấm chỉ gửi một lượt, thấy câu hỏi ngày bắt đầu rồi đăng xuất. chatbotWave6, aiAgentConversation, conversationM3 kiểm tra màn dùng chung, lịch sử, trạng thái và chuyển chat. Smoke riêng gửi payload tương đương Mobile cho D và đọc lại qua HTTP. Chưa chạy từng ca trên điện thoại hoặc nối Jest trực tiếp với Spring.
