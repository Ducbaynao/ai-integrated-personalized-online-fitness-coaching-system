# Chi phí và tốc độ

Một count xác nhận 805 token đầu vào dự kiến trong 1.844 ms (1,844 giây). Count miễn phí theo [nguồn đã kiểm](../budget-and-request-limits.md). Một generation vào in_flight, sau đó unknown_usage. Hạch toán bảo thủ 2/40 lượt, không có bằng chứng xác nhận provider đã nhận generation. Token generation input, cached, output, tổng, phí thực, phí trung bình và latency generation đều UNKNOWN. Không cộng count vào usage. Dự phòng giữ đủ 0,003248 USD tại dòng count cho cả cặp, không cộng hai lần. Không sử dụng tiếp phần còn lại.

|Mẫu|n|Trung bình ms|P50 ms|P95 ms|
|---|---:|---:|---:|---:|
|Count|1|1844|1844|1844|
|Generation|0|—|—|—|
|Parser JVM offline|20|2,395|0,619|2,561|
|Hybrid JVM offline|20|5,047|0,789|2,778|

P50 median, P95 nearest rank. JVM có khởi động lạnh. Một count không đại diện phân phối thực tế.

## Kịch bản trần chi phí semantic bằng USD

Không đủ usage để ngoại suy trung bình thực. Mỗi lượt dùng trần 0,003248. Routing C quan sát 0/20 nếu giữ nguyên phân bố. Kịch bản thích ứng giả định 75% theo 15/20 nhãn needSemantic, chưa đo bằng routing mới.

|Lượt chat|Mọi lượt|C hiện tại|Thích ứng 75%|
|---|---:|---:|---:|
|100|0,3248|0|0,2436|
|1.000|3,248|0|2,436|
|10.000|32,48|0|24,36|
|100 cuộc × 10 lượt|3,248|0|2,436|

Nếu đếm riêng 100, 1.000 hoặc 10.000 lượt đã gọi semantic thì dùng cột mọi lượt. Phí không gồm generator, knowledge, hạ tầng hoặc công cụ. Đây không phải ngân sách được cấp.

