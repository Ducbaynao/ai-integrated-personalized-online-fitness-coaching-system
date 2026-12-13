# M4.2C • Live Smoke hoàn tất về kỹ thuật

Đã có ba kết quả hợp lệ qua hai phiên và hai phiên bản prompt. Không phải phép so sánh A/B. Câu 1 dùng v1, câu 2 và 3 dùng cv13-v2. Chưa nghiệm thu CV-13 hay Device UAT. Không chạy tập mở rộng.

|Kết quả dùng để so sánh|Count ms|Sinh ms|Input|Output|Phí theo usage USD|
|---|---:|---:|---:|---:|---:|
|[1 • v1](q1-live-result.md)|1656|2500|641|416|0,0002721|
|[2 • v2](q2-live-result.md)|1609|1875|862|199|0,0001857|
|[3 • v2](q3-live-result.md)|297|1391|857|147|0,0001592|
|Ba kết quả|3562|5766|2360|762|0,0006170|

Phiên v2 chạy đúng thứ tự 2 rồi 3. Bốn POST HTTP 200, done=1, digest của hai cặp request khớp canonical v2. Model gpt-6-luna, provider completed, usage khớp count, 2.065 token, phí 0,0003449 USD, tổng HTTP 5.172 ms. Không retry. Ledger khóa, SHA256 a2a0fea1b4091cdf08238ce29061eca95dc30ed560b79ac2b50496855de6362f. Ba hash cũ giữ nguyên.

Cộng dồn 10/10 HTTP, 5 count và 5 generation. Tổng thời gian HTTP 20.046 ms. Gồm lượt câu 2 v1 bị loại nhưng có usage, đã xác minh 3.003 input và 997 output, tổng 4.000 token, 0,0007988 USD theo giá chuẩn. Không cộng count vào usage sinh. Lượt đầu câu 1 chưa biết usage sinh, giữ 0,002439 USD dự phòng, cộng phần đã biết thành 0,0032378 USD theo cách ước tính bảo thủ. Tổng reserved gốc 0,012195 USD trong trần 0,015 USD. Không cộng hai cách tính. Đây không phải hóa đơn.

[So sánh](parser-vs-luna.md) · [Tích hợp](combined-routing-analysis.md) · [Dự toán riêng chưa duyệt](expanded-evaluation-budget.md).

## Lịch sử trước phiên cv13-v2

# CV-13 • LIVE PARTIAL — STOPPED

Đã dừng ở lỗi kỹ thuật đầu tiên của lượt bổ sung. Không retry. Câu 1 không chạy lại trong phiên này. Câu 3 chưa gửi. Tất cả ledger có marker stop. Không có thay đổi production, Mobile, Backend, DB nghiệp vụ hoặc prompt. Không đánh dấu CV-13 DONE.

|Phiên|Count ms|Sinh ms|Input sinh|Output|Phí theo usage USD|Trạng thái|
|---|---:|---:|---:|---:|---:|---|
|Câu 1 ban đầu|2328|4672|?|?|?|Không quyết toán, count 641|
|[Câu 1 riêng](q1-live-result.md)|1656|2500|641|416|0,0002721|Hợp lệ, domain sai|
|[Câu 2](q2-live-result.md)|1609|2109|643|235|0,0001818|analysis_incomplete|
|[Câu 3](q3-live-result.md)|—|—|—|—|—|Chưa gửi|

6/8 HTTP cộng dồn (3 count, 3 sinh). Bổ sung 2/4. Không tự dùng hạn mức còn lại. Tổng HTTP 14.874 ms. Tổng usage có bằng chứng 1.284 input + 651 output = 1.935. Không cộng token của count vào usage sinh. Theo [đơn giá đã dùng](budget-and-request-limits.md) 0,0004539 USD, chưa phải hóa đơn. Nếu cộng khoản dự phòng 0,002439 USD cho lần đầu chưa có usage, ước tính bảo thủ 0,0028929 USD. Tổng reserved gốc của cả ba lượt sinh là 0,007317 USD trên trần 0,01 USD. Không cộng hai cách tính với nhau. Chỉ câu 1 riêng có cost đã ghi 273 micro-USD. Hai hàng còn lại chưa quyết toán.

## SHA256 session.db
- cv13-luna-first • f292de6c6e51c42963553a971e0baf26275b903f71adbf2b7453b9a268877435
- cv13-luna-q1-only • b8d477612092db95acc7e97a283b804f36b867e1d832ca80125f204190bb8c6b
- cv13-luna-q23-only • 9db39fb9ebc41dd435e566b0b2548f573b6012e7fc429f517be645f540847c85

Hai hash đầu không đổi. Runner run_q23_only.py kiểm hai hash, marker và giới hạn trước reserve. Ruff và preflight qua. Mock qua 5 kịch bản gồm thành công và lỗi 503 tại mỗi vị trí. [So sánh](parser-vs-luna.md) · [Routing](combined-routing-analysis.md) · [Dự toán riêng](expanded-evaluation-budget.md).
