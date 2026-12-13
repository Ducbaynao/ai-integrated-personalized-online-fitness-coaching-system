# Quyết định kiến trúc · đề xuất, chưa triển khai

Ưu tiên parser-first có hỗ trợ semantic theo tín hiệu ở chế độ shadow. Parser rẻ, giữ giờ và đơn vị rõ nhưng recall 18,2%. LLM-first có recall 63,6% nhưng chỉ 36,8% precision và có lỗi domain. E2.1 là ứng viên lọc chứ chưa đủ để chọn làm mặc định. E có recall 63,6%, tốt hơn E2.1 về thu thập dữ kiện. E2.1 có F1 cao nhất trên mẫu nhưng chỉ 2/12 scope đúng. 7 cặp có chi phí 0,0017299 USD trên 12 ca, trung vị 1859 ms và P95 4671 ms mỗi lượt gọi, không phải số đo ứng dụng.

Giao parser chuẩn hóa số, giờ, ngày và ràng buộc rõ. Đề nghị LLM phân loại câu nhiều mệnh đề, phủ định, kiến thức, ordinal và phạm vi chỉnh sửa ngay khi chưa biết target nếu có ích. Không cho LLM chọn ID. Giữ cả dữ liệu được nói và phần bị phủ định riêng. Hỏi đúng một điểm còn thiếu khi target mơ hồ, dữ kiện xung đột hoặc thời gian không xác định. Không hỏi về lịch tập để trả lời câu kiến thức rõ. Khi semantic lỗi chỉ fallback cho dữ kiện xác định có bằng chứng, không thực thi thay đổi.

Spring giữ xác thực, quyền, target, revision, TimeContext, guard nguồn, WF22, confirmation và idempotency. Từ chối mutation nếu thiếu quyền, mâu thuẫn, thiếu xác nhận, sai phạm vi hoặc proposal partial. Chưa mở ASSIST MEALS/BOTH.

|Bước|Đề xuất|Điều kiện|
|---|---|---|
|40 ca còn lại|NO-GO hiện tại|Xử lý HTTP 400, rà soát nhãn và khóa scorer trước khi tiêu tập giữ lại|
|Hội thoại nhiều lượt|CONDITIONAL GO|Chỉ fixture QA giả lập, sau khi bổ sung kiểm thử target, phủ định và phân biệt draft|
|ASSIST Backend QA|NO-GO|Cần qua kiểm thử không mutation, domain, scope và đối chứng merge|
|Device UAT|NO-GO|Chưa có workflow QA tích hợp|
|Production|NO-GO|Chưa đủ bằng chứng an toàn và hiệu quả|
