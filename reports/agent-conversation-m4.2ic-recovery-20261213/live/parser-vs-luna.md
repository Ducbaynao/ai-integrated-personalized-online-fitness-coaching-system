# IB01 · so sánh theo nhãn khóa

A và C từ [replay offline đã lưu](../../agent-conversation-m4.2ic-20261213/live/evidence.json) của đúng IB01. Không có output hợp lệ để chấm B hoặc D.

|Trường|Nhãn|Parser A|Hybrid C|Luna B|Hybrid D|
|---|---|---|---|---|---|
|Intent|CREATE|UPDATE|UPDATE|UNKNOWN|N/A|
|Domain|WORKOUT|WORKOUT|WORKOUT|UNKNOWN|N/A|
|Operation|CREATE|UPDATE|UPDATE|UNKNOWN|N/A|
|Scope|PLAN|PLAN|PLAN|UNKNOWN|N/A|
|Mục tiêu|GAIN|GAIN|GAIN|UNKNOWN|N/A|
|Thời lượng|35 ngày|35|35|UNKNOWN|N/A|
|Địa điểm|HOME|HOME|HOME|UNKNOWN|N/A|
|Buổi/tuần|3|3|3|UNKNOWN|N/A|
|Hỏi lại|Có|Không|Có|UNKNOWN|N/A|

A/C không thiếu hoặc thêm slot nào theo bốn nhãn. Câu nói đề nghị tạo mới, nên UPDATE có nguy cơ chọn sai hành động dù trích đủ slot. Không thể kết luận Luna hiểu cụm “lên khung tập”, evidence đúng hay sai, có suy diễn, hoặc validator loại nhầm. Không tính thiếu output thành điểm 0.
