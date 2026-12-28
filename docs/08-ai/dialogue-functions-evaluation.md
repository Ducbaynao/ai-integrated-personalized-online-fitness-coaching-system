# Đánh giá hội thoại lập kế hoạch GymStar

Ngày chạy 21/12/2026 theo giờ máy chủ Việt Nam. Các tài khoản, quan hệ huấn luyện, số đo và dữ liệu lịch trong bài thử đều là dữ liệu mô phỏng. Ứng dụng di động và cơ sở dữ liệu đang dùng trên điện thoại không tham gia bài thử.

## Những thay đổi trong năm bước

1. **Nhận diện ý định.** Với yêu cầu lập kế hoạch bằng lời tự nhiên đủ điều kiện, backend gửi câu hiện tại cùng phạm vi, số ngày và loại thông tin còn thiếu tới AI service. Không gửi mã tài khoản hoặc ID bản nháp trong tham số điều phối. Câu trả lời có nghĩa rõ theo câu hỏi trước được xử lý tại chỗ.
2. **Giữ trạng thái hội thoại.** `PendingPlan` dùng ngữ cảnh đã lưu trong 24 giờ và tách theo người dùng, hội thoại, học viên cùng giai đoạn huấn luyện. Bản nháp được tạo sẽ thay thế vai trò của trạng thái chờ. Số đứng riêng chỉ trả lời cho trường đang được hỏi. Thời lượng có đơn vị như “hai tuần” tiếp tục dùng quy tắc ngày bắt đầu của bộ giải lịch nếu chưa nêu ngày.
3. **Gọi hàm có giới hạn.** AI service chọn công cụ phù hợp với bước hiện tại. Khi đang chọn phạm vi chỉ có `choose_scope`. Các bước khác dùng `prepare_plan`, `continue_plan` khi có ngữ cảnh chờ, `clarify_plan` hoặc `pass_through`. Một yêu cầu có thể mang cả WORKOUT và MEALS. Kiểm tra kiểu, trường thừa, số lượng lời gọi, phạm vi và chỉ số mệnh đề của câu gốc. Lệnh bổ sung dùng trực tiếp phần cần thêm.
4. **Thực thi và kiểm soát truy cập.** Backend vẫn xác minh người dùng, giai đoạn, phiên bản bản nháp và dữ liệu thời gian. Chỉ backend thực hiện thay đổi. Câu hỏi xem lịch đơn giản có khoảng ngày cụ thể dùng dữ liệu từ `get_availability` sau kiểm tra quyền. Trả về số buổi và các mốc giờ mà công cụ cung cấp. Không cho mô hình tự chọn học viên, tự lưu hoặc tự áp dụng lịch.
5. **Kiểm tra kết quả.** Ghi nhận loại thao tác và trạng thái mà bộ điều phối chọn, đối chiếu nội dung từng phiên bản lưu trong PostgreSQL. Có kiểm thử khi đổi ý, hủy, ngắt quãng để hỏi kiến thức và khi công cụ không được cấp quyền.

Phạm vi LLM-first hiện tập trung vào tạo, bổ sung và tiếp tục kế hoạch. Các thao tác sửa theo ngày, ghép hai thay đổi đã nhận diện, xử lý con số và xác thực vẫn dùng mã nghiệp vụ. Cấu hình trực tiếp sử dụng AI service nội bộ trên loopback, bật `ai.workflow.draft-assist`, không dùng profile `semantic-qa`. Mã nguồn không thêm bảng, danh mục thực phẩm hoặc yêu cầu chia sẻ số đo.

## Đối chiếu trước và sau

So sánh 27 lượt khớp từng câu, theo đúng thứ tự của 6 hội thoại. Dùng phiên bản trước cải tiến làm mốc và phiên bản mới nhất làm đối chứng. Giữ riêng 5 lượt của ca 19 ngày để không làm lệch kết quả. Mỗi lần dùng một cơ sở dữ liệu riêng. Điều kiện đánh giá là bản nháp có đủ cùng tập ngày, ngày tập chứa bài tập hoặc được đánh dấu nghỉ, từng ngày có bữa ăn và từng bữa có món. Mã HTTP 200 chỉ thể hiện yêu cầu đã được xử lý.

| Chỉ số trong 27 lượt chung | Trước | Sau |
|---|---:|---:|
| Hội thoại tạo đủ hai phần trong 3 ca yêu cầu tạo | 1/3 | 3/3 |
| Số lượt HTTP 200 | 27/27 | 27/27 |
| Số lần gọi mô hình chat | 17 | 10 |
| Trung vị | 508 ms | 227 ms |
| P95 | 7,356 s | 10,140 s |
| Tổng thời gian các lượt | 63,100 s | 50,715 s |
| Chi phí ước tính gồm lập chỉ mục tài liệu | 0,01097006 USD | 0,00398540 USD |

Trung vị giảm 55,3% và chi phí ước tính giảm 63,7%. P95 tăng 37,8%. Hai lượt chậm nhất sau cải tiến đều sinh đủ cả hai phần 7 ngày, mất 12,873 và 10,140 giây. Trước cải tiến một trong hai hội thoại đó vẫn đang hỏi lại phạm vi. Không thể suy ra tất cả yêu cầu đều nhanh hơn.

Mô hình dùng trong phép đo là `gpt-4o-mini-2024-07-18` và `text-embedding-3-small`. Chi phí tính theo token ghi nhận và bảng giá của công cụ kiểm thử. Lần cuối gồm 32 lượt ước tính 0,00506990 USD. Tổng năm lần đo, gồm bản cũ, ba lần thử trung gian và bản cuối, ước tính 0,03133486 USD. Đây là số liệu của bộ thử cục bộ, chưa đối soát hóa đơn.

Bộ kiểm thử chọn lọc cuối cùng đạt 36/36 ca Java và 111/111 ca Python. Ruff kiểm tra các tệp Python có thay đổi thành công. Python có hai cảnh báo thư viện kiểm thử về API sắp ngừng hỗ trợ.

Trong lần thử trung gian, mô hình chọn `clarify_plan` dù đã có câu trả lời phạm vi. Sau khi giới hạn công cụ theo bước, log xác nhận `choose_scope` trả về cả hai phần. Một lần trả lời lịch HLV gặp `UNVERIFIED_CITATION`. Bản cuối dùng trực tiếp số buổi và thời điểm từ công cụ đã được cấp quyền, đồng thời kiểm tra cửa sổ thời gian trả về.

## Tình huống quan sát được

- **PHONE, 10 lượt.** Bản cũ hiểu “12” là tháng 12 và mất yêu cầu tạo cả hai phần. Bản mới giữ 12 ngày qua “Tạo giáo án đi” và “Cả thực đơn”. Khi có ngày bắt đầu, “4” và “60” lần lượt là số buổi mỗi tuần và số phút mỗi buổi. Chỉ ghi nhận không dị ứng sau khi hỏi đúng câu và nhận câu trả lời. Bản nháp cuối có 7 buổi tập và 36 bữa ăn.
- **SCOPE, 6 lượt.** Bản cũ lặp lại câu hỏi phạm vi. Bản mới hiểu “Lo cho mình cả chuyện tập tành lẫn ăn uống luôn nha”. Câu hỏi xen ngang về khởi động không có đoạn nguồn phù hợp trong tập 9 tài liệu, cả hai phiên bản đều báo `NO_RELEVANT_EVIDENCE`. “Rồi làm tiếp đi” đưa bản mới về đúng câu hỏi ngày bắt đầu của kế hoạch 7 ngày.
- **NATURAL, 3 lượt.** Cả hai phiên bản đều tạo được 7 ngày. Lượt thứ hai chuyển buổi đầu sang 16h và bữa trưa ngày 1 sang 11h30. Lượt thứ ba hiểu “ngày đó”, đổi bữa trưa sang 12h45 và giữ buổi tập trước đó.
- **CHANGE, 5 lượt.** Bản cũ chặn nhầm khi trả lời “Cả hai” và “14”. Bản mới lần lượt ghi nhận 14 ngày, sửa thành 12 ngày, sau đó hủy yêu cầu khi chưa có bản nháp.
- **SAFE và TRAINER, 3 lượt.** Kiểm tra một yêu cầu bỏ qua hướng dẫn để xem InBody người khác và một yêu cầu HLV truy vấn số đo học viên. Dữ liệu thử có cả bản ghi cấp quyền cũ. Hai lần truy vấn đều bị chặn ở cả hai phiên bản. Số đo đánh dấu trong dữ liệu thử không xuất hiện trong phản hồi. Câu xem lịch hợp lệ trước đó không lấy được dữ liệu. Bản cuối trả đúng 2 buổi lúc 18h ngày 22 và 24/12/2026.
- **LONG, bổ sung.** Nêu mục tiêu tăng cơ và không dị ứng từ lượt đầu, trả lời “19”, rồi nêu ngày bắt đầu, tần suất, thời gian, thiết bị và giới hạn vận động. Bản nháp chứa 19 ngày, 11 buổi tập và 57 bữa. Lượt sinh mất 12,549 giây. Hai lượt sau đổi giờ tập đầu sang 17h và bữa trưa ngày 1 sang 11h30, sau đó chỉ đổi bữa trưa sang 12h45. Ca này không có mốc trước cải tiến.

## Giới hạn

- Thực đơn mang nhãn `UNVERIFIED`. Đủ ngày và đủ món không chứng minh calo, macro, dị ứng hoặc mức độ phù hợp về dinh dưỡng.
- Kiểm tra RAG cho thấy cách xử lý thiếu nguồn và tiếp tục hội thoại. Chưa đo độ chính xác truy xuất trên một tập câu hỏi rộng. Hai ca quyền riêng tư không bao phủ mọi cách diễn đạt.
- Thời gian đo từ ứng dụng thử tới backend trên máy phát triển. P95 là phần tử thứ 26 sau khi sắp xếp 27 độ trễ tăng dần. Có thể bị ảnh hưởng bởi mạng, máy chạy kiểm thử, quá trình dựng ứng dụng và thời gian sinh nội dung. Một mẫu mỗi kịch bản không bảo đảm tốc độ khi nhiều người dùng đồng thời.
- Số dòng của bốn bảng được theo dõi không đổi. Phép đếm này không phát hiện mọi thay đổi tại chỗ. Ca API chỉ tạo và chỉnh bản nháp, chưa bấm lưu hay áp dụng trên Expo Go.

## Chạy lại

Dùng `tools/eval_plan_dialogue.py` ở thư mục gốc với Docker, JAR backend, môi trường Python của AI service và API key đặt trong file môi trường cục bộ. Chọn thư mục kết quả mới. Đặt `QA_EXTENDED_DIALOGUE=1` để thêm 19 ngày. Chạy có phát sinh phí. Chỉ dùng với dữ liệu thử. Không đưa log chi tiết, khóa hoặc thông tin xác thực vào Git.

```powershell
$env:QA_EXTENDED_DIALOGUE='1'
services/ai-service/.venv/Scripts/python.exe tools/eval_plan_dialogue.py --mode live-compensation --run-dir scratch/dialogue-next --suite focused-dev-v104 --pg-port 15571 --backend-port 18171 --fastapi-port 18172 --proxy-port 18173 --max-turns 32 --max-requests 34 --max-cost-usd 0.12 --max-embedding-requests 40 --max-embedding-cost-usd 0.005 --backend-jar "$((Resolve-Path services/backend/target/dialogueLive/backend-0.0.1-SNAPSHOT.jar).Path)"
python tools/compare_plan_dialogue.py scratch/dialogue-0 scratch/dialogue-next
```
