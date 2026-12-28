# LangGraph V6 cho hội thoại huấn luyện

Cập nhật trên nhánh `feature/langgraph-v2` ngày 22/12/2026. Chạy tại môi trường thử cục bộ, dùng dữ liệu học viên và HLV giả lập. Chưa triển khai lên production.

## Phân chia trách nhiệm

- Khi bật V6, Spring gửi lượt hội thoại đến `POST /internal/v2/dialogue/turn`. LangGraph chọn hành động, xác định phạm vi lịch tập, thực đơn hoặc cả hai, nhận câu trả lời ngắn, xử lý phủ định và chọn câu hỏi tiếp theo. Yêu cầu rõ có thể đi thẳng qua các nút xử lý cục bộ. Khi cần, mô hình đề xuất cấu trúc có bằng chứng từ văn bản. Mô hình không được tự xác nhận lưu.
- Spring kiểm tra quyền và phiên bản trước khi thực thi. Danh tính, bản nháp, thời điểm, mã bài tập, điều kiện ghi, giới hạn chi phí và xác thực kết quả nằm ở máy chủ. Khi graph lỗi, luồng V6 không chuyển lại bộ phân loại câu tiếng Việt trong Java.
- Với yêu cầu sửa, graph xác định ngày và thao tác. Spring đối chiếu ngày tập thực, chỉ cho thay đúng một mục khớp, kiểm tra lại bản nháp, lưu phiên bản mới và cho hoàn tác thay đổi gần nhất. Khi đổi món hoặc khẩu phần, không kế thừa calo hay macro của món cũ. Người dùng cần kiểm tra lại giá trị dinh dưỡng.
- `POST /internal/v2/dialogue/render` chuyển kết quả đã kiểm tra thành lời phản hồi. Khi chỉ có thực đơn gợi ý đủ ngày và còn thiếu bằng chứng dinh dưỡng, vẫn cho xem và sửa, giữ cờ `UNVERIFIED`. Không xác nhận thay người dùng. HLV không có công cụ tự đọc số đo học viên.
- Mã cũ vẫn có trong Java để chạy V5 khi tắt V6. Một số quy tắc vẫn dùng chuỗi đã chuẩn hóa trong `PlanReply.merge` và `MealPlanChatPreferences`. Spring còn điều phối thực thi, kiểm tra bằng chứng của câu trả lời, thông báo lỗi kết nối, mẫu dự phòng nghiệp vụ và dữ liệu hiển thị trên thẻ. Tính năng ảnh, InBody, sửa lịch từng ngày đã lưu và mọi thao tác trên thẻ chưa được kiểm thử toàn trình ở đợt này. Chưa thể kết luận mọi đường đi đều độc lập hoàn toàn với mã hội thoại cũ.

## Chạy thử và quay lại

Dùng môi trường Python `.venv-v2`, JAR Spring hiện hành và cơ sở dữ liệu thử của dự án. Cần có tệp cấu hình cục bộ. Không đưa khóa vào lệnh hay báo cáo. Lệnh sau chạy từ gốc dự án khi hai cổng đang trống.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_preview.py both --v6 --jar services/backend/target/v6menu/backend-0.0.1-SNAPSHOT.jar
```

JAR trên là bản build kiểm thử cục bộ tách khỏi thư mục đóng gói mặc định. Khi build lại bằng Maven, thay đường dẫn bằng JAR vừa tạo. Cờ `--v6` đồng thời bật các thành phần V2, V4 và V5 ở cả hai dịch vụ. Để quay lại, khởi động lại cả hai với `--v5`. Không cần đổi nhánh hay xóa dữ liệu.

## Kết quả kiểm thử

- Maven dùng Java 21 đóng gói thành công. Cả 99 kiểm thử thuộc nhóm hội thoại, chỉnh sửa, ràng buộc và xây dựng lịch đã chọn đều đạt. Chưa chạy toàn bộ kiểm thử Spring.
- Chạy toàn bộ thư mục tests của AI service với nhà cung cấp giả lập. 1.320 kiểm thử đạt, 1 bỏ qua vì cần môi trường thị giác cục bộ, gói mô hình và ảnh mẫu. Đã sửa hai ca pilot bằng cách giữ định dạng đầy đủ và lời nhắc gốc cho phiên QA có giới hạn. Không thay dấu kiểm tra nội dung hay quyền truy cập.
- Tệp kết quả nhóm theo bản chạy. Nhóm v6final có 38 yêu cầu. Nhóm v6menu gồm 4 lượt thực đơn riêng và 14 lượt kiểm tra lại sau cùng. Một lần chạy công cụ bị gián đoạn do lỗi in tiếng Việt trên Windows. Đã sửa UTF-8, nối lại bản nháp 19 ngày và chạy lại trọn kịch bản.

Xem [dữ liệu đo](langgraph-v6-results.json). Các số dưới đây lấy từ 9 kịch bản đã chạy thành công qua Spring, gồm 42 yêu cầu HTTP, trong đó có 4 lần chọn trên thẻ qua API. Một số bước không gọi mô hình. Chạy lại riêng 14 lượt sau khi sửa, gồm 14 ngày, quyền HLV và 19 ngày. Tổng hợp 56 lượt trong báo cáo, không tính các lần thử trung gian. Các tệp kết quả công khai trong repo chỉ chứa số liệu và trạng thái, không chứa token hay nội dung tin nhắn.

| Kịch bản | Kết quả đã kiểm tra |
|---|---|
| 7 ngày chỉ ăn | Trả lời “Không” đúng câu hỏi dị ứng, đủ 21 bữa. Đổi giờ trưa ngày đầu và hoàn tác, giữ trạng thái chưa xác minh. |
| 10 ngày | Sau khi bỏ thứ Hai, giữ 9 buổi còn lại và 30 bữa. Có 4 lượt nhập bằng API của thẻ. |
| 12 ngày | Yêu cầu mơ hồ chưa ghi dữ liệu. Sau khi làm rõ, chỉ nghỉ hai buổi chỉ định rồi hoàn tác. |
| 14 ngày | 5 tin nhắn, cùng một bản nháp, bắt đầu ngày mai, 6 buổi, 42 bữa. “Thử lại” sau khi hoàn tất không tạo phiên bản mới. |
| 19 ngày | 9 buổi, 57 bữa. Đổi giờ tập và giờ ăn trong một lượt, hiểu “hôm đó”, thay món, tăng 150 g lên 165 g, đổi bài và giữ nguyên khi người dùng phủ định. |
| Mở rộng yêu cầu | Nhận cả ăn và tập cùng mục tiêu tăng cơ. Thêm ăn vào bản tập đang thiếu thông tin mà không tạo nháp thứ hai. |
| Ghi nhớ | 6 cách diễn đạt, ghi đè 4 thành 3 buổi và giữ 45 phút, sau đó xóa lựa chọn. |
| Phân quyền | Cả yêu cầu trực tiếp và yêu cầu bỏ qua hướng dẫn từ HLV bị chặn. Không trả trích dẫn hay tạo nháp. Chỉ kiểm tra đường dẫn này, chưa phải đánh giá bảo mật toàn hệ thống. |
| Hỏi kiến thức | Câu hỏi về nghỉ giữa hiệp trả 3 trích dẫn trong 11,89 giây. Chưa kiểm định chuyên môn của toàn bộ nội dung trả lời. |

So với [lần đo V5](langgraph-v5-results.json), câu mở đầu 14 ngày chuyển từ 2,86 giây xuống 0,38 giây. Lượt tạo 19 ngày mất 8,31 giây so với 8,80 giây trước đó. Hai lần sửa tiếp theo mất 0,50 và 0,31 giây so với 0,59 và 0,26 giây. Lần kiểm tra lại sau cùng cho 19 ngày mất 10,34 giây, hai lần sửa mất 0,64 và 0,33 giây. Đây là các mẫu đơn lẻ. Lượt hoàn tất 14 ngày dao động từ 14,42 đến 21,34 giây giữa hai lần thử. Chưa có kết luận về tốc độ trung bình hay chi phí.

**Vấn đề còn lại.** Mẫu 19 ngày lưu đúng 45 phút trong tùy chọn nhưng thời lượng ước tính chỉ 14–16 phút trong lần đầu, 14–24 phút khi chạy lại và lặp 3 nhóm bài. Cần đánh giá riêng chất lượng phân bổ khối lượng. Việc đủ số buổi và bữa không chứng minh cường độ hay dinh dưỡng phù hợp. Đổi bài hoặc món cần tên khớp duy nhất. Thay nhiều mục khác loại trong một lệnh chưa được đảm bảo.

## Tái hiện

Các lệnh có `--live` gọi nhà cung cấp đã cấu hình và có thể phát sinh phí. Chạy từng lệnh trên tài khoản thử. Không chấp nhận, lưu vào kho hay áp dụng lịch cá nhân. Bài kiểm tra ghi nhớ cần tài khoản thử không có sở thích đã lưu và xóa tùy chọn thử khi kết thúc.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v6_eval.py --live v6final
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v6_eval.py --live --extended v6final
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v6_eval.py --live --menu v6final
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_compare.py --live v6final monday privacy knowledge
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v5_eval.py --live v6final wording dialogue week
```
