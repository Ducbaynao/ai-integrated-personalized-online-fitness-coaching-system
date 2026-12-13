# Ma trận an toàn

|Tình huống|Phạm vi kiểm tra|Điều kiểm chứng|
|---|---|---|
|HTTP 400, 429, 500, JSON sai, thiếu schema, ngắt server|ContextBoundaryTest với HTTP loopback|Không dùng kết quả, giữ input map|
|Provider treo|FastAPI TestClient, synthetic provider|503 sau deadline, request mới phục hồi|
|Vượt deadline client|JVM tới Uvicorn, fake 2600 ms|timeout 300 ms, không retry|
|Thiếu trường, confidence thấp, evidence sai|test_context_qa|Từ chối envelope hoặc loại field, không đánh mất trường hợp lệ khác|
|Parser trái domain, giá trị đã xác nhận|ContextBoundaryTest|Hỏi lại, không thay giờ đã xác nhận|
|Hai request đồng thời|HTTP server local và latch|Giá trị phiên thay đổi trước khi nhả request đầu, chỉ response mới được nhận|
|Run chat kết thúc trước HTTP|Spring thật với FastAPI fake chậm|Kết quả đến muộn bị bỏ qua|
|Duplicate operation key|API chat|Chỉ gửi một lần SHADOW|
|Revision, gỡ và thay draft, hết hạn, thu hồi, đổi actor, subject, conversation, lượt mới|ContextCheckpoint qua SQL trên bảng QA riêng|CAS không cập nhật snapshot cũ|
|Khởi động lại Spring|Đóng và mở lại AnnotationConfigApplicationContext riêng, cùng PostgreSQL|Đọc lại checkpoint và từ chối trùng. Restart toàn bộ tiến trình Boot NOT RUN|
|Nhiều worker|Hai process FastAPI độc lập trên hai cổng, thay process nhiều lần|Kết quả cùng input không phụ thuộc memory. Chưa kiểm load balancer|
|Ghi nghiệp vụ|businessFingerprint trước và sau test|So hash nhóm draft, planner, workout, nutrition, food log, goals, profile, meals. Không kiểm bằng suy luận từ HTTP 200|

Phân biệt chứng cứ. Guard SQL là tình huống mô phỏng có Postgres thật. Chưa thực hiện từng race thu hồi quyền hoặc xóa draft trên API chat thật với endpoint mới đang chờ. Không coi test này là bằng chứng có thể cấp quyền ghi. Không có đường nối sang Save, Apply hay lệnh tự động. FastAPI chỉ có fake trong host riêng, kiểm socket loopback. Không tuyên bố sandbox mạng ở cấp hệ điều hành.
