# PostgreSQL cô lập · JVM UTC · provider giả

Kiểm qua Spring service và draftService.getDraft, monthlyPlannerService.templates, applyRange và month. Không gọi HTTP Mobile trong các chuỗi bổ sung. Không tính ghép nhiều test là PASS xuyên suốt.

|Flow|Đã kiểm chứng|Chưa kiểm trong cùng chuỗi|
|---|---|---|
|A · một phần|Baseline A đủ 5 câu, cùng draft. Fixture 14 ngày riêng sửa buổi đầu 19:00, đổi món ngày 3, Save hai lần cùng key, mở kho, Apply hai lần cùng key rồi đọc tháng|Một chuỗi giảm cân có đủ hai tạ, 4 buổi và hai phần từ đầu đến cuối|
|B · một phần|7 ngày lỗi provider ăn, 14 ngày chỉ có 12 ngày ăn. Giữ workout trước/sau, retry phần ăn, cùng ID, DRAFT_READY. Đổi giờ sáng 07:30 ở fixture khác|Save và mở lại ngay sau retry và chỉnh giờ|
|C · một phần|D baseline có knowledge mock, citation, revision không đổi. Unit đổi buổi thứ hai. Integration đổi giờ bữa sáng|Hai lượt kiến thức xen giữa và đổi bữa tối trên một draft|
|D · một phần|28 ngày, bữa trưa hai món, giữ Beans, đổi Rice thành gà ngày 3, Save, load, dịch sang 29/01/2027, Apply hai lần cùng key, đọc từng ngày tháng 1–2, 12:45 và 19:00/18:00|Chưa seed lịch sử ngoài khoảng trong chính fixture này. Đổi ngày bắt đầu ở Apply|
|E · một phần|Stale revision, idempotency và concurrent accept theo regression M2|Hai thiết bị và latch hủy khi đang phục hồi riêng một phần|

X8 bổ sung PASS với đề xuất đã có nội dung. Ngày nghỉ, ngày chỉ ăn và ngày có hai nhóm giờ kiểm riêng ở ScopedPlanEditTest. C06 thêm lịch tại nhà vào thực đơn 3 và 7 ngày, cùng ID, HOME, giữ days của menu. C07 kiểm bằng mock revalidate nhận dữ liệu sửa từ Backend. Không khẳng định đã kiểm giá trị dinh dưỡng thực. X10 đối chứng hai draft yêu cầu chọn đích và giữ nguyên cả hai snapshot.

Lần đầu test Apply đọc nhầm khóa ISO nên 2 ca fail. Test cuối đọc đúng tháng và số ngày. Không đổi logic Apply để làm test qua. Device UAT NOT RUN.
