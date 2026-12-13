# So sánh model · giá chuẩn USD/triệu token chưa cache

|Model|Input|Output|Context|Output tối đa|Mốc ngừng API|
|---|---:|---:|---:|---:|---|
|[gpt-4o-mini-2024-07-18](https://developers.openai.com/api/docs/models/gpt-4o-mini)|0.15|0.60|128000|16384|14/01/2027|
|[gpt-4.1-mini-2025-04-14](https://developers.openai.com/api/docs/models/gpt-4.1-mini)|0.40|1.60|1047576|32768|14/01/2027|
|[gpt-6-luna](https://developers.openai.com/api/docs/models/gpt-6-luna)|0.10|0.50|1050000|128000|Chưa thấy ngày đóng|
|[gpt-5.4-mini-2026-03-17](https://developers.openai.com/api/docs/models/gpt-5.4-mini)|0.75|4.50|400000|128000|Chưa thấy ngày đóng|
|[gpt-5.4-nano-2026-03-17](https://developers.openai.com/api/docs/models/gpt-5.4-nano)|0.20|1.25|400000|128000|01/04/2027|

Đối chiếu [bảng giá](https://developers.openai.com/api/docs/pricing) và [deprecations](https://developers.openai.com/api/docs/deprecations). Các lựa chọn trên hỗ trợ Chat Completions, Structured Outputs và ảnh đầu vào. Kiểm tra riêng tập con JSON Schema được chấp nhận. HTTPX không cần nâng SDK OpenAI. Model mới có reasoning, shadow chọn reasoning_effort=none và không có tools. Không tăng cap hiện tại. Luna giảm giá theo token vào/ra lần lượt 33,33% và 16,67% so với 4o mini, 75% và 68,75% so với 4.1 mini. Chi phí ảnh thực còn phụ thuộc token hóa ảnh. Chưa đo tiếng Việt, chất lượng, chi phí hay latency bằng provider thật.
