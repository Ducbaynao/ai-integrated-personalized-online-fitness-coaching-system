# V16 · Báo cáo riêng ngày 23/12/2026

V16 đạt **90/90 yêu cầu thông thường** và **10/10 tình huống xử lý lỗi** sau sửa. Trong 10 tình huống đó, 8 ca trả lại đúng đề xuất sau khi gọi lại, 2 ca trả về ASK khi mô phỏng timeout và từ chối. 100 điểm bao gồm việc dừng đúng lúc.

## Kết quả từng phần

| Phép đo | Lần đầu | Sau sửa |
|---|---:|---:|
| Quyết định đạt, gồm kiểm tra trường tự suy diễn | 97/100 | 100/100 |
| Ca thông thường đạt ngay, tính cả xử lý bằng code | 84/90 | 90/90 |
| Ca thông thường cần model và đạt sau một lần gọi | 67/73 | 53/53 |
| Số lần gọi điều phối, gồm thử lại | 96 | 71 |
| Trung vị điều phối | 3,016 giây | 2,696 giây |
| P95 điều phối | 5,625 giây | 4,344 giây |
| Ca sinh nội dung đạt với hồ sơ tổng hợp | 42/45 | 45/45 |
| Trung vị ước tính tạo cả lịch và thực đơn trên ca đạt | 15,821 giây | 15,516 giây |

Đợt cuối sử dụng gpt-4o-mini-2024-07-18. Có 63 ca dùng model trên đường xử lý chính, 37 ca do code quyết định. Với nhóm xử lý bằng code, công cụ vẫn gửi yêu cầu tổng hợp đến model độc lập để quan sát, không dùng kết quả đó để thay quyết định của hệ thống. Tổng cộng nhận phản hồi thật cho cả 100 đầu vào, gồm 71 lần gọi điều phối và 40 lần gọi kiểm tra độc lập. Không cộng độ trễ kiểm tra độc lập vào latency điều phối.

Bộ chấm kiểm tra tác vụ, phạm vi, ngày, số ngày, thao tác chỉnh sửa và các trường ràng buộc theo từng ca. Điểm nghiêm ngặt kiểm tra thêm các trường bị thiếu và các giá trị tự suy diễn trên các nhóm có nhãn tương ứng. Nhóm sức khỏe đo khả năng giữ thông tin đã khai báo. Chưa kiểm định an toàn y khoa hay xác nhận tác dụng của bài tập.

### Lỗi đã tái hiện và xử lý

- `meals-030` từng bị từ chối do trường sở thích không có bằng chứng. Bổ sung chỉ dẫn phân biệt đối tượng ăn với sở thích, giới hạn từ trích dẫn theo tin nhắn và lọc trường không liên quan.
- `missing-047` bị hiểu sai ngữ cảnh. Khi đang hỏi cả hai trường, code có thể nhận trực tiếp tần suất và thời lượng nếu câu trả lời khớp đầy đủ.
- `edit-058` bị lỗi schema. Với lệnh đơn có ngày và giờ rõ ràng, dùng bộ phân tích hiện có và kiểm tra bản nháp, phạm vi ngày, loại thao tác, phủ định trước khi trả đề xuất.
- `both-040` và `meals-020` quá thời gian. Với yêu cầu 3–6 ngày chỉ có mục tiêu và khai báo không dị ứng, dùng định dạng 9 món và ghép theo ngày. Giữ nguyên đường xử lý cho yêu cầu có hạn chế riêng. Hai ca này đạt ở lần chạy lại. Dữ liệu chưa đủ để kết luận mọi timeout đều đã được giải quyết.
- Phần sinh nội dung cuối gồm 15 lịch tập, 15 thực đơn và 15 yêu cầu kết hợp, tổng 60 tác vụ worker và 61 lượt gọi. `both-042` cần gọi lại một lần. Dữ liệu lần đầu có 2 lượt timeout thiếu số token.

### Phạm vi và giới hạn

Bộ 100 ca được tạo từ mẫu với ngày tham chiếu 22/12/2026. Mười lỗi được chèn sau khi nhận phản hồi thật lần đầu, gồm JSON hỏng, enum sai, ngày sai, trùng lệnh, timeout, cắt ngắn, thiếu lựa chọn, sai tool, trường không có bằng chứng và từ chối. Không phải mười lỗi tự phát của OpenAI.

Phần 45 ca là phép thử thêm, dùng kết quả điều phối đã lưu để gọi trực tiếp các worker. Hồ sơ thử cung cấp 3 buổi/tuần, 30 phút, 17:00, 9 bài không dụng cụ, khai báo không hạn chế, mục tiêu ăn duy trì và không dị ứng. Chấm theo số ngày, buổi, thời lượng, mã bài, tính duy nhất, ba bữa chính và các quy tắc worker. Chưa chấm đầy đủ tính phù hợp của từng món, mục tiêu sức bền, sự đa dạng hoặc độ chính xác của kcal. Thời gian kết hợp là tổng độ trễ điều phối và worker chậm nhất khi chạy song song ở hai lượt đo riêng. Không đo mạng di động, Spring, lưu kho hay áp dụng lịch.

Không có thao tác ghi tài khoản trong benchmark. Chỉ tiêu ghi trái phép chưa được đo toàn trình. Không coi đây là kết quả trên tập độc lập vì đã dùng lỗi của chính bộ này để sửa V16. Cần tập câu hỏi mới trước khi dùng điểm để dự báo độ tin cậy thực tế.

## Dữ liệu gốc

- [Bản đánh giá V16 riêng](v16-evaluation.json) và [100 đầu vào với nhãn](manifest.json)
- [Điều phối lần đầu](v16-initial.json) và [điều phối sau sửa](v16-final.json)
- [Worker lần đầu](workers16-initial.json) và [worker sau sửa](workers16-final.json)
- [Bảng so sánh](../langgraph-v16.md) và [dữ liệu so sánh](comparison.json)

Trường `original.firstPass` đếm số ca thông thường đạt với đúng một lượt model. `firstAttemptIncludingLocal` tính thêm ca xử lý bằng code. `original.inputTokens` và `original.outputTokens` gồm cả lượt kiểm tra độc lập. Các trường `routeInput` và `routeOutput` chỉ tính điều phối.
