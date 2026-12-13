# Parser và Luna

Probe Java dùng chính lớp PlanIntent từ JAR QA với clock cố định. Cột Luna chỉ ghi thông tin suy ra an toàn từ Result2 và trace, không phục hồi chuỗi gốc.

|Dữ kiện|Parser|Luna|Canonical|Validation|Hybrid QA|Mong đợi|
|---|---|---|---|---|---|---|
|Intent|UPDATE|CREATE|CREATE|schema OK|nhánh tạo mới bị chặn để hỏi|CREATE|
|Domain|WORKOUT|WORKOUT|WORKOUT|OK|WORKOUT|WORKOUT|
|Operation|không tách riêng|CREATE|CREATE|OK|không thực thi|CREATE|
|Scope|PLAN|PLAN|PLAN|OK|PLAN|PLAN|
|Goal|MUSCLE_GAIN|đúng qua evidence|GAIN|NORMALIZED|GAIN|GAIN|
|Duration|35 ngày|không có days|thiếu|không có field để kiểm|thiếu|35 ngày|
|Location|HOME|đúng qua evidence|HOME|NORMALIZED|HOME|HOME|
|Frequency|3|đúng qua evidence|3|NORMALIZED|3|3 mỗi tuần|
|window|không thấy|UNKNOWN|không có|REJECTED|CONFLICT|không suy diễn|
|Giờ và dụng cụ|không thấy|không có field tương ứng|không có|N/A|không có|không tự thêm|

Luna sửa được ý định. Parser có thời lượng mà kết quả semantic không có. Chưa đủ bằng chứng xác định model hiểu phép đổi tuần sang ngày. Không dùng số field qua validation làm độ chính xác.
