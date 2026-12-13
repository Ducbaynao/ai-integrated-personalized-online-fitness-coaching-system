# Dự toán chưa được duyệt

[OpenAI GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) và model_profiles.py khớp Standard 0,10 USD input và 0,50 USD output mỗi triệu token. Không tính giảm giá cache. Giữ 16.384 input gồm schema và prompt, 2.400 output. Dự phòng làm tròn lên (16384 + 5 × 2400) / 10 = 2.839 micro-USD mỗi cặp theo quy ước cũ. Không đo token thật. Schema lớn hơn có thể vượt cap, phải dừng nếu count vượt. Giả định count không phát sinh phí riêng cần xác nhận lại trước live.

|Phương án|Count + sinh|Outbound cộng dồn|Dự phòng mới USD|Cộng 0,017034 USD|Trần USD|
|---|---|---|---|---|---|
|A · 15 chưa gửi|15 + 15|42|0,042585|0,059619|0,06|
|B · 20 đồng nhất|20 + 20|52|0,056780|0,073814|0,08|

A còn 0,000381 USD, phải tách v3/v4. B còn 0,006186 USD, phù hợp kiểm tra lại năm lỗi nhưng phải tách năm ca đã biết khỏi phần đánh giá mới. Chi phí thực tế V4 hiện bằng 0. Chưa duyệt phương án nào.
