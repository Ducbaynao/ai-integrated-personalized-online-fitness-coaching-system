# GymStar • Kiểm thử lịch tập và thực đơn nhiều ngày

Ngày 21/12/2026, môi trường cục bộ cách ly. Mô hình gpt-4o-mini-2024-07-18 qua API thật, Spring Boot, FastAPI và PostgreSQL tạm. Không triển khai lên hệ thống đang phục vụ người dùng.

## Kết quả cuối cùng

Đạt 23/23 lượt theo kịch bản, gồm 3 lượt hỏi bổ sung và 3 lượt từ chối chỉnh sửa ngoài phạm vi. Đạt 28 kiểm thử backend và 16 kiểm thử Python. Không phát sinh thêm hàng trong bốn bảng được giám sát về kế hoạch, lịch tập, nhật ký tập và đề xuất. Container thử đã được dọn.

| Số ngày | Thời gian tạo | API tập | API ăn | Buổi tập | Bữa ăn | Lượt thành phần tính đúng |
|---|---:|---:|---:|---:|---:|---:|
| 3 | 10,564 s | 3,580 s | 5,239 s | 2 | 9 | 25/25 |
| 7 | 13,146 s | 4,208 s | 6,717 s | 3 | 21 | 75/75 |
| 14 | 19,554 s | 10,610 s | 6,869 s | 6 | 42 | 126/126 |

Đã đối chiếu 226 lượt thành phần, 72 bữa và 24 tổng ngày. Các phép sửa giờ giữ nguyên nguyên liệu và tổng ngày. Các lượt sửa hợp lệ và hoàn tác mất 0,391–1,212 giây. Chỉ có 6 lần gọi mô hình chat, đều ở bước tạo. Ước tính phí API gồm embedding là 0,00297 USD cho lần cuối và 0,00815 USD cho cả ba lần theo bộ đo của dự án.

Ca 3 ngày trước đây mất 24,132 giây trong `scratch/combo21-6`, lần này giảm khoảng 56,2%. Danh mục lần trước trống, dữ liệu và độ trễ nhà cung cấp có thay đổi. Mỗi thời lượng chỉ đo một lần trên bản cuối, chưa đủ để kết luận mức cải thiện trung bình. Chưa có số đo trước sửa tương đương cho 7 và 14 ngày.

Kiểm tra lại ngoại tuyến bằng `services/ai-service/.venv/Scripts/python.exe scratch/verify_long21.py scratch/long21-3 --slots` tại thư mục gốc dự án.

## Phạm vi và cách kiểm tra

Tài khoản học viên thử đã hoàn thành hồ sơ, trình độ trung cấp, 12 tháng kinh nghiệm, tạ đơn, mục tiêu tăng cơ, không khai báo dị ứng hay chấn thương. Mỗi độ dài dùng một hội thoại riêng. Kịch bản gồm 7 lượt cho 3 ngày, 7 lượt cho 7 ngày và 9 lượt cho 14 ngày.

1. Tạo đồng thời lịch tập và thực đơn từ ngày mai, tập lúc 17h. Xác nhận 3 buổi mỗi tuần, 45 phút mỗi buổi ở lượt kế tiếp.
2. Đổi giờ tập ngày 1 cùng bữa sáng ngày 1. Dùng “ngày đó” để chỉnh riêng bữa sáng.
3. Ghép yêu cầu hợp lệ với bữa sáng ngày 99. Yêu cầu phải bị chặn toàn bộ và không sinh phiên bản.
4. Đảo thứ tự hai yêu cầu chỉnh giờ, sau đó hoàn tác. Kiểm tra cả hai phần khôi phục chính xác.
5. Với 14 ngày, chỉnh buổi tập ngày 8 và bữa sáng ngày 14 cùng lúc, sau đó sửa riêng bữa sáng ngày 14. Kiểm tra cả tuần vượt qua năm mới.

Đo thời gian từ lúc gửi lượt xác nhận đến khi API trả bản nháp. Thời gian này bao gồm cả hai lần gọi mô hình. Độ trễ giao diện điện thoại và thời gian người dùng trả lời nằm ngoài phép đo.

## Thay đổi và phát hiện

- Dùng cấu trúc gọn cho yêu cầu đủ điều kiện từ 3 đến 14 ngày. Backend vẫn kiểm tra bản nháp sau khi dịch vụ AI mở rộng kết quả. Yêu cầu có ràng buộc bài tập từ ảnh giữ luồng cũ.
- Lần đầu, cả hai lịch dài bị chặn vì sai số buổi. Hệ thống hiện chọn ngày tập theo các tuần 7 ngày tính từ ngày bắt đầu, loại ngày bận, ưu tiên ngày được chọn và phân bố khoảng nghỉ. AI chỉ sinh bài cho ngày tập.
- Lần hai, 7 ngày mất 13,257 giây, 14 ngày mất 17,089 giây. Cả 23 lượt qua kiểm tra phiên bản. Phát hiện các bài bị xếp cách nhau 2–3 phút. Bản sau chia đều khung giờ gợi ý và kiểm tra thời gian nghỉ cùng thời lượng tối thiểu. Đây là giờ dự kiến, chưa phải đo thời gian tập thực tế.
- AI dùng lại công thức theo ngày. Spring tính từ phiên bản thực phẩm và khối lượng, dùng lại phép tính giống nhau trong cùng lần kiểm tra. Khi tra theo tên, không tự chọn thực phẩm chỉ vì khớp một phần tên. Món thiếu căn cứ vẫn cần xác minh. Chat báo số ngày đủ dữ liệu riêng với trạng thái đối chiếu chỉ tiêu.

## Giới hạn

Danh mục thử gồm 12 thực phẩm với số liệu nhân tạo để kiểm tra phép tính. Mã thực phẩm chỉ dùng trong cơ sở dữ liệu tạm. Bộ kiểm tra tính lại kcal, protein, carbohydrate và chất béo theo khối lượng chia 100, đối chiếu từng thành phần, bữa, ngày và các phiên bản. Kết quả không xác nhận chất lượng dinh dưỡng thực tế hoặc độ phủ danh mục vận hành. Mục tiêu tăng cơ trong chat không tự tạo chỉ tiêu số.

Các ca chỉnh sửa kiểm tra giờ, ngữ cảnh và hoàn tác trong cùng hội thoại. Chưa đánh giá đổi bài, đổi nguyên liệu, ghi nhớ qua hội thoại mới, lưu vào lịch thật hoặc thử tải đồng thời. Công thức có thể lặp lại. Nên đo thêm trên danh mục đã duyệt và các ca có dị ứng, món ngoài danh mục, nguyên liệu sống và chín, thực đơn cần đa dạng cao.

## Bằng chứng

Kịch bản nằm trong `scratch/qa_long21.py`. Dùng `scratch/verify_long21.py` để đối chiếu bản nháp với dữ liệu giả lập. Thư mục `scratch/long21-1`, `scratch/long21-2` và `scratch/long21-3` chứa kết quả cục bộ từng lần. Chỉ chia sẻ báo cáo tổng hợp, tránh phát tán nhật ký thô.
