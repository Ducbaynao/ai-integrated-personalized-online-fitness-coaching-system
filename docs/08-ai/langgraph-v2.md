# Thử nghiệm LangGraph V2 cho lịch tập và thực đơn

V2 chạy song song với bản mặc định. Expo gửi yêu cầu đến Spring. Spring vẫn kiểm tra tài khoản, quan hệ huấn luyện, phạm vi dữ liệu, phiên bản bản nháp và xác nhận lưu. Không có thao tác tự động ghi lịch từ LangGraph.

| Thành phần | V1 | V2 thử nghiệm |
| --- | --- | --- |
| Metro | 18103 | 18104 |
| Spring | 8080 | 8081 |
| AI service | 8000 | 8001, chỉ loopback |
| PostgreSQL | 5433 | 5434, container `gymstar-langgraph-dev` |

## Chọn luồng

- Cờ `AI_AGENT_V2_ENABLED` mặc định tắt. Chỉ bật trong hai tiến trình V2. Cài gói Python bổ sung `v2` và cấu hình `AI_AGENT_V2_CHECKPOINT_DSN` cho AI service. Khi thiếu cơ sở dữ liệu lưu trạng thái, V2 dừng khởi động.
- Dùng địa chỉ Metro 18104 để thử. Muốn quay lại luồng cũ, mở 18103 và dùng tài khoản V1. Không phát lại tin nhắn thất bại sang V1. Bản thử có dữ liệu và phiên đăng nhập độc lập.
- Bản Expo 18104 là bản sao mã ứng dụng tại thời điểm thử, có môi trường riêng. Khi sửa giao diện phải đồng bộ nguồn mới và khởi động lại Metro thử nghiệm theo [hướng dẫn Metro](../07-development/metro-qa.md). Tránh sao chép tệp chứa bí mật.

## Điều phối

1. Spring phân tích ý định, kiểm tra quyền và dựng ngữ cảnh hiện tại từ yêu cầu, bản nháp cùng câu trả lời đã xác nhận. Cả nút trên giao diện và tin nhắn đều có thể cập nhật bản nháp.
2. `PlanGraph` gửi sự kiện đến `POST /internal/v2/plans/next` qua HTTP/1.1 với khóa nội bộ. Hai định danh băm ràng buộc chu kỳ lập kế hoạch và sự kiện. Trạng thái có phạm vi WORKOUT, MEALS hoặc BOTH, số ngày, phiên bản, tên trường còn thiếu và cờ sẵn sàng. Hợp đồng chính xác ở [contracts.py](../../services/ai-service/app/agent_v2/contracts.py).
3. [Đồ thị](../../services/ai-service/app/agent_v2/graph.py) tách hai công việc, kiểm tra thời hạn và mục tiêu chung rồi chọn câu hỏi hoặc thao tác tiếp theo. LangGraph tạm dừng khi chờ dữ liệu hoặc kết quả, tiếp tục từ checkpoint khi nhận sự kiện mới. Nội dung tin nhắn, số đo, tên người dùng, thực đơn và danh sách dị ứng không được gửi vào checkpoint. Phần sinh nội dung vẫn dùng ngữ cảnh được Spring cho phép.
4. PostgreSQL lưu trạng thái đồ thị ở `graph_state`, tách khỏi `gymstar_v2`. Khóa giao dịch theo luồng tuần tự hóa sự kiện. Trùng sự kiện hiện hành trả lại quyết định cũ. Phiên bản lùi hoặc phát lại sự kiện đã bị thay thế nhận HTTP 409. Các khóa lệnh và phiên bản bản nháp của Spring vẫn bảo vệ thao tác nghiệp vụ.
5. Spring kiểm tra quyết định trước khi dùng dịch vụ sinh nội dung. Trường hợp thiếu dị ứng sau khi đã có lịch tập sẽ giữ nguyên lịch và chỉ bổ sung bữa ăn. COMPLETE biểu thị đã có đủ dữ liệu cho bản nháp. RETRY là trạng thái chờ thử lại, không tự tăng số lần gọi mô hình. Các trường hợp cần xem xét chấn thương, xung đột lịch hoặc xác nhận vẫn theo quy trình Spring.

Phạm vi hiện tại là điều phối lập kế hoạch. Phân quyền, sửa chi tiết, RAG, luồng ảnh và các tác vụ khác vẫn dùng dịch vụ hiện có. Không tự chuyển toàn bộ hội thoại sang một agent có quyền tự ghi dữ liệu. Không coi kiểm thử luồng lập kế hoạch là đánh giá chất lượng truy hồi.

## Chạy lại trên Windows

Chạy ở thư mục gốc dự án với Docker, Python 3.12, Java 21, Maven và khóa OpenAI đã cấu hình ở `services/ai-service/.env`. Chỉ dùng lệnh khởi động khi cổng V2 đang trống.

```powershell
py -3.12 -m venv services/ai-service/.venv-v2
services/ai-service/.venv-v2/Scripts/python.exe -m pip install -e "services/ai-service[dev,v2]"
mvn.cmd -f services/backend/pom.xml -DskipTests package
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_preview.py both
```

Có thể dùng `--jar` để chọn JAR build riêng hoặc chạy các phần `db`, `ai`, `backend`, `seed` độc lập. Công cụ kiểm tra tên và nhãn container trước khi tái sử dụng. Thông tin tài khoản giả lưu tại `scratch/langgraph-v2/accounts.txt`. Thư mục này bị loại khỏi Git. Chỉ dùng trong mạng tin cậy, tránh chia sẻ tệp bí mật hoặc log thô. Môi trường thử không sao chép dữ liệu thật từ V1.

Đặt `EXPO_PUBLIC_API_BASE_URL` trỏ đến `http://<IP-LAN>:8081/api/v1`, `EXPO_PUBLIC_WEB_API_BASE_URL` đến `http://127.0.0.1:8081/api/v1`, `GYMSTAR_METRO_PORT=18104`, `REACT_NATIVE_PACKAGER_HOSTNAME` là IP LAN trong môi trường riêng của bản sao ứng dụng. Kiểm tra địa chỉ lại khi đổi mạng.

## Kiểm thử

[Kiểm thử qua API](../../tools/langgraph_smoke.py) yêu cầu V2 đã chạy và sinh phí mô hình. Kịch bản dùng học viên giả, tạo một bản nháp 10 ngày, trả lời bằng chat và nút, kiểm tra cả 30 bữa, sau đó chỉnh giờ hai lần và so sánh những ngày không liên quan. Không lưu vào kho hoặc áp dụng lịch.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_smoke.py --live
```

Để kiểm tra lưu và phục hồi trạng thái, truyền `V2_TEST_DSN` trỏ đến PostgreSQL dùng riêng cho kiểm thử khi chạy `tests/test_agent_v2.py`. Tìm `stage=PLAN_GRAPH` trong log Spring để kiểm tra nguồn CHAT hoặc UI, phạm vi, phiên bản và quyết định. Không đưa khóa API hay DSN vào báo cáo.

## Giới hạn

- Với lịch 3–31 ngày đủ điều kiện, các ngày tập theo cùng thứ có thể dùng lại buổi mẫu của tuần đầu. Các ngày nghỉ và tuần cuối không tròn vẫn theo lịch yêu cầu. Thời lượng dự kiến được tính từ số hiệp, số lần hoặc số giây, khoảng nghỉ và thời gian đổi bài. Số phút người dùng có là giới hạn trên. Cần đánh giá thêm độ đa dạng và mức độ phù hợp thực tế.
- Bữa ăn do mô hình đề xuất theo yêu cầu. Lượng gram có kiểm tra cấu trúc và một số dấu hiệu nhầm đơn vị. Kiểm tra này không xác minh dinh dưỡng. Dữ liệu `UNVERIFIED` chỉ dùng tham khảo, không xác nhận calo hoặc macro.
- Công cụ thử nghiệm dùng dữ liệu giả. Trước khi triển khai rộng cần giới hạn thời gian lưu checkpoint, kiểm thử tải và kiểm thử thực tế bằng thiết bị, dữ liệu và điều kiện mạng đại diện.
