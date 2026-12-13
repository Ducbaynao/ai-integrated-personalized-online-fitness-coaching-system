# Thời gian adapter (ms)

Cùng 24 chuỗi, 109 tin ngoài 13 lựa chọn host. HTTP chỉ gồm lượt gọi FastAPI. total gồm cả lượt cục bộ. P95 theo nearest rank. Không phải độ trễ end-to-end của app.

|Nhóm|n|TB|P50|P95|
|---|---:|---:|---:|---:|
|G http|109|1.978|1.875|2.458|
|G total|109|3.054|2.689|4.266|
|H http|97|2.534|2.192|3.627|
|H total|109|3.551|3.264|5.383|

Giảm 12 lượt HTTP. Chênh lệch thời gian có thể do tải máy, không khẳng định tăng tốc. Với provider ngoài, lợi ích giả định là 12 lần chờ nếu mỗi HTTP tương ứng một lần sinh. Chưa đo model thật. Không dùng ngân sách live.

[Dữ liệu H](observations.json) và [G](../agent-conversation-m4.2g-20261213/observations.json).
