# Ngân sách hoàn toàn riêng

[OpenAI Help Center](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens) xác nhận miễn phí count. [Giá Standard](https://developers.openai.com/api/docs/pricing) cho gpt-6-luna là 0,10 USD mỗi triệu input, cache write 0,125 và output 0,50 USD. Dự phòng theo mức input cao hơn.

- Chỉ IB01. 1 count miễn phí vẫn chiếm một outbound, 1 generation. Tối đa 2 POST, không retry, không redirect. Không tool hoặc tùy chọn có phụ phí.
- 16.384 × 0,125 / triệu + 2.400 × 0,50 / triệu = 0,003248 USD. Đề nghị trần mới 0,0033 USD. Giữ nguyên 0,003248 USD cũ. Hai khoản dự phòng cộng tối đa 0,006496 USD. Không chuyển quota.
- Hạn 20 phút từ xác nhận. Deadline 30 giây mỗi POST, kiểm lại trước gửi, khi nhận và trước commit. I/O có thể trả điều khiển sau mốc này, không dùng kết quả quá hạn.
- Phiên triển khai chỉ kiểm offline, phí mới 0 USD. Không kết luận phí thực tế IB01 cũ.
