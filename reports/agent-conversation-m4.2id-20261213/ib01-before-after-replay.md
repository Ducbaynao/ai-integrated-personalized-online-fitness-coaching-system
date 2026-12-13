# Bằng chứng IB01

|Trường|Parser|Result2 từ live|Trước|Sau và nguồn|
|---|---|---|---|---|
|Intent|UPDATE|CREATE|CONFLICT khi render|CREATE theo ngôn ngữ và scope|
|Domain|WORKOUT|WORKOUT|WORKOUT|WORKOUT|
|Goal|MUSCLE_GAIN|GAIN|GAIN|GAIN MERGED|
|Days|35|Không có|Thiếu|35 PARSER|
|Location|HOME|HOME|HOME|HOME MERGED|
|Frequency|3|3|3|3 MERGED|
|Window|Không rõ|UNSUPPORTED|CONFLICT|REJECTED, không điền|
|Start, giờ, dụng cụ|Chưa có|Chưa có|Chưa có|Chưa có, hỏi START|

Trước sửa “Bạn xác nhận lại phần thông tin chưa rõ nhé?” Sau sửa, Spring QA trả lời

> Bạn muốn bắt đầu lịch tập tăng cơ 5 tuần từ ngày nào?

Ledger immutable chỉ đọc, xác minh Result2 đúng câu, không confirmed hoặc temporary tại lượt đầu. Kết quả PARTIAL nguyên bản. Không target, không proposal, không tạo ngày. Không có bằng chứng gốc về nội dung window. Không phải cuộc gọi mới tới Luna.

Hai lần dùng hai DB QA độc lập. Bản trước assert fingerprint không đổi, không in số. Bản sau trước và sau 7 lượt đều d47e783d355b1ab43a48791401939e66. So sánh trong từng DB, không đối chiếu hai DB với nhau. [Trước](before.txt) và [sau](after.txt).
