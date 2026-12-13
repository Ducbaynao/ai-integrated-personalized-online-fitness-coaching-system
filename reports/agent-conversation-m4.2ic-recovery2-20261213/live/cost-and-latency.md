# Usage và thời gian

2 outbound mới, retry 0. Trace durationMs gồm xử lý và ghi nhận tại runner. Count 1.516 ms, generation 2.625 ms, tổng 4.141 ms. Bộ đếm ms trong ledger có phạm vi hẹp hơn, lần lượt 1.469 và 2.609 ms, tổng 4.078 ms.

Count 805 miễn phí theo [OpenAI](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens). Generation VERIFIED input 805, output 275, tổng 1.080, delta 0. Không cộng lại token count. Theo [giá Standard](https://developers.openai.com/api/docs/pricing), 805 × 0,10 + 275 × 0,50 trên một triệu = 0,000218 USD ước tính theo giá cơ sở. Cận trên theo chính sách runner 805 × 125 + 275 × 500 = 238.125 nanoUSD, tức 0,000238125 USD. Không có hóa đơn để xác minh số tiền thực thu.

Dự phòng mới 0,003248 USD, trần 0,0033 USD. Ba phiên dự phòng 0,009744 USD, không cộng usage vào dự phòng.

Ledger mới services/ai-service/target/cv13-m42ic-recovery2-ib01/session.db SEALED, hai dòng completed, marker stop, SHA256 59da75f9a9cefee9d7ab00ea6e2ab960843dbbda8a2c7a61def9ab37d41ec9f7

Đối chiếu trước và sau replay, hai ledger cũ không đổi.

- a2e9e368fb782c6cdf8b809bae9406b6362fb13814e1f231d1881321c06557fd
- 424d4872d4970dfde6f7aa448307a2668b6f877f349ec8e5e674c6b44376d3ce
