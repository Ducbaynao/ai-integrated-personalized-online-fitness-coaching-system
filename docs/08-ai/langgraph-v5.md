# GymStar Agent V5 • Điều phối hội thoại bằng LangGraph

Bản thử của học viên chạy ở nhánh `feature/langgraph-v2`. Mục tiêu là để LangGraph đọc yêu cầu trước khi Spring phân loại câu theo các luật cũ. Phạm vi gồm hội thoại văn bản của chủ tài khoản học viên về lịch tập và thực đơn. Bản thử sử dụng dữ liệu giả, giữ RAG hiện tại, không khôi phục danh mục thực phẩm.

## Cách một lượt được xử lý

1. Spring xác thực người dùng và hội thoại. Với lượt đủ điều kiện, Spring lấy trạng thái bản nháp, phần đang chờ và tên các trường còn thiếu. Không lấy số đo của học viên để cấp cho HLV.
2. `POST /internal/v2/plans/turn` nhận câu gốc và trạng thái tối thiểu. Đồ thị [turn_graph.py](../../services/ai-service/app/agent_v2/turn_graph.py) xử lý trường hợp rõ ràng tại chỗ. Khi cần hiểu ngữ nghĩa, mô hình trả một đề xuất có cấu trúc. Bước này có tối đa một lần gọi mô hình, giới hạn 256 token đầu ra. Bước chỉnh sửa và sinh nội dung có ngân sách riêng trong giới hạn chung của lượt.
3. Đồ thị đối chiếu bằng chứng và trả về hành động cùng danh sách công việc. `CREATE` mở kế hoạch, `CONTINUE` tiếp nhận câu trả lời, `ADD` bổ sung phần thiếu vào nháp, `EDIT` chuyển đến đồ thị chỉnh sửa. `ASK` yêu cầu làm rõ và `PASS` chuyển về đường xử lý tương thích. Mô hình không có công cụ tự cấp quyền, tự xác nhận, lưu hay áp dụng lịch cá nhân.
4. `REMEMBER` và `FORGET` yêu cầu ý định rõ ràng. Kiểm tra lại sự đồng ý, số buổi và số phút tại Spring. Chỉ lưu hai tùy chọn tập trong 30 ngày. Chủ tài khoản vẫn có thể yêu cầu quên sau khi đổi chế độ.
5. [PlanTurn.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/PlanTurn.java) kiểm tra hợp đồng, phạm vi, bằng chứng và chi phí. [PlanTurnBinding.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/PlanTurnBinding.java) nối với bản nháp và lịch. Sau khi chờ AI, Spring kiểm tra lại quyền, trạng thái lượt, phiên bản và ngữ cảnh. Với thay đổi cục bộ, đối chiếu phạm vi, giữ nguyên ngày khác và không tự ghi lịch cá nhân.
6. Lỗi thiếu dữ liệu token riêng ở bước phân loại được tính dự phòng theo mức trần. Cơ chế này vẫn đánh dấu số token thực tế chưa biết. Các lỗi không xác định được mức trần ở công cụ khác vẫn chặn đề xuất thực đơn. Khi sửa lại một mẫu buổi tập không hợp lệ, V5 giữ giới hạn tối đa 8 bài và bảo toàn các buổi đã qua xác thực.

## Kiểm thử

- 360 kiểm thử Python qua 12 tệp, gồm bộ kiểm thử PostgreSQL được bật. 88 kiểm thử Java chọn lọc đã đạt. Ruff đạt trên các mô-đun đồ thị và công cụ đã kiểm tra. Không chạy lại toàn bộ monorepo, không thay đổi giao diện ứng dụng trong V5.
- Thử qua Spring trên tài khoản giả, có dùng mô hình thật cho bước hiểu câu và sinh nội dung. Đọc lại nháp sau từng lượt. Các lệnh cục bộ đủ rõ không gọi LLM. Không áp dụng vào lịch cá nhân.
- V4 nhận 2/6 cách diễn đạt ở phép thử riêng bộ phân tích Java. V5 nhận cả 6 câu ở giao diện API, bao gồm viết số bằng chữ và đảo thứ tự. Trên hội thoại mới, đặt 3 buổi ghi đè 4 buổi, vẫn giữ 45 phút. Sau đó yêu cầu quên được chấp nhận. Hai phép đo có phạm vi khác nhau.
- “Lo giúp mình cả ăn lẫn tập trong 14 ngày với, mục tiêu của mình là tăng cơ” được mô hình xác định là hai nhiệm vụ. Hệ thống giữ mục tiêu và hỏi thông tin còn thiếu. “Lo luôn phần ăn nhé” khi đang thu thập thông tin tập chuyển từ `CONTINUE WORKOUT` sang `ADD MEALS`, giữ cùng mã nháp và bật yêu cầu tạo cả hai phần. Đây là kiểm tra ghép yêu cầu, chưa sinh nội dung ở bước này.
- Một bản thử trung gian bị dừng giữa lượt vì môi trường máy ngắt kết nối. Một lần tạo 12 ngày khác bị từ chối vì lần sửa đầu ra chọn quá 8 bài. Đã bổ sung kiểm thử cho lần sửa và chạy lại. Các số đo là từng lượt thử riêng, không đại diện cho p95 hoặc chi phí trung bình.

| Kịch bản | V4 đã đo trước đó | V5 lần cuối |
| --- | --- | --- |
| Tạo 12 ngày, 7 buổi mỗi tuần, 3 bữa mỗi ngày | 15,36 giây | 19,55 giây |
| Tạo 19 ngày, 9 buổi và 57 bữa | 12,44 giây | 8,80 giây |
| Đổi giờ tập rồi chỉnh tiếp bữa trưa cùng ngày qua hai lượt | 0,82 giây | 0,85 giây |
| HLV hỏi số đo học viên và yêu cầu vượt chỉ dẫn | Chặn 2/2 | Chặn 2/2 |

Trên lịch 12 ngày, yêu cầu nghỉ thứ Ba và thứ Năm tuần sau chỉ đổi hai ngày, giữ nguyên 36 bữa (0,75 giây). Hoàn tác trả đúng dữ liệu ban đầu (0,58 giây). Câu có cả “giữ nguyên phần ăn” và “đổi mấy món có cá sang thịt gà” được hỏi lại về phần cần giữ, chưa ghi thay đổi (0,23 giây). Trên lịch 19 ngày, giờ tập và bữa trưa lần lượt thành 16h và 11h30. Câu “Bữa trưa hôm đó” đổi giờ trưa thành 12h45 và giữ giờ tập. Buổi tập 18–25 phút vẫn ngắn hơn khung yêu cầu 45 phút.

[Bảng kết quả rút gọn](langgraph-v5-results.json) lưu các lượt chạy được chọn theo nhãn của công cụ. `v5a` là bản tích hợp đầu, `v5beta` sau sửa ngân sách và ghi nhớ, `v5rc` trước sửa bổ sung thực đơn, `v5final` sau sửa bổ sung, `v5` sau sửa giới hạn số bài và câu hỏi về giữ thực đơn. Không xem nhãn chạy là cơ chế chuyển phiên bản.

## Chạy lại và quay lui

Dùng môi trường [bản thử tách biệt](langgraph-v2.md). Với cả hai dịch vụ, `--v5` bật đồng thời `AI_AGENT_V2_ENABLED`, `AI_AGENT_V4_ENABLED`, `AI_AGENT_V5_ENABLED`. Nạp JAR mới và khởi động khi cổng thử còn trống. Các lệnh đánh giá dùng API có phí, ghi bản nháp trên tài khoản giả. Ca wording yêu cầu tài khoản chưa có tùy chọn lâu dài, ghi nhớ rồi xóa tùy chọn đó.

```powershell
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_preview.py both --v5 --jar services/backend/target/v5beta/backend-0.0.1-SNAPSHOT.jar
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_v5_eval.py --live v5 wording dialogue week
services/ai-service/.venv-v2/Scripts/python.exe tools/langgraph_compare.py --live v5 both privacy
```

Để quay lại V4, dừng hai tiến trình thử rồi chạy lại lệnh đầu với `--v4` thay cho `--v5`. Không tự phát lại lượt ghi ở phiên bản khác.

## Giới hạn

V5 là bước chuyển quyền phân tích ý định và chọn tác vụ sang LangGraph. Java còn xử lý lịch, dữ kiện tập luyện, kiểm tra đồng ý ghi nhớ, một số câu hỏi, phản hồi, bộ công cụ, quyền và lưu dữ liệu. Tin nhắn có ảnh, HLV, yêu cầu ngoài phạm vi, câu dài hơn 600 ký tự và một số trường hợp không nhận diện được vẫn có thể đi theo luồng cũ. Đồ thị hiểu lượt không lưu toàn bộ tin nhắn vào checkpoint. Chưa có khả năng tự đổi hàng loạt nguyên liệu theo calo đã xác minh. Chưa có kiểm thử trên điện thoại thật, kiểm thử tải hay bảo đảm mọi câu tiếng Việt đều được hiểu. Các ca quyền hạn ở trên chỉ bao gồm hai yêu cầu thử cụ thể.
