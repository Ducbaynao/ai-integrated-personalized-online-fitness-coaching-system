# GymStar · Báo cáo kiểm thử chatbot ngày 21/12/2026

**Kết luận** — Trong lần chạy API mới nhất, học viên xác nhận tần suất và thời lượng một lần rồi nhận được lịch tập và 9 bữa ăn trong cùng bản nháp 3 ngày. Hai lệnh sửa kép, một câu hỏi tiếp nối, một yêu cầu sai ngày và một lần hoàn tác cho kết quả đúng với lịch sử được lưu. Thực đơn vẫn ở trạng thái UNVERIFIED vì các món ngoài danh mục không có dữ liệu dinh dưỡng đã đối chiếu.

## Thay đổi và bằng chứng

| Nội dung | Trước khi sửa | Sau khi sửa |
|---|---|---|
| Thời gian cho hai bước tạo | Cùng giới hạn 25 giây. Lần 5 cần thử lại riêng phần ăn | Tối đa 45 giây với cấu hình mặc định. Lần 6 hoàn thành sau 24,132 giây, không phải thử lại |
| Khôi phục khi tạo thực đơn lỗi | Lần 4 hỏi lại chung chung | Lần 5 hướng dẫn thử lại phần ăn. So sánh toàn bộ dữ liệu tập trước và sau cho kết quả giống nhau |
| Ghi nhớ | Lệnh thử lại bị ghi thành sở thích ăn uống | Bỏ qua lệnh thử lại đứng riêng khi cập nhật sở thích. Giữ các sửa đổi dị ứng đi kèm. Kiểm tra bằng test Java riêng |
| Chỉnh hai phần | Có thể chỉ áp dụng một phần | Một phiên bản mới cho cả hai thay đổi, kiểm tra ngày và xung đột. Lệnh có ngày 9 ngoài phạm vi 3 ngày không tạo phiên bản |
| Khôi phục bản nháp | Cần phân biệt phần tập và ăn | Hoàn tác bản sửa kép khôi phục dữ liệu cả hai phần, đã đối chiếu toàn bộ các ngày |
| Trích dẫn và quyền | Kết quả của đợt trước | [Báo cáo 12 câu hỏi trước và sau](GymStar-chatbot-before-after-20261221.md) ghi nhận 11 đạt, 1 cần bổ sung hồ sơ. Đợt này tập trung kiểm tra riêng trường hợp đó |

Lần 5 ghi nhận hai cuộc gọi tạo tập và ăn lần lượt mất 8,524 và 16,512 giây, chưa tính xử lý tại backend. Máy chủ trung gian ghi lỗi kết nối khi trả kết quả muộn. Trạng thái HTTP 200 chỉ xác nhận một lượt xử lý xong. Đợt này kiểm tra thêm loại phản hồi, số phiên bản và dữ liệu từng ngày. Lần 6 nằm trong cả giới hạn cũ, nên chưa chứng minh độ ổn định cho các phản hồi kéo dài từ 25 đến 45 giây.

## Kiểm thử tự động và giới hạn

- Backend chạy 46 ca về định tuyến, thời gian, phân quyền, tạo và lưu bản nháp. Sau khi sửa lệnh thử lại, chạy lại 20 ca liên quan và 4 ca xử lý sở thích. Tổng 50 ca khác nhau. AI Service chạy 68 ca, có hai cảnh báo thư viện kiểm thử sắp thay đổi API.
- Kết quả API lần 6 được ghi trước thay đổi cuối về lọc lệnh thử lại. Lần 6 không dùng lệnh đó. Phần lọc mới kiểm tra ngoại tuyến để tránh phát sinh thêm chi phí API.
- Thử nghiệm không bao gồm triển khai thực tế, đo giao diện điện thoại, ghi trực tiếp vào lịch đang sử dụng hay kiểm chứng đầy đủ năng lượng và chất dinh dưỡng. Nên kiểm thử tiếp với danh mục món ăn có dữ liệu đã duyệt, các khoảng 7–14 ngày và nhiều cách diễn đạt chưa dùng trong phát triển.
- Ba lần có bản nháp hoàn chỉnh là 3, 5 và 6. Các lần còn lại được giữ trong lịch sử để thấy các lỗi đã gặp. Không dùng số lần này để ước tính xác suất thành công của người dùng.

## Môi trường

Ngày 21/12/2026. Kiểm thử qua Spring Boot → FastAPI → OpenAI trên database PostgreSQL tách biệt. Tài khoản học viên giả đã hoàn thành onboarding, trình độ trung cấp, kinh nghiệm 12 tháng, có thể tập 3 ngày một tuần, mỗi buổi 45 phút. Người thử cung cấp mục tiêu tăng cơ, tạ đơn, giờ tập 17h, không có chấn thương và không có dị ứng trong hội thoại. Đây là dữ liệu kiểm thử.

## Những thay đổi

- Cùng danh sách ngày cụ thể cho hai bộ sinh. Giữ kiểm tra của backend về số ngày, thứ tự và khoảng ngày hợp lệ.
- Tách hai chỉ dẫn sửa rõ ràng, mỗi chỉ dẫn có động từ và đối tượng. Áp dụng trên bản sao của bản nháp. Chỉ ghi một phiên bản khi cả hai phần đạt yêu cầu. Không tự ghi vào lịch thật.
- Dùng “ngày đó” hoặc “cùng ngày” khi lần sửa trước xác định duy nhất một ngày. Tham chiếu thuộc phiên bản hiện hành của bản nháp trong hội thoại này. Hoàn tác thao tác kép sẽ khôi phục cả hai phần.
- Cảnh báo khi thực đơn còn dữ liệu dinh dưỡng chưa xác minh. Khi người dùng chỉnh bữa, bộ kiểm tra vẫn đánh giá lại theo bối cảnh lịch hiện hành.

## Phạm vi kiểm chứng

Sáu lần chạy dùng cùng loại hồ sơ. Lần đầu cho thấy bot yêu cầu xác nhận tần suất và thời lượng trong chat dù hồ sơ có gợi ý. Lần hai, nhà cung cấp trả 4 ngày thay vì 3. Backend từ chối ghi bản nháp sai. Từ lần ba, hệ thống truyền danh sách ngày chính xác. Lần 4 ghi được lịch tập nhưng phần ăn không hoàn tất trước khi hết thời gian. Đã sửa để hiển thị hướng dẫn thử lại riêng phần ăn thay cho thông báo thiếu dữ liệu chung chung. Dữ liệu buổi tập và món ăn do mô hình đề xuất có thể thay đổi giữa các lần.

Bài kiểm tra đọc trực tiếp các phiên bản đã ghi, đối chiếu mã bản nháp, ngày, bài tập, giờ, món, khẩu phần, ràng buộc và trạng thái sau hoàn tác. Kiểm tra số lượng dòng giáo án, lịch, nhật ký và đề xuất AI trước và sau. Phép đếm không loại trừ cập nhật tại chỗ. Chưa bấm lưu hoặc áp dụng vào lịch cá nhân trong thử nghiệm API thật. Luồng xác nhận lưu được kiểm thử tích hợp bằng dữ liệu mô phỏng.

Các lượt dưới đây giữ nguyên các câu hỏi có động từ và phạm vi ngày rõ ràng. Chưa kiểm thử đồng thời nhiều lần đổi bài, dời ngày hoặc thay món ở nhiều tuần. Kịch bản API trong scratch/qa_combo21.py, kiểm tra lại kết quả bằng scratch/check_combo21.py. Không dùng tài khoản hay số đo người thật.

## Lần 3 · 6 phiên bản

**Học viên** — Tạo lịch tập và thực đơn 3 ngày từ ngày mai, tăng cơ, có tạ đơn, không chấn thương, không dị ứng, tập lúc 17h.

**Chatbot** — Hồ sơ ghi bạn rảnh 3 ngày/tuần. Bạn dự kiến tập bao nhiêu buổi mỗi tuần (1–7 buổi)? Hồ sơ gợi ý 45 phút. Mỗi buổi tập bạn có thể dành khoảng bao nhiêu phút (15–180 phút)?

CLARIFICATION_REQUIRED · WF_CONTEXT_NEEDS_INPUT · 666 ms

**Học viên** — Tập 3 buổi/tuần, mỗi buổi 45 phút.

**Chatbot** — Generated range workout draft (WF-22 deterministic domain validation passed; Save pending WF-24).

PROPOSAL_DRAFT · NONE · 24732 ms

**Học viên** — Đổi giờ tập ngày 1 sang 18h và đổi bữa sáng ngày 1 sang 7h15

**Chatbot** — Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.

PROPOSAL_DRAFT · NONE · 584 ms

**Học viên** — Đổi bữa sáng ngày đó sang 7h45

**Chatbot** — Đã cập nhật đề xuất.

PROPOSAL_DRAFT · NONE · 333 ms

**Học viên** — Đổi giờ tập ngày 1 sang 19h và đổi bữa sáng ngày 9 sang 8h

**Chatbot** — Bạn muốn chỉnh món hoặc buổi tập nào, vào ngày nào? Hãy kiểm tra giờ trùng.

CLARIFICATION_REQUIRED · WF_AMBIGUOUS_DRAFT_TARGET · 262 ms

**Học viên** — Đổi bữa sáng ngày 1 sang 8h15 và chuyển buổi tập ngày 1 sang 16h

**Chatbot** — Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.

PROPOSAL_DRAFT · NONE · 504 ms

**Học viên** — Hoàn tác thao tác vừa rồi

**Chatbot** — Đã cập nhật đề xuất.

PROPOSAL_DRAFT · NONE · 506 ms

| Phiên bản | Giờ tập ngày 1 | Bữa sáng ngày 1 | Dinh dưỡng |
|---|---|---|---|
| 2 | 17:00 | 07:00 | UNVERIFIED |
| 3 | 18:00 | 07:15 | UNVERIFIED |
| 4 | 18:00 | 07:45 | UNVERIFIED |
| 5 | 16:00 | 08:15 | UNVERIFIED |
| 6 | 18:00 | 07:45 | UNVERIFIED |


## Lần 5 · 7 phiên bản

**Học viên** — Tạo lịch tập và thực đơn 3 ngày từ ngày mai, tăng cơ, có tạ đơn, không chấn thương, không dị ứng, tập lúc 17h.

**Chatbot** — Hồ sơ ghi bạn rảnh 3 ngày/tuần. Bạn dự kiến tập bao nhiêu buổi mỗi tuần (1–7 buổi)? Hồ sơ gợi ý 45 phút. Mỗi buổi tập bạn có thể dành khoảng bao nhiêu phút (15–180 phút)?

CLARIFICATION_REQUIRED · WF_CONTEXT_NEEDS_INPUT · 844 ms

**Học viên** — Tập 3 buổi/tuần, mỗi buổi 45 phút.

**Chatbot** — Đã giữ phần tập. Bạn có thể thử lại phần ăn.

CLARIFICATION_REQUIRED · WF_CONTEXT_NEEDS_INPUT · 25274 ms

**Học viên** — Thử lại phần ăn

**Chatbot** — Đã tạo bản nháp lịch tập và thực đơn 3 ngày. Bạn có thể chỉnh trước khi lưu. Một số thông tin dinh dưỡng chưa được xác minh.

PROPOSAL_DRAFT · NONE · 13287 ms

**Học viên** — Đổi giờ tập ngày 1 sang 18h và đổi bữa sáng ngày 1 sang 7h15

**Chatbot** — Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.

PROPOSAL_DRAFT · NONE · 761 ms

**Học viên** — Đổi bữa sáng ngày đó sang 7h45

**Chatbot** — Đã cập nhật đề xuất.

PROPOSAL_DRAFT · NONE · 245 ms

**Học viên** — Đổi giờ tập ngày 1 sang 19h và đổi bữa sáng ngày 9 sang 8h

**Chatbot** — Bạn muốn chỉnh món hoặc buổi tập nào, vào ngày nào? Hãy kiểm tra giờ trùng.

CLARIFICATION_REQUIRED · WF_AMBIGUOUS_DRAFT_TARGET · 261 ms

**Học viên** — Đổi bữa sáng ngày 1 sang 8h15 và chuyển buổi tập ngày 1 sang 16h

**Chatbot** — Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.

PROPOSAL_DRAFT · NONE · 470 ms

**Học viên** — Hoàn tác thao tác vừa rồi

**Chatbot** — Đã hoàn tác cả lịch tập và thực đơn trong bản nháp.

PROPOSAL_DRAFT · NONE · 948 ms

| Phiên bản | Giờ tập ngày 1 | Bữa sáng ngày 1 | Dinh dưỡng |
|---|---|---|---|
| 3 | 17:00 | 07:00 | UNVERIFIED |
| 4 | 18:00 | 07:15 | UNVERIFIED |
| 5 | 18:00 | 07:45 | UNVERIFIED |
| 6 | 16:00 | 08:15 | UNVERIFIED |
| 7 | 18:00 | 07:45 | UNVERIFIED |


## Lần 6 · 6 phiên bản

**Học viên** — Tạo lịch tập và thực đơn 3 ngày từ ngày mai, tăng cơ, có tạ đơn, không chấn thương, không dị ứng, tập lúc 17h.

**Chatbot** — Hồ sơ ghi bạn rảnh 3 ngày/tuần. Bạn dự kiến tập bao nhiêu buổi mỗi tuần (1–7 buổi)? Hồ sơ gợi ý 45 phút. Mỗi buổi tập bạn có thể dành khoảng bao nhiêu phút (15–180 phút)?

CLARIFICATION_REQUIRED · WF_CONTEXT_NEEDS_INPUT · 486 ms

**Học viên** — Tập 3 buổi/tuần, mỗi buổi 45 phút.

**Chatbot** — Đã tạo bản nháp lịch tập và thực đơn 3 ngày. Bạn có thể chỉnh trước khi lưu. Một số thông tin dinh dưỡng chưa được xác minh.

PROPOSAL_DRAFT · NONE · 24132 ms

**Học viên** — Đổi giờ tập ngày 1 sang 18h và đổi bữa sáng ngày 1 sang 7h15

**Chatbot** — Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.

PROPOSAL_DRAFT · NONE · 889 ms

**Học viên** — Đổi bữa sáng ngày đó sang 7h45

**Chatbot** — Đã cập nhật đề xuất.

PROPOSAL_DRAFT · NONE · 267 ms

**Học viên** — Đổi giờ tập ngày 1 sang 19h và đổi bữa sáng ngày 9 sang 8h

**Chatbot** — Bạn muốn chỉnh món hoặc buổi tập nào, vào ngày nào? Hãy kiểm tra giờ trùng.

CLARIFICATION_REQUIRED · WF_AMBIGUOUS_DRAFT_TARGET · 144 ms

**Học viên** — Đổi bữa sáng ngày 1 sang 8h15 và chuyển buổi tập ngày 1 sang 16h

**Chatbot** — Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.

PROPOSAL_DRAFT · NONE · 452 ms

**Học viên** — Hoàn tác thao tác vừa rồi

**Chatbot** — Đã hoàn tác cả lịch tập và thực đơn trong bản nháp.

PROPOSAL_DRAFT · NONE · 500 ms

| Phiên bản | Giờ tập ngày 1 | Bữa sáng ngày 1 | Dinh dưỡng |
|---|---|---|---|
| 2 | 17:00 | 07:00 | UNVERIFIED |
| 3 | 18:00 | 07:15 | UNVERIFIED |
| 4 | 18:00 | 07:45 | UNVERIFIED |
| 5 | 16:00 | 08:15 | UNVERIFIED |
| 6 | 18:00 | 07:45 | UNVERIFIED |

Tổng chi phí API theo đồng hồ đo của dự án cho cả sáu lần chạy là 0.00876657 USD.
