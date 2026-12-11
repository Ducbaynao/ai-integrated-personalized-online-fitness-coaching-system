# Đặc tả mở rộng agent theo workflow

**Dự án:** HỆ THỐNG HUẤN LUYỆN THỂ HÌNH TRỰC TUYẾN ĐƯỢC CÁ NHÂN HÓA TÍCH HỢP TRÍ TUỆ NHÂN TẠO  
**Phiên bản:** 1.0 · **Ngày:** 07/12/2026 (Asia/Ho_Chi_Minh)  
**Trạng thái:** Đã ghi nhận yêu cầu chủ dự án; thiết kế kỹ thuật đề xuất; chưa triển khai phần mở rộng.

Phần mở rộng này nằm ngoài giới hạn phát hành Phase 2–4 ban đầu. Yêu cầu mới cho phép lập kế hoạch các chức năng dưới đây, không biến các giới hạn cũ về thời lượng giáo án thành giới hạn của bản mở rộng. Các invariant về quyền, dữ liệu, lịch sử và quyết định của con người vẫn giữ nguyên. Không đánh dấu toàn bộ thiết kế kỹ thuật, lựa chọn còn mở hoặc chất lượng sản phẩm là đã được phê duyệt.

Đọc tiếp [roadmap](../07-development/agent-workflow-extension-roadmap.md), cập nhật [tiến độ](../07-development/agent-workflow-extension-progress.md), kiểm chứng theo [nghiệm thu](../07-development/agent-workflow-extension-acceptance.md). Đây là bộ theo dõi riêng; [roadmap agent cũ](agent-upgrade-roadmap.md) và [tracker cũ](../07-development/agent-upgrade-progress.md) giữ nguyên giá trị lịch sử.

## 1. Yêu cầu đã thống nhất

| ID | Yêu cầu của chủ dự án |
|---|---|
| WF-D01 | Xây theo workflow; dùng code cho phần xác định được, chỉ gọi LLM khi cần hiểu ảnh, hiểu yêu cầu phức tạp hoặc tạo đề xuất. |
| WF-D02 | Nhận diện bài tập cả trong và ngoài thư viện. Người dùng và agent không được thêm bài mới vào thư viện. Bài ngoài thư viện dùng dòng bài tự nhập đã có trong lập kế hoạch. |
| WF-D03 | Nhận diện ảnh và đề xuất giáo án dùng chung workflow; có thể hỏi tên bài, thêm bài đó vào ngày cụ thể hoặc yêu cầu giáo án nhiều ngày có bài trong ảnh. |
| WF-D04 | Agent chỉ đề xuất. Người dùng xem, sửa, chấp nhận thì giáo án được lưu vào kho; không tự sửa lịch đang sử dụng. Áp dụng từ kho là hành động riêng. |
| WF-D05 | Khi bổ sung bài vào một ngày: có đúng bài rồi thì không thêm trùng; chưa có thì bổ sung. Giữ nguyên bài khác, bữa ăn và các ngày khác trong bản sao lịch nguồn. |
| WF-D06 | Đọc ảnh InBody, hiển thị bản nháp cho người dùng sửa. Chỉ ghi InBody sau khi người dùng xác nhận. |
| WF-D07 | Ngày tương đối phải dựa trên ngày hiện tại thực tế theo múi giờ người dùng; hỗ trợ ngày cụ thể và khoảng thời gian có mốc bắt đầu. Khoảng không nêu mốc bắt đầu theo ngày mùng 1, nhưng tháng nào còn mở. |
| WF-D08 | Đề xuất giáo án cá nhân hóa theo chỉ số cơ thể, mục tiêu và dữ liệu được phép; hỗ trợ thời lượng người dùng yêu cầu như 1 tuần, 10 ngày, nửa tháng, 1 tháng và có thể kèm dinh dưỡng. |

Chủ dự án nêu các yêu cầu trong cuộc trao đổi lập kế hoạch ngày 07/12/2026. Việc chọn FastAPI hiện tại, định dạng dữ liệu và các bước kỹ thuật dưới đây là phương án triển khai đề xuất, không phải chức năng đã có.

## 2. Điểm cần quyết định trước phần triển khai phụ thuộc

| ID | Câu hỏi | Đề xuất để lựa chọn | Phần phụ thuộc |
|---|---|---|---|
| WF-O01 | “10 ngày”, “1 tháng” mặc định mùng 1 tháng hiện tại hay tháng kế tiếp? | Hiển thị tháng cần chọn khi chưa có quy tắc được chốt; không âm thầm chọn. | Mặc định của date resolver; các cách nói có mốc rõ vẫn làm được. |
| WF-O02 | Dinh dưỡng chỉ dựa trên target hiện có, hay sinh target calories/macros mới và thực đơn từng ngày? | Tách gợi ý theo target hiện có với đề xuất target mới; target mới cần quyết định riêng. | Phạm vi milestone dinh dưỡng và hợp đồng xác nhận target. |
| WF-O03 | “Nửa tháng” là 15 ngày liên tiếp hay nửa đầu/nửa sau tháng lịch? | Đề xuất 15 ngày liên tiếp kể từ mốc đã xác định, chờ chốt. | Cụm “nửa tháng”; không chặn thời lượng rõ 15 ngày. |
| WF-O04 | “1 tháng từ ngày 31” kết thúc thế nào khi tháng sau thiếu ngày tương ứng? | Đề xuất dùng phép cộng tháng có clamp ngày cuối tháng; khoảng ngày lưu dạng đầu đóng/cuối mở. UI hiển thị ngày cuối thực tế được bao gồm. | Semantics tháng tương đối; phải có ví dụ trong contract. |
| WF-O05 | Giới hạn thời lượng, lượt model, tokens, retry, kích thước ảnh và ngân sách thử thật? | Đo baseline rồi đặt cấu hình hữu hạn; không tự nâng giới hạn hiện có. | Load/cost acceptance và phát hành. |

Các điểm mở không chặn làm inventory, hợp đồng nền, lưu nháp, kiểm quyền, xử lý ngày rõ hoặc merge lịch. Owner/reviewer và lịch triển khai được phân công trong tracker; không suy từ vai trò sản phẩm.

## 3. Baseline quan sát trong source

Đây là code inspection phục vụ kế hoạch, không phải xác minh runtime hay kết quả test mới.

| Thành phần | Nguồn | Cần bổ sung |
|---|---|---|
| Agent tự viết, API nội bộ | [loop.py](../../services/ai-service/app/agent/loop.py), [schemas.py](../../services/ai-service/app/agent/schemas.py), [internal_agent.py](../../services/ai-service/app/api/routes/internal_agent.py) | Router workflow, context có cấu trúc, resume/edit draft; giữ budget/cancel. |
| Vision danh sách mở | [exercise_image_vision.py](../../services/ai-service/app/services/exercise_image_vision.py) | Khớp thư viện, tái sử dụng kết quả có quyền và chuyển kết quả sang bản nháp. |
| Hội thoại qua Spring | [AiAgentConversationService.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/ai/application/service/AiAgentConversationService.java) | Cấp thời gian tin cậy, snapshot context, gắn workflow/draft với actor và conversation. |
| Planner có CATALOG và CUSTOM | [MonthlyPlannerService.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/workout/application/service/MonthlyPlannerService.java) | CUSTOM không có catalog ID. Mẫu đang giới hạn 30 ngày; cần mở rộng để lưu ngày 31, mốc ngày và nhiều tháng. |
| API kho/lịch | [monthlyPlannerApi.ts](../../apps/mobile/src/services/monthlyPlannerApi.ts) | Lưu bản nháp được duyệt thành template; không gọi saveMonth/saveCalendars/apply từ Accept. |
| InBody 92 trường và lưu phiên bản | [inbodySchema.ts](../../apps/mobile/src/features/measurements/inbodySchema.ts), [InbodyReportService.java](../../services/backend/src/main/java/com/fitnesscoaching/platform/modules/measurement/InbodyReportService.java) | Đọc ảnh theo schema, sửa nháp, provenance và xác nhận. Report lưu riêng chưa tự thành measurement được Progress Engine sử dụng. |
| Generator F02 hiện giới hạn 1 tuần | [f02_schemas.py](../../services/ai-service/app/schemas/f02_schemas.py) | Không chỉ tăng giới hạn số tuần; cần hợp đồng ngày, context, validator và kho tương ứng. |

Trước khi triển khai, đọc lại source/contracts/Flyway và `git status`; workspace có thay đổi từ công việc khác. Không lấy số test trong tracker cũ làm bằng chứng bản mở rộng.

## 4. Kiến trúc và phân chia code với LLM

Giữ Mobile → Spring Boot → FastAPI. Spring kiểm quyền, chọn context, quản lý draft/decision và ghi qua domain commands. FastAPI xử lý workflow AI và trả dữ liệu có cấu trúc. Không cho LLM chọn actor, truy cập DB tự do hoặc gọi tool ghi nghiệp vụ.

```mermaid
flowchart TD
    U[Người dùng] --> B[Spring xác thực và cấp context thời gian]
    B --> R[Router và workflow]
    R --> D[Code xử lý ngày và lấy dữ liệu]
    D --> V{Có ảnh hoặc cần suy luận?}
    V -->|Có| L[LLM đọc ảnh hoặc tạo nội dung]
    V -->|Không| C[Code tạo hoặc sửa bản nháp]
    L --> C
    C --> K[Kiểm tra schema và nghiệp vụ]
    K --> P[Người dùng xem và sửa]
    P --> A{Xác nhận rõ ràng}
    A -->|Giáo án| T[Lưu vào kho giáo án]
    A -->|InBody| I[Lưu phiên bản InBody]
    T --> X[Người dùng tự chọn áp dụng qua luồng riêng]
```

| Bước | Cách thực hiện |
|---|---|
| Nhận biết lựa chọn UI, xác nhận, hủy, sửa ngày rõ | Code; không gọi LLM. |
| Intent/date câu thông dụng | Parser bằng code; không chắc thì hỏi hoặc dùng một lần phân tích cấu trúc, sau đó validate. |
| Đọc ảnh bài tập/InBody | Vision/LLM, output theo schema; ảnh không đủ bằng chứng thì hỏi lại. |
| Tìm bài | ID/alias/chuẩn hóa tên bằng code trước; không gộp biến thể bằng đoán tên. Kết quả mơ hồ yêu cầu chọn. |
| Cá nhân hóa giáo án và giải thích | LLM với context tối thiểu, source references, missing data; rule engine kiểm lại. |
| Merge ngày, dedup, đổi đơn vị, tổng dinh dưỡng, phân trang | Code. |
| Save/Accept/Reject, audit, version/idempotency | Spring/domain code; không cần LLM. |

Không cần thay framework để thực hiện kế hoạch này. Nếu sau này chọn LangGraph thì phải có lý do cụ thể về resume/điều phối, so sánh với workflow hiện tại và giữ nguyên hợp đồng nghiệp vụ.

## 5. Hợp đồng và trạng thái đề xuất

Các tên dưới đây là thiết kế dự kiến; phải đối chiếu hợp đồng thực tế tại WF-02, chưa phải API/enum tồn tại.

- `TimeContext`: serverNow, timezone tài khoản, localToday, quy tắc tuần. Lưu snapshot thời gian khi tạo yêu cầu; retry không tính lại “ngày mai” sau nửa đêm.
- `ResolvedPeriod`: startDate, endExclusive, biểu thức gốc, quy tắc đã dùng, thông tin cần hỏi. UI hiển thị ngày đầu và ngày cuối bao gồm, cùng timezone.
- `ExerciseReference`: CATALOG với ID hợp lệ hoặc CUSTOM với tên/biến thể do người dùng kiểm tra, không bịa ID. Gắn media/result reference khi xuất phát từ ảnh.
- `Draft`: draftId, actor/subject/conversation, loại, revision, sourceVersions, period, payload, lời giải thích, missingData, references và trạng thái. Media lưu object storage, không nhúng ảnh base64 vào state dài hạn.
- `Decision`: draftId + revision + commandKey + hành động xác nhận rõ. Không để LLM tự sinh quyết định của người dùng. Sửa nháp tạo revision mới; xác nhận revision cũ bị conflict.
- Kết quả lưu có receipt và reference tới template/InBody version đã tạo. Retry cùng command/body trả kết quả cũ, khác body cùng key bị từ chối.

Luồng trạng thái dự kiến: `NEEDS_INPUT → DRAFT_READY → SAVED_TO_LIBRARY` hoặc `INBODY_SAVED`; có nhánh `REJECTED`, `CANCELLED`, `FAILED`. Đây là trạng thái workflow, không thay enum AI Run/Recommendation. Rà soát ánh xạ trước migration; lỗi provider không biến thành một draft hợp lệ.

Draft/context cần khôi phục từ PostgreSQL sau restart, giới hạn theo actor/capability/conversation và có retention/erasure. Redis nếu dùng chỉ là cache. Đồng ý trong chat chỉ xử lý khi gắn được đúng draft/revision; “đồng ý” mơ hồ không lưu. UI nút xác nhận là đường đi xác định được.

## 6. Workflow giáo án

### 6.1 Nhận diện và tiếp tục hội thoại

Chỉ hỏi tên bài thì trả nhận diện, không tạo template. Lưu kết quả có cấu trúc để hiểu “bài này” ở lượt sau. Khi có nhiều ảnh/bài, hỏi rõ bài nào. Không suy từ ảnh ra số rep, mức tạ hoặc buổi tập đã hoàn thành.

Không khớp thư viện vẫn có thể tạo CUSTOM trong nháp sau khi tên được người dùng kiểm tra. Không có nhánh tạo bài mới vào thư viện. Kết quả mờ/ASK không tự chuyển thành CUSTOM có vẻ chắc chắn.

### 6.2 Bổ sung một bài vào một ngày

1. Xác định lịch/template nguồn và version. Nếu có nhiều nguồn hoặc chưa có nguồn, hỏi chọn nguồn hay tạo bản mới; không đoán “lịch hiện tại”.
2. Sao chép nội dung nguồn thành draft, giữ định danh ngày và item.
3. Xác định ngày đích và bài/biến thể. Với CATALOG dedup bằng ID thích hợp; CUSTOM bằng tên/alias/biến thể đã xác nhận. Không coi mọi bài có chữ squat là một bài.
4. Đã có đúng bài thì no-op và thông báo. Chưa có thì thêm; thiếu giờ/thông số bắt buộc của kho thì hỏi, không bịa từ ảnh.
5. Diff chỉ có mục được yêu cầu; giữ nguyên bài, bữa ăn, thông số và ngày khác, kể cả ngày trống. Nếu cần mở rộng khoảng ngày thì phải hiển thị rõ.
6. Người dùng xem/sửa/xác nhận; lưu template. Không gọi API áp dụng hay sửa lịch hoạt động. Trường hợp không thay đổi không tạo thêm template âm thầm.

### 6.3 Tạo giáo án theo khoảng thời gian

Phân biệt intent CREATE mới với PATCH bổ sung; không dùng generator toàn lịch để làm một thay đổi nhỏ. Kết hợp bài từ ảnh nếu có, mục tiêu, chỉ số đã được kiểm tra, lịch sử và continuity, thiết bị, trình độ, lịch rảnh và target dinh dưỡng được phép.

Chỉ đưa context cần thiết. Dữ liệu thiếu là unknown; hỏi thiếu dữ liệu bắt buộc, nêu giới hạn của phần tùy chọn. Không suy tiến bộ thành phần cơ thể từ cân nặng đơn lẻ. Tái sử dụng quy tắc kiểm thiết bị, hồi phục và gián đoạn luyện tập.

Lưu theo ngày cụ thể/range có mốc; thiết kế kho cần tương thích mẫu cũ 30 ngày và hành vi Apply hiện có. Phải chốt mapping khi áp dụng template sang tháng khác để không làm mất ngày hoặc thay nhầm lịch. Lưu vào kho không biến kế hoạch thành Actual Workout hay executable occurrence.

Trong HUMAN_COACH có thể chuẩn bị/lưu bản nháp riêng khi được phép; hành động áp dụng sau đó vẫn phải qua authority của Trainer theo coaching context. Không cấp cho Student quyền sửa plan do PT quản lý thông qua workflow mới.

## 7. Workflow InBody

Đọc ảnh theo schema dùng chung, map đúng trường/đơn vị/ngày đo; trường không rõ để trống và gắn cảnh báo. Không tự suy ngày đo bằng ngày upload. UI hiển thị dữ liệu đọc được, thay đổi so với bản lưu và giá trị người dùng sửa.

Trước lưu, phân biệt rõ cập nhật phiếu hiện tại hay tạo phiên bản phiếu mới. Thiếu trường trên ảnh không mặc nhiên xóa trường cũ; nếu khác ngày đo không được ghép số liệu hai phiếu thành một phiếu. Đây là lựa chọn phải thể hiện trên UI và contract, không tự merge toàn bộ report.

Xác nhận qua InBody domain command, kiểm owner, draft revision, expectedVersion, schema và commandKey. Giữ ảnh nguồn/reference, thời điểm nhập và phần người dùng sửa trong provenance có kiểm soát quyền. Không phát tán tên/ID in trên phiếu vào prompt khi không cần.

InBody report và Measurement time-series là hai nguồn khác nhau trong code hiện tại. Muốn dùng cho cá nhân hóa phải qua mapping/normalization/quality đã kiểm chứng và cổng domain; không tự ghi đè Current Value hoặc tạo measurement trùng. Giá trị thiếu/suspect không được dùng như số 0 hay chỉ số hiện tại hợp lệ.

## 8. Dinh dưỡng và giới hạn quyền

Gợi ý bữa ăn trong giáo án là kế hoạch, không phải Food Log. Calories/macros tính bằng code từ Food DB và khẩu phần xác định; chưa khớp được thực phẩm thì hiển thị giới hạn, không coi số LLM là dữ liệu chuẩn.

Target hiện có có version/effective period và scope. Nếu WF-O02 chọn sinh target mới, xây đề xuất riêng cho Student xác nhận; chấp nhận giáo án không tự kích hoạt target. Không chẩn đoán hoặc thiết kế chế độ điều trị từ phiếu InBody. Các quyền nutrition của Trainer phải kiểm riêng.

## 9. Credit, độ tin cậy và vận hành

- Không gọi LLM khi cộng ngày, dedup, merge, xác nhận lưu, tính tổng hoặc định dạng kết quả đã có.
- Reuse kết quả đọc ảnh khi cùng chủ thể, quyền, hash ảnh và version model/prompt/schema; kiểm lại quyền mỗi lần dùng. Cache không vượt account, capability hoặc consent scope.
- Giáo án dài có thể sinh cấu trúc tuần và ngoại lệ rồi code triển khai ngày, nhưng phải kiểm từng ngày và không áp tuần lặp máy móc khi cần progression/recovery.
- Ghi model calls, input/output tokens, provider cost khi có giá, latency, cache hit, retry và fallback reason theo workflow step. Không suy chi phí thật từ token khi chưa có giá/model version.
- Giữ budget, deadline, cancellation và retry hữu hạn. Hết budget thì trả trạng thái rõ, không âm thầm tạo nội dung giả hoặc lưu nháp chưa qua kiểm tra.
- Các live calls có tính phí tuân theo ngân sách/ủy quyền của phiên triển khai; kế hoạch này không tự khởi chạy paid evaluation.
- Feature flag riêng từng workflow; rollback bằng tắt entry point mới, bảo toàn template/InBody đã lưu. Không sửa/xóa lịch sử để rollback.

## 10. Điều kiện hoàn tất

Đóng các gate theo [nghiệm thu](../07-development/agent-workflow-extension-acceptance.md), có evidence riêng cho deterministic tests, model quality, UAT thiết bị thật và vận hành. Tạo tài liệu hoặc có code chưa đủ để báo tính năng DONE. Phiên lập kế hoạch chỉ tạo tài liệu, không đổi Git, DB, model đang dùng hoặc triển khai môi trường.
