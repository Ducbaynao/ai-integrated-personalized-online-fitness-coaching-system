# M4.2E · CV-13 IN_REVIEW · LIVE NOT RUN

Runner độc lập dùng Responses API, cv13-v3 và session riêng. Không đổi source production, thuật toán Hybrid, Mobile, DB hay Backend 8080. Đã đối chiếu SHA256 của JAR và tập gốc trong [manifest](evaluation-manifest.json). Đọc lại controller FastAPI, evaluator cũ, parser, router và hook ASSIST. Tái dùng Session, Run.send, HTTP decode, rate và diagnostic của M4.2C. Hàm unpack trong runner.py thay cap output và chuyển kiểm tra payload sang checked v3.

Probe.java chạy PlanIntent.parse và HybridPlan.interpret thật từ classes M4.2D, không dùng Spring writer. Provider trong probe chỉ trả kết quả đã lưu khi chính Hybrid yêu cầu. Đồng hồ 13/12/2026 12 giờ Việt Nam, JVM UTC. [Kết quả offline](live-evaluation-results.json) được giữ riêng. Nếu có phiên được duyệt, score.py tạo live-run-locked.json bằng chế độ ghi mới.

## Phạm vi thực tế của ASSIST

|Đầu vào|Parser và quyết định Backend|Semantic và bổ sung|
|---|---|---|
|CREATE WORKOUT|Giữ nếu đủ, xét bằng chứng chưa ánh xạ nếu trống đích|Có điều kiện, chỉ nhóm tạ và khung giờ|
|CREATE MEALS, CREATE BOTH|Giữ router cũ|Không|
|UPDATE WORKOUT|Có đích thì theo draft. Thiếu đích hỏi lại trừ trường hợp đủ dấu hiệu tạo mới|Chỉ xét lại CREATE, không dùng LLM sửa draft|
|UPDATE MEALS, UPDATE BOTH|Theo scope và đích, có thể hỏi lại|Không|
|RESUME, CANCEL, READ|Luồng xác định hiện hành|Không qua Hybrid|
|UNKNOWN|Giữ câu hỏi hoặc router cũ, không tự CREATE|Không qua Hybrid|
|Pending|Dùng ngữ cảnh cục bộ, chỉ nhận ngày lặp rõ khi đang hỏi lịch rảnh|Không|
|Draft đang có|Ưu tiên slot đã xác nhận, hỏi khi xung đột|Không|
|Nhiều draft|Hỏi đích nếu không yêu cầu tạo thêm rõ ràng|Không|
|Tham chiếu|Một số cụm mơ hồ được hỏi lại, chưa có resolver tổng quát|Không tự chọn ID|
|Phủ định, đính chính|Giữ loại trừ, chặn hành động bị phủ định, hỏi nếu chưa rõ|Không gửi câu có negation, sửa trực tiếp dựa parser|
|Availability, weekday|Tách Window, từ chối tự di chuyển lịch, hỏi mục đích khi cần|Không bổ sung bằng model|

Cần WORKOUT, không draft và không pending. Nhánh UPDATE còn cần mong muốn lập kế hoạch, thời lượng, mục tiêu, tần suất, không có động từ sửa hay phủ định. CREATE cần cụm đôi tạ có kg hoặc khung giờ thiếu. Câu hỏi, retry, dữ liệu nhạy cảm nhận biết được, trên 600 ký tự, ambiguity, deadline thiếu đều có guard. Budget Java tối đa 5,5 giây. Benchmark dùng transport riêng tối đa 20 giây mỗi HTTP. Benchmark đo proposal, không đo end-to-end hay tự gọi semantic READ.
