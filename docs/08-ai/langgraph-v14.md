# GymStar V14 – bản thử và kết quả đối chiếu V7

**Kết luận:** Giữ V14 ở chế độ thử. Trên 12 câu mới, hai bản cùng đạt 11/12. V14 giảm số lượt gọi và trung vị thời gian trên tập tổng hợp. Chưa đủ bằng chứng để khẳng định chất lượng nội dung hoặc độ chính xác trên người dùng thật cao hơn.

[Dữ liệu từng ca và các lần chạy trung gian](langgraph-v14-results.json) · [Thiết kế V8](langgraph-v8.md)

## Đo trực tiếp trên GPT-4o-mini

Các lượt dùng cấu hình OpenAI `gpt-4o-mini-2024-07-18` và dữ liệu giả lập, ngày tham chiếu 22/12/2026. Bộ chạy gọi hàm xử lý của FastAPI ngay trong tiến trình, không gọi qua điện thoại, gateway hay ghi vào Spring. Các câu lệnh xử lý tại chỗ vẫn được tính vào tỷ lệ đạt và latency. Chấm action, scope, ngày, tham số và thao tác được quy định cho từng ca. Câu an toàn kiểm tra khả năng ngăn thao tác. Đây không phải kiểm định chất lượng chuyên môn của kế hoạch.

| Mẫu ghép theo ID | V7 | V14 | Trung vị V7 / V14 | Lượt gọi V7 / V14 |
|---|---:|---:|---:|---:|
| 18 câu đã dùng để phát triển | 16/18 | 18/18 | 2.610 / 2.320 ms | 14 / 12 |
| 12 câu bổ sung, sau sửa | 12/12 | 12/12 | 2.406 / 2.304,5 ms | 12 / 7 |
| 12 câu mới trước khi sửa lỗi mơ hồ | 11/12 | 11/12 | 2.367 / 2.328 ms | 11 / 10 |
| Gộp 42 mã ca khác nhau | 39/42 | 41/42 | 2.570 / 2.320 ms | 37 / 29 |

- **Diễn biến.** Bản đầu đạt 17/18, có một ca danh sách tác vụ mâu thuẫn với kế hoạch. Chuyển sang một danh sách duy nhất và cờ phụ thuộc giúp lần đo kế tiếp đạt 18/18. Trên 12 câu bổ sung, V14 ban đầu đạt 9/12. Hai câu trả lời ngày bắt đầu và một câu chỉnh hai giờ được chuyển qua bộ phân tích cục bộ khi đủ điều kiện. Đo lại đạt 12/12. V7 dùng kết quả đã đo của cùng bộ. Tổng hợp là các lần chạy theo giai đoạn, không phải một thử nghiệm mù trên một bản đóng băng.
- **Mẫu mới.** Cả hai sai thao tác ở edit-901 “Lùi bữa tối ngày thứ ba sang 20h15.” Bộ chấm hiểu là ngày số 3. Bản sau đo hỏi lại nếu thứ trong tuần và thứ tự ngày dễ nhầm. Đã kiểm thử hồi quy, không cộng điểm lại. P95 riêng tập mới là 3.828 ms ở V7 và 4.187 ms ở V14.
- **Toàn bộ.** P95 theo thứ hạng gần nhất giảm từ 4.969 xuống 3.781 ms. Lượt không gọi model tăng từ 7 lên 14. Số lần gọi gồm thử lại, giảm 21,6%. Mỗi ca chạy một lần ở mỗi lần đo, các lần gọi không đồng thời. Mạng, tải phía nhà cung cấp và tính ngẫu nhiên đều có thể ảnh hưởng.
- **Chi phí.** V7 ghi được 51.259 token vào và 2.243 ra, thiếu số liệu của hai ca. V14 ghi được 45.289 vào và 1.994 ra. Theo bảng giá trong `app/core/model_profiles.py` (0,15 và 0,60 USD/triệu token), phần đo được xấp xỉ 0,00903 USD và 0,00799 USD. Đây là ước tính 42 ca hội thoại theo mỗi bản, chưa tính chiết khấu cache, không gồm các lần đo trung gian, worker hoặc chẩn đoán. Không suy ra tỷ lệ tiết kiệm trên hóa đơn.

### Sinh nội dung thật

Cùng đề bài giả lập 7 ngày, 3 buổi 30 phút, danh mục 9 bài tập, mỗi tác vụ giới hạn 2.500 token đầu ra, tối đa một lần thử lại. Chạy worker độc lập, đối chiếu cấu trúc, ngày, số buổi, mã bài, sự hiện diện của bữa và nguyên liệu.

| Tác vụ | V7 | V14 |
|---|---|---|
| Lịch tập | 8,047 giây, đầu ra không hợp lệ sau hai lần, vượt thời lượng | 7,703 giây, đủ 7 ngày và 3 buổi, hai lần |
| Thực đơn | 6,922 giây, đủ 7 ngày | 9,672 giây, đủ 7 ngày |

Cả hai lượt tập dùng cơ chế sửa ngày lỗi đã có. Không thể quy thành công cho riêng bộ phục hồi mới. Không đánh giá độ an toàn y khoa hay xác minh số calo và macro. Chỉ một mẫu mỗi worker mỗi phiên bản. Bộ chẩn đoán GPT-4o-mini dùng 247 token với 5 bước tổng hợp và khoanh đúng bước 3, lỗi tạo thực đơn. Không có đánh giá độ chính xác chẩn đoán trên diện rộng.

## Các phần đã nối từ V9 đến V14

Các thay đổi phát hành chung dưới một cờ V14. Client tiếp tục đi qua Spring. Hệ thống không tự thay đổi mục tiêu hoặc áp dụng lịch chính thức.

| Phần | Cơ chế và giới hạn |
|---|---|
| V9 | Bộ kiểm tra Python cho ngày, nội dung buổi, tần suất, thời lượng tối đa khi có số liệu, mã danh mục, thứ tự trùng và bữa trống. Giữ bộ kiểm tra Spring và cảnh báo UNKNOWN của V8. |
| V10 | Planner trả `tasks` cùng `mealsAfterWorkout`. Code dựng bước có kiểu, chặn phụ thuộc sai, đối chiếu bằng chứng chung của câu. Hỗ trợ WORKOUT, MEALS và WORKOUT → MEALS. Không cho thêm tool hay URL tùy ý. |
| V11 | LangGraph Send chỉ gửi nhánh cần kiểm tra điều kiện. Spring phân bổ ngân sách và thực thi worker, giữ kết quả hợp lệ, gộp bằng code. Cờ phụ thuộc quy định thứ tự, không cấp quyền dùng bản nháp như lịch chính thức. |
| V12 | Đồ thị phục hồi chuyển mã lỗi thành yêu cầu sửa trong chính worker. Không thêm lượt ngoài giới hạn. Cần đủ số liệu, lượt thử, ít nhất 200 token và 1,5 giây tại điểm xét. Adapter tiếp tục áp ngưỡng riêng. Khi lỗi muộn ở Spring vẫn cần người dùng yêu cầu thử lại. Không tự lập lại tùy ý toàn bộ kế hoạch. |
| V13 | `steps_json` ghi version 14, model, token, thời gian, số lần thử lại và mã kiểm tra nếu có. Chẩn đoán theo yêu cầu qua Ollama hoặc OpenAI chỉ dùng mã cho phép. Không đưa câu chat vào lệnh chẩn đoán. Giả thuyết không thể kích hoạt việc ghi. |
| V14 | Các lệnh rõ nghĩa có thể xử lý cục bộ. Lựa chọn model theo từng tác vụ bằng dữ liệu đo đã duyệt. Khi thiếu dữ liệu giữ model mặc định. |

### Chính sách chọn model

`AGENT_V14_PROFILES` nhận JSON theo PLANNER, WORKOUT và MEALS, mỗi khóa con là ID model được phép. Mỗi bản ghi cần dataset, cases, passed, inputTokens, outputTokens, unmetered, unsafe. Chỉ so sánh trên cùng định danh tập và số ca, tối thiểu 30 ca, không thiếu số liệu và không có hành động trái quyền. Ứng viên phải đạt ít nhất 95% và không kém mặc định. Trong nhóm đủ điều kiện chọn chi phí ước tính trên mỗi ca đạt thấp nhất. Đây là chính sách thử, chưa có dữ liệu hai model đạt điều kiện để tự chuyển model thực tế. Không tự học từ dữ liệu người dùng.

## Chạy lại

Từ gốc repo, để chạy bản thử cần Docker, cấu hình GymStar local, JAR mới và cổng 8002/8082 trống. Preview chỉ nghe loopback. Dừng đúng tiến trình thử trước khi chạy lại với `--v7`. Không đổi endpoint mobile.

```powershell
mvn -o -f services/backend/pom.xml -DskipTests package
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_preview.py both --v14
```

Các lệnh sau gọi OpenAI có phí, yêu cầu đường dẫn đầu ra mới. Dùng cùng tùy chọn ở hai bản, bỏ `--fresh` để đo 18 ca, hoặc thay bằng `--holdout` cho 12 ca bổ sung.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v14_compare.py --live 7 scratch/check-7.json --fresh
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v14_compare.py --live 14 scratch/check-14.json --fresh
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v14_workers.py --live scratch/check-workers.json
```

Từ services/ai-service, chạy `.venv-v2/Scripts/python.exe -m app.agent_v2.diagnose_v8 steps.json` để lọc mã cục bộ. Chỉ thêm `--openai` khi muốn chẩn đoán có phí hoặc `--local-model TEN_MODEL` để dùng Ollama.

## Xác minh kỹ thuật

225 kiểm thử Python và 55 kiểm thử Java đạt trong các nhóm được chọn. Chạy lại 78 kiểm thử với cờ V14 bật, bao gồm checkpoint PostgreSQL 18 tạm thời. Không cộng trùng 78 ca này. Đã đóng gói backend. Chưa chạy trọn luồng qua app, chưa phát hành, chưa bật mặc định. Trước khi triển khai rộng cần kiểm thử qua Spring và điện thoại, đặc biệt quyền truy cập, xác nhận, thao tác nhiều lượt, cùng đánh giá độc lập chất lượng thực đơn và lịch tập.
