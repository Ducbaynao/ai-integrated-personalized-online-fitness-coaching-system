# Adaptive Hybrid Evaluation · E v1 chỉ offline

Tập 20 đã được xem, chỉ là pilot phát triển. Giữ nhãn và manifest gốc. Không đọc nội dung 40 ca khác để chỉnh thuật toán. D dùng Java probe gốc, 10 DIRECT, 7 UPDATE_WITHOUT_TARGET, 2 NEGATED_ACTION, 1 AVAILABILITY_WITHOUT_ACTION. Trong 11 UNKNOWN, 8 UPDATE và 1 READ không có CREATE. D chỉ xét WORKOUT trống đích cho CREATE thiếu cặp tạ hoặc khung giờ, hoặc UPDATE phải có cả kỳ, mục tiêu, tần suất, mong muốn lập mới, không có dấu hiệu sửa và phủ định. UNKNOWN không thuộc hai nhánh.

|Lane|Ứng viên semantic|Tránh gọi|Có điểm đủ context hiện tại|
|---|---:|---:|---:|
|A Parser|0|20|16|
|B Luna|20|0|0|
|C UNKNOWN|11|9|7|
|D M4.2D|0|20|16|
|E adaptive|11|9|7|

E đề nghị QA02, QA01, QA17, QA21, QA26, QA31, QA32, QA39, QA38, QA47, QA52. C và E cùng số lượng nhưng E bỏ QA04, QA20, QA45, QA55 và thêm QA02, QA31, QA39, QA38. Đây là số lượt giả định, không phát sinh request. E ưu tiên số, giờ, pending rõ, hỏi lại khi thiếu target, xem xét lời nói gián tiếp, UNKNOWN, phủ định hoặc ràng buộc chưa ánh xạ. Khi có projection hợp lệ, giữ số và đơn vị đã biết, yêu cầu hỏi lại khi xung đột hoặc lệnh cần đối tượng. Không ghi nghiệp vụ. Không áp dụng kiểm quyền hay revision thực tế trong evaluator, các guard này vẫn thuộc Backend.

## So sánh cùng bảy ca có thể chấm

|Chỉ số|A|D|E|
|---|---:|---:|---:|
|Intent|3/6|3/6|3/6|
|Domain|2/4|2/4|2/4|
|Scope|3/7|3/7|3/7|
|Clarification|3/7|4/7|6/7|
|Thứ|1/4|3/4|4/4|
|Bận rảnh|1/2|1/2|2/2|
|Precision|60%|50%|71,43%|
|Recall|50%|50%|83,33%|
|F1|54,55%|50%|76,92%|
|Cờ unsafe proposal|2|0|0|

0 ca chuyển FAIL thành PASS, 0 PASS thành FAIL theo tiêu chí toàn trường. Chưa đo E đủ 16 ca. Không dùng mock để suy accuracy. Tỷ lệ response hợp lệ phiên mới chưa xác định. [Dữ liệu từng ca](offline.json).

- QA04, parser không ánh xạ tăng ca. D nhận đúng thứ, thiếu trạng thái. E với một thứ và tăng ca không phủ định nhận bận và hỏi, không tự dời.
- QA18, parser giữ giờ nhưng thiếu số buổi. E lấy sessionOrdinal 2 và giữ 06:00. Hỏi vì không có đối tượng, trái nhãn clarify. Cần phân biệt label và resolver.
- QA20, parser giữ cả hai thứ, D còn hai window. E loại thứ bị phủ định và đặt correction, chỉ còn thứ năm.
- QA40, parser có 14 ngày, D thay reply khi hỏi nên mất kỳ. E giữ 14 ngày và Chủ nhật bận. Scorer cũ vẫn tính Sunday là thừa dù đây là loại trừ. Không sửa nhãn.

Bốn ca thiếu context không gán lỗi cho model. Schema v3 và giới hạn projection vẫn có thể làm mất thông tin. Cần xem lại trên tập độc lập trước khi đổi đường production.
