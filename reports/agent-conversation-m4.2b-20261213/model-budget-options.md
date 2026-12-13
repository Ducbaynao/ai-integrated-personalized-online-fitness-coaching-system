# Ngân sách QA · USD · chờ phê duyệt

Dùng giá chuẩn không cache trên [OpenAI Pricing](https://developers.openai.com/api/docs/pricing) và trang model trong model-comparison.md. Không tính thuế, đổi tiền hoặc phụ phí vùng. Giả định không dùng công cụ, âm thanh, ảnh, ưu tiên hoặc long context. Chưa có usage thật cho dự toán trung bình. Đơn vị dự phòng là một phần triệu USD. Làm tròn lên từng request. Chi phí mỗi lần bằng ceil(input trần × giá input USD/M + output trần × giá output USD/M) chia 1.000.000.

|Gói|READ|Shadow|Tập|Ăn|Kiến thức|Tổng|Input tối đa|Output tối đa|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|A|0|3|0|0|0|3|49152|4800|
|B|2|18|2|2|2|26|475136|40912|
|C|0|60|4|4|4|72|1310720|119200|

A không retry. B dự kiến ba lượt sinh và một lượt phục hồi nằm trong 4 lượt. C sáu lượt sinh và tối đa hai lượt phục hồi trong 8 lượt. Không tự động retry lỗi quota, timeout, 429 hay thiếu usage. Không gọi READ và shadow trên cùng case. Ba chuỗi dài có 5 tham chiếu mỗi chuỗi. Nếu mỗi tham chiếu gọi thêm một lần thì 60 câu + 15 = 75, cần duyệt thêm hoặc dùng 45 câu và 15 lượt chuỗi trong C. Nếu tách từng lượt của case nhiều câu phải đếm lại trước khi gọi.

|Model|READ 8192/256|Shadow 16384/1600|Tập 32768/2500|Ăn 32768/2500|Knowledge 16384/800|A|B|C|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|GPT-4o mini|0.001383|0.003418|0.006416|0.006416|0.002938|0.010254|0.095830|0.268160|
|GPT-4.1 mini|0.003687|0.009114|0.017108|0.017108|0.007834|0.027342|0.255526|0.715040|
|GPT-6 Luna|0.000948|0.002439|0.004527|0.004527|0.002039|0.007317|0.067984|0.190712|
|GPT-5.4 mini|0.007296|0.019488|0.035826|0.035826|0.015888|0.058464|0.540456|1.519440|
|GPT-5.4 nano|0.001959|0.005277|0.009679|0.009679|0.004277|0.015831|0.146174|0.411160|

Các dòng B/C theo một model là so sánh giả định. Adapter QA chỉ cho phép model thay thế trên shadow. Nếu chọn Luna cho shadow và GPT-4o mini cho phần còn lại cần hai phiên tách biệt được duyệt, không tự đổi model trong một ledger. B và C phải cộng trần từng phiên. Giá ledger lấy giá lớn hơn giữa cấu hình duyệt và bảng profile. Giữ quota chung bên ngoài khi chia nhiều phiên. Không tự mở thêm phiên khi hết hạn mức.
