# Ba tình huống đã biết

Chạy comparison.py sau HybridPlanTest.replay với hybrid.export=true. [Kết quả](comparison.json) dùng [bản ghi đã kiểm tra](recorded.json) và parser thực tế. A là parser. B dùng lại phân tích lịch sử. C chọn B nếu A là UNKNOWN. D dùng code QA với provider phát lại, không phải kết quả live v3.

|Đường|Intent|Domain|Scope|Phủ định|Đính chính|Hỏi lại|Precision slot|Recall slot|Dùng semantic|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|A|1/3|3/3|3/3|3/3|3/3|2/3|7/9|7/13|0/3|
|B|2/3|1/3|1/3|2/3|2/3|3/3|11/13|11/13|3/3|
|C|1/3|3/3|3/3|3/3|3/3|2/3|7/9|7/13|0/3|
|D|3/3|3/3|3/3|3/3|3/3|3/3|13/13|13/13|1/3|

Micro theo bộ (tên, giá trị chuẩn hóa, phủ định). Ánh xạ nhãn tiếng Việt và BAND, quy chiếu Window về targetReference theo cụm thứ trong evidence. Không cộng điểm riêng cho trạng thái bận hay rảnh. A và C bị tính thừa ngày bắt đầu và thứ ưu tiên ở Q3. Điểm không đo độ chính xác toàn Agent. B chỉ đọc, C là mô phỏng evaluator, không suy ra số mutation hay revision của chúng.

1. Q1 v1 trả CREATE và tám slot nhưng domain BOTH quá rộng. A trả UPDATE, thiếu khung giờ và ba thuộc tính tạ. D chọn WORKOUT khi không có đích, 14 ngày, giảm cân, 3 buổi tối mỗi tuần, ở nhà, hai tạ mỗi quả 5 kg. Không đặt giờ.
2. Q2 cv13-v2 trả UPDATE, scope WORKOUT, correction đúng, phủ định tổng sai. D dùng parser với một draft, giữ 3, loại 4, loại tạ và nhận dây. Không có draft thì hỏi đích.
3. Q3 cv13-v2 có hỏi lại nhưng trả UPDATE, correction và dayOrdinal 4/5 sai. D giữ hai Window, intent UNKNOWN, hỏi thay vì tự chuyển. Kiểm tra giữ nguyên dữ liệu riêng tại Spring, không suy từ điểm.

Không dùng các ca trên làm mẫu mù. Dataset mở rộng chưa đánh giá.
