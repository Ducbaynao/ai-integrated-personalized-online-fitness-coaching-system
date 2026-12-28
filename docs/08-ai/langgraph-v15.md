# V15 – Kết nối Expo với chatbot V14

V15 dùng lại API và graph V14. Expo Web gọi http://127.0.0.1:8082/api/v1, Android Emulator gọi http://10.0.2.2:8082/api/v1. Spring Boot gọi AI service tại 127.0.0.1:8002. Các địa chỉ này dành cho preview cục bộ, không dùng cho điện thoại thật. Metro chạy trên cổng 18105.

## Chạy lại

Dùng DB preview riêng đã seed tài khoản synthetic và cấu hình OpenAI của preview. Chạy từ thư mục gốc với Python của AI service.

```sh
python tools/langgraph_preview.py both --v14
```

Đặt EXPO_PUBLIC_API_BASE_URL và EXPO_PUBLIC_WEB_API_BASE_URL trong apps/mobile/.env.local theo hai địa chỉ trên, GYMSTAR_METRO_PORT=18105. Trong apps/mobile chạy riêng npm run metro:status -- --port 18105 rồi npm run metro:start khi cổng trống.

Cần Node có util.parseEnv, Playwright và Chromium. Nếu dùng bản cài ngoài repo, đặt NODE_PATH đến node_modules chứa playwright và V15_CHROMIUM đến tệp thực thi. Chạy từ gốc repo. Script đọc STUDENT từ scratch/langgraph-v2/.env.local và chỉ gửi yêu cầu đến hai origin preview. Mỗi lần chạy có thể phát sinh chi phí model.

```sh
node tools/langgraph_v15_e2e.cjs workout --accept
node tools/langgraph_v15_e2e.cjs both
```

Bỏ --accept để chỉ xem trước. Lưu vào kho không tự áp dụng lên lịch cá nhân. Kiểm tra giao diện và trạng thái DB độc lập. Mã HTTP 200 không chứng minh nội dung đúng.

## Sửa lỗi và kết quả

- Expo Go trên Android Emulator SDK 58 đã đi qua bốn bước chọn đến thẻ xem trước 7 ngày, 3 buổi 25–26 phút, backend COMPLETE. Kiểm tra lưu vào kho thực hiện trên web.

- Khi chỉ chọn chip dụng cụ hoặc hạn chế, Expo gọi clarify với revision và selection. Khi nhập thêm văn bản, app vẫn gửi lượt chat. Gợi ý nhập theo trường đang hỏi.
- Lượt ban đầu 98e5bbc1-c905-48a4-8006-1082a0228d27 chỉ đạt 11–13 phút dù yêu cầu 30. Worker V14 nay kiểm tra ngưỡng 80–100% khi có thời lượng và chỉ sửa các ngày lỗi trong giới hạn hiện có. Trường hợp 30 phút cách ngày, đủ ứng viên, không có cảnh báo hoặc hạn chế đã khai báo dùng danh sách liều tập giới hạn và 5 bài. Thời lượng là ước tính, không đảm bảo người tập thực hiện đúng số phút.
- Expo Web, hội thoại d52c60b0-8f98-4409-81fb-bd2908b729e4, bốn lần clarify thành công. Bản cfe4eba1-0e7e-445d-b3b6-9f81dbd45dfe đạt SAVED_TO_LIBRARY, 7 ngày, ba buổi 25 phút. Kiểm tra mở lại lịch sử trên bản e8e13490-7433-40f8-af06-2e32d41eb1ad.
- Lượt 4684176b-5224-4a5c-a963-9ac4c39a7cbf dùng gpt-4o-mini-2024-07-18 cho planner và hai worker. Backend mất 14.604 giây, 3 lần gọi, không retry. Bản 118b4510-07d2-4ac5-b51b-061f355345bf ở DRAFT_READY, 25/26/25 phút và 21 bữa. WORKOUT_CHECK PASS, MEALS_CHECK UNKNOWN do UNVERIFIED_NUTRITION, FINAL_CHECK UNKNOWN do INCOMPLETE_EVIDENCE. Chưa xác minh đủ dinh dưỡng. Đây là quan sát từng lượt, không phải tỷ lệ thành công.
- 231 test Python qua trên PostgreSQL tạm. TypeScript không báo lỗi. 51 test Jest trong 5 suite qua với --runInBand --testTimeout=120000 sau khi một ca khởi tạo vượt 5 giây.

## V15 – Kiểm thử áp dụng khi kho thực phẩm trống

Chỉ chạy lệnh ghi dữ liệu dưới đây trên DB preview biệt lập với lịch trống cho tài khoản synthetic. Thao tác áp dụng ghi lịch thật vào DB này. Lệnh đọc ngày sau đăng nhập dùng một ngày có buổi tập trong kết quả của lần chạy.

```sh
node tools/langgraph_v15_e2e.cjs both --accept --apply
node tools/langgraph_v15_e2e.cjs both --read-day 2026-12-25 --training
```

- Đã gỡ 26 bản ghi tạm sau khi thử nạp USDA. Lần kiểm tra cuối dùng 0 thực phẩm trong kho. Không cần nhập dữ liệu để ước tính.
- Worker trả kcal ước tính trên 100 g. Spring chỉ giữ trường aiKcalPer100g cho nguyên liệu tùy chỉnh tính bằng gram trong luồng chat. Expo cộng khối lượng nhân mật độ năng lượng rồi chia 100, làm tròn một lần. Thiếu dữ liệu thì không hiển thị tổng. Không đưa các ước tính vào computedNutrients, mục tiêu hay nhật ký.
- Khi có đủ ba bữa chính và đủ dữ liệu, worker từ chối thực đơn có ngày dưới 1.000 kcal ước tính. Đây là ngưỡng cảnh báo tham khảo [NIDDK Body Weight Planner](https://www.niddk.nih.gov/bwp), không phải mục tiêu cá nhân hay bằng chứng thực đơn phù hợp. Trường hợp thiếu số liệu, kiểm tra này không kết luận được. Không xác minh được thành phần và dị ứng từ mật độ kcal.
- Bản thử cũ 5d883187-643c-39a1-b694-a610772338b1 có ngày 575 kcal ước tính, đã lưu trong kho synthetic trước khi thêm bộ chặn. Áp dụng bị từ chối HTTP 400 do trùng 07:00, không dùng lại bản đó. Đã sửa xếp giờ gợi ý ở bước xem và áp dụng mẫu, giữ nguyên giờ xác nhận. Kiểm tra này tránh trùng mốc giờ, chưa giải bài toán giao nhau theo toàn bộ thời lượng.
- Có lượt planner trả BAD_SHAPE, lượt workout sai thời lượng và lượt bữa ăn bị từ chối. Hệ thống yêu cầu thử lại. Đã thu gọn định dạng bữa ăn, tách các thành phần và ưu tiên ghép món tránh ngày quá thấp. Không có bảo đảm mọi lần sinh đều thành công.
- Lượt cuối a458df53-0afa-4d6c-a77f-c0066a486890 dùng gpt-4o-mini-2024-07-18 với ba lần gọi, 18,5 giây backend. Expo Web lưu mẫu 883c106e-6574-3fe2-91b1-2750d7994f1b và áp dụng từ 25 đến 31/12/2026. API IN_SYNC, PostgreSQL ACTIVE. Ba ngày tập 25, 27, 29 có 5 bài/ngày bắt đầu 07:00, ăn sáng 07:30. Bốn ngày nghỉ ăn sáng 07:00. Đủ 21 bữa, 84 dòng nguyên liệu, không trùng mốc giờ. Tính lại từ lịch trong DB khớp 7 tổng ngày hiển thị trên Expo lần lượt 1916, 1342, 1166, 1769, 1354, 1301, 1781 kcal ước tính. MEALS_CHECK và FINAL_CHECK vẫn UNKNOWN vì chưa có dữ liệu xác minh.
- Đã chạy lại 237 test Python, 59 test Java, 49 test Jest và TypeScript. Đây là các nhóm test được chọn. Chưa chạy toàn trình áp dụng trên thiết bị vật lý.

## Expo Go Android ngày 23/12/2026

Dùng Pixel 8 AVD emulator-5580, Expo Go 58.0.7, tài khoản học viên synthetic, Spring 8082 và AI 8002. Không dùng máy vật lý. Câu nhập qua adb dùng tiếng Việt không dấu, chip trả lời và giao diện có dấu. Kiểm tra trên giao diện thật và đối chiếu dữ liệu trong PostgreSQL thử nghiệm.

| Kịch bản | Bằng chứng | Kết quả |
| --- | --- | --- |
| Tập và ăn từ 05/01/2027 | a73a9629-afd6-4adb-b1e8-f5523dc2f8ce rồi f51ce4b0-8df0-47e8-8807-46916b1e8a63 | Lượt đầu INVALID_ENUM. Sau sửa, cùng câu hỏi tạo bản nháp trong 22,172 giây backend, 3 lần gọi. Lưu mẫu e7063099-dd0a-38e4-9919-ad1b42069eb4 và áp dụng ngày gốc. Đủ 15 bài, 21 bữa. Mở lịch 05/01 thấy tập 07:00 và bữa sáng 07:30, 331 kcal ước tính. Phát hiện xem trước còn hiện 07:00. |
| Chỉ thực đơn từ 15/01 | db2deb89-72a8-4afd-b1c5-6c4b91712654 | 2 lần gọi, 25,505 giây. Lưu thực đơn riêng với 21 bữa, MEAL_PLAN_SAVED, UNVERIFIED, fully_validated=false. Đúng nhãn ngày chỉ có bữa ăn. Không tự ghi lịch. |
| Chỉ lịch tập qua 4 câu hỏi | Bản nháp e1b68c07-f8eb-4c2c-8a6e-859fa550e373 | Chọn 3 buổi, 30 phút, không dụng cụ, không hạn chế. Lần sinh đầu trả RETRY, chưa đủ log xác định nguyên nhân. Gửi lại từ bản nháp thành công, 3 buổi 24–25 phút. Xem cảnh báo trùng ngày 25 và 27/12, lưu mẫu a561c972-d3d9-3a01-8f84-db14141380ee, không áp dụng đè lịch. |
| Tập và ăn từ 22/01 | 414185e9-de91-4357-8e93-8a4d291898df | Planner và hai worker dùng gpt-4o-mini-2024-07-18, 3 lần gọi, 19,482 giây backend. 3 buổi 24–26 phút, 21 bữa. WORKOUT_CHECK đạt PASS. MEALS_CHECK và FINAL_CHECK vẫn UNKNOWN. |

### Phạm vi sửa và kiểm thử

- Chuẩn hóa trường hợp sai kiểu có thể khôi phục và đối chiếu trích dẫn với yêu cầu. Từ chối ngày không hợp lệ và nhiều lệnh ngoài hợp đồng. Chỉ sửa giá trị ngoài danh sách bằng bằng chứng từ câu hỏi, giữ giới hạn gọi lại.
- Với buổi 30 phút đủ điều kiện, ràng buộc mã bài với số hiệp, số lần hoặc giây và nghỉ. Kiểm tra số phần tử và bài lặp, giữ ngày đã đạt khi sửa ngày lỗi. Log mã dừng không ghi prompt.
- Phân biệt ngày tập, ngày ăn và ngày có cả hai. Bản xem trước chat và kho ưu tiên giờ đã xác nhận trước khi dời giờ gợi ý trùng mốc. Chưa kiểm tra toàn bộ khoảng thời gian giao nhau.
- 257 test Python với PostgreSQL tạm, 60 test Jest thuộc 5 bộ và kiểm tra TypeScript đã qua. Không suy ra tỷ lệ thành công chung từ các lượt gọi thật này.

### Đối chiếu sau khi áp dụng

Mẫu 0e41eb73-df33-34a9-8abd-ec21e6893078 áp dụng theo ngày gốc 22–28/01/2027. Mở lịch ngày 22 thấy Air Squat 06:30, bánh mì nướng với trứng 07:00. Kiểm thử ban đầu đòi 07:30 cho mọi buổi tập, đã sửa điều kiện đối chiếu theo giờ tập thực tế. Mở lại màn hình áp dụng mẫu đầu thấy 07:00 tập và 07:30 ăn, hủy xem trước khi có cảnh báo thay thế. PostgreSQL tháng 1 phiên bản 2 giữ đủ 14 ngày của cả hai mẫu với 30 bài, 42 bữa và 0 cặp bài tập và bữa ăn cùng mốc giờ.

Có thể chạy từng bước bằng tools/langgraph_v15_android.py với adb, phiên Expo đã đăng nhập tài khoản thử nghiệm và màn hình chat đang mở. Lệnh dưới chỉ gửi yêu cầu và kiểm tra thẻ, không ghi lịch. Khi áp dụng cần kiểm tra phạm vi ngày và cảnh báo thay thế của tài khoản thử nghiệm.

```powershell
python -X utf8 tools/langgraph_v15_android.py 'Cuộc trò chuyện mới' 'say=Tao thuc don 7 ngay tu 15/01/2027, giam can, khong di ung thuc pham.' 'expect=Thực đơn đề xuất' 'prefix=Thực đơn đề xuất, 15/01' 'expect=15/01/2027, có bữa ăn'
```
