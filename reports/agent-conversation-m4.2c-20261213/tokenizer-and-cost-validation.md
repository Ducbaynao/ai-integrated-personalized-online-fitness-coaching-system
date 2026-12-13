# Tokenizer and cost validation · M4.2C

Đã đo HTTPX JSON UTF-8 gồm system, nguyên câu, schema, thuộc tính model, framing JSON, không có context ngoài. 3239, 3241, 3227 byte. Guard tính thêm JSON có khoảng trắng, chặn trên 15360 byte với dự phòng cũ 1024. Test dấu Việt, emoji, nhiều dòng, escape, nhiều mệnh đề, 1200/1201 ký tự, schema lớn, 15360/15361 byte. Không có chứng minh 1024 đủ cho framing nội bộ.

[Cookbook](https://developers.openai.com/cookbook/examples/how_to_count_tokens_with_tiktoken) chỉ ước lượng Chat. Chưa có mapping Luna xác minh trong [tiktoken](https://github.com/openai/tiktoken/blob/main/tiktoken/model.py). [Responses input count](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count) không chứng minh trần của Chat Completions. Usage sau gọi không ngăn vượt trước gọi. Live bị khóa cả khi có key.

[Giá chuẩn](https://developers.openai.com/api/docs/pricing) USD 0,10 và 0,50 mỗi triệu input và output. Nếu đảm bảo 16384/1600 thì 0,0024384 USD/lượt. Làm tròn lên 2439 micro-USD. Ba lần 7317 micro-USD dưới 10000. Chưa phải bảo đảm chi phí thực.
