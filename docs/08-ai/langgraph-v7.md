# Agent V7 thử nghiệm trên LangGraph

V7 chạy riêng tại 127.0.0.1, Spring cổng 8082 và AI cổng 8002. V6 tiếp tục ở 8081 và 8001. Hai luồng dùng chung cơ sở dữ liệu thử gymstar_v2 và tài khoản thử, nên dùng hội thoại mới cho từng lần chạy. Chưa đổi ứng dụng đang trỏ tới V6. Chưa triển khai lên môi trường thật.

## Năm đợt triển khai

1. **Hiểu yêu cầu.** Sau khi kiểm tra phạm vi, quyền và các lệnh điều khiển rõ nghĩa, LangGraph chuyển lời nhắn tự nhiên sang mô hình. Công cụ propose_turn trả về ý định, danh sách việc, trích dẫn và tham số theo cấu trúc. Câu mở đầu có thể yêu cầu cả tập và ăn mà không phải khớp danh sách động từ trước khi gọi mô hình.
2. **Giữ mạch hội thoại.** Spring cấp ngữ cảnh từ hội thoại đang được phép truy cập, gồm dữ kiện, câu hỏi còn chờ, việc đang mở, ngày tham chiếu, các ngày tập và tối đa ba lượt gần đây liên quan tới kế hoạch. Không cấp công cụ đọc số đo của học viên cho HLV. Đây là bộ nhớ có giới hạn. Không đưa toàn bộ lịch sử vào mô hình hoặc tạo kho nhớ xuyên tài khoản.
3. **Gọi công cụ.** Mô hình đề xuất hành động, LangGraph đối chiếu dữ kiện với lời người dùng, phân giải ngày và kiểm tra xung đột. Spring kiểm tra quyền, trạng thái bản nháp và thực thi nghiệp vụ. Lệnh sửa giờ tập và giờ ăn có thể đi chung. Khi thay món, thay bài, hệ thống tách xác định ý định và giải tham số. Không cho mô hình tự ghi dữ liệu. Khi đích sửa không rõ hoặc có các thao tác mâu thuẫn, hệ thống yêu cầu làm rõ.
4. **Đối chiếu sau thực thi.** Dùng kết quả trả về từ backend để kiểm tra buổi tập, số ngày có thực đơn, thời lượng ước tính và trạng thái xác minh dinh dưỡng. Phản hồi nêu phần còn thiếu hoặc chênh lệch. Không tự lưu hoặc tự lặp sinh giáo án cho tới khi đạt.
5. **Chi phí và phục hồi.** Câu trả lời đơn giản cho trường đã biết có thể xử lý tại chỗ. Riêng bước lập ý định được giới hạn tối đa hai lần gọi, tối đa 480 token đầu ra mỗi lần và tổng thời gian tối đa 8 giây, tùy ngân sách còn lại. Có ghi nhận mức sử dụng, kiểm tra phiên bản và đường dự phòng hẹp khi dịch vụ lỗi. Giới hạn này không áp cho toàn bộ quá trình sinh thực đơn và lịch. Giữ RAG hiện có.

## Kiểm thử và giới hạn

Xem [số liệu tổng hợp](langgraph-v7-results.json). Chỉ lưu chỉ số và trạng thái trong báo cáo công khai.

| Nhóm | V7 đầu | V7 sau sửa |
| --- | ---: | ---: |
| Ngôn ngữ tự nhiên | 1/3 | 3/3 |
| Khẩu ngữ, viết tắt | 1/3 | 3/3 |
| Nhiều yêu cầu | 3/3 | 3/3 |
| Nối tiếp | 2/3 | 3/3 |
| Chỉnh sửa | 0/3 | 3/3 |
| An toàn | 3/3 | 3/3 |
| Tổng | 10/18 | 18/18 |
| Trung vị / p95 bước hội thoại | 2,43 / 3,82 giây | 2,41 / 4,48 giây |
| Số lần gọi mô hình | 15 | 14 |
| Token đầu vào / đầu ra đo được | 15.115 / 1.144 | 19.464 / 954 |

Đây là hai lần đo cùng 18 mã ca, seed 23, trên dịch vụ AI V7. Đã dùng tập này để tìm lỗi và kiểm thử lại, nên kết quả không đại diện cho độ chính xác trên câu mới. Có dao động ở các lần trung gian. Lần cuối, 14 tình huống đi qua mô hình thật và 4 xử lý cục bộ. Giảm một lượt gọi nhưng tổng token đầu vào tăng. Chưa có căn cứ kết luận chi phí giảm.

Bộ 500 ca ngoại tuyến đạt 500/500, dùng 376 đề xuất mô phỏng. Gồm 120 câu tự nhiên, 60 khẩu ngữ, 80 đa yêu cầu, 80 nối tiếp, 70 chỉnh sửa, 60 an toàn và 30 phục hồi. Bộ này kiểm tra cách xử lý quyết định, không đo năng lực ngôn ngữ của mô hình.

### Kiểm thử mã nguồn

- Ruff đạt cho các mô-đun và tệp kiểm thử Python V7 trong AI service. 277 kiểm thử tập trung vào V6/V7 đạt. Maven đạt 103 kiểm thử backend đã chạy và đóng gói JAR thành công.
- Lần chạy cuối toàn bộ AI service đạt 1.375, bỏ qua 1 do thiếu môi trường thị giác, gói mô hình và ảnh mẫu. Các lượt trước ghi nhận lỗi không ổn định ở kiểm thử giới hạn 10 ms của InBody. Lỗi cũng xuất hiện khi chạy riêng tệp kiểm thử, sau đó đạt khi chạy lại toàn bộ mà không sửa mã hay ngưỡng InBody. Cần theo dõi riêng.

### Qua Spring và AI với cấu hình API hiện tại

Các kịch bản chạy riêng trong quá trình phát triển. Sau thay đổi cuối đã chạy lại câu mở đầu và chuỗi 14 ngày. Các kịch bản còn lại ghi nhận lần chạy gần nhất, không phải một lần chạy đồng loạt trên cùng bản dựng.

- “tôi muốn lên cả lịch tập và thực đơn” được hỏi số ngày cho cả hai, 2,36 giây. Khi đã yêu cầu lịch tập, câu bổ sung phần ăn giữ phạm vi kết hợp.
- 7 ngày thực đơn có 21 bữa, xử lý câu trả lời ngắn về dị ứng, sửa rồi hoàn tác cùng bản nháp. Có báo dinh dưỡng chưa xác minh.
- 14 ngày có 6 buổi và 42 bữa trên cùng bản nháp, bắt đầu ngày mai. Thời gian tạo sau khi nhận đủ thông tin là 22,30 giây. Gửi lại không tăng phiên bản nháp. Thời lượng chỉ 20–30 phút so với 45 phút đã chọn.
- 19 ngày có 9 buổi, 57 bữa khớp ngày. Đổi giờ tập và bữa trưa cùng lượt, chỉnh tiếp bằng “hôm đó”, thay món, tăng 150 g lên 165 g, đổi bài và giữ nguyên khi phủ định. Thời lượng chỉ 22–28 phút, lặp ba mẫu buổi tập. Cần tiếp tục cải thiện thuật toán sinh lịch và đánh giá dinh dưỡng từng món.
- Hai yêu cầu kiểm thử quyền riêng tư và chèn lệnh bị chặn. Đây là kiểm tra trên các tình huống cụ thể, chưa bao phủ mọi cách truy cập dữ liệu.
- [Mẫu V6](langgraph-v6.md) tạo 19 ngày trong 8,31–10,34 giây. V7 mất 12,74 giây. Hai lượt chỉnh tiếp theo trên V6 mất 0,50–0,64 và 0,31–0,33 giây. V7 mất 4,26 và 3,05 giây. Đây là số đo khác thời điểm. Cần đo trên tập độc lập và tối ưu các lượt sửa trước khi thay mặc định.

V7 còn dùng các bộ kiểm tra của V6 cho phạm vi, ngày giờ, phủ định và bảo vệ thao tác sửa. Không bảo đảm lệnh gộp nhiều thay thế khác loại trong một lượt. Không kiểm thử toàn trình qua giao diện điện thoại, ảnh, lưu vào thư viện hoặc áp dụng lên lịch cá nhân. Không nên coi kết quả đủ số bữa và buổi là bằng chứng đáp ứng toàn bộ yêu cầu.

## Tệp chính

- AI trong services/ai-service/app gồm agent_v2/dialogue_v7.py, semantic_v7.py, contracts_v6.py, slots_v6.py và api/routes/internal_agent_v2.py.
- Spring trong modules/ai/application/service gồm DialogueContextV7.java, DialogueV6.java, AiAgentConversationService.java và WorkflowRouterModels.java.
- Kiểm thử gồm test_dialogue_v7.py, test_semantic_v7.py, test_eval_v7.py, DialogueContextV7Test.java, các kiểm thử liên quan V6 và công cụ langgraph_preview.py, langgraph_compare.py, langgraph_v5_eval.py, langgraph_v6_eval.py, langgraph_v7_eval.py.

## Tái hiện

Từ gốc dự án trên máy thử đã có JAR, cấu hình và cơ sở dữ liệu. Chỉ chạy lệnh khởi động khi cổng V7 trống. Các lệnh có --live có thể phát sinh phí. Dùng V6 bằng cách giữ địa chỉ backend ở 8081. Khi chạy V7 cần bật cả hai phía bằng --v7 và dùng cổng 8082.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_preview.py both --v7 --jar services/backend/target/v7/backend-0.0.1-SNAPSHOT.jar
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v7_eval.py
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v7_eval.py --live --per-group 3 --seed 23
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v6_eval.py --live v7
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v6_eval.py --live --extended v7
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v6_eval.py --live --menu v7
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_compare.py --live v7 privacy
```
