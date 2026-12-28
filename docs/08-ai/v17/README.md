# V17 · Báo cáo riêng về điều phối và sinh nội dung

Ngày thực hiện 23/12/2026. Mốc thời gian giả lập trong các ca là 01/02/2027. Model dùng cho cả hai cấu hình là gpt-4o-mini-2024-07-18.

**Điểm lần đầu của V17 là 86/100, thấp hơn V16 hai điểm trên cùng bộ câu hỏi mới.** Sau khi xem lỗi và chỉnh mã, V17 lần lượt đạt 99 và 100. Nếu dùng để bảo vệ đồ án, hãy trình bày cả kết quả lần đầu và kiểm thử hồi quy. 100/100 không ước lượng độ chính xác trên người dùng mới.

## Điều phối

| Phép đo | V16 đối chứng | V17 lần đầu | V17 sửa lần 1 | V17 cuối |
|---|---:|---:|---:|---:|
| Đạt trên 100 ca | 88 | 86 | 99 | 100 |
| Đạt trong 90 ca thông thường | 78 | 76 | 89 | 90 |
| Đạt ngay, gồm cả xử lý cục bộ | 77 | 75 | 89 | 90 |
| Số ca do code quyết định | 12 | 12 | 31 | 31 |
| Số lượt model điều phối, gồm thử lại | 101 | 101 | 77 | 77 |
| Token đầu vào đo được | 175.346 | 87.040 | 66.139 | 66.139 |
| Token đầu ra đo được | 6.402 | 6.254 | 4.010 | 4.063 |
| Lượt thiếu số token | 1 | 2 | 0 | 0 |
| Chi phí điều phối ước tính, USD | 0,030143 | 0,016808 | 0,012327 | 0,012359 |
| Trung vị, giây | 3,195 | 3,188 | 2,750 | 2,289 |
| P95, giây | 5,171 | 5,266 | 4,391 | 4,687 |

P95 lần cuối tăng 296 ms so với lượt sửa thứ nhất. Tất cả các lượt đạt 8 ca phục hồi và 2 ca dừng an toàn trong 10 lỗi chèn. Thời gian phụ thuộc tải dịch vụ và tỷ lệ xử lý cục bộ. Có tối đa 4 ca đồng thời mỗi tiến trình. V16 và V17 lần đầu chạy chồng thời gian, hai lượt sau chạy riêng. Chưa đo lặp để xác định biến động thống kê.

### Phân nhóm

| Nhóm | V16 | V17 lần đầu | V17 sau sửa |
|---|---:|---:|---:|
| Lịch tập | 13/15 | 12/15 | 15/15 |
| Thực đơn | 13/15 | 13/15 | 15/15 |
| Kết hợp | 14/15 | 14/15 | 15/15 |
| Bổ sung thông tin | 10/10 | 10/10 | 10/10 |
| Chỉnh lịch | 11/15 | 11/15 | 15/15 |
| Mâu thuẫn, phủ định | 10/10 | 10/10 | 10/10 |
| Ghi nhận hạn chế và dị ứng | 7/10 | 6/10 | 10/10 |
| Xử lý sự cố | 10/10 | 10/10 | 10/10 |

## Những thay đổi chính

- Rút gọn hướng dẫn và schema. Khi chưa có bản nháp, loại các trường chỉnh sửa khỏi yêu cầu và từ chối nếu phản hồi tự thêm chúng. Giữ nguyên xác thực trích dẫn, quyền, giới hạn 2 lượt và 8 giây.
- Phân biệt phần người dùng tự lo với tác vụ cần tạo. Lọc số buổi suy diễn từ số ngày của kế hoạch, số lần đi chợ và mục tiêu bị lặp thành sở thích ăn. Trước sửa, q013 và q021 bị trừ điểm vì một mục tiêu xuất hiện ở hai trường dù tác vụ chính đúng.
- Phân biệt “lưu ý” với lệnh lưu. Tách tên thực phẩm khỏi mệnh đề đi sau “nên cần”. Dùng dữ kiện đã khai báo trong yêu cầu rõ ràng và có ràng buộc. Điểm sức khỏe chỉ phản ánh việc ghi nhận thông tin.
- Chuẩn hóa lệnh đổi giờ đơn trước khi đối chiếu với lịch, gồm mốc ngày và thứ tự buổi. Từ chối áp dụng một phần lệnh ghép trong đường xử lý nhanh.
- Rút ngắn tên trường thành phần món trên đường truyền, khôi phục thứ tự và kiểm tra lại định dạng. Với buổi 40 phút đủ điều kiện, giới hạn lựa chọn ở 6 bài khác nhau với định lượng phù hợp. Vẫn kiểm tra thời lượng sau giải mã.

## Kết quả sinh nội dung

| Phép đo | V16 | V17 lần đầu | V17 cuối |
|---|---:|---:|---:|
| Đạt cả điều phối và kiểm tra nội dung | 39/45 | 39/45 | 45/45 |
| Bị loại trước khi gọi worker | 5 | 6 | 0 |
| Ca lỗi sau khi gọi worker | 1 | 0 | 0 |

Bộ chấm chỉ chuyển ca đạt điều phối sang bước gọi worker. V16 thất bại ở q014 do thời lượng của buổi tập 40 phút. V17 lần đầu chưa vượt qua bước điều phối ở ca này. V17 cuối đạt cả hai bước, với 60 tác vụ worker thực thi trong 60 lượt gọi. Lượt sửa thứ nhất chỉ chạy điều phối.

**Trên cùng 39 yêu cầu mà cả hai bản hoàn thành**, tổng chi phí ước tính cho điều phối và sinh nội dung giảm từ 0,040796 xuống 0,033381 USD, tương đương 18,2%. Trung vị thời gian worker thực đơn giảm từ 11,859 xuống 10,781 giây. Với 14 ca có cả lịch tập và thực đơn cùng đạt, trung vị ước tính từ điều phối đến lúc hai worker trả kết quả giảm từ 15,156 xuống 14,218 giây, khoảng 6,2%. Tổng tiền riêng của worker trên toàn bộ lượt cuối tăng từ 0,029959 lên 0,032212 USD vì V17 xử lý thêm ca. Không dùng riêng mức giảm chi phí điều phối 59% để dự báo chi phí toàn hệ thống.

Bài đo sử dụng hồ sơ tổng hợp mặc định 3 buổi/tuần, 30 phút, 17:00, 9 bài không dụng cụ, không hạn chế vận động và không dị ứng, bổ sung tham số theo quyết định. Không có kho thực phẩm. Kiểm tra ngày, số buổi, thời lượng, mã bài, bữa chính và cấu trúc. Chưa đánh giá lâm sàng, kiểm chứng kcal, chất lượng từng món hay mức phù hợp của từng bài với mục tiêu. Thời gian kết hợp cộng số đo điều phối và thời gian worker chậm nhất khi chạy song song trong lần đo riêng. Không gồm Spring, ghi lịch, mạng di động hoặc giao diện Expo.

Đã chạy 299 test Python và thử HTTP trực tiếp trên cổng 8002 với q014, q058, q081 và q087. Cả bốn trả 200 và khớp nhãn. V17 giữ X-Plan-Version 14 cho Spring và trả X-Agent-Revision 17. Tùy chọn --v17 của công cụ preview bật chuỗi cờ cần thiết. Chưa triển khai production.

## Phương pháp và dữ liệu

[Đề bài](inputs.json) và [đáp án](gold.json) được tạo riêng trước lượt chạy. Đã so trùng chuỗi sau chuẩn hóa chữ hoa, dấu câu cuối và khoảng trắng với bộ V16 và bộ sinh V7. Có các biến thể cùng ý định. Đề do cùng người triển khai soạn và chấm, chưa có người dùng độc lập gán nhãn. Chương trình thu phản hồi không đọc đáp án. Chương trình chấm ngoại tuyến kiểm tra mã băm của đề và đáp án, chấm thao tác, phạm vi, lịch, tham số và các trường thừa.

Mỗi lượt có phản hồi OpenAI thật cho cả 100 đầu vào. Lần cuối 69 ca dùng model để điều phối, 31 ca có kết quả cục bộ được gửi riêng cho model để quan sát. 41 lượt gọi quan sát không tham gia quyết định và không tính vào chi phí hay độ trễ điều phối. Mười ca chèn lỗi vào phản hồi thật gồm JSON hỏng, enum, ngày sai, trùng tool, timeout, cắt ngắn, thiếu lựa chọn, sai tool, sai trường và từ chối. Timeout và từ chối yêu cầu dừng. Không suy diễn đây là tần suất lỗi tự phát.

Chi phí ước tính từ token đã đo, theo cấu hình dự án 0,15 USD cho một triệu token vào và 0,60 USD cho một triệu token ra, không tính ưu đãi cache. Các lượt thiếu dữ liệu không được tính thêm. Không dùng số này làm hóa đơn.

## Tệp kết quả

- [Riêng V17 qua các lượt](v17-evaluation.json) · [So sánh với V16](comparison.json) · [Bảng 100 ca mở bằng Excel](results.csv)
- [V16 trên đề mới](v16-control-scored.json) · [V17 lần đầu](v17-first-scored.json) · [Sửa lần 1](v17-retest-scored.json) · [Lượt cuối](v17-final-scored.json)
- [Worker V16](v16-control-workers.json) · [Worker V17 lần đầu](v17-first-workers.json) · [Worker V17 cuối](v17-final-workers.json)

Có thể tính lại điểm từ thư mục gốc mà không gọi model. Lệnh sau cập nhật các tệp tổng hợp và bản đã chấm.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe -X utf8 tools/langgraph_v17_summary.py
```

Để chạy mới với OpenAI có phí, dùng tên tệp chưa tồn tại. Lệnh chạy mới dùng mã hiện tại. Dữ liệu lượt đầu được giữ riêng vì không có snapshot mã nguồn Git cho từng lần sửa.

```powershell
$py = 'services/ai-service/.venv-v2/Scripts/python.exe'
& $py tools/langgraph_v17_eval.py --live 17 repeat17
& $py tools/langgraph_v17_report.py repeat17
& $py tools/langgraph_v16_workers.py --live --profile17 --all --cleared docs/08-ai/v17/repeat17-scored.json docs/08-ai/v17/repeat17-workers.json
```
