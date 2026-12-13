# Chi phí semantic riêng

1 count HTTP 200 và 1 generation HTTP 200, 2 outbound, retry 0. Count 799, input 799, delta 0, output 182, tổng 981 VERIFIED. Không có usage chưa biết trong phiên. [Token count miễn phí](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens). Theo [giá Standard](https://developers.openai.com/api/docs/pricing) 0,10 USD input và 0,50 USD output trên một triệu, giá cơ sở 0,0001709 USD. Cận trên chính sách theo usage 0,000190875 USD với mức ghi cache 30 phút 0,125 USD. Không có hóa đơn để xác minh tiền thu.

Reservation một lượt 0,003248 USD. Ba lượt IB01 giữ dự phòng riêng 0,009744 USD. Tổng dự phòng hai nhóm 0,012992 USD. Không cộng reservation vào usage. Không tính lại IB01 trong chi phí phiên.

Trace durationMs tính cả xử lý count 1.843 ms và generation 2.188 ms. Một cặp 4.031 ms. Trung bình và P50 một cặp đều 4.031 ms, mỗi POST 2.015,5 ms theo trung vị nội suy hai điểm. Ledger ms 1.797 và 2.156 ms, tổng 3.953 ms. Không đủ mẫu báo P95 đại diện.

|Quy mô ở cùng usage IB02|Cơ sở USD|Cận trên cùng usage USD|Dự phòng đủ cap USD|
|---|---:|---:|---:|
|100 lượt|0,01709|0,0190875|0,3248|
|1.000 lượt|0,1709|0,190875|3,248|
|10.000 lượt|1,709|1,90875|32,48|
|100 hội thoại × 10 tin, gọi mỗi tin|0,1709|0,190875|3,248|

Ngoại suy một mẫu, không phải dự báo traffic. Không bao gồm generator, knowledge hoặc chi phí hạ tầng.
