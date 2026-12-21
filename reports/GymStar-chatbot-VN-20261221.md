# GymStar • Đổi bài, thay món và điều chỉnh khẩu phần

Ngày 21/12/2026. Thử trực tiếp API chatbot trên Spring Boot và FastAPI cục bộ, PostgreSQL tạm và mô hình gpt-4o-mini-2024-07-18. Tài khoản học viên mô phỏng đã hoàn thành hồ sơ, tập với tạ đơn 3 buổi mỗi tuần, 45 phút mỗi buổi. Danh mục bài tập được dựng riêng cho kiểm thử. Không dùng số đo cá nhân thật, không triển khai lên hệ thống đang phục vụ người dùng.

## Nguồn thực phẩm

28 dòng được chọn từ [Bộ Y tế, Viện Dinh dưỡng, Bảng thành phần thực phẩm Việt Nam, NXB Y học 2007](https://almedia.com.vn/wp-content/uploads/2025/12/VTN_FCT_2007.pdf). Bản PDF được lưu trên máy chủ bên thứ ba vì liên kết tải FAO trả lỗi 404. Đã kiểm tra mã, kcal, protein, glucid, lipid của từng dòng theo 100 g phần ăn được. Cột page là số trang PDF. Không thay dấu gạch bằng số 0. Đây là dữ liệu tham chiếu của ấn bản 2007, chưa phải xác nhận cho mọi nhãn hàng, cách chế biến hoặc khẩu phần thực tế.

- [Dữ liệu CSV](../services/backend/src/main/resources/nutrition/vn-fct-2007.csv) dùng riêng cho đề xuất thực đơn chat. Mỗi dòng có mã nguồn VN-FCT-2007, trang và định danh phiên bản. Không ghi thành thực phẩm USDA hoặc thay đổi nhật ký ăn.
- Có thể chạy lại phép đối chiếu bằng `python scratch/check_vn_fct_2007.py <đường-dẫn-PDF>` khi cài PyMuPDF. Công cụ kiểm tra SHA-256 của bản PDF trước khi so khớp. Tên hiển thị tiếng Việt được chuẩn hóa thủ công.
- Kiểm thử số học đọc độc lập CSV, tính lại từng thành phần theo gam, cộng bữa và ngày trước khi làm tròn. Ví dụ, [đậu phụ nướng mã 3027](https://almedia.com.vn/wp-content/uploads/2025/12/VTN_FCT_2007.pdf#page=93) 180 g cùng [cà chua mã 4005](https://almedia.com.vn/wp-content/uploads/2025/12/VTN_FCT_2007.pdf#page=107) 100 g cho 225,2 kcal, 24,72 g protein, 5,44 g glucid và 11,72 g lipid. Tổng này chỉ gồm hai nguyên liệu đã nêu.

## Hội thoại kiểm thử

1. Tạo đồng thời lịch tập và thực đơn 7 hoặc 14 ngày từ ngày mai. Xác nhận tần suất và thời lượng trong lượt tiếp theo.
2. Đổi bài đầu tiên ngày 1 sang bài chưa có trong buổi đó. Chọn tên đích sau khi đọc bản nháp.
3. Thay cả bữa trưa ngày 6 hoặc ngày 8 bằng đậu phụ và cà chua. Yêu cầu đổi riêng đậu phụ trong “ngày đó” sang đậu phụ nướng.
4. Lần lượt tăng lên 220 g, bớt 30 g, thêm 20 g, giảm xuống 160 g. Yêu cầu giảm tiếp 200 g phải bị từ chối. Hoàn tác phải khôi phục 210 g.
5. Ghép đổi bài ngày 99 với thay bữa sáng hợp lệ để kiểm tra không lưu nửa yêu cầu. Sau đó đổi cả bài và bữa sáng hợp lệ rồi hoàn tác cả hai.

## So sánh các lượt chạy

Thời gian tính từ lúc gửi lượt xác nhận đến khi trả về bản nháp cả hai phần. Mỗi cấu hình chỉ đo một lần, phụ thuộc độ trễ API và máy chạy. Tổ hợp được đếm theo các tiêu đề bữa trong một ngày, không phải số công thức riêng biệt.

| Đợt | 7 ngày | 14 ngày | Tổ hợp 7 ngày | Tổ hợp 14 ngày |
|---|---:|---:|---:|---:|
| Dùng danh mục Việt Nam, để mô hình xếp từng ngày | 15,986 s | 23,531 s | 2 | 3 |
| Rút gọn dữ liệu bài tập và xoay vòng 9 công thức | 12,791 s | 15,376 s | 7 | 13 |
| Bản cuối, điều chỉnh cách ghép ba bữa | 14,010 s | 14,682 s | 7 | 14 |

Hai đợt đầu đều đạt 28/28 lượt theo kịch bản, kể cả các yêu cầu phải bị từ chối. Khi người dùng nêu ràng buộc riêng về bữa hoặc ngày, chatbot có thể dùng luồng xếp theo ngày. Không tự tạo chỉ tiêu dinh dưỡng từ mục tiêu tăng cơ.

## Kết quả bản cuối

32/32 lượt đúng hành vi mong đợi trong hai hội thoại 16 lượt. Trong đó có 2 lượt hỏi bổ sung và 4 lượt chặn yêu cầu không hợp lệ. Đạt 35 kiểm thử Java và 18 kiểm thử Python. Bản 14 ngày nhanh hơn khoảng 37,6% so với đợt đầu dùng cùng nguồn Việt Nam. Chưa đủ mẫu để bảo đảm dưới 15 giây cho mọi lần chạy.

| Bản nháp ban đầu | Thành phần có số liệu | Bữa tính đủ | Ngày tính đủ | Công thức theo tiêu đề |
|---|---:|---:|---:|---:|
| 7 ngày | 61/63 | 19/21 | 5/7 | 9 |
| 14 ngày | 184/184 | 42/42 | 14/14 | 9 |

Hai lượt nguyên liệu “Nước” không có mã tương ứng trong 28 dòng. Bộ kiểm tra ban đầu yêu cầu mọi món đều có số liệu nên dừng ở đây. Sau khi xem bản nháp, đã bổ sung kiểm tra bắt buộc cho món ngoài danh mục. Món phải thiếu mã và chỉ số, bữa và ngày phải thiếu tổng, thông báo phải ghi đúng số ngày có dữ liệu. Toàn bộ 245 lượt nguyên liệu có căn cứ đều khớp số liệu tính độc lập.

Hai lượt bổ sung mỗi hội thoại kiểm tra thay bữa tối ngày 2 bằng cơm gạo lứt đã nấu và cà chua rồi hoàn tác. Cả hai lần đều giữ số liệu cà chua, không lấy dữ liệu gạo chưa nấu để tính cơm, không xuất tổng thiếu và khôi phục đúng phiên bản. Ví dụ trong lịch 14 ngày, Biceps Curl được thay bằng Shoulder Press, rồi đổi sang Romanian Deadlift cùng lúc với thay bữa sáng. Hoàn tác đã trả lại cả bài tập và bữa ăn.

Các lượt sửa hợp lệ và hoàn tác mất 0,257–1,151 giây. Bản cuối có 4 cuộc gọi mô hình chat ở bước tạo. Tổng chi phí ước tính cho ba đợt gồm embedding khoảng 0,00672 USD. Container dữ liệu thử đã dọn. Tệp kiểm thử nằm trong `scratch/qa_vn21.py`. Đối chiếu lại bằng `python scratch/verify_vn21.py scratch/vn21-3` tại thư mục gốc dự án.

## Giới hạn

Đã kiểm tra bản nháp qua API và phiên bản trong cơ sở dữ liệu. Chưa kiểm thử giao diện điện thoại, đổi bài theo mọi tên đồng nghĩa, quy đổi bát hoặc tô, dị ứng phức tạp hay nghiệm thu thực đơn cho mục tiêu sức khỏe. Một số nguyên liệu dùng khối lượng trước chế biến. Nên bổ sung bảng món chín có nguồn riêng và kiểm thử thêm cách đặt câu không nêu rõ ngày, bữa hoặc số gam.
