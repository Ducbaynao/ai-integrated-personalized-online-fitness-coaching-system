# V18 · Đánh giá 100 hội thoại nhiều lượt

V18 đạt **96/100** ở lần kiểm tra cuối, V17 đạt **51/100** trên cùng bộ dữ liệu. Cả 100 hội thoại ở mỗi đợt đầy đủ đều có phản hồi model thật. Đây là kiểm thử hồi quy sau khi xem lỗi trên chính bộ này, chưa đo khả năng tổng quát trên bộ độc lập.

| Chỉ số | V17 | V18 lần đầu | V18 sau sửa |
|---|---:|---:|---:|
| Đúng toàn chuỗi | 51 | 80 | 96 |
| Lượt đúng / 510 | 407 | 441 | 491 |
| Sửa đúng / 220 | 177 | 190 | 210 |
| Hỏi lại đúng / 50 | 28 | 50 | 50 |
| Đề xuất sửa khi phải hỏi | 21 | 0 | 0 |
| Lượt gọi / phản hồi | 275 / 263 | 139 / 130 | 109 / 107 |
| Token ghi nhận | 358.202 | 119.735 | 110.493 |
| Trung bình mỗi hội thoại | 11,16 s | 5,59 s | 5,10 s |
| P95 mỗi lượt | 7,39 s | 6,42 s | 5,38 s |

Tổng token đo được giảm 69,2%, độ trễ trung bình mỗi chuỗi giảm 54,3%. Trong 78 quyết định tạo có thực đơn ở lần cuối, 78 giữ nhãn mục tiêu ăn uống. Cả 40 trường hợp có mô tả món hoặc sở thích ăn uống thuộc nhóm kiểm tra đều giữ được nguyên văn. 56/56 quyết định tạo có lịch tập giữ đúng số buổi và thời lượng yêu cầu. Đây là các kiểm tra bổ sung, không chứng minh chất lượng nội dung sinh ra.

## Các đợt chạy và lỗi còn lại

- [V17 đối chứng](baseline.jsonl) đạt 51. [V18 đầu](first.jsonl) đạt 80, có 13 ca lỗi ngay lúc tạo và 7 ca không hiểu cách nhờ đổi giờ.
- [Sửa lần một](second.jsonl) đạt 97. Hai yêu cầu tạo quá thời hạn và một yêu cầu bị từ chối do dữ liệu không có căn cứ.
- [Bổ sung sở thích](final.jsonl) đạt 95. Model còn suy diễn thông tin từ mô tả sinh hoạt. [Đợt dừng sớm](verification.jsonl) có 32 chuỗi hoàn tất trước khi dừng tiến trình dùng mã cũ, không tính vào điểm.
- [Bản kiểm tra cuối](checked.jsonl) đạt 96 sau khi giới hạn trường bổ sung cho thực đơn. Bốn ca chưa đạt đều hỏi lại ở lượt tạo. m111 thiếu căn cứ cho thuộc tính, m130 và m196 thiếu căn cứ cho văn bản, m160 có giá trị ngoài danh sách cho phép. Các lỗi này làm sai cả những lượt tiếp theo. Không thay kết quả bằng điểm cao nhất. Chênh lệch giữa các lần chạy chịu ảnh hưởng của model và mạng.
- 320 kiểm thử Python qua trên các nhóm đã chọn. Đã khởi động lại AI preview V18, chưa triển khai production.

## Cách đọc kết quả

Chạy ngày 23/12/2026 với gpt-4o-mini-2024-07-18 và ngày giả lập 15/02/2027. [100 hội thoại](inputs.json) gồm 510 tin nhắn, mỗi hội thoại có 5 hoặc 6 lượt. Có 10 nhóm, mỗi nhóm gồm 10 biến thể về cách diễn đạt, ngày, mục tiêu, hồ sơ, bữa và giờ. Đây là dữ liệu tổng hợp theo mẫu, chưa phải mẫu đại diện cho người dùng thật. Không có câu mở đầu nào trùng nguyên văn bộ V17 trước đó.

Cả hai cấu hình đều chạy hàm dialogue_turn và đồ thị LangGraph hiện hành. V17 tắt cờ V18, không dùng lại điểm trên bộ câu hỏi một lượt trước đây. Không tiêm lỗi hoặc giả lập câu trả lời của OpenAI. Đầu vào model không bao gồm [đáp án](expected.json). Các lượt mà code tự quyết định không phát sinh cuộc gọi bổ sung chỉ để đo.

Sau lệnh tạo, bộ thử lấy ngày bắt đầu, phạm vi và tùy chọn từ kết quả thực tế, giả lập ngày tập thứ 1, 3, 5 trong khoảng và chuyển tiếp tối đa 3 tin nhắn gần nhất. Lệnh sửa cập nhật mốc ngày. V18 còn nhận mốc loại buổi hoặc bữa. Xem lại giữ nguyên mốc, hoàn tác và hỏi lại xóa mốc. Bộ thử tiếp tục gửi đủ câu ngay cả khi lượt trước thất bại. Một lỗi đầu chuỗi vì thế có thể kéo theo nhiều lượt sai.

Điểm chính yêu cầu mọi lượt trong hội thoại khớp hành động. Tạo phải khớp phạm vi, ngày bắt đầu và số ngày. Sửa phải khớp cả phạm vi, loại lệnh, ngày, bữa và giờ. Các trường tùy chọn được đo riêng. ASK chỉ xác nhận có dừng và hỏi lại, chưa chấm chất lượng lời giải thích. EDIT khi đáp án yêu cầu ASK là đề xuất sửa sai ở tầng điều phối. Không có thao tác ghi lịch thật. Bộ thử không kiểm tra nội dung bài tập hay bữa ăn cho cả 100 ca, không gọi Spring hoặc điều khiển Expo. [Kiểm thử Expo trước đó](../README.md) có phạm vi khác.

Thời gian là tổng độ trễ của các lượt trong từng hội thoại, không tính thời gian nhập và hiển thị. Mỗi cấu hình chạy tối đa 5 hội thoại đồng thời, một số đợt chạy chồng thời gian. Độ trễ và lỗi mạng có thể khác giữa các đợt. Token chỉ cộng các phản hồi có số đo. Số lần gọi bao gồm cả lần thử lại và lần không nhận được phản hồi. Không quy đổi thành tiền.

## Những thay đổi đã kiểm tra

- Hỗ trợ cách nhờ “bữa đó cho mình dời sang…”, vẫn kiểm tra câu phủ định, phạm vi, ngày và mốc bữa đã lưu.
- Báo cho planner biết những trường code đã đọc. Với thực đơn có mục tiêu rõ, thu hẹp trường bổ sung về sở thích và hạn chế thực phẩm. Giữ nguyên một số mô tả ăn uống tích cực có trong câu gốc. Nếu dữ liệu model đưa ra thiếu căn cứ, hệ thống vẫn hỏi lại.
- Điều chỉnh danh sách tổ hợp tập cho đường sinh có kiểm soát 30 và 40 phút. Giữ nguyên điều kiện sàng lọc, kiểm tra thời lượng từ số hiệp, số lần hoặc giây, nghỉ và chuyển bài. Thời lượng là ước tính, chưa bảo đảm thời gian tập thực tế hay các mốc khác.
- Khi không có thực phẩm tham chiếu và dùng chế độ ước tính, kiểm tra đơn vị gram, dữ liệu kcal và bữa trùng. Dùng ngân sách thử lại hiện có nếu đủ. Dữ liệu ước tính không thay thế xác minh bằng nguồn độc lập.

## Mẫu kiểm tra worker riêng

[Mẫu 6 lần sinh bằng model thật](worker_sample.json) dùng đề bài 7 ngày, cùng danh sách bài tập, 3 buổi mỗi tuần và hồ sơ tổng hợp. Các số này không cộng vào điểm điều phối.

| Yêu cầu | V17 | V18 |
|---|---|---|
| 30 phút | 25, 25, 25 | 30, 30, 30 |
| 40 phút | 34, 34, 35 | 40, 40, 40 |
| Kho thực phẩm trống | 21 bữa, 84/84 thành phần có ước tính | 21 bữa, 84/84 thành phần có ước tính |

## Tái kiểm tra

Từ thư mục gốc, chạy `python tools/langgraph_v18_report.py` để chấm lại ngoại tuyến. [Kết quả chi tiết](results.json) liệt kê lỗi từng lượt theo mã hội thoại. Dùng `tools/langgraph_v18_bench.py --live 18 ten_moi` với môi trường Python của ai-service và cấu hình phát triển để chạy lại có phát sinh phí. Dùng tham số 17 cho đối chứng. Chỉ tạo tệp mới. [Mã tạo bộ thử](generate.py) tái tạo đầu vào và đáp án.
