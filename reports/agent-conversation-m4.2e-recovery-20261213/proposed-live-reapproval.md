# Chưa duyệt · Không dùng lại phiên cũ

Kiểm tra ngày 13/12/2026. [Model OpenAI](https://developers.openai.com/api/docs/models/gpt-6-luna) gpt-6-luna có Responses, structured output, context 1.050.000 và tối đa 128.000 output. Runner giữ mức nhỏ hơn 16.384 input và 2.400 output. [Giá Standard](https://developers.openai.com/api/docs/pricing) 0,10 và 0,50 USD mỗi triệu token. [Count miễn phí](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens) vẫn tính HTTP. Reserve 2839 micro USD/case.

|Phương án|Count + sinh mới|Outbound tổng|Reserve mới USD|Cộng 0,002839 cũ|
|---|---:|---:|---:|---:|
|A bỏ QA02|19 + 19|40|0,053941|0,056780|
|B gồm QA02 mới|20 + 20|42|0,056780|0,059619|

Đề nghị B, cap cộng dồn 0,06 USD. Một phiên duy nhất, 0 retry, không dùng key production. Chỉ gửi query tổng hợp theo thứ tự manifest, không gửi expected. Không mở thêm 40 ca hay chuỗi dài. Nếu chọn A giữ nguyên lỗi cũ, nếu chọn B không dùng kết quả mới ghi đè lịch sử. Phải duyệt riêng lựa chọn A hoặc B cùng strict hoặc controlled theo [chính sách](benchmark-error-policy.md).
