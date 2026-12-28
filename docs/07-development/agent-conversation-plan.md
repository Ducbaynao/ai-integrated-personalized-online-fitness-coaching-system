# Kế hoạch triển khai hội thoại đa lượt

## Cập nhật ngày 21/12/2026

### Bản nháp tập và ăn

Hai bước tạo lịch và thực đơn dùng chung thời gian tính từ đầu lượt. Với cấu hình mặc định, giới hạn cho lượt kết hợp là 45 giây, còn lượt thông thường là 25 giây. Không đặt lại bộ đếm khi thử lại trong lượt. Khi chỉ phần ăn chưa hoàn tất, giữ lịch đã kiểm tra và cho phép “Thử lại phần ăn” ở lượt sau. Việc tăng thời gian chờ không bảo đảm nhà cung cấp luôn phản hồi kịp.

Khi tạo cả hai phần, bộ sinh lịch tập và thực đơn nhận cùng danh sách ngày địa phương. Khoảng thời gian không bao gồm ngày kết thúc loại trừ. Tần suất và thời lượng gợi ý trong hồ sơ vẫn cần học viên xác nhận khi trò chuyện.

Trong một bản nháp chung đã sẵn sàng, có thể yêu cầu “Đổi giờ tập ngày 1 sang 18h và đổi bữa sáng ngày 1 sang 7h15”. Hệ thống tách hai yêu cầu có động từ rõ ràng, kiểm tra trên bản sao rồi ghi một phiên bản. Nếu một phần không hợp lệ, giữ nguyên cả hai. “Hoàn tác thao tác vừa rồi” khôi phục hai phần của lần sửa chung khi nguồn và khoảng ngày chưa thay đổi.

Nếu cả hai phần cùng nhắc một ngày, câu tiếp theo có thể dùng “ngày đó”. Tham chiếu gắn với bản nháp và phiên bản trong cuộc hội thoại hiện tại. Không tự áp dụng bản nháp vào lịch thật. Cần xác nhận trước khi lưu. Các món chưa đối chiếu được với danh mục vẫn giữ trạng thái chưa xác minh.

- Với yêu cầu đọc nhiều ý, bộ điều phối OpenAI có thể gọi lần lượt giáo án, tiến độ và lịch theo quyền đã cấp. Khoảng lịch sử dùng windowDays (1–90), lịch tương lai dùng days (1–30). Không dùng buổi mẫu trong giáo án để xác nhận lịch. Không tự lưu thay đổi.
- Mỗi công cụ vẫn qua gateway và được kiểm tra quyền theo tài khoản. Khi HLV hỏi số đo học viên kèm lịch, phần trả lời có thể liệt kê lịch và giải thích cơ chế chia sẻ qua Tin nhắn. Nếu gateway từ chối, không trả dữ liệu đã đọc.
- Với yêu cầu trích dụng cụ từ ghi chú có dấu ngoặc kép, backend chỉ trả tên dụng cụ nhận biết được từ câu nhắc mang theo. Các tình huống khác tiếp tục qua luồng xử lý thông thường.
- Khi người dùng nêu mã tài liệu, kiểm tra mã trong tập kết quả được phép. Đoạn trích phải là chuỗi nguyên văn từ đúng nguồn. Không tìm thấy trong tập kết quả không chứng minh tài liệu không tồn tại.
- Kiểm thử hồi quy trong AgentDateResolverTest, WorkoutNoteTest, test_read_plan.py và test_agent_loop.py.

12/12/2026 · [Roadmap](agent-conversation-roadmap.md) · [Bảng công việc](agent-conversation-progress.md) · [Quyết định mở](agent-workflow-extension-decisions.md)

## 1. Tái hiện trước khi sửa

Tạo fixture Student tự tập có quyền và dữ liệu giả lập. Cố định đồng hồ tại 12/12/2026, Asia/Ho_Chi_Minh, đầu tuần thứ Hai. Chạy riêng hai biến thể câu ở C01 trong hai hội thoại mới với cùng hồ sơ, sau đó chạy đúng thứ tự năm sự kiện trong roadmap trên cùng một hội thoại, có lỗi CLARIFY giả lập. Tách kết quả khi profile đủ và thiếu dữ liệu. Không dùng hội thoại thật để thử ghi.

Ghi theo từng lượt mã ca, thứ tự, phiên bản build, route, lý do, loại câu hỏi đang chờ, revision trước/sau, bước validation, số lần gọi, token và độ trễ. Dùng mã liên kết giả trong báo cáo. Không ghi prompt thô, token truy cập hoặc thông tin sức khỏe. Lưu kết quả trước và sau trên cùng bộ dữ liệu.

## 2. Thiết kế xử lý đề xuất

1. **Nạp trạng thái có quyền.** Trong AiAgentConversationService, xác minh actor, vai trò, subject, conversation và trạng thái quyền hiện tại. Đọc câu hỏi đang chờ, bản nháp còn hiệu lực, revision, mục đích của yêu cầu và các trường đã xác nhận. Tận dụng ai_conversation_turns, ai_workflow_drafts và context hiện có. Nếu chưa có draft, vẫn phải lưu được ý định, thời lượng và câu hỏi còn thiếu khi chuyển lượt. Chỉ thêm migration khi chứng minh không thể biểu diễn an toàn bằng dữ liệu hiện tại.
2. **Định tuyến.** Xử lý hủy, yêu cầu mới rõ ràng, câu hỏi kiến thức và câu trả lời cho lượt trước. Không mặc định mọi tin nhắn sau đều sửa bản nháp. Nếu nhiều bản phù hợp, hỏi chọn một. Không dùng bản đã hủy, hết hạn, bị thu hồi quyền hay thuộc tài khoản khác. Khi sửa giáo án đã lưu, tạo đề xuất có tham chiếu phiên bản và chờ xác nhận.
3. **Thời gian.** Hợp nhất quy tắc ở AgentWorkflowRouter.proposalPeriod và AgentDateResolver. Bỏ phụ thuộc vị trí cuối câu của đơn vị tuần. Tách thời lượng khỏi tần suất, ngày bắt đầu và giờ tập. “Tuần sau” trong câu trả lời về ngày bắt đầu chỉ đặt mốc, không thay thời lượng 14 ngày thành 7 ngày. Kiểm giới hạn và tràn số. Retry giữ TimeContext gốc, yêu cầu chỉnh mới dùng thời điểm của lượt mới.
4. **Hiểu ý.** Dùng quy tắc cho câu rõ. Khi chưa đủ, tận dụng khả năng phân loại có cấu trúc của AI Service qua Spring, theo hạn mức. Đề xuất schema nội bộ gồm hành động, phần tập/ăn/cả hai, trường cần cập nhật, trường bị phủ định, cụm ngày gốc, điểm chưa rõ. Ví dụ “Ở nhà có hai tạ 5 kg” bổ sung địa điểm, số lượng và tải mỗi tạ. Model không cung cấp quyền, ID đích, phiên bản hay quyết định ghi. Kết quả sai schema hoặc mơ hồ thì hỏi ngắn, không tự đoán.
5. **Ghép thông tin.** Tách dữ liệu hồ sơ đã kiểm chứng, yêu cầu tạm thời và gợi ý. Lời sửa rõ ràng mới nhất thay đúng trường trong bản nháp. Thiếu thông tin không xóa giá trị cũ. “Tại nhà” không suy ra không có dụng cụ. Không tự bỏ dị ứng hoặc hạn chế đã biết. Hỏi phần chưa đủ, giữ các phần còn lại. Gõ văn bản và chọn nút đi cùng luồng xác thực.
6. **Sinh và sửa.** Qua AiWorkflowCommandService, PlanRangeGenerationService và bộ đề xuất dinh dưỡng. Dùng đúng draftId và expectedRevision, kiểm lại quyền, nguồn, trùng lệnh và thay đổi cạnh tranh. Không gọi provider trong transaction ghi. Thử lại phần lỗi nếu đầu vào còn phù hợp. Bỏ kết quả về muộn sau hủy hoặc sửa. Không trả về thành công toàn bộ khi thiếu một phần.
7. **Trả lời.** InlineWorkflowCard và màn chat hiển thị cùng câu hỏi đang chờ. Khi lỗi đầu ra, giữ lựa chọn và hiện “Chưa tạo được giáo án. Thử lại” thay vì báo người dùng nhập sai. Tách lỗi đầu vào, lỗi mạng, xung đột phiên bản, từ chối có căn cứ và lỗi sinh. Kiểm tra tên ChatGiHiHi lặp trong ảnh. Khi người dùng tiếp tục bằng chữ, cập nhật hoặc vô hiệu thẻ cũ đúng revision.

## 3. Bộ ca hồi quy bắt buộc

Mỗi ca chỉ đạt khi kiểm được cả kết quả trả về và trạng thái sau lượt. Trừ bước lưu hoặc Apply được xác nhận riêng trên fixture, không được ghi kho, lịch, mục tiêu hay nhật ký.

| Ca | Đầu vào hoặc điều kiện | Kỳ vọng quan sát được |
|---|---|---|
| C01 | “Tạo giáo án giảm cân cho tôi trong 2 tuần” và “Tạo giáo án giảm cân trong 2 tuần cho tôi” | Cùng mục đích, cả tập và ăn, 14 ngày, cùng thông tin cần hỏi |
| C02 | Chưa có draft, đã biết 14 ngày → “Bắt đầu từ tuần sau” | 14–27/12, không hỏi lại số ngày |
| C03 | Lỗi CLARIFY → “Tôi chỉ có thể tập ở nhà” → “Hai quả tạ 5 kg” | Giữ yêu cầu và địa điểm, nhận đúng dụng cụ, không từ chối chung |
| C04 | “Tập 3 buổi mỗi tuần trong 2 tuần từ mai” | Chỉ tập, 3 buổi/tuần, 13–26/12. Không lấy 3 làm số tuần |
| C05 | “Không, bắt đầu thứ Tư tuần sau” → “Chuyển sang 18h” | 16/12 là mốc mới, giữ độ dài. Hỏi buổi nào nếu nhiều đích |
| C06 | “Chỉ thực đơn 3 ngày” → “Thêm tập tại nhà” | Cùng bản nháp, giữ món, đủ 3 ngày, một thẻ hiện hành |
| C07 | “Đổi cá hồi ngày 3 thành gà, giữ nguyên lịch tập” | Chỉ sửa phần ăn liên quan, rà lại dị ứng và số liệu dinh dưỡng |
| C08 | Hỏi kiến thức giữa chừng → tiếp tục, hoặc “Tạo giáo án khác” | Hỏi kiến thức không sửa draft. Tách yêu cầu mới khỏi bản trước |
| C09 | Hai bản đang mở → “Đồng ý” | Hỏi rõ đối tượng, không ghi. Thử lại với phiên bản cũ phải bị chặn |
| C10 | Đổi tài khoản, đổi vai trò, mất quyền hoặc hết hạn | Không đọc chéo, không trả nội dung cũ, không thực hiện lệnh muộn |
| C11 | Đầu ra thiếu ngày, trùng ngày, có khóa quyết định trái phép hoặc ngày nghỉ chứa bài tập | Phân loại đúng nguyên nhân nội bộ, không ghi sai, không đổ lỗi cho người dùng |
| C12 | Timeout, 429, hết ngân sách, bấm hai lần, hủy trong lúc sinh | Retry hữu hạn, không nhân đôi, không hồi sinh bản hủy. Phân biệt retry truyền tải và lần sinh mới |
| C13 | “Nửa tháng”, cuối tháng, qua năm, đổi đầu tuần, retry qua nửa đêm | Theo TimeContext và quyết định hiện hành. Hỏi khi mơ hồ, không dịch ngày khi retry |
| C14 | Gõ và chọn cùng dụng cụ, có/thiếu hồ sơ, có/thiếu dị ứng | Cùng trạng thái, không hỏi lặp, không bỏ qua dữ kiện bắt buộc |
| C15 | Chat 7 và 28 ngày → đổi món → lưu → mở lại → Apply xuyên tháng | Một ID, đủ ngày, giữ giờ, GET đúng, thay cả hai phần đúng phạm vi, bảo toàn lịch sử |
| C16 | Diễn đạt khác, không dấu, viết tắt, nhiều ràng buộc, phủ định | Đúng nghĩa hoặc hỏi lại phần chưa rõ. Dành riêng câu chưa dùng khi xây bộ phân loại |

## 4. Kiểm thử và phát hành

- **Backend.** Bắt đầu từ AgentDateResolverTest, AgentWorkflowRouterTest, AiWorkflowRouterIntegrationTest, AiAgentConversationTimeContextIntegrationTest, PlanRangeGenerationServiceTest. Rà assertion cũ về “2 tuần từ ngày mai”, giữ kiểm tra phát hiện mâu thuẫn. Dùng PostgreSQL Testcontainers cho chuyển lượt, quyền, rollback và retry.
- **AI và Mobile.** Kiểm schema, lỗi, giới hạn gọi bằng pytest giả lập. Jest kiểm gửi tin khi thẻ đang mở, lỗi và tiếp tục. Chạy typecheck, lint, kiểm OpenAPI khi đổi contract. Ghi lệnh, môi trường và kết quả vào báo cáo. Chạy lại hành trình C15 trên thiết bị thử nghiệm, ghi OS và build.
- **WF-29.** Dùng [manifest hiện có](../../data/evaluation/wf29-evaluation-manifest.json) làm điểm xuất phát. Thêm bộ ca đa lượt riêng, có nhãn kỳ vọng theo lượt. So trước/sau cùng dữ liệu và cấu hình. Đo tỷ lệ đúng ý định, đúng trường và ngày, hoàn tất chuỗi, hỏi lặp, từ chối sai và sửa nhầm phần. Báo tử số/mẫu số, tách câu rõ và câu mơ hồ. Đánh giá model chỉ đọc, tách khỏi kiểm thử ghi trên fixture.
- **WF-30/31.** Đo calls, token, chi phí mỗi hội thoại thành công, p50/p95, lỗi và retry. So sánh đường dùng quy tắc với đường cần model. Chốt cap/ngưỡng theo WF-O05 trước đợt trả phí. Đề xuất bật theo nhóm, có thể tắt riêng phân loại ngữ nghĩa và quay về hỏi rõ. Kiểm tra bản nháp cũ vẫn mở được khi tắt. Chặn phát hành khi có lộ dữ liệu, ghi sai quyền, ghi trùng hoặc mất nội dung. Ghi kết quả vào [checklist chung](agent-workflow-extension-acceptance.md).

## Kết quả triển khai M1 ngày 12/12/2026

[Thiết kế trạng thái](../../reports/agent-conversation-m1-20261212/conversation-state-design.md) dùng V85/V86. Không cần migration. [Đối chiếu trước và sau](../../reports/agent-conversation-m1-20261212/baseline-comparison.md) giữ fixture M0. X10 từng dùng lỗi thêm thực đơn tạo draft thứ hai. Từ M1 phải xác minh tiền điều kiện có đúng hai draft, chạy thêm bằng yêu cầu tạo lịch mới rõ ràng và báo riêng. Không thay câu hoặc expected M0. [M2](../../reports/agent-conversation-m1-20261212/m2-implementation-handoff.md) tập trung phân biệt ý định, phủ định và chọn đúng đích.

## Cập nhật 12/12/2026 · M2

CV-06–08 đang IN_REVIEW. [Đối chiếu baseline](../../reports/agent-conversation-m2-20261212/baseline-comparison.md) tách kiểm thử parser khỏi replay Spring và dữ liệu giả lập. X8 cần CV-10 để chỉnh riêng buổi tập. CV-02 còn thiếu bằng chứng nguyên nhân generator lịch sử. CV-04 và CV-05 giữ IN_REVIEW vì chưa kiểm trọn vòng đời trên app và các trường hợp xung đột hồ sơ. Chưa mở provider thật.

## M3 · 12/12/2026

CV-09–11 ở IN_REVIEW. [Bằng chứng offline](../../reports/agent-conversation-m3-20261212/end-to-end-results.md) và [phần còn lại](../../reports/agent-conversation-m3-20261212/m4-implementation-handoff.md). CV-02, 04–08 giữ nguyên trạng thái. Chưa xác nhận lỗi lịch sử, model thật, recovery mọi trường hợp hoặc UAT.

## M3.1 · 12/12/2026

Hoàn thiện CV-09, CV-10 và CV-11 trong phạm vi 14 công việc. Giữ IN_REVIEW cho cả ba vì chưa có kết quả model thật, phục hồi ngày tập lỗi và kiểm thử thiết bị. CV-01 và CV-03 DONE. CV-02, CV-04 đến CV-08 giữ IN_REVIEW. CV-12 đến CV-14 TODO. Xem [triển khai](../../reports/agent-conversation-m3.1-20261212/implementation.md), [kết quả](../../reports/agent-conversation-m3.1-20261212/regression-results.md) và [điều kiện chuyển M4](../../reports/agent-conversation-m3.1-20261212/m4-implementation-handoff.md).

## M4.1 · CV-12 · 12/12/2026

CV-12 chuyển IN_REVIEW. Kiểm tra HTTP có JWT trên Spring cổng ngẫu nhiên và PostgreSQL Testcontainers, phân biệt kiểm thử bộ phân loại giả lập với đánh giá model. Giữ 14 công việc, CV-13 và CV-14 TODO. Xem [ma trận C01–C16](../../reports/agent-conversation-m4.1-20261212/acceptance-matrix-c01-c16.md), [báo cáo](../../reports/agent-conversation-m4.1-20261212/implementation.md) và [điều kiện CV-13](../../reports/agent-conversation-m4.1-20261212/cv13-implementation-handoff.md).

## M4.2A · Chuẩn bị CV-13 · 12/12/2026

CV-12 IN_REVIEW. CV-13 và CV-14 TODO. Adapter semantic có chế độ OpenAI tắt mặc định, kiểm thử Spring → FastAPI với transport giả, kiểm tra quota và replay DB chung. Cần duyệt QA, model, chi phí và thiết bị riêng. [Bàn giao M4.2B](../../reports/agent-conversation-m4.2a-20261212/m4.2b-implementation-handoff.md).

## M4.2B · 13/12/2026

CV-01 và CV-03 DONE, CV-02 và CV-04 đến CV-12 IN_REVIEW, CV-13 và CV-14 TODO. Chuẩn bị CV-13 với shadow tách biệt, kiểm soát quota QA, đối chiếu parser và kiểm thử offline. Chưa đổi model, chưa chạy trả phí hoặc Device UAT. [Bàn giao M4.2C](../../reports/agent-conversation-m4.2b-20261213/m4.2c-implementation-handoff.md).


## M4.2C · 13/12/2026

Rà nhãn độc lập, xác minh overhead, khóa phiên, giám sát quyền, sau đó xin duyệt riêng tối đa 3 request shadow. [Bằng chứng](../../reports/agent-conversation-m4.2c-20261213/implementation.md)

## M4.2D · 13/12/2026

CV-13 IN_REVIEW. Kiểm tra hợp nhất theo evidence, bận/rảnh, sửa sai, quyền và revision. Bước tiếp theo là review runner v3 và duyệt riêng ngân sách. [Bàn giao](../../reports/agent-conversation-m4.2d-20261213/implementation.md).


### 13/12/2026 · M4.2E · CV-13 IN_REVIEW

V4.1 B dừng tại QA45 do HTTP 400. Có 15 phản hồi chấm từng trường, 12 ca đủ context. Ưu tiên điều tra HTTP 400 bằng metadata an toàn, kiểm tra cách chấm scope, phủ định và trường thiếu trước khi mở rộng. Chưa triển khai ASSIST. [Báo cáo](../../reports/agent-conversation-m4.2e-v41-live-20261213/live-evaluation-summary.md).

## M4.2F · CV-13 IN_REVIEW · 13/12/2026

Tách hiểu câu, chọn đối tượng và quyền thực thi. Kiểm tra dữ kiện theo từng mệnh đề, không dùng cờ phủ định để xóa toàn bộ slot. [Bàn giao offline](../../reports\agent-conversation-m4.2f-20261213/next-implementation-handoff.md).

## M4.2G · CV-13 IN_REVIEW · 13/12/2026

Giữ Spring làm nguồn quyền. SHADOW chỉ quan sát, không dùng câu trả lời semantic để thực thi. Tách interactive test host khỏi API phục vụ ứng dụng. [Chi tiết](../../reports\agent-conversation-m4.2g-20261213/implementation.md).


## M4.2H · 13/12/2026 · CV-13 IN_REVIEW

Tiếp tục resolver từng đích, provenance từng trường và kiểm cạnh tranh khi ghi. Chưa mở ASSIST. [Bằng chứng](../../reports/agent-conversation-m4.2h-20261213/implementation.md).


## M4.2I-A · 13/12/2026 · CV-13 IN_REVIEW

QA standalone có source set riêng, dùng loopback và DB tạm. Tiếp tục kiểm payload đầy đủ, SLA và giao dịch theo subject. [Bằng chứng](../../reports/agent-conversation-m4.2ia-20261213/implementation.md).


## M4.2I-B · 13/12/2026 · CV-13 IN_REVIEW

Bổ sung kiểm tương thích Responses, kiểm crash trước dispatch và xuất bốn chiến lược cùng mẫu trước khi xin duyệt. [Bằng chứng](../../reports/agent-conversation-m4.2ib-20261213/implementation.md).


## M4.2I-C · 13/12/2026 · CV-13 IN_REVIEW

Giữ manifest khóa, chạy preflight trước khi xin duyệt. Chỉ sau phê duyệt mới chạy live một lần. Tách quyền kết nối Mobile QA. [Bàn giao](../../reports/agent-conversation-m4.2ic-20261213/implementation.md).

## cv13-m42ic · STOPPED · CV-13 IN_REVIEW

Ưu tiên chẩn đoán stage generation và kết nối một thiết bị với fake sau duyệt riêng. [Bằng chứng](../../reports/agent-conversation-m4.2ic-20261213/live/live-evaluation-summary.md).

## M4.2I-C Recovery · 13/12/2026 · CV-13 IN_REVIEW

Chỉ xin duyệt mới cho IB01, trần 0,0033 USD. Nếu được duyệt, xác minh lại manifest, ghi diagnostics và dừng sau một cặp request. [Bàn giao](../../reports/agent-conversation-m4.2ic-recovery-20261213/implementation.md).

## IB01 Recovery live · 13/12/2026 · CV-13 IN_REVIEW

Cần tách lỗi Proposal → Result và guard semantic offline trước khi xem xét phê duyệt tiếp. [Bằng chứng](../../reports/agent-conversation-m4.2ic-recovery-20261213/live/ib01-recovery-live-result.md).


## CV-13 • M4.2I-C Recovery 2 • 13/12/2026

IN_REVIEW. QA offline đã kiểm tra mapping, PARTIAL và cầu nối Spring riêng. IB01 A–V có 13 VALID, 5 PARTIAL và 4 REJECTED theo policy. Live chưa chạy, chờ duyệt riêng IB01. [Bàn giao](../../reports/agent-conversation-m4.2ic-recovery2-20261213/next-implementation-handoff.md).

## CV-13 • Recovery 2 live IB01 • 13/12/2026

IN_REVIEW. Phiên đã khóa sau 2 POST, STOP_PARTIAL. CREATE đúng, giữ GAIN, HOME và 3 buổi/tuần. Spring replay thiếu 35 ngày dù parser có. Chặn IB02–20, ưu tiên sửa merge offline. [Bàn giao live](../../reports/agent-conversation-m4.2ic-recovery2-20261213/live/next-implementation-handoff.md).

## M4.2I-D • Hybrid • 13/12/2026

CV-13 IN_REVIEW. Replay offline giữ PARTIAL và khôi phục 35 ngày từ PlanTime. Candidate f97fe42da96a qua chuỗi 7 lượt và A–H. IB02–IB20 chưa chạy, cần phê duyệt mới. [Bàn giao](../../reports/agent-conversation-m4.2id-20261213/next-implementation-handoff.md).

## CV-13 • M4.2I-D live • 13/12/2026

IN_REVIEW. Dừng IB02 PARTIAL, 1/19, ledger sealed. IB03–20 NOT_RUN. Ưu tiên kiểm tra offline days, diet và ASK. M4.3 fake có điều kiện. [Bàn giao](../../reports/agent-conversation-m4.2id-20261213/live/next-implementation-handoff.md).


## M4.3A · 13/12/2026 · CV-13 IN_REVIEW

Tiếp theo kiểm tra A–L trên điện thoại USB được cấp quyền. Giữ fake provider và preview. [Bàn giao M4.3A](../../reports/agent-conversation-m4.3a-20261213/implementation.md)


## M4.3B · 13/12/2026 · CV-13 IN_REVIEW

Hoàn tất UAT A–R, multi-draft, revision race và kiểm soát generation trước live. [Chi tiết](../../reports/agent-conversation-m4.3b-20261213/next-implementation-handoff.md)

## M4.3C · 13/12/2026

CV-13 IN_REVIEW. Giữ đối chứng B và hoàn tất UAT riêng của C. Chỉ thử một ca 7 ngày sau phê duyệt manifest, không mở rộng tự động. [Bàn giao](../../reports/agent-conversation-m4.3c-20261213/handoff.md)
