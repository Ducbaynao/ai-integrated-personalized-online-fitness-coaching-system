# M4.2C · budget and request limits

[OpenAI Help](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens) xác nhận count miễn phí và không tiêu quota inference thông thường. Vẫn ghi riêng mỗi POST vào hạn mức HTTP. [Giá chuẩn](https://developers.openai.com/api/docs/pricing) 0,10/0,50 USD mỗi triệu input/output. Tối đa 3 count + 3 generate, không retry. Mỗi lượt dự phòng ceil(16384 × 0,1 + 1600 × 0,5) = 2439 micro-USD. Tổng 7317 dưới trần 10000 micro-USD phí API. Không giải phóng dự phòng khi mất usage.

Kế hoạch riêng chưa duyệt, giả định một count cho mỗi lượt, cùng biểu giá và trần của M4.2C. 60 ca = 120 HTTP, 0,146340 USD. 15 lượt chuỗi = 30 HTTP, 0,036585 USD. Generator 8 lượt 32768/2500 = 16 HTTP, 0,036216 USD. Knowledge đề xuất 4 lượt 16384/800 = 8 HTTP, 0,008156 USD. Tổng 87 lượt sinh + 87 count = 174 HTTP, 0,227297 USD chưa gồm smoke. Cần xác minh riêng adapter và quyền cho các tác vụ mở rộng.
