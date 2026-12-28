# GymStar V8 – kế hoạch và kiểm chứng

Giữ V7 làm đối chứng. Bật V8 theo từng môi trường thử, không đổi API mobile. Spring kiểm tra quyền, ngân sách và điều kiện ghi. Chỉ tạo bản nháp theo quy trình hiện hành.

| Giai đoạn | Việc thực hiện | Tiêu chí kiểm tra |
|---|---|---|
| 1 | Tách yêu cầu có bằng chứng, kiểm tra kế hoạch WORKOUT và MEALS | Loại nhiệm vụ trùng, phụ thuộc sai, thiếu phạm vi và ngày sai |
| 2 | Gắn kế hoạch vào luồng LangGraph và bộ chạy Spring hiện có | Chỉ chạy song song khi cả kế hoạch và Spring cho phép |
| 3 | Lưu vết theo lượt, kiểm tra từng phần và bản tổng hợp | Không ghi câu chat hay dữ liệu sức khỏe vào vết mới, không coi UNKNOWN là PASS |
| 4 | Phục hồi trong ngân sách, chẩn đoán ngoại tuyến | Dừng an toàn, không tự áp dụng đề xuất |
| 5 | So sánh V7/V8 trên cùng bộ ca, sau đó thử nghiệm độc lập | Đo lỗi chọn tác vụ, số lần gọi, độ trễ, chi phí và tỷ lệ hoàn thành đúng |

## Đã triển khai trong bản thử

```mermaid
flowchart TD
    A[Spring kiểm tra quyền và ngân sách] --> B[LangGraph hội thoại]
    B --> C[Planner đề xuất công việc]
    C --> D{Kiểm tra kế hoạch}
    D -->|Sai và còn lượt| C
    D -->|Hết lượt| Q[Hỏi lại]
    D -->|Hợp lệ| E[Đối chiếu quyết định với yêu cầu gốc]
    E -->|Không khớp| Q
    E -->|Khớp| F[Spring và PlanGraph kiểm tra dữ kiện]
    F -->|Thiếu| Q
    F -->|Đủ điều kiện| G[Workout hoặc Meals hoặc cả hai]
    G --> H[Kiểm tra từng phần và gộp bản nháp bằng Java]
    H --> I[Kiểm tra tổng thể và cảnh báo]
    I --> J[Phản hồi và ghi steps_json]
```

Sơ đồ mô tả yêu cầu tạo mới đi qua Planner. Các lệnh cục bộ, tra cứu, ảnh và sửa bản nháp vẫn đi qua nhánh chuyên biệt. V8 mở rộng schema của `propose_turn` bằng `plan`. Ví dụ phần kế hoạch hợp lệ cho câu “Tạo lịch tập và thực đơn 7 ngày” khi cần làm tuần tự như sau.

```json
[
  {"worker":"WORKOUT","dependsOn":[],"quote":"lịch tập"},
  {"worker":"MEALS","dependsOn":["WORKOUT"],"quote":"thực đơn"}
]
```

- FastAPI kiểm tra nhiệm vụ trùng, loại worker, sự nhất quán giữa tasks và plan, trích dẫn, hướng phụ thuộc và một số mẫu câu tiếng Việt có phạm vi và thời hạn rõ ràng. Trích dẫn xuất hiện trong câu chưa chứng minh ngữ nghĩa đúng. Node `pre_dispatch` kiểm tra lại quyết định sau khi kết hợp ngữ cảnh.
- Giới hạn kế thừa của bước hiểu yêu cầu là tối đa hai lần gọi, 480 token đầu ra mỗi lần, tối đa 8 giây trong ngân sách Spring. Có thể yêu cầu lập lại một lần kèm mã lỗi. Nếu hết lượt và kế hoạch bị từ chối, hệ thống hỏi lại. Không tự gọi lại toàn bộ bộ sinh khi bản nháp chưa khớp.
- Giữ giao thức hội thoại V7. V8 bổ sung các header nội bộ `X-Plan-Mode`, `X-Plan-Model` và `X-Plan-Rejection` khi có lỗi. Spring V8 từ chối phản hồi thiếu chế độ. Chỉ INDEPENDENT có thể mở nhánh song song trong lượt tạo mới. Spring vẫn có quyền hạ xuống tuần tự. SERIAL quy định thứ tự, không biến lịch tập nháp thành lịch tập chính thức cho phần dinh dưỡng. Phạm vi kế hoạch tối đa là hai worker. Mỗi lượt có ngân sách và quyết định riêng.
- PlanGraph đã có sẵn checkpoint và interrupt. PlanSupervisor chạy song song khi được phép. Spring tiếp tục kiểm tra ngữ cảnh, phiên bản, tính hợp lệ và ghép kết quả. Phần kiểm tra bổ sung sau khi ghép đưa ra cảnh báo và ghi vết. Nó không thay thế các quy tắc chặn lưu hiện hành.
- Các bước V8 được nối vào `ai_conversation_turns.steps_json` theo lượt. Lọc `version=8` khi phân tích để tránh cộng hai lần các chỉ số cũ. Tên mô hình, phiên bản prompt, thời gian và token được lấy từ phản hồi khi có. Số bước biểu thị thứ tự ghi nhận, không dùng để suy ra thời điểm bắt đầu các nhánh song song. Không lưu lời chat, hồ sơ hay nội dung bữa ăn vào các bước mới. Trạng thái UNKNOWN cần xác minh thêm.

## Chạy và quay lại V7

Từ thư mục gốc dự án, dùng môi trường V2 sẵn có. Lệnh preview cần Docker hoạt động, cổng 8002 và 8082 trống, cấu hình local và khóa nhà cung cấp. Preview có thể phát sinh chi phí khi gửi tin nhắn.

```powershell
mvn -o -f services/backend/pom.xml -DskipTests package
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_preview.py both --v8
```

Cờ `--v8` bật V7 và `AI_AGENT_V8_ENABLED=true` cho cả hai tiến trình. Muốn quay lại V7, dừng đúng hai tiến trình thử rồi chạy với `--v7`. Không chạy đồng thời V7 và V8 trên cùng cặp cổng. V8 chưa được bật cho chế độ QA có ngân sách riêng. Không đổi địa chỉ API của mobile.

### Phân tích một lượt

Từ `services/ai-service`, dùng một tệp JSON chứa mảng steps_json của một lượt thử được phép xem.

```powershell
.venv-v2/Scripts/python.exe -m app.agent_v2.diagnose_v8 steps.json
```

Mặc định chỉ chạy code. Thêm `--local-model TEN_MODEL` để hỏi Ollama cục bộ khi có nhiều lỗi hoặc chưa rõ nguyên nhân. Chỉ gửi chỉ số bước, loại tác vụ, trạng thái và mã lỗi thuộc danh sách cho phép. Bỏ qua chỉ số bước do model bịa ra. Kết quả chỉ là giả thuyết, không sửa dữ liệu. Chưa kiểm chứng với Ollama thật.

## Kiểm thử và giới hạn

210 ca Python và 53 ca Java trong các nhóm được chọn đều đạt. PostgreSQL 18 tạm thời được dùng cho kiểm thử checkpoint và thử lại đồng thời. Các ca model dùng phản hồi mô phỏng. Trong 16 ca đối chứng câu ngắn, V8 giữ 8 quyết định đúng và chuyển 8 quyết định sai worker sang ASK. V7 nhận cả 8 quyết định sai do phản hồi giả lập vẫn hợp lệ theo schema cũ. Đây là kiểm thử đưa lỗi có chủ đích, không phải tỷ lệ chính xác trên người dùng thật.

Các bước tiếp theo gồm so sánh mẫu độc lập qua ứng dụng, kiểm tra chi phí và p95 với model thật, mở rộng ràng buộc ngoài mẫu câu ngắn và đánh giá phục hồi sau khi worker chạy. Chưa có DAG tùy ý, lập lại toàn bộ kế hoạch sau lỗi worker, tự chọn model theo chi phí hoặc tự động chạy chẩn đoán trên dữ liệu thực.
