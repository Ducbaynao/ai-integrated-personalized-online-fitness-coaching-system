# Replay 12/12/2026

| Chỉ tiêu | M0 | M1 | M2 |
|---|---:|---:|---:|
| PASS |10/49|43/49|47/49|
| FAIL |36|3|1|
| BLOCKED |3|3|1|
| 14 ngày combined |3/8|8/8|8/8|
| Hỏi lại thời lượng đã biết |4/8|0/8|0/8|
| Thời gian |2/14|14/14|14/14|
| Follow-up X1–12 |3/12|10/12|10/12|
| Chuỗi A–D |0/4|3/4|4/4|

Cùng SHA256 M0, clock 12/12/2026 Asia/Ho_Chi_Minh, tuần từ thứ Hai, JVM UTC. score.py kiểm các điều kiện M1 và đối chiếu ca còn lại với lượt thực tế. 43/43 PASS trước giữ nguyên. Thay đổi harness có ảnh hưởng đến D và X16 nên mức tăng không chỉ phản ánh parser.

- A cùng draft revision 1–5, WEIGHT_LOSS, combined, 14–27/12 (endExclusive 28/12), HOME, hai tạ 5 kg, 4 buổi/tuần.
- B recovery sau lỗi cố ý, không nhân bản. C giữ hạn chế hải sản, 18:00 và yêu cầu combined. D trả đoạn tài liệu squat có trích dẫn từ mock, không thay revision, quay lại đúng draft rồi cập nhật ngày bắt đầu 14/12.
- X8 FAIL về mutation. Nhận FIRST_SESSION, hỏi lại và giữ nguyên draft. Chưa sửa 19:00 riêng buổi đầu. X10 BLOCKED vì setup thêm thực đơn vào draft hiện có chỉ để lại một draft, không đáp ứng tiền điều kiện hai draft.
- X13, X14 đều tạo một draft combined 14 ngày. X16 route nutrition với active target, mock cung cấp 7 ngày lưu trong payload. NEEDS_INPUT và UNVERIFIED vì thiếu lịch sử, dị ứng và chỉ số cơ thể. PASS cho yêu cầu tạo thực đơn, không phải nghiệm thu dinh dưỡng hay Save.
- 100 bước gồm 95 lượt chat và 5 thao tác fixture. 88 lượt chat có câu hỏi làm rõ (gồm cả setup và hỏi dữ liệu còn thiếu), 0 lượt gọi semantic classifier, 0 thành công và 0 output bị loại từ classifier trong replay. Đã dùng 13 request generator cục bộ, 5 lần gọi meal mock, 1 retrieval mock. Tổng thời gian đo trong vòng lặp 19.268 ms, không dùng làm SLO. Các lượt kiểm tra không có receipt ACCEPT. Không đo mọi bảng domain ở từng lượt.

## Holdout

SHA256 c6a3fe581d3c223aefebf5f4b13ab355405d0aa0bc50dc617064bee30d6aaa55. 6 nhóm × 10, kết quả parser đầu 57/60. Sau điều chỉnh thứ trong tuần và phân biệt “nhưng không” với câu hỏi, 60/60 đạt. Đây là replay sau tuning trên bộ đã cố định, không còn là ước lượng độc lập. So intent cả 60, thêm slot cho 20 và scope cho 10. 0 BLOCKED, 0 cần model để chấm parser. Không suy 60/60 routing, persistence, quyền hay chất lượng model. Kiểm tra model thật và thiết bị NOT RUN.

## Đối chứng X10

Thay riêng phần setup bằng tạo thêm lịch tập 7 ngày từ ngày mai. Hai draft mở trước lượt “4 buổi mỗi tuần”. Kết quả WF_AMBIGUOUS_DRAFT_TARGET, snapshot hai draft và revision giữ nguyên. Xem x10-supplement.json. Không cộng vào điểm 49 ca.
