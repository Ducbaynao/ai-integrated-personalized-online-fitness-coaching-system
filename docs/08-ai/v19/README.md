# V19 · Hội thoại nhiều lượt và kiểm thử Expo Go Android

Ngày 23/12/2026 trên môi trường phát triển. Model gpt-4o-mini-2024-07-18. Không phát hành production.

## Kết quả

**V19 đạt 30/100 ở lần chạy đầu và 100/100 sau sửa.** V18 đạt 20/100 trên cùng bộ ca mới. 70 ca chứa cùng một lỗi nhận diện ngày. Trong phép thử đổi cách viết ngày, V18 đạt 78/100 và V19 đạt 99/100. Không suy rộng điểm 100/100 thành độ chính xác thực tế.

| Đợt chạy | Chuỗi đúng | Lượt đúng / 540 | Sửa đúng / 230 | Hỏi lại đúng / 50 | Gọi / nhận phản hồi model | Token đo được | TB mỗi chuỗi | P95 mỗi lượt |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| [V18](baseline.jsonl) | 20 | 180 | 50 | 50 | 169 / 162 | 133.916 | 6,86 s | 5,52 s |
| [V19 đầu](first.jsonl) | 30 | 190 | 60 | 50 | 174 / 167 | 139.399 | 6,91 s | 6,00 s |
| [V19 sau sửa](repaired.jsonl) | 100 | 540 | 230 | 50 | 111 / 111 | 126.687 | 4,95 s | 4,91 s |
| [V18 ngày viết ngắn](short18.jsonl) | 78 | 507 | 204 | 50 | 119 / 116 | 129.661 | 5,38 s | 5,31 s |
| [V19 ngày viết ngắn](short19.jsonl) | 99 | 535 | 227 | 50 | 112 / 112 | 126.721 | 4,84 s | 4,72 s |

[Điểm theo nhóm và lỗi từng lượt](results.json) · [Đầu vào](inputs.json) · [Đáp án](expected.json) · [Mã tạo ca](generate.py)

- Bộ thử có 100 chuỗi mới theo 10 nhóm, mỗi nhóm 10 biến thể gồm 5–6 lượt. Ngày giả lập 15/02/2027. Không có câu mở đầu trùng nguyên văn bộ V18. Có dùng lại các thao tác phổ biến. Mẫu do người triển khai tạo, đáp án lưu riêng trước khi thu thập và không gửi đến model. Đây chưa phải đánh giá mù độc lập.
- Chạy dialogue_turn và LangGraph với cờ phiên bản, tối đa 5 chuỗi đồng thời. Bộ thử mô phỏng trạng thái Spring bằng ngày bắt đầu, phạm vi, tùy chọn từ quyết định thật và mốc ngày tập thứ 1, 3, 5. Sau sửa ghi nhớ ngày và loại bữa hoặc buổi. Xem lại giữ mốc, hoàn tác hoặc hỏi lại xóa mốc. Không gọi worker sinh cả giáo án hoặc ghi lịch trong 100 ca.
- Đúng toàn chuỗi yêu cầu mọi lượt khớp hành động. Kiểm thêm phạm vi, ngày, số ngày khi tạo và loại lệnh, phạm vi, ngày, giờ, bữa khi sửa. ASK chỉ kiểm hành động. Lượt đầu sai có thể kéo theo nhiều lượt sai. V19 sau sửa đạt 70/70 mục tiêu thực đơn, 70/70 ghi chú ăn và 70/70 cặp tần suất, thời lượng trong các ca tương ứng. Các trường này được đo riêng.
- Các lượt rõ ràng có thể chạy cục bộ. V18 và V19 đầu đều có 99 chuỗi nhận được phản hồi model, c001 không nhận được phản hồi. V19 sau sửa và hai đợt ngày ngắn đều có phản hồi model trong 100/100 chuỗi. Token chỉ cộng phần đo được. Thời gian là tổng độ trễ điều phối theo từng chuỗi, không gồm giao diện, sinh nội dung hay lưu dữ liệu. Một số đợt chạy đồng thời. Chưa đối soát hóa đơn.
- 70 yêu cầu tập dùng cụm “bắt đầu từ”. Sau khi bỏ dấu, “đầu” bị hiểu thành “đau”, làm hệ thống hỏi lại về chấn thương. V19 loại riêng tiền tố ngày trong bước kiểm tra này, vẫn kiểm triệu chứng khác. Hai đợt đối chứng bổ sung chỉ thay “bắt đầu từ” bằng “từ”, giữ nguyên đáp án. Ca c022 của V19 gặp OUTPUT_LIMIT, [chạy lại riêng](shortRetry.jsonl) đạt đủ 5 lượt. Không thay điểm đợt gốc.
- [Bốn ca cũ của V18](previous-errors.jsonl) m111, m130, m160, m196 đều khớp toàn chuỗi khi chạy lại với V19. Không cộng vào 100 ca mới.

## Expo Go trên Android

Một ca xuyên suốt trên giả lập Pixel 8, tài khoản học viên tổng hợp, Spring 8082, AI 8002. Kiểm thử qua giao diện bằng ADB.

1. [Yêu cầu ghi nhớ](expo/ac217dab-54c6-4889-948a-14ae8540ac81.json) bằng câu “Ghi nho tap 3 buoi moi tuan, 30 phut, giam can, 16:30, tai nha khong dung cu, mon hap”. Tài khoản ban đầu không có tùy chọn.
2. Ở hội thoại mới, gửi “Tao lich tap va thuc don 7 ngay bat dau tu 15/03/2027, khong chan thuong, khong di ung thuc pham.” [Lần đầu](expo/859d4b63-51a9-4d44-824c-ebb6be40b63f.json) model trả giá trị không hợp lệ rồi thiếu căn cứ. Đã giới hạn trường bổ sung cho dạng yêu cầu này, khởi động lại và thử lại cùng câu. [Kết quả](expo/16544ab1-f88d-48df-93b4-b3b9c4526c8b.json) có 3 lần gọi model gồm planner, tập và ăn. Bản nháp có 3 buổi 30 phút, 21 bữa. Cả 8 trường lấy từ bộ nhớ có nguồn USER_REMEMBERED. Khai báo chấn thương và dị ứng lấy từ câu hiện tại.
3. Chuyển buổi thứ hai sang 17:15, bữa tối hôm đó sang 20:10, rồi “Cho minh doi bua do sang 20h35”. Không cần gọi thêm model. Mã băm sau khi bỏ các trường giờ giống nhau qua 4 phiên bản.
4. Lưu vào kho. Màn hình áp dụng mặc định dời sang 24/12/2026, có cảnh báo trùng lịch. Chọn “Giữ ngày gốc” để dùng 15–21/03/2027, kiểm tra hết cảnh báo, chọn giờ gợi ý và xác nhận. Giáo án mới ở trạng thái ACTIVE. Lựa chọn tháng 1 trước đó chuyển SUPERSEDED, dữ liệu lịch tháng 1 vẫn có phiên bản riêng.
5. [Ảnh lịch ngày 17/03](expo/calendar.png) và [đối chiếu PostgreSQL](expo/calendar.json) xác nhận giờ của 15 bài, 21 bữa trong 7 ngày đều khớp bản nháp. Lịch tháng 3 được giữ trên tài khoản thử nghiệm. Sau câu “Quen so thich tap”, truy vấn xác nhận còn 0 tùy chọn.
6. AI ước tính kcal cho 84/84 thành phần. Cả 7 ngày vẫn chưa xác minh. Không có cơ sở để xác nhận macro hoặc độ chính xác dinh dưỡng độc lập khi kho trống.

## Phạm vi và kiểm thử

- Ghi nhớ 30 ngày cho học viên tự quản lý theo mẫu câu giới hạn. Chấp nhận số buổi, thời lượng, mục tiêu, giờ cụ thể, tập tại nhà không dụng cụ hoặc phòng gym, một số sở thích ăn. Yêu cầu mới được ưu tiên. Chưa hỗ trợ mọi cách nói, khung giờ phức tạp hoặc mọi thiết bị. Chưa thử chờ hết hạn.
- Bổ sung hướng dẫn worker theo trạng thái lịch sử tập được backend cấp, kiểm tra lại giới hạn có sẵn và ghi log mã bước, model, token, lỗi, số thao tác. Chưa đánh giá thích nghi theo tiến độ dài hạn. Chưa có benchmark tải hoặc cam kết tỷ lệ áp dụng thành công trên nhiều thiết bị.
- 66 test Java đã qua và đóng gói Spring thành công. 329 test Python đã qua trong bộ chọn. Sau các thay đổi cuối, chạy lại 75 test tập trung gồm 2 ca mới, tất cả qua. Không cộng chồng số test. Bổ sung hướng dẫn theo lịch sử và log sau lượt Expo, đã nạp lại dịch vụ và kiểm tra sức khỏe. Chưa lặp lại toàn bộ Expo sau hai thay đổi cuối.
- Từ thư mục gốc chạy `python tools/langgraph_v19_report.py` để chấm ngoại tuyến. Từ services/ai-service dùng môi trường .venv-v2 và `python ../../tools/langgraph_v19_bench.py --live 19 ten_moi` để chạy có phí. Dùng 18 cho đối chứng. Thêm `--short-date` và đặt tên bắt đầu bằng short để thử cách viết ngắn. Dùng `--v19` khi khởi chạy hai phần preview.
