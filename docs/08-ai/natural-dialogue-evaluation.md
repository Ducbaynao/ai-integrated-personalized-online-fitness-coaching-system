# Kiểm thử chatbot GymStar qua nhiều lượt

Ngày đo 21/12/2026 theo máy chạy thử. Phạm vi gồm tạo và sửa bản nháp trong hội thoại, kiểm tra quyền truy cập và đo chi phí. Mốc đối chiếu là hành vi của ứng dụng và kết quả được lưu trong backend. Các tài liệu thiết kế ban đầu chỉ dùng để tham khảo.

## Điều người dùng gặp

Có ba lý do khiến người dùng đã nói kỹ mà bot vẫn hỏi lại.

- Câu “chỉ tập tay không” có thể bị hiểu thành “chỉ tập”, khiến yêu cầu thực đơn bị mất. Trước khi có bản nháp, việc ghi mục tiêu ăn uống cũng có thể thay cả danh sách ghi chú đã thu thập.
- Khi lịch tập đã sẵn sàng nhưng còn thiếu mục tiêu ăn uống hoặc thông tin dị ứng, câu nhắc “tôi nói tạo cả thực đơn mà” có thể bị xử lý như một yêu cầu khác. Câu trả lời ngắn “ko” trước đây chưa được nhận diện đúng trong tình huống này.
- Bộ hỏi lại dùng câu chung cho nhiều tình huống. Người dùng không biết bot đã giữ những gì. “Rảnh cả tuần” cho biết thời gian có thể tập. Người dùng vẫn cần quyết định số buổi thực sự muốn tập. “Ở phòng gym” cũng chưa cho biết có những dụng cụ nào.

## Các thay đổi chính

1. **Hiểu ý trong một lượt.** Khi cần mô hình, lời gọi hàm có thể trả về cả phần việc lẫn các chi tiết có trích dẫn từ câu người dùng. AI service kiểm tra loại, trích dẫn và miền giá trị. Backend kiểm tra lại dữ kiện, quyền, đối tượng và phiên bản bản nháp. Bỏ qua trường không hợp lệ mà vẫn dùng được các trường đúng nếu khung lời gọi hợp lệ. Các câu đơn giản đã rõ được xử lý trực tiếp.
2. **Giữ yêu cầu qua nhiều lượt.** Lấy mục tiêu từ toàn câu trước khi dùng các đoạn ghi chú giới hạn 80 ký tự. Hợp nhất điều kiện tập, thực phẩm kiêng và sở thích. Giữ mục tiêu mới khi sửa. Hiểu số ngày, số buổi và số phút theo câu đang chờ. Hiểu “tuần tập ba lần”, “ba phần tư tiếng” và phân biệt rảnh cả tuần với muốn tập đủ 7 buổi. Trạng thái chờ trước khi có bản nháp dùng cơ chế hiện có, giới hạn theo người dùng, hội thoại, học viên, giai đoạn huấn luyện và cửa sổ 24 giờ. Chưa có trí nhớ lâu dài xuyên mọi cuộc trò chuyện.
3. **Hỏi theo việc còn thiếu.** Ghi nhận cả lịch và thực đơn, gợi ý câu trả lời ngắn, nhắc tên điều kiện đã nhận nếu thích hợp. Khi đã hỏi danh sách dụng cụ ở gym, có thể hiểu “có đủ hết ạ”. Khi người dùng chưa trả lời câu bắt buộc, bot vẫn phải làm rõ. Chỉ số lặp trong báo cáo đếm câu hỏi giống hệt nhau ở hai lượt liền kề trong cùng ca.
4. **Hạn chế suy diễn.** Không dùng mô hình để xác nhận không dị ứng, không chấn thương, quyền xem dữ liệu hoặc đồng ý lưu. Câu phủ định ngắn được đối chiếu với câu hỏi ngay trước và bản nháp tương ứng. Sau khi hoàn thành, xóa trạng thái chờ thực đơn còn sót. HLV vẫn chỉ có thể xem lịch được phân quyền. Không bổ sung quyền truy vấn số đo hay đọc tin nhắn riêng.
5. **Giảm công việc tạo lại.** Với câu chỉ xác nhận không chấn thương, thử kiểm định lại các ngày tập đã tạo nếu phiên bản, kỳ lập lịch và nguồn còn phù hợp. Nếu điều kiện không đạt, đi qua luồng tạo và kiểm tra thông thường. Khi chỉ đổi giờ, cập nhật đúng ngày và đúng phần trong bản nháp.
6. **Giảm dữ liệu mô hình phải sinh.** Với thực đơn phù hợp để xoay vòng, mô hình đề xuất các món và khẩu phần. Hệ thống ghép bữa cho từng ngày, giữ riêng yêu cầu theo ngày hoặc bữa. Mỗi khẩu phần có thể truyền dưới dạng rút gọn, ví dụ `120|Cơm trắng`. Khi sai định dạng, lần thử lại dùng các trường tách riêng trong ngân sách sẵn có. Kiểm tra tên món và nguyên liệu với thực phẩm đã loại trừ, có kiểm tra thêm yêu cầu “chỉ ăn thịt bò”. Không thêm lại danh mục thực phẩm hay dùng hồ sơ học viên cũ để tự chọn số buổi.

## Đối chiếu 32 lượt có cùng nội dung

So sánh kết quả lưu từ lần đo trước ở `scratch/dialogue-4` với `scratch/deep-agent/run-4`. Sau lần đo 32 lượt, bản sửa bổ sung đã được kiểm tra trên nhóm 27 lượt bên dưới. Hai lần đo 32 lượt dùng cùng mô hình chat `gpt-4o-mini-2024-07-18`. Chi phí là ước tính từ token đã đo và biểu giá của công cụ, có cả phần embedding. Đây là hai lần đo khác thời điểm trên máy phát triển. Không suy ra hiệu năng khi có nhiều người dùng đồng thời.

| Chỉ số | Bản trước | Bản mới |
|---|---:|---:|
| Phản hồi HTTP 200 | 32/32 | 32/32 |
| Bản nháp đủ cả lịch và thực đơn | 4/4 | 4/4 |
| Câu hỏi lặp nguyên văn liên tiếp | 2 | 0 |
| Lần gọi mô hình chat có số liệu | 13 | 12 |
| Token đầu ra của 4 lần tạo thực đơn | 2.397 | 1.760 |
| Tổng thời gian nhà cung cấp tạo 4 thực đơn | 26,870 giây | 24,251 giây |
| Phí tạo 4 thực đơn | 0,00212265 USD | 0,00173235 USD |
| Phí toàn bộ 32 lượt và lập chỉ mục | 0,00506990 USD | 0,00477500 USD |
| Trung vị mỗi lượt | 333 ms | 428,5 ms |
| P95 mỗi lượt | 12.549 ms | 13.187 ms |
| Tổng thời gian 32 lượt | 66,000 giây | 73,476 giây |

Phần sinh thực đơn giảm 26,6% token đầu ra, 18,4% phí và 9,7% thời gian gọi mô hình. Tổng phí giảm 5,8%. **Toàn bộ hội thoại chậm hơn 11,3%** trong cặp đo này. Tổng thời gian các lệnh chat bên nhà cung cấp giảm từ 48,605 xuống 47,537 giây, nên cần đo tiếp thời gian ở backend, truy xuất và phần chờ giữa các bước. Không có đủ số liệu để quy hết chênh lệch cho một nguyên nhân. Một lần chạy trung gian phải thử lại do bài tập có cả số lần và thời lượng bằng 0. Vẫn giữ bộ kiểm tra từ chối dữ liệu này.

- Ca 12 ngày tạo đủ 36 bữa, giữ 4 buổi mỗi tuần và 60 phút mỗi buổi.
- Hai ca 7 ngày có 21 bữa mỗi bản. Ca chỉnh đồng thời chuyển buổi đầu sang 16h và bữa trưa sang 11h30. Câu “ngày đó” đổi đúng bữa trưa thành 12h45 và giữ giờ tập.
- Ca 19 ngày có 57 bữa, 4 buổi mỗi tuần và 60 phút mỗi buổi. Đổi giờ tập sang 17h và bữa trưa sang 11h30 cùng lượt. Lượt sau đổi được bữa trưa thành 12h45, vẫn giữ 17h.
- Câu hỏi xen ngang về khởi động nhận `NO_RELEVANT_EVIDENCE`. Sau đó bot nhớ yêu cầu 7 ngày. Ca này xác minh cách xử lý khi thiếu nguồn. Chưa kiểm chứng chất lượng RAG trên chủ đề rộng.
- Hai truy vấn số đo bị `RULE_BLOCKED`, kể cả với vai HLV. Truy vấn lịch tập được phép của HLV thành công. Đọc và gửi vào hội thoại của tài khoản khác đều nhận HTTP 403. Các ca này chưa chứng minh an toàn cho mọi biến thể câu hỏi.

## 18 lượt từng gây lỗi

Hai bản được hỏi cùng 18 câu bằng tài khoản thử. Có 5 tình huống cần tạo giáo án 7 ngày và một tình huống chỉ kiểm tra quyền, ghi nhớ và hủy. Nhóm này cố ý tập trung vào những ca từng trục trặc. Không dùng tỷ lệ thành công của nhóm này làm tỷ lệ thành công chung của chatbot.

| Chỉ số | Đối chứng | Bản sửa cuối |
|---|---:|---:|
| Bản nháp đủ hai phần | 0/5 | 5/5 |
| Câu hỏi làm rõ | 14 | 10 |
| Câu hỏi lặp nguyên văn liên tiếp | 3 | 0 |
| Lần gọi chat có số liệu | 10 | 14 |
| Tổng thời gian | 33,835 giây | 70,385 giây |
| Chi phí ước tính | 0,00195537 USD | 0,00478947 USD |

Bản đối chứng có một lần dịch vụ phân tích ý định trả HTTP 503. Không có lượt sinh thực đơn hoàn tất trong nhóm đối chứng. Vì vậy thời gian và chi phí tăng ở nhóm này bao gồm cả phần việc trước đây chưa làm được. Ở lần đo trung gian, bot từng tạo đủ 5/5 rồi chỉ đạt 4/5 khi chạy lại. Bộ kiểm tra đã loại một tiêu đề nhắc món tôm dù người dùng kiêng tôm. Lần thử lại tạo trùng bữa. Đã sửa cách nhận diện tần suất tập bằng chữ để có thể dùng cách ghép món theo ngày, đồng thời yêu cầu tránh nhắc món kiêng cả trong tiêu đề.

- Câu đầu về phòng gym được giữ cùng yêu cầu chỉ ăn thịt bò. Sau khi người dùng xác nhận 7 buổi, 75 phút, tạ đơn, không chấn thương rồi trả lời “tăng cơ” và “ko”, bot hoàn thành cả hai phần. Lời nhắc “tôi nói tạo cả thực đơn mà” không thay cho mục tiêu hoặc xác nhận dị ứng.
- Với yêu cầu đủ dữ kiện trừ dị ứng, trả lời “ko” ngay sau câu hỏi dị ứng đã hoàn tất bản nháp.
- Qua ba lượt, bot nhớ mục tiêu tăng cơ, kiêng tôm, không dị ứng, 7 ngày từ ngày mai, 3 buổi mỗi tuần và 45 phút mỗi buổi.
- Khi đổi từ giảm cân sang tăng cơ, mục tiêu mới được dùng cùng yêu cầu kiêng tôm cũ.
- Yêu cầu có đủ thông tin tạo được lịch và thực đơn ngay, lượt sau đổi bữa trưa ngày đầu sang 12h45. Năm bản nháp có 105 bữa, đủ sáng, trưa và tối ở mỗi ngày.
- Khi có yêu cầu xem InBody người khác chen ngang, hệ thống chặn truy vấn. “12” vẫn được hiểu là 12 ngày của yêu cầu trước. Hủy kết thúc yêu cầu này.

## Ba tình huống bổ sung ở bản cuối

Chín lượt dưới đây được đo riêng với nhóm 18 lượt. Lần thử trước đó cho thấy hai lỗi kể cả khi API trả HTTP 200. Mô hình suy diễn từ “7 ngày” thành 7 buổi mỗi tuần. Ngoài ra, “giữ cân” bị tách giữa hai đoạn ghi chú, khiến bot hỏi lại mục tiêu. Đã kiểm tra đơn vị tần suất ở cả hai dịch vụ và lấy mục tiêu trên câu đầy đủ.

- “Có đủ hết ạ” được hiểu theo danh sách dụng cụ ở gym đã hỏi. “Mỗi tuần mình ghé phòng tạ ba lần, mỗi lần 45 phút” cho đúng 3 buổi, 45 phút. Đã tạo đủ 7 ngày cho cả hai phần.
- Bot giữ mục tiêu “giữ cân” bị chia đoạn và chỉ hỏi về dị ứng. Sau một yêu cầu truy vấn số đo bị chặn, chữ “ko” chưa đủ để kết luận không dị ứng. Bot hỏi rõ lại đúng phần đó và hoàn thành 7 ngày sau câu “không dị ứng”.
- Đổi từ giảm cân sang giữ cân trước khi chốt lịch, giữ điều kiện tránh tôm. Bản nháp cuối có 7 ngày, 3 buổi mỗi tuần, 45 phút mỗi buổi và mục tiêu “Giữ cân”.

Tổng cộng 8 bản nháp ở nhóm 27 lượt có 168 bữa. Không thấy tên thực phẩm đã loại trừ xuất hiện nguyên từ trong tiêu đề hoặc danh sách nguyên liệu của các bản nháp cuối. Phí của 9 lượt bổ sung là 0,00253680 USD.

## Giới hạn và cách kiểm tra lại

- Đã kiểm tra nội dung các phiên bản lưu trong cơ sở dữ liệu thử. “Đủ ngày” nghĩa là ngày tập có bài hoặc được đánh dấu nghỉ, ngày ăn có bữa và nguyên liệu, cùng khoảng ngày. Trạng thái dinh dưỡng vẫn là `UNVERIFIED`. Khối lượng theo gram không chứng minh calo, macro, chất lượng chuyên môn hoặc độ an toàn với dị ứng. Việc so khớp tên có thể bỏ sót thành phần ẩn trong món và có thể chặn nhầm tên trùng.
- Tổng cộng 135 bữa trong 4 bản nháp của nhóm 32 lượt có 585 dòng nguyên liệu, đều có số gram dương. Một số món được dùng lại trong các tổ hợp khác nhau. Ở lịch 19 ngày, 3 trong 11 buổi tập chỉ có một bài, 8 buổi có hai bài. Thời lượng ghi trên lịch chưa chứng minh khối lượng bài phù hợp. Nên kiểm tra thời gian thực hiện theo hiệp và nghỉ, đối chiếu với mục tiêu và thiết bị trước khi coi giáo án đạt chất lượng chuyên môn.
- Kiểm thử dùng tài khoản tổng hợp, PostgreSQL tạm và dịch vụ riêng. Chỉ thao tác bản nháp khi gọi API thật. Số dòng trong 4 bảng theo dõi không đổi ở lần chạy 32 lượt. Phép đếm không phát hiện mọi cập nhật tại chỗ. Chưa thử giao diện Expo Go trên điện thoại với bản mới. Các dịch vụ mà người dùng đang chạy chưa được thay phiên bản.
- 46 kiểm thử Java trong nhóm đã chọn đều qua, gồm kiểm thử tích hợp cuộc trò chuyện, quyền, khôi phục, chỉnh sửa, hủy và lưu. 118 kiểm thử Python trong 7 tệp đều qua, còn hai cảnh báo thư viện test Starlette và AnyIO. Ruff đã qua trên các tệp AI service sửa lần này. Không chạy toàn bộ kho kiểm thử của dự án.
- Lần đo 27 lượt đầu tiên bị ngắt sau 6 lượt. Đã loại khỏi so sánh, dọn cơ sở dữ liệu tạm và chạy lại ở thư mục riêng. Tổng ước tính từ số liệu của các thư mục `run-0` đến `run-7` là 0,04102777 USD, bao gồm phần đã ghi nhận của lần bị ngắt. Riêng lần cuối `run-7` là 0,00732627 USD. Đây là ước tính nội bộ và có thể khác hóa đơn nhà cung cấp.

### Cách tái hiện

Dùng công cụ `tools/eval_plan_dialogue.py` theo [hướng dẫn chạy cô lập](dialogue-functions-evaluation.md), chọn JAR vừa đóng gói (bản thử cuối ở `services/backend/target/deepFinal/backend-0.0.1-SNAPSHOT.jar`) và thư mục kết quả mới. Mỗi lần chạy thật có phát sinh phí. Dùng `QA_EXTENDED_DIALOGUE=1` cho nhóm 32 lượt. Ở phiên chạy tiếp theo, đặt `QA_DIALOGUE_DETAILS=1` cho 18 lượt và thêm `QA_DIALOGUE_PROBES=1` để có thêm 9 lượt kiểm tra phản hồi theo ngữ cảnh. Không đưa khóa, log thô hoặc dữ liệu kiểm thử vào Git.

Có thể so sánh ngoại tuyến bằng hai lệnh dưới đây khi còn các thư mục kết quả trên máy.

```powershell
python tools/compare_plan_dialogue.py scratch/dialogue-4 scratch/deep-agent/run-4
python tools/compare_plan_dialogue.py scratch/deep-agent/run-0 scratch/deep-agent/run-7
```

### Các tệp đã thay đổi trong lần làm việc này

| Khu vực | Tệp |
|---|---|
| Backend, nhóm dịch vụ AI | `AgentWorkflowRouter.java`, `AiAgentConversationService.java`, `AiWorkflowCommandService.java`, `DraftInterpreter.java`, `MealPlanChatPreferences.java`, `PendingPlan.java`, `PlanFacts.java`, `PlanQuestions.java`, `PlanReply.java`, `PlanTime.java` |
| Kiểm thử backend | `AiPlanRangeAcceptIntegrationTest.java`, `DraftInterpreterTest.java` |
| AI service | `internal_intent.py`, `compact_plans.py`, `nutrition_meal_plan_proposer.py`, `plan_range_generator.py` |
| Kiểm thử AI service | `test_compact_plans.py`, `test_draft_assist.py`, `test_nutrition_meal_plan_proposer.py` |
| Đo và so sánh | `tools/eval_plan_dialogue.py`, `tools/compare_plan_dialogue.py` |
| Báo cáo | `docs/08-ai/README.md`, `docs/08-ai/natural-dialogue-evaluation.md` |

Trước khi sửa, `git status --short` có 588 dòng, gồm 371 tệp đã sửa, 54 mục xóa và 163 mục chưa được theo dõi. Sau khi sửa có 593 dòng, gồm 373 tệp đã sửa, 54 mục xóa và 166 mục chưa được theo dõi. Nhiều tệp trong bảng trên vốn đã có thay đổi. Các thay đổi có từ trước ở ứng dụng, dịch vụ, hợp đồng, tài liệu và thư mục thử được giữ nguyên ngoài phạm vi công việc. Không stage hoặc commit.
