# Phương án chưa phê duyệt

[OpenAI GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) Standard 0,10 USD input và 0,50 USD output mỗi triệu token. Cap 16384/2400. Theo quy ước dự phòng cũ, làm tròn lên 2839 micro-USD/cặp, chưa tính phí count riêng nếu có. Schema tĩnh 38 thuộc tính, độ sâu 4, 133 enum, 1554 ký tự theo checker. Chưa xác minh provider hoặc token thật.

|Phương án|Count + sinh|Outbound cộng dồn|Mới USD|Cộng 0,025551 USD|Trần đề xuất|
|---|---|---|---|---|---|
|A · 17 còn lại|17 + 17|52|0,048263|0,073814|0,08|
|B · cùng phiên bản|20 + 20|58|0,056780|0,082331|0,09|

CONTROLLED cũ vẫn loại nguyên proposal, dừng sau ba lỗi contract/schema. EVALUATION_ONLY đo từng trường, không đề xuất dùng làm writer. Nếu ưu tiên so sánh nhất quán chọn B sau khi khóa mapping, chia riêng ba ca từng gửi và 17 ca chưa gửi. A không đo được thay đổi trên ba ca lỗi. Không cộng điểm 4.1 vào lịch sử V4, không tái sử dụng phê duyệt.
