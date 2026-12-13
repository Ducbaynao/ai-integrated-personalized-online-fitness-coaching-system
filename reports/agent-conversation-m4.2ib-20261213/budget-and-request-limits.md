# Dự toán riêng · 13/12/2026

[Giá và giới hạn Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) Standard USD/triệu token input 0,10, cache read 0,01, cache write 0,125, output 0,50. Dưới ngưỡng long context. Không giả định Fast, ưu đãi hoặc phụ phí khu vực. [Hướng dẫn count](https://developers.openai.com/api/docs/guides/token-counting) và [API count](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count) chưa cho căn cứ tính phí riêng. Không mặc định bằng 0.

20 × (16.384 × 0,10 + 2.400 × 0,50) / 1.000.000 = 0,056768 USD cho sinh theo giá input thường. Thay input bằng 0,125 để dự phòng được 0,003248 USD/ca, 0,064960 USD/20 ca, chưa gồm phí count chưa xác minh. Nếu xác nhận count miễn phí và không phụ phí thì có thể đề xuất trần 0,065 USD. Không có trần live được duyệt.

Chỉ đọc báo cáo cũ, không mở ledger live. C ghi 10 HTTP, usage 0,0007988, chưa biết 0,002439, reserved 0,012195 USD. E ghi 50 HTTP cộng dồn, usage 0,0011734 + 0,0006793 + 0,0036708 = 0,0055235, reserved 0,070975 USD. Cộng hai nhóm 60 HTTP, usage 0,0063223, reserved 0,083170 USD. Nếu cộng dự phòng sinh mới thì 0,148130 USD. Không cộng usage với reserved. Không đại diện hóa đơn, không chuyển quota. M4.2I-B thực tế 0 outbound trả phí.
