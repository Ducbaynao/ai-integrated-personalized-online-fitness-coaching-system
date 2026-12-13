# Đề nghị phê duyệt riêng • chưa chạy

Chỉ semantic QA, cv13-m42id-19. GPT-6 Luna Standard, IB02 đến IB20 theo đúng thứ tự cũ. Loại cặp IB01 khỏi order, kiểm tra 38 digest còn lại trùng manifest I-C. Không thay schema, prompt, snapshot, dataset hoặc labels. Không gửi đáp án. Không kết nối workflow thật.

- Runner services/ai-service/app/qa/id19/runner.py SHA256 e559dca8b73a53ddd6b666a454262b2bf7ef97ce9cc7916bc093b452652ab1b1
- Manifest execution-manifest.json SHA256 8002c304fb415b3b537b5c414f24a1287d26b7d21becb47af39a092857eb1747
- Ledger mới dự kiến services/ai-service/target/cv13-m42id-19/session.db, chưa tạo.

19 count, 19 generation, tối đa 38 outbound, retry 0, 16.384 input và 2.400 output mỗi lượt, deadline 30 giây mỗi POST, phiên tối đa 20 phút. Dừng lỗi đầu tiên, PARTIAL đầu tiên hoặc hết IB20. Không resume, không dùng ngân sách cũ. VALID sai ngữ nghĩa cần ghi nhận khi đánh giá, không phải quyền thao tác.

Đối chiếu [giá Standard](https://developers.openai.com/api/docs/pricing) 0,10 USD input, 0,125 USD ghi cache 30 phút, 0,50 USD output mỗi triệu. [Count miễn phí](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens). 19 × 0,003248 = 0,061712 USD dự phòng, trần đề nghị 0,062 USD. Kiểm lại giá, pin và preflight trước khi gửi nếu được duyệt.

Kiểm runner bằng MockTransport với cùng một stub tổng hợp, không đọc dữ liệu đánh giá trong test. Test xác nhận sai digest không gửi, dừng ở HTTP lỗi, PARTIAL và giới hạn đầy đủ. Không đánh giá 19 câu trong phiên này.
