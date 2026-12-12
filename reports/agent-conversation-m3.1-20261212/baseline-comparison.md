# Replay Spring trên 49 ca gốc

|Kết quả|M0|M1|M2|M3|M3.1|
|---|---:|---:|---:|---:|---:|
|PASS|10|43|47|47|47|
|FAIL|36|3|1|1|1|
|BLOCKED|3|3|1|1|1|

Nguồn lịch sử [M3](../agent-conversation-m3-20261212/baseline-comparison.md). SHA256 conversation-m0.json 2dd03465ca7834e688da124164d8e67a5108bb33f9a55dbda8e07dab4b3467fa. score.py kiểm lại 95 lượt, 88 câu hỏi kể cả setup, 13 yêu cầu sinh tập HTTP stub, 5 gọi ăn mock, 1 truy xuất giả lập, 0 gọi semantic.

X8 FAIL do chưa có lịch chi tiết trong fixture. Đối chứng Flow A có lịch sinh, đọc lại 19:00 buổi đầu. X10 BLOCKED do chỉ một draft. Lượt chạy explicitMultiple tạo hai draft, WF_AMBIGUOUS_DRAFT_TARGET, hai snapshot không đổi. Không cộng đối chứng vào baseline.

M2 60/60 và M3 30/30 là replay parser. M3.1 kiểm cả mutation, revision, lane còn lại, số draft, gọi sinh và idempotency. 11/40 lần đầu hoàn chỉnh, 39/40 replay. Fixture ban đầu chưa chạy hết vì thiết lập dị ứng qua form không hợp lệ, đã dùng lời xác nhận trong chat. Ca 8 có một thay đổi có chủ đích ở lượt đầu. Lượt sau hỏi lại, revision và payload giữ nguyên so với ngay trước lượt sau. Bộ chấm ban đầu yêu cầu tổng delta bằng 0 nên giữ FAIL. Một số tiêu chí giá trị tìm theo chuỗi trong payload, không thay cho so sánh từng ngày. Bộ chuỗi dài được cố định riêng sau khi chạy 40 ca. Năm chuỗi 8 lượt đạt 40/40 bước cả lần đầu hoàn chỉnh và replay. Trước lần chạy hoàn chỉnh, mock bị tái sử dụng khi khởi tạo chuỗi tiếp theo và đã được reset giữa các chuỗi. Mỗi bước so sánh tập ngày thay đổi của cả hai phần, giá trị đích, revision, câu hỏi, kỳ, số draft và số yêu cầu sinh mới. Không gộp điểm của hai bộ. Ở 40 ca ngắn có 3 yêu cầu sinh trong lúc sửa ở lần đầu và 0 ở replay. Không tính lần tạo fixture vào số yêu cầu này.
