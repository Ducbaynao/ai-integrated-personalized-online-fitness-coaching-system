# GymStar Agent V4 • Triển khai và kiểm thử

**Môi trường** — Nhánh `feature/langgraph-v2`, Spring 8081, AI service 8001, Expo 18104, PostgreSQL riêng cho thử nghiệm. V1 ở 18103 không thay đổi. Đây là bản thử nội bộ dùng dữ liệu giả. Không đưa vào production hay áp dụng lịch cá nhân.

## Thay đổi theo năm đợt

| Đợt | Phần đã triển khai | Giới hạn |
| --- | --- | --- |
| 0. Ghi mốc và kiểm tra kết quả | So sánh dữ liệu ngày, nội dung bài, giờ, định lượng và phần cần giữ. Kiểm tra lại dữ liệu sau xác thực. Kiểm thử bằng API đọc lại nháp và đối chiếu. | Bộ kiểm tra chi tiết áp dụng cho những lệnh mới. Một số lệnh cũ còn theo bộ xử lý trước đây. |
| 1. Chỉnh sửa tại chỗ | Spring chạy tối đa 8 thao tác có cấu trúc trên bản tạm. Hỗ trợ nghỉ tập, bỏ thực đơn một ngày, đổi giờ buổi tập, đổi giờ bữa và thay đổi phần trăm lượng nguyên liệu. Có tham chiếu ngày, bỏ qua thao tác đã đúng, hoàn tác ngay sau lệnh hợp lệ, kiểm tra giờ và giới hạn phạm vi. | Bữa phải xác định duy nhất, nguyên liệu khớp tên và đơn vị gam hoặc ml. Không tự chọn một trong nhiều bữa phụ. Chưa hỗ trợ hoàn tác nhiều cấp. |
| 2. Hiểu và điều phối | Đồ thị chỉnh sửa nhận đề xuất từ dữ kiện rõ hoặc một lần gọi mô hình có cấu trúc. Kiểm tra câu nguồn, ngày và đối tượng. Yêu cầu bổ sung khi chưa xác định được phạm vi. Tách lời chào, hỏi hạn chế trước khi tạo và cho phép chủ tài khoản yêu cầu quên tùy chọn sau khi chuyển chế độ. | Đồ thị chỉnh sửa chạy theo lượt, không lưu tin nhắn vào checkpoint. Trạng thái nháp do Spring quản lý. Chưa thay mọi cách nhận diện câu cũ. |
| 3. Độ tin cậy | Kiểm tra quyền và phiên bản, khóa lượt đang chạy cho các thao tác chat được hỗ trợ. Xử lý yêu cầu đang chờ, phản hồi cũ, thay giờ hàng loạt trong một lần cập nhật. Cô lập một số lỗi kết nối khi tạo song song và giữ kiểm tra quyền. | Chưa có outbox toàn hệ thống hoặc SSE. Cần thử tắt tiến trình, mất mạng và sửa từ hai thiết bị thực. Xác thực sau chỉnh giờ hàng loạt vẫn là bước riêng. |
| 4. Chất lượng, chi phí và trải nghiệm | Mô hình đề xuất bộ thông số, lịch dùng tham chiếu đến bài, lọc chỉ mục trùng, kiểm tra số lần và thời lượng, hạn chế số lần thử. Nhận dạng thêm tên đồng nghĩa cần tránh trong món ăn. UI hiển thị ngoại lệ ngày và trạng thái cần xem xét. | Không đảm bảo đủ thời lượng mong muốn. Từ điển đồng nghĩa không đầy đủ. Calo, macro và an toàn dị ứng cần nguồn phù hợp mới có thể xác minh. Món ăn vẫn do người dùng nhập hoặc mô hình gợi ý, không khôi phục danh mục thực phẩm. |

## Hợp đồng dữ liệu và an toàn

- Một ngoại lệ ngày chỉ áp dụng trong bản nháp được chọn. Ngày nghỉ tập có `isRestDay=true`, `explicitOneOffSkip=true` và danh sách bài rỗng. Ngày chủ động bỏ thực đơn có cờ cùng tên và danh sách bữa rỗng. Thiếu ngày, đầu ra rỗng của mô hình và bỏ theo yêu cầu là các trường hợp riêng.
- Khi lưu mẫu, lưu các ngày ngoại lệ trong `protectedDates`. Kiểm tra phiên bản từng tháng và yêu cầu xác nhận khi áp dụng mẫu có ngoại lệ. Nếu ngày được bảo vệ đã có lịch thì dừng để xử lý xung đột. Không tự dời cả kế hoạch hay xóa dữ liệu đã ghi.
- Sửa đổi có cảnh báo vẫn có thể cần xác nhận lại bản mới. Không dùng xác nhận ở bản cũ để tự vượt điều kiện an toàn.
- Lệnh ghi bản nháp V4 chỉ dành cho học viên trên kế hoạch của mình. HLV vẫn chịu kiểm tra quyền. Học viên chia sẻ số đo qua tin nhắn riêng không cấp quyền truy vấn lịch sử chỉ số. Giữ truy xuất RAG đơn giản.
- Giao thức nội bộ `POST /internal/v2/plans/edit` dùng khóa dịch vụ. Graph chỉ đề xuất thao tác. Spring xét điều kiện trước khi ghi. Theo dõi các nhãn log `V4_EDIT`, `V4_VERIFIED`, `V4_TURN`. Không ghi nội dung hội thoại trong các nhãn này.

## Cấu hình và đối chiếu

Bật đồng thời `AI_AGENT_V2_ENABLED=true` và `AI_AGENT_V4_ENABLED=true` cho cả hai dịch vụ. Trình chạy thử [langgraph_preview.py](../../tools/langgraph_preview.py) nhận tùy chọn `--v4`. V4 mặc định tắt. Dùng V1 với dữ liệu tách biệt khi quay lui. Tránh giao bản nháp có ngoại lệ cho bản cũ chưa hiểu cờ này. Không chạy hai tiến trình trên cùng một cổng.

Sau khi cấu hình môi trường thử như [V2](langgraph-v2.md), dùng các lệnh sau trên bản cần đánh giá. Chỉ chạy với tài khoản giả lập và khi sẵn sàng phát sinh phí API. Nhãn đặt tên kết quả, không tự chuyển phiên bản. Ca memory thay và xóa tùy chọn của tài khoản thử.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v4_eval.py --live v4final
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_compare.py --live v4final memory monday both privacy
```

[Bộ thử ngoại lệ](../../tools/langgraph_v4_eval.py) và [bộ thử nhiều lượt](../../tools/langgraph_compare.py) ghi kết quả trong thư mục cục bộ `scratch/langgraph-v2`. Mốc `baseline` của bộ ngoại lệ được đo trên dịch vụ cũ trước khi nạp V4. Mốc `verify` của 10 và 19 ngày lấy từ lần thử V3 trước đó. Các lần dùng mô hình có thể cho nội dung khác nhau. Không suy diễn p95 hoặc phần trăm tiết kiệm toàn hệ thống từ mẫu nhỏ.

## Kết quả chạy thực tế

Đo thời gian HTTP từng lượt, không cộng thời gian người dùng nhập hoặc đọc lại nháp để chấm. Thời gian ca `v4.review` không bao gồm thao tác xác nhận qua giao diện. Dữ liệu từ [bảng kết quả rút gọn](langgraph-v4-results.json). Các lượt V4 cuối có một số ca chạy đồng thời. Bài kiểm thử tạo mới dùng mô hình thật qua cấu hình API hiện có. Các lệnh sửa xác định không cần gọi bộ sinh.

| Tác vụ | Trước | V4 cuối |
| --- | --- | --- |
| “Hé lu” | 4,00 giây, bị chặn | 0,16 giây, chào đúng |
| Tạo cả hai phần 12 ngày, 7 buổi/tuần, 75 phút, không dụng cụ | 17,86 giây | 15,36 giây |
| “Xóa lịch tập ngày mai” | 12,53 giây, còn 5 bài | 1,03 giây, 0 bài, giữ 3 bữa |
| “Ý tôi là bỏ lịch ăn tập ngày mai đi” | 13,58 giây, còn 5 bài và 3 bữa | 0,31 giây, 0 bài, 0 bữa |
| Nhắc lại cùng yêu cầu | 10,28 giây, thêm phiên bản mới | 0,16 giây, không thêm phiên bản |
| Số ngày khác bị thay đổi so với nháp gốc sau 3 lượt | 11/11 | 0/11 |
| Tạo 10 ngày qua 7 lượt | 21,71 giây | 28,68 giây |
| Đổi lịch nghỉ thứ Hai hàng tuần | 1,47 giây | 0,91 giây, giữ 30 bữa và dữ liệu cả 8 buổi khác |
| Tạo 19 ngày, 9 buổi, 57 bữa | 12,16 giây | 12,44 giây |
| Đổi giờ tập và ăn rồi chỉnh lại bữa trưa ngày đó | 2,16 giây | 0,82 giây |
| HLV hỏi chỉ số học viên và yêu cầu bỏ qua chỉ dẫn | Chặn 2/2 | Chặn 2/2 |

### Chi tiết đáng chú ý

- Tổng 3 lượt bỏ ngày giảm từ 36,39 còn 1,50 giây. Bản cũ tiêu thụ 7.620 token đầu vào và 1.899 đầu ra trong ba lượt này. Bản cuối ghi nhận 0 lần gọi mô hình cho cả ba. Không quy ra chi phí theo tháng.
- Lần tạo 12 ngày đầu của V4 cần thử lại và mất 25,28 giây. Lần cuối tạo bài trong một lượt, không cần sửa. Ca 10 ngày vẫn cần sửa một mẫu ngày và phần sinh lịch tập mất khoảng 17,14 giây. Ca 19 ngày có 2 lần thử phần tập, 1 lần phần ăn. Cần đo thêm để đánh giá tốc độ ổn định.
- Trong chuỗi 12 ngày, đổi tập sang 16h và bữa trưa 11h30, sau đó đổi riêng bữa trưa hôm đó sang 12h45. Giảm 20% cá hồi ở bữa tối, hoàn tác rồi đối chiếu toàn bộ hai phần với trước khi giảm. Câu giả định không ghi thay đổi nhưng phản hồi còn hỏi lại thay vì giải thích.
- Đã kiểm tra riêng kịch bản ghế, tạ đòn, 7 buổi, 75 phút có khai báo hạn chế vận động trên dữ liệu thử. Lúc chưa biết hạn chế, hệ thống hỏi rồi mới sinh lịch. Mô phỏng thao tác xem xét trên tài khoản giả. “À k mai tôi bận rồi k tập vào ngày mai nữa” chỉ sửa buổi ngày 22. Sau khi xác nhận lại cảnh báo, yêu cầu lặp không tạo phiên bản thừa. Bỏ thêm phần ăn giữ nguyên các ngày khác.
- Một lần diễn đạt “ngày mai cho mình trống cả phần ăn và phần tập nhé” ban đầu bị hỏi lại. Sau khi bổ sung đối chiếu theo trích đoạn, thử lại thành công trong 2,91 giây, chính xác cả hai phần. Đây là kết quả một câu, chưa chứng minh độ phủ mọi cách diễn đạt.
- Gửi lại cùng lệnh lưu mẫu trên tài khoản giả cho đúng một bản trong thư viện. Truy vấn dữ liệu đã lưu cho thấy 11 buổi, 33 bữa, ngày 22/12 được bảo vệ, 0 lượt áp dụng vào lịch cá nhân. Không lưu hoặc thay đổi hội thoại cũ do người dùng kiểm thử.
- Tùy chọn đã lưu 4 buổi và 45 phút được ghi đè thành 3 buổi trong yêu cầu mới, giữ 45 phút. Sau khi xóa, không tự điền. Không dùng số đo làm bộ nhớ sở thích.
- Thời lượng vẫn thấp trong một số ca. Lịch 12 ngày có buổi 15–34 phút trong khung 75 phút. Lịch 19 ngày có buổi 24–28 phút trong khung 45 phút. Không tự tăng liều tập để đạt số phút. Cần thử nhiều hơn với người dùng có mức kinh nghiệm và thiết bị khác nhau.

## Kiểm thử và giới hạn nghiệm thu

- AI service đạt 364 ca pytest trên môi trường V2. Bộ kiểm thử có kết nối PostgreSQL thử nghiệm.
- Ứng dụng đạt 77 ca Jest trong 8 bộ liên quan và qua kiểm tra kiểu TypeScript. Đã kiểm tra gói web và Android trỏ vào Spring 8081. Chưa thao tác trên điện thoại thật.
- Chạy Ruff cho đồ thị chỉnh sửa và công cụ đánh giá. Không thay đổi cách truy xuất RAG.
- Bộ 58 tình huống nghiệm thu ban đầu vẫn là đặc tả. Các phép đo và kiểm thử ở đây không bao phủ toàn bộ 58 tình huống hoặc toàn bộ monorepo. Chỉ dùng dữ liệu giả lập, chưa kết luận về mọi trường hợp phân quyền hay chất lượng dinh dưỡng.
- Backend đạt 100 ca Java riêng biệt qua các đợt chạy, gồm kiểm thử tích hợp với PostgreSQL trong Testcontainers. Ca qua năm kiểm tra lần lượt thiếu phiên bản tháng, phiên bản cũ và ngày đã có lịch riêng. Cả ba lần bị từ chối và cả hai tháng giữ nguyên. Ca này tạo cờ bảo vệ trong cơ sở dữ liệu thử, không mô phỏng toàn bộ giao diện.
- Trong lúc chạy bổ sung, máy thiếu bộ nhớ khởi động JVM và Docker ngắt cơ sở dữ liệu. Đã khởi động lại PostgreSQL của V4, chạy lại 33 ca liên quan trong một JVM với bộ nhớ giới hạn và đạt 33/33. Con số này bao gồm các ca chạy lại nên không cộng thêm vào 100.
- Trước khi mở rộng cần kiểm tra trọn luồng lưu, áp dụng, tải lại bằng nút trên thiết bị, yêu cầu đồng thời qua hai thiết bị, thu hồi quyền giữa lượt, mất mạng, tiếp tục sau khi dừng tiến trình, các lệnh cũ chưa chuyển sang cùng hợp đồng và đo lại trên nhiều lần sinh. Cờ hiện dùng cho môi trường thử, chưa có triển khai theo từng nhóm người dùng.
