# Dự phòng riêng I-C · 13/12/2026

[OpenAI Help Center](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens) xác nhận POST /v1/responses/input_tokens miễn phí và không tiêu hao quota suy luận thông thường. Vẫn trừ một outbound. [Hướng dẫn count](https://developers.openai.com/api/docs/guides/token-counting).

[Model Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) và [giá Standard](https://developers.openai.com/api/docs/pricing) tính USD mỗi triệu token. Input 0,10, cached 0,01, cache write 0,125 và output 0,50. Không mua thêm dịch vụ. Trần mỗi generation bằng (16.384 × 0,125 + 2.400 × 0,50) / 1.000.000 = 0,003248 USD. Dự phòng 20 lượt bằng 0,064960 USD. Đề nghị trần mới 0,065 USD, không cộng chuyển ngân sách. Không tăng hạn mức khi dừng. upperNano là cận trên theo usage, không phải hóa đơn. Phiên này không phát sinh phí model.
