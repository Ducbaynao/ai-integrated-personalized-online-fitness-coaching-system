# Phương án chờ duyệt

|Gói|Semantic|Input trần|Output trần|Generator|Knowledge|Retry|
|---|---:|---:|---:|---:|---:|---:|
|A smoke|3|24576|768|0|0|0|
|B tiêu chuẩn|20|163840|5120|0|0|0|
|C mở rộng|60|491520|15360|0|0|0|

Mỗi request tính ceil((8192 × giá vào + 256 × giá ra) / 1.000.000) theo micro đơn vị tiền. Trần gói bằng số lượt nhân trần mỗi lượt. Ước tính dùng cùng công thức với usage trung bình mẫu được duyệt. Chưa có giá chính thức đã kiểm chứng, usage thực hoặc tỷ giá nên chưa đưa con số tiền. Chỉ chọn một gói. Không phát sinh request tự động từ dataset.

Đề xuất generator độc lập giữ tối đa 8 lượt gồm 3 tập, 3 ăn và tối đa 2 phục hồi hoặc retry. Trần output 8 × 2500 theo giới hạn Backend nếu cấu hình thực không thấp hơn. Cần xác minh trần input từng generator và giá tương ứng trước khi tính tiền. Knowledge 0. Chưa có phê duyệt. Dừng theo quota-guard.md.
