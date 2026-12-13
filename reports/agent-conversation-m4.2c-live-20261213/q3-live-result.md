# Câu 3 • cv13-v2 • Hợp lệ kỹ thuật, cần chặn suy diễn hành động

> Lịch này ổn rồi, chỉ có điều thứ tư tuần sau tôi bận, thứ năm thì tôi rảnh.

Count 297 ms, sinh 1.391 ms, hai HTTP 200. 857 input, 147 output, tổng 1.004 token, 0,0001592 USD. UPDATE, domain UNKNOWN, scope UNKNOWN, correction=true, negated=false. Yêu cầu hỏi lại với missingInformation gồm domain và scope. Không có câu hỏi cụ thể hoặc ID bịa.

Hai trích dẫn đúng là “thứ tư tuần sau tôi bận” và “thứ năm thì tôi rảnh”. Cả hai được gán dayOrdinal 4 và 5, scope DAY, correction=true, confidence tự báo 0,98. Đây là nhầm thứ trong tuần với ngày thứ N trong giáo án. Chưa có slot phân biệt bận/rảnh và tuần tương đối. Chọn UPDATE và đính chính khi chưa có lệnh rõ ràng khác kỳ vọng UNKNOWN và correction=false. Không thể coi đây là yêu cầu chuyển lịch đã xác nhận. Hỏi lại phù hợp hơn parser độc lập nhưng chưa hỏi đúng hành động. Runner không gọi workflow.

## Lịch sử trước phiên cv13-v2

# Câu 3 • NOT RUN

> Lịch này ổn rồi, chỉ có điều thứ tư tuần sau tôi bận, thứ năm thì tôi rảnh.

Đã dừng tại lỗi validation của câu 2. Không có count hoặc generation cho câu 3. Không có latency, usage hay dữ liệu Luna để chấm nhận biết bận thứ tư, rảnh thứ năm, độ mơ hồ, hỏi lại, tự tạo ID hoặc suy diễn hành động.

[Parser đã lưu](../agent-conversation-m4.2c-20261213/offline-comparison.json) cho UPDATE, WORKOUT, PLAN, thứ năm, startDate 2026-12-16 và durationDays=1, không yêu cầu hỏi lại. Không biểu diễn rõ cả bận và rảnh. [Kiểm thử workflow trước đó](../agent-conversation-m4.2c-20261213/parser-risk-investigation.md) xác nhận Backend hỏi lại và revision 2 → 2. Đó là bằng chứng offline. Phiên live không kết nối workflow, không dời lịch, Save hoặc Apply.
