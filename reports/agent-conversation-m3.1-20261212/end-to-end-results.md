# Kết quả theo chuỗi

Từng phương thức AiPlanRangeAcceptIntegrationTest chạy Spring service integration, PostgreSQL Testcontainers. HTTP stub tại biên generator tập. Không chạy HTTP e2e từ điện thoại. Không ghép các fixture để nhận PASS.

|Flow|Kết quả tự động|Dữ liệu kiểm|
|---|---|---|
|A · flowA|PASS|Cùng draft giảm cân 14 ngày, tuần sau, tại nhà, hai tạ 5 kg, 4 buổi mỗi tuần, xác nhận hạn chế, đổi giờ và món, Save, đọc template, Apply tháng 3, đọc 14 ngày và kiểm ngày 1, 3.|
|B · flowB|PASS|Provider ăn lỗi, thử lại giữ nguyên tập, sửa sáng thành 07:30, chỉnh giờ tập, Save, đọc 7 ngày.|
|C · flowC|PASS|Hỏi Squat, tiếp tục cùng revision, sửa buổi thứ hai, hỏi Protein, đổi giờ bữa tối ngày 2. Kiểm không đổi phần tập qua đọc draft.|
|D · combinedDraftKeepsBothLanesAndSavesOneTemplate|PASS 7/14/28|Save hai lần một key, đọc template. Trước Apply tạo lịch trùng, ngày ngoài kỳ và log COMPLETED. Apply hai lần một key từ 29/01/2027. Đọc tháng 1 và 2, kiểm từng ngày, Beans 12:45, gà ngày 3, giờ tập 19:00 và 18:00, ngày 12 và log cũ. Mock validator ăn ở flow này.|
|E · flowE|PASS|Hai revision, lệnh cũ bị từ chối. Khi provider đang chờ, CANCEL ở revision hiện tại, thả latch, đọc CANCELLED, không có nutritionPlan hay template.|

Thiết lập D có lịch sử ngay trước khi sinh từng trả NEEDS_INPUT. Chưa chứng minh nguyên nhân cụ thể. Kết quả D ở đây đo Apply trên lịch có dữ liệu trước Apply. Chưa kiểm mọi kết hợp lịch sử lúc sinh. Xem generator-recovery.md về phạm vi validator và kiểm thử ngày thiếu.
