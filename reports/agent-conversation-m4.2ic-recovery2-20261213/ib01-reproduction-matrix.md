# IB01 • 22 biến thể tổng hợp

Tất cả qua schema provider, usage giả lập VERIFIED 805 + 100, không dùng lại raw lịch sử. Cả 22 đều dừng, không đủ quyền thực thi. VALID dừng sau IB01, PARTIAL dừng riêng, REJECTED dừng lỗi trước merge. Kết quả dưới đây lấy từ runtime_r2 chạy JAR standalone.

|Ca|Biến thể|Validation|Spring memory và phản hồi|
|---|---|---|---|
|A|Canonical|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|B|GAIN|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|C|tăng cơ|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|D|muscle gain|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|E|HOME|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|F|ở nhà|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|G|5 weeks|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|H|35 ngày|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|I|3 buổi/tuần|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|J|Evidence trống|PARTIAL|{'days': ['35'], 'frequency': ['3'], 'location': ['HOME']} Bạn xác nhận lại mục tiêu tập luyện nhé? CONFLICT|
|K|301 ký tự|REJECTED|Mình chưa kiểm tra được đề xuất. Bạn thử lại sau nhé.|
|L|Goal lạ|PARTIAL|{'days': ['35'], 'frequency': ['3'], 'location': ['HOME']} Bạn xác nhận lại mục tiêu tập luyện nhé? CONFLICT|
|M|Hai mục tiêu|PARTIAL|{'days': ['35'], 'frequency': ['3'], 'location': ['HOME']} Bạn xác nhận lại mục tiêu tập luyện nhé? CONFLICT|
|N|65 facts|REJECTED|Mình chưa kiểm tra được đề xuất. Bạn thử lại sau nhé.|
|O|17 changes|REJECTED|Mình chưa kiểm tra được đề xuất. Bạn thử lại sau nhé.|
|P|ID giả|REJECTED|Mình chưa kiểm tra được đề xuất. Bạn thử lại sau nhé.|
|Q|Giờ thiếu bằng chứng|PARTIAL|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn xác nhận lại phần thông tin chưa rõ nhé? CONFLICT|
|R|CREATE đối chiếu UPDATE|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|
|S|UPDATE sai ý định|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn chỉnh giáo án nào? TARGET|
|T|LOSS sai evidence|PARTIAL|{'days': ['35'], 'frequency': ['3'], 'location': ['HOME']} Bạn xác nhận lại mục tiêu tập luyện nhé? CONFLICT|
|U|Tên món NFD|VALID|{'days': ['35'], 'food': ['cá hồi áp chảo'], 'frequency': ['3'], 'location': ['HOME'], 'goal': ['GAIN']} Bạn tập tại nhà. Bạn có dụng cụ nào để tập không? NONE|
|V|Phủ định 4, đính chính 3|VALID|{'goal': ['GAIN'], 'frequency': ['3'], 'location': ['HOME'], 'days': ['35']} Bạn muốn bắt đầu từ khi nào? START|

A–I, R, S có 4/4 facts. J, L, T giữ 3/4. M giữ 3/5, loại cả hai goal. Q giữ 4/5. U và V nhận 5/5. V có một fact âm nên memory chỉ giữ 3. days luôn DERIVED từ 5 tuần khi được nhận, goal, location và frequency chuyển về mã hoặc số theo evidence. K, N, O, P chặn toàn bộ trước khi dùng facts.

S sai ngữ nghĩa dù VALID. Probe trực tiếp PlanIntent.parse trong JAR cho UPDATE PLAN với preferredDaysPerWeek=3, temporaryGoal=MUSCLE_GAIN, trainingLocation=HOME. R sửa hướng hỏi, S giữ ba dữ kiện trùng khớp và hỏi target. Không kết luận parser là nguồn điền nếu provider không trả fact đó.
