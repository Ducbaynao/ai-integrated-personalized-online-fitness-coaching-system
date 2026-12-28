# V18 · Ghi nhớ và chỉnh sửa giáo án qua nhiều lượt

Ngày 23/12/2026, chạy Expo Go Android trên giả lập Pixel 8, tài khoản học viên tổng hợp, Spring preview 8082 và AI 8002. Hai bản dùng gpt-4o-mini-2024-07-18. Người kiểm thử gửi tin nhắn bằng ADB qua giao diện Expo, kiểm tra phản hồi và đối chiếu phiên bản lưu trong PostgreSQL. Không áp dụng vào lịch cá nhân.

## So sánh trên cùng kịch bản

| Chỉ số | [V17 chạy đối chứng](998c8bdf-8fed-43de-8d7e-410ab38a911b.json) | [V18 sau sửa](08d267a6-6e88-4c8d-8b7f-d339c3642714.json) |
|---|---:|---:|
| Số lượt để có cả lịch tập và thực đơn | 2 | 1 |
| Tổng thời gian tạo bản nháp đầy đủ | 27.415 ms | 14.071 ms |
| Tổng thời gian 3 lượt sửa giờ | 8.539 ms | 1.875 ms |
| Sửa đúng đối tượng và đúng giờ | 3/3 | 3/3 |
| Hoàn tác khớp dữ liệu trước lần sửa cuối | Có | Có |
| Hỏi lại sau khi mất mốc ngày | Có | Có |
| Số lượt toàn chuỗi | 8 | 7 |
| Tổng thời gian máy chủ | 40.599 ms | 17.267 ms |
| Lần gọi model | 7 | 2 |
| Token đầu vào và đầu ra được ghi nhận | 15.884 | 7.396 |

Tổng thời gian giảm 57,5% và token giảm 53,4% trong lần chạy này. Thời gian lấy từ ai_runs.latency_ms, không bao gồm thao tác gõ, mạng từ thiết bị hoặc vẽ giao diện. Chỉ có một chuỗi đối chứng mỗi phiên bản. Chưa đủ dữ liệu để kết luận về tốc độ trung bình, tỷ lệ đúng chung hay chi phí hóa đơn. Các lượt lỗi trong quá trình phát triển được lưu riêng bên dưới.

## Kịch bản gửi qua Expo Go

1. Tao lich tap va thuc don 7 ngay tu 08/02/2027, giam can, tap 3 buoi moi tuan, 30 phut moi buoi, tai nha khong dung dung cu, khong chan thuong va khong di ung thuc pham. V17 hỏi lại mục tiêu ăn uống nên chọn “Giảm mỡ”. V18 giữ mục tiêu giảm cân từ câu đầu.
2. Doi gio tap buoi thu 2 thanh 17h30
3. Chuyen bua toi hom do sang 20h15
4. Bua do doi lai thanh 20h45
5. Hoan tac
6. Cho minh xem lai giao an
7. Doi bua toi hom do sang 19h15

Cả hai bản tạo 3 buổi, 21 bữa. Buổi thứ hai rơi vào 10/02. Sau khi dời buổi tập sang 17:30, bữa tối cùng ngày chuyển sang 20:15 rồi 20:45. Hoàn tác trả về 20:15 và vẫn giữ buổi tập lúc 17:30. Xem lại và hỏi thiếu ngày đều không tạo phiên bản mới. Mã kiểm tra toàn bộ dữ liệu ngày sau hoàn tác khớp với trước lần sửa cuối. Sau khi loại các trường giờ của bài tập và bữa ăn, dữ liệu ngày giữ nguyên suốt các lần sửa.

Cả hai lưu tùy chọn 30 phút. Thẻ Expo dùng estimatedDurationMinutes của từng buổi, V17 hiện 25 phút và V18 hiện 24–25 phút. Nếu yêu cầu thời lượng chính xác 30 phút thì cả hai chưa đạt. Dinh dưỡng vẫn mang cảnh báo chưa xác minh.

## Lỗi phát hiện và kiểm thử lại

- V17 loại nhãn giảm cân khỏi dietaryPreferences khi đã có temporaryGoal. V18 chuyển lại mục tiêu do bộ đọc câu gốc xác nhận cho phần tạo thực đơn.
- [Lần thử đầu](47c9eb28-1672-42a1-9643-282a8d9a2e1a.json) vượt giới hạn 8 giây của planner. V18 có thể nhận trực tiếp yêu cầu kết hợp đủ điều kiện, theo mẫu giới hạn. Các yêu cầu khác vẫn có thể gặp timeout. Hai worker tạo bài tập và thực đơn vẫn gọi model thật.
- [Lần thử tiếp theo](137e232b-1faf-458e-b2fe-4a9a8f40bb89.json) bị Spring từ chối do dùng BOTH cho chế độ thực thi. Đã sửa thành INDEPENDENT, giữ phạm vi BOTH, kiểm tra header trong test và chạy lại từ hội thoại mới.
- Spring lưu loại buổi hoặc bữa sau khi kiểm tra thay đổi đơn lẻ. V18 chỉ dùng mốc được chuyển từ bản nháp cùng hội thoại và đúng phiên bản. Khi không đủ dữ liệu, chatbot hỏi lại. Lệnh hoàn tác xóa mốc. Các thao tác tham chiếu trong chuỗi trên được kiểm tra bằng code, không gọi thêm model.

## Kiểm thử bổ sung trên V18

Mỗi dòng sau bắt đầu từ một hội thoại mới, cùng tài khoản. Đây là các kiểm tra riêng của V18, ngoài bảng so sánh.

| Thao tác | Quan sát |
|---|---|
| [Bua do doi lai thanh 20h45](447256c7-e253-45a1-b4c0-89ff3ccce271.json) | Hỏi lại, không tạo phiên bản sửa từ cuộc trò chuyện khác. |
| [Ghi nho toi tap 3 buoi moi tuan 30 phut moi buoi](90f9ee42-808f-4a2c-985f-b676f8a3c869.json) | Số bản ghi tùy chọn tập của tài khoản từ 0 lên 1. |
| [Tao lich tap 7 ngay tu 15/02/2027, giam can, tai nha khong dung dung cu, khong chan thuong](37101805-b7eb-4ec9-bf32-2082edf9c05c.json) | Cả hai trường có nguồn USER_REMEMBERED. Tạo 3 buổi với tùy chọn 30 phút. Cùng cuộc trò chuyện, chuyển buổi thứ hai ngày 17/02 sang 16:15, xem lại, rồi gửi “Buoi do doi lai thanh 18h30”. Đúng ngày và đủ 5 bài đổi giờ, khoảng cách giữa các bài giữ nguyên. |
| [Quen so thich tap](7f2cb89f-4680-421c-a76c-83b2bc1b2e96.json) | Số bản ghi tùy chọn tập về 0. |
| [Gửi lại cùng yêu cầu tạo lịch 15/02](e0de4828-347d-4ead-bae0-b1d0705631c7.json) | Expo hỏi số buổi và thời lượng, chưa sinh bài tập. |

Ghi nhớ qua cuộc trò chuyện là chức năng có sẵn được kiểm tra lại, giới hạn ở số buổi và số phút khi người dùng chủ động yêu cầu. Chưa kiểm thử chờ hết hạn 30 ngày, chuyển tài khoản hay thiết bị thật. Chưa có bộ hội thoại người dùng thực đã ẩn danh cho phép dùng trong lần đánh giá này.

## Kiểm tra và chạy lại

- 310 bài kiểm thử Python và 63 bài kiểm thử Java đã qua trong các nhóm đã chọn. Spring đóng gói thành công.
- Từ thư mục gốc, chạy `python tools/langgraph_v18_compare.py` để kiểm tra dữ liệu đã xuất. Công cụ kiểm tra giờ từng bài, các ngày khác, giờ bữa ăn, mã băm dữ liệu ngày và hoàn tác.
- Dùng `python tools/langgraph_v18_audit.py <UUID-lượt-đầu>` khi Docker preview còn giữ hội thoại thử nghiệm. JSON chỉ chứa số liệu, giờ, mã lượt, bước xử lý, tùy chọn giới hạn và mã băm. Thời gian và token trống nếu không có số liệu ghi nhận.
- Dùng `--v18` với hai lệnh `ai` và `backend` của `tools/langgraph_preview.py` sau khi build Spring. AI trả X-Agent-Revision 18, giữ X-Plan-Version 14 cho giao thức Spring. Chưa phát hành production.
