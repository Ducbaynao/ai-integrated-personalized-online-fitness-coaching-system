# V20 · Thu nhận mục tiêu và tự sửa Planner

Chạy ngày 23/12/2026 trong sandbox LangGraph V2. So sánh trực tiếp với V19 trên cùng [100 đầu vào](inputs.json), không dùng điểm từ bộ V19 cũ. Mỗi ca gồm hai lượt, tạo một lịch tập kèm thực đơn và trả lời mục tiêu. Bộ này tập trung vào lỗi collecting. Nó không đo sinh giáo án, chất lượng dinh dưỡng, lưu hay áp dụng vào lịch.

## Kết quả

| Chỉ số | V19 | V20 lần đầu | V20 sau sửa |
|---|---:|---:|---:|
| Hội thoại đạt toàn bộ tiêu chí | 63/100 | 100/100 | 100/100 |
| Ghi đúng mục tiêu tập | 68/100 | 100/100 | 100/100 |
| Hỏi chỉnh bản nháp sai lúc | 29 | 0 | 0 |
| Tổng lượt gửi và đối chiếu DB | 200 | 200 | 200 |
| Chuỗi có phản hồi model đo được | 100 | 100 | 100 |
| Lần gọi Planner | 239 | 100 | 100 |
| Token vào quan sát được | 293.831 | 69.264 | 69.264 |
| Token ra quan sát được | 19.133 | 4.900 | 4.908 |
| Trung vị tổng hai lượt (ms) | 7.029 | 3.405,5 | 3.510 |
| P95 tổng hai lượt (ms) | 11.135 | 4.320 | 4.385 |
| Trung vị lượt trả lời mục tiêu (ms) | 4.126 | 612,5 | 596,5 |
| P95 lượt trả lời mục tiêu (ms) | 8.196 | 1.147 | 1.023 |

So với V19, V20 cuối giảm 58,2% số lần gọi Planner và 85,5% độ trễ trung vị ở lượt hai. Đợt cuối chậm hơn đợt đầu khoảng 105 ms ở trung vị tổng hai lượt. Các ca kiểm tra bổ sung và thử lỗi có kiểm soát được tính riêng.

Mỗi ca mở cuộc trò chuyện mới trên tài khoản học viên tổng hợp. Expo Go trên emulator-5580 chạy [entry QA](../../../apps/mobile/scripts/ExpoV20.js) qua Metro 18221, dùng aiAgentApi của app để tạo hội thoại, gửi tin và đọc lại draft từ Spring 8082. Phiên thử nghiệm dùng token trong bộ nhớ. Ba luồng song song. Không tự động bấm giao diện chat 100 lần. Constants.executionEnvironment trả về bare trên máy này. [Hoạt động Android](activity.txt) xác nhận host.exp.exponent. [Ảnh V19](android19.png) và [ảnh V20 cuối](androidFinal20.png).

Mỗi chuỗi gồm một yêu cầu kết hợp 4–10 ngày và một câu trả lời thuộc 10 mẫu tăng cơ hoặc giảm cân. Các biến thể thay đổi cách yêu cầu, ngày bắt đầu, số ngày và câu trả lời. g00 phát lại sự cố đã báo. Điểm đạt yêu cầu một draft duy nhất ở trạng thái NEEDS_INPUT, cùng ID, revision 1 → 2, ASK_GOAL → ASK_WORKOUT, combinedRequested=true, đúng ngày và số ngày, đúng temporaryGoal và có nhãn mục tiêu chuẩn trong dietaryPreferences. Việc thiếu nhãn chuẩn có thể chỉ là khác cách diễn đạt. V19 có 68 ca đúng temporaryGoal, trong đó 63 ca đạt toàn bộ tiêu chí. Không suy ra chất lượng thực đơn từ nhãn này.

Độ trễ là tổng thời gian sendTurn đo từ Android, không gồm khởi tạo hội thoại, truy vấn kiểm tra draft, nhập liệu hay render. P95 theo thứ hạng gần nhất. Token và lần gọi lấy từ steps_json của Planner. Bốn lượt V19 có gọi model nhưng thiếu thống kê token, tổng token quan sát được là cận dưới. Không đối soát hóa đơn. Hai phiên chạy nối tiếp nên độ trễ có thể chịu ảnh hưởng tải và mạng.

## Ca g00

“Lên lịch tập và thực đơn trong 7 ngày từ ngày mai cho tôi” → “Tăng cơ”. [Kết quả V20](final20.jsonl) giữ draft e06d4437-5d0d-4233-91eb-bcfed4f606d6. Câu trả lời thứ hai mất 877 ms. Mục tiêu MUSCLE_GAIN, nhãn Tăng cơ, lịch từ 24/12/2026 trong 7 ngày. Câu hỏi tiếp theo yêu cầu số buổi, thời lượng, dụng cụ. V19 cũng qua g00 trong đợt này, mất 4.023 ms ở lượt hai. Lỗi hỏi chỉnh bản nháp vẫn xuất hiện ở 29 ca V19 trong cả bộ.

## Kiểm tra cơ chế tự sửa

- Giữ nguyên các node và cạnh LangGraph. Bật --v20 trong preview để bật các cờ cũ và AI_AGENT_V20_ENABLED. API vẫn sử dụng wire plan 14 và X-Agent-Revision 20. Spring sở hữu quyền ghi. Không thay đổi giao thức phê duyệt hoặc áp dụng.
- Khi Spring đang hỏi mục tiêu, kiểm tra câu trả lời rõ ràng bằng code và kiểm tra chất lượng sau đó. Các câu trả lời ngắn trong bộ chính đều theo nhánh này. Model gpt-4o-mini-2024-07-18 được gọi ở lượt tạo lịch. Điểm bộ chính không phải tỷ lệ tự sửa của LLM.
- [Reflection](../../../services/ai-service/app/agent_v2/reflection_v20.py) nhận lỗi có mã, rule, trường và đường dẫn. Lỗi chưa phân loại chi tiết vẫn ở cấp proposal. Giữ input và context, cung cấp chiến lược sửa, enum, vị trí bằng chứng khi xác minh được. Không đưa nội dung model bị loại vào system prompt. Bộ nhớ sửa chỉ tồn tại trong lượt. Lần gọi mới đi lại qua các checker. Giới hạn 2 lần gọi theo ngân sách Spring, tổng không quá 8 giây cho Planner, tối thiểu 2 giây còn lại để sửa lỗi validation. Dừng khi từ chối, thiếu bằng chứng mục tiêu, lặp cùng loại lỗi trên cùng trường hoặc hết ngân sách. Recovery giữ ASK khi REJECTED.
- [Thử lỗi có kiểm soát](repairFinal.jsonl) dùng tool Python gọi trực tiếp Planner, bỏ qua đường xử lý nhanh. Thay arguments sau lần gọi thật đầu tiên để gây lỗi quote hoặc sai mục tiêu. Lần hai nhận phản hồi thật không sửa, cả hai ca trả CONTINUE và MUSCLE_GAIN. Ca thứ ba chèn sai ở cả hai lần để xác nhận dừng REPEATED_FAILURE. [Trace](repair-trace.txt) ghi cả lần thất bại và kết quả kiểm tra lại. Không có model phản tư riêng. [Lần đầu](repair01.jsonl) chỉ 1/3 đạt, hai lỗi INVALID_INTENT. [Sau giới hạn schema](repair02.jsonl) đạt 3/3. Các ca chèn lỗi không tính vào benchmark Android.
- [10 câu dài hơn](extra.json) chạy riêng trên Expo. [Lần đầu](probe20.jsonl) 7/10, hai timeout ở lần gọi đầu và một lỗi tách “bắp” thành “ba” + “p”. Bỏ phần giữ cứng 3 giây cho retry, giữ nguyên deadline, yêu cầu phân cách đơn vị sau số viết bằng chữ và nhắc Planner trường đang chờ. [Sau sửa](probeFix20.jsonl) 10/10, 19 lần gọi cho 20 lượt. Một lần chạy lại thành công chưa bảo đảm hết timeout.
- [721 test Python](pytest.txt) gồm 30 test V20 và kiểm tra khởi động lại với PostgreSQL sandbox. Mã turn nội bộ trong log Python dùng để nhóm các lần thử, chưa dùng chung UUID với run của Spring. Đối chiếu xuyên suốt dựa vào conversation ID, draft ID, revision và run trong snapshot DB. Không lưu raw proposal.

## Dữ liệu và tái hiện

[Xem tổng hợp](results.json). Mỗi tên đợt gồm .jsonl từ Android, -db.json là snapshot chấm từ PostgreSQL, -checks.json là điểm từng ca. baseline19 là đối chứng, first20 là lần chạy đầu, final20 là lần sau sửa. pilot và pilot20 chỉ dùng kiểm tra kết nối.

Chạy lại chấm ngoại tuyến bằng Python của services/ai-service/.venv-v2 từ thư mục gốc, không cần gọi model.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe -X utf8 tools/langgraph_v20_report.py baseline19 first20 final20 probe20 probeFix20
```

Để chạy có phí, dùng sandbox đã seed, bật preview AI và Spring cùng phiên bản qua tools/langgraph_preview.py với --v19 hoặc --v20. Chỉ dùng tài khoản synthetic. Chạy Metro QA từ apps/mobile trên cổng 18221, giữ API Android ở http://10.0.2.2:8082/api/v1. Dùng tools/langgraph_v20_expo.py với tên đợt mới, tiền tố probe để chọn 10 câu bổ sung. Dùng --snapshot khi chấm để đọc lại DB. Từ services/ai-service dùng .venv-v2/Scripts/python.exe -X utf8 ../../tools/langgraph_v20_repair.py --live ten_moi để thử chèn lỗi. Không chạy thử chèn lỗi trên dịch vụ đang phục vụ người dùng.

