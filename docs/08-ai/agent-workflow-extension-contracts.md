# Hợp đồng kỹ thuật mở rộng agent theo workflow (WF-02)

**Ngày:** 07/12/2026 (UTC+7) · **Cập nhật review:** 08/12/2026 · **Task:** WF-02 (Milestone WF-M0)  
**Trạng thái:** `IN_REVIEW` (thiết kế đề xuất, chưa triển khai, chưa được chủ dự án phê duyệt cuối).  
**Tài liệu liên quan:** [Đặc tả](agent-workflow-extension-spec.md) · [Roadmap](../07-development/agent-workflow-extension-roadmap.md) · [Inventory (WF-01)](../07-development/agent-workflow-extension-inventory.md) · [Tiến độ](../07-development/agent-workflow-extension-progress.md) · [Nghiệm thu](../07-development/agent-workflow-extension-acceptance.md)

> **Lưu ý phạm vi:** Mọi giá trị mẫu về TTL (`7 ngày`), tên model (`gpt-4.1-mini-2025-04-14`), và số migration (`V84+`) trong tài liệu này chỉ là **ví dụ minh họa / dự kiến**, không phải quyết định production đã chốt (`WF-O05` còn `OPEN`; số migration thực tế phải kiểm tra lại tại thời điểm triển khai).

---

## 1. Phạm vi và Source References

Tài liệu này định nghĩa hợp đồng kỹ thuật (schemas, API công khai/nội bộ, state machine, ownership, persistence và transaction) cho 4 workflow mở rộng, **không** thay đổi code chức năng, Flyway migrations hay executable contracts hiện tại.

### Source references đã đối chiếu
- **Spring AI & Conversation:** `AiAgentConversationController.java`, `AiAgentConversationService.java`, `AgentWorkflowRouter.java`, `WorkflowRouterModels.java`, `WorkflowIntentFallbackClassifier.java`, `AiWorkflowDraftController.java`, `AiWorkflowDraftService.java`, `AiWorkflowDraftModels.java`, `AiWorkflowCommandService.java`, `AiWorkflowCommandModels.java`, `WorkflowAcceptHandler.java`, `AiWorkflowException.java`, `AiWorkflowErasure.java`, `AiWorkflowErasureService.java`, `AiWorkflowMediaReferenceService.java`, `AgentToolGatewayService.java`, `InternalAgentToolController.java`, `AiExerciseImageMediaController.java`, `AiWorkoutAdjustmentController.java`.
- **FastAPI AI Service:** `services/ai-service/app/agent/{schemas.py, loop.py, model_adapter.py, tools.py}`, `services/ai-service/app/api/routes/internal_agent.py`, `services/ai-service/app/services/exercise_image_vision.py`, `services/ai-service/app/schemas/f02_schemas.py`.
- **Domain Kho giáo án & InBody:** `MonthlyPlannerController.java`, `MonthlyPlannerService.java`, `InbodyReportController.java`, `InbodyReportService.java`, `services/backend/src/main/resources/inbody-field-schema.json` (94 định nghĩa trường hiện hành; comment `"92 fields"` trong `inbodySchema.ts` là mốc baseline lịch sử), `apps/mobile/src/features/measurements/inbodySchema.ts`, `apps/mobile/src/services/{aiAgentApi.ts, monthlyPlannerApi.ts}`.
- **Flyway hiện hành:** `V67__ai_agent_conversations.sql`, `V70__ai_exercise_image_media_binding.sql`, `V73__profile_caption_and_saved_inbody.sql`, `V78__monthly_planner_library.sql`, `V84__ai_conversation_turn_time_context.sql` (WF-05), `V85__ai_workflow_drafts_and_context.sql` (WF-07), `V86__ai_workflow_command_receipts.sql` (WF-08), `V87__monthly_planner_dated_range.sql` (WF-14; Flyway hiện tại tới `V87`).

---

## 2. Định nghĩa 4 Workflow mục tiêu

| Workflow (`workflowType`) | Mục đích | Đầu vào chính | Đầu ra (chỉ là đề xuất/nháp) | Hành động xác nhận đích |
|---|---|---|---|---|
| `EXERCISE_IDENTIFY` | Nhận diện bài tập từ ảnh (trong hoặc ngoài thư viện) và lưu ngữ cảnh có cấu trúc để dùng ở lượt sau ("bài này"). | `mediaId` + câu hỏi người dùng | `RecognitionContextItem` + `ExerciseReference` (hoặc câu hỏi làm rõ `ASK`) | Không tạo template hay lịch; không có bước Accept ghi domain. |
| `PLAN_DAY_PATCH` | Bổ sung một bài (từ ảnh trước hoặc tên bài) vào một ngày cụ thể của bản nháp giáo án. | `ExerciseReference` (hoặc `mediaId`), ngày đích, nguồn template/lịch | `WorkflowDraft` loại `PLAN_DAY_PATCH` kèm diff, phát hiện trùng (no-op) | `ACCEPT` → lưu thành template trong kho (`monthly_planner_templates`); **không** gọi `saveMonth`/`saveCalendars`/`apply`. |
| `PLAN_RANGE_CREATE` | Đề xuất giáo án cá nhân hóa theo khoảng thời gian (7/10/15 ngày, 1 tháng...), có thể kèm ràng buộc bài từ ảnh và dinh dưỡng. | Mục tiêu, chỉ số hợp lệ, continuity, thiết bị, lịch rảnh, `ResolvedPeriod`, tùy chọn bài từ ảnh | `WorkflowDraft` loại `PLAN_RANGE_CREATE` đã qua validator từng ngày | `ACCEPT` → lưu thành template trong kho (giao diện chi tiết do WF-03 chốt); **không** kích hoạt lịch đang dùng. |
| `INBODY_EXTRACT` | Đọc ảnh phiếu InBody theo schema `inbody-field-schema.json`, hiển thị bản nháp cho người dùng kiểm/sửa. | `mediaId` phiếu InBody + chế độ phiếu (`INBODY_NEW_VERSION` / `INBODY_UPDATE_SAME_DATE`) | `WorkflowDraft` loại `INBODY_EXTRACT` kèm cảnh báo trường mờ/thiếu và diff | `ACCEPT` (Confirm) → ghi `InbodyReportService` qua domain command; chưa Confirm thì InBody thật không đổi. |

---

## 3. Schema và Định nghĩa dữ liệu có cấu trúc

### 3.1 `TimeContext` (do Spring Boot cấp)
Spring Boot tạo `TimeContext` từ `Clock` (có thể inject khi test) và múi giờ tài khoản (`User.timezone`, fallback `Asia/Ho_Chi_Minh`).
- **Hiện trạng triển khai (WF-05):** `AgentTimeContextResolver` tạo `AgentTimeContext`, lưu snapshot vào `fitness.ai_conversation_turns.time_context_json` (`V84__ai_conversation_turn_time_context.sql`) và truyền qua `AgentRunBinding.timeContext` (kèm `coachingMode` từ `CurrentCoachingContextQuery`) tới FastAPI `TimeContext` validator.
- **Tương thích legacy & Xử lý snapshot lỗi:** Turn cũ trước `V84` có SQL `NULL` trong `time_context_json` được giữ là `null` (tương thích có chủ đích, không backfill bằng ngày hiện tại). Ngược lại, giá trị không-null nhưng sai JSON/thiếu trường/sai `ZoneId`/`DayOfWeek`/`frozenAt > serverNow`/`localToday` không khớp sẽ fail-closed với `CORRUPT_TIME_CONTEXT` (`IllegalStateException`), không âm thầm chuyển thành `null` hay thay bằng thời gian hiện tại.
- **Retry cùng thao tác** (cùng `operationKey` / `commandKey`): **giữ nguyên `TimeContext` đã đóng băng (`frozenAt`)** của request/draft ban đầu, để `"ngày mai"` không tự dịch khi retry qua nửa đêm.
- **Yêu cầu sửa mới** (ví dụ lượt chat mới `"đổi sang ngày mai"`): cấp `TimeContext` mới tại thời điểm yêu cầu mới, chỉ áp dụng cho ngày được yêu cầu sửa và **không** âm thầm dịch chuyển các ngày đã chốt khác trong bản nháp.

```json
{
  "serverNow": "2026-12-07T16:30:00Z",
  "timezone": "Asia/Ho_Chi_Minh",
  "localToday": "2026-12-07",
  "weekStartsOn": "MONDAY",
  "frozenAt": "2026-12-07T16:30:00Z"
}
```

### 3.2 `IntentClassification` & `ResolvedPeriod`
- **Single Source of Truth tại Spring Boot (`AgentDateResolver`, WF-06):** Parser ngày chạy thuần bằng code trong Spring (`0` LLM calls), sử dụng `AgentTimeContext` (`localToday`, `timezone`, `weekStartsOn`).
  - **Gate intent lập lịch (`isSchedulingIntent`):** Chỉ áp dụng date clarification/blocking khi phát hiện ý định lập/sửa lịch hoặc bổ sung bài vào ngày. Các câu hỏi kiến thức hoặc nhận diện ảnh có ngày/thời lượng mô tả (như *"Nghỉ 3 ngày có mất cơ không?"*, *"Tôi đã tập được 10 ngày..."*, *"Đây là ảnh chụp ngày 10/12, bài này tên gì?"*) không bị chặn bởi date clarification và đi tiếp luồng hỏi đáp/ảnh bình thường.
  - **Biểu thức hỗ trợ trực tiếp (`RESOLVED`):** `"hôm nay"`, `"ngày mai"`, `"ngày kia"`, ngày đầy đủ `DD/MM/YYYY` / `YYYY-MM-DD`, `"N ngày [kể] từ hôm nay / ngày mai / ngày kia / [ngày] DD/MM/YYYY / YYYY-MM-DD"`, và thứ trong tuần (`"thứ Sáu tuần sau"`, `"Chủ Nhật tuần sau"`, `"tuần này"`, `"tuần tới"` theo `weekStartsOn`). Khi `RESOLVED`, Spring truyền `resolvedPeriod` qua `AgentRunBinding.resolvedPeriod` tới FastAPI.
  - **Chống parse sót phần (`UNSUPPORTED_COMPOUND_PERIOD`):** Ưu tiên nhận diện toàn cụm trước thành phần con; nếu còn thời lượng hoặc mốc chưa tiêu thụ (như `"2 tuần từ ngày mai"`, `"10 ngày từ thứ Sáu tuần sau"`), tuyệt đối không rút gọn thành `RESOLVED` 1 ngày mà trả `NEEDS_CLARIFICATION`.
  - **Biểu thức cần hỏi lại (`NEEDS_CLARIFICATION`, short-circuit `0` LLM calls khi thuộc intent lập lịch):** `"N ngày"` / `"N tháng"` thiếu mốc (`WF-O01`), `"nửa tháng"` (`WF-O03`), `"N tháng từ ngày 31"` khi tháng sau thiếu ngày (`WF-O04`), ngày thiếu năm (`10/12`), nhiều mốc mâu thuẫn, hoặc thiếu `TimeContext` cho ngày tương đối.
  - **Biểu thức không hợp lệ (`INVALID`, `0` LLM calls khi thuộc intent lập lịch):** ngày không tồn tại (`31/02/2026`, `29/02/2027`), thời lượng `<= 0`.
  - **Câu không chứa mốc ngày (`NO_DATE_EXPRESSION`):** các con số tập luyện (`"3 hiệp, 10 lần, 20kg"`) hoặc câu hỏi kiến thức/ảnh đi qua luồng bình thường.
- **Router code-first:** Lựa chọn UI, xác nhận, hủy, sửa ngày tường minh hoặc cụm ngày chuẩn được parse bằng code (`0` LLM calls). Chỉ gọi LLM khi câu phức tạp hoặc không parse được, sau đó **bắt buộc** validate lại bằng code.

```json
{
  "status": "RESOLVED",
  "startDate": "2026-12-08",
  "endExclusive": "2026-12-09",
  "inclusiveEndDate": "2026-12-08",
  "totalDays": 1,
  "rawExpression": "ngày mai",
  "resolutionRule": "RELATIVE_TOMORROW_FROM_LOCAL_TODAY",
  "clarificationReason": null,
  "clarificationOptions": []
}
```

### 3.3 `ExerciseReference` (`CATALOG` vs `CUSTOM` — WF-11)
- Không cho phép agent hoặc người dùng thêm bài mới vào thư viện (`ExerciseCatalog`).
- `ExerciseCatalogMatcherService` chạy code-first (`0` LLM/Vision calls) qua `ExerciseCatalogUseCase.search` (giới hạn trang, không scan toàn bộ catalog) và `getDetail(UUID)`:
  - **Trạng thái:** `MATCHED` (1 khớp chính xác/ID/alias có kiểm soát và tối đa 1 biến thể hoạt động), `AMBIGUOUS` (nhiều biến thể hoặc ứng viên tương đồng an toàn biến thể, kèm fallback `CUSTOM`), `UNMATCHED` (không có ứng viên phù hợp → đề xuất `CUSTOM` với `confirmationState = PENDING_CUSTOM_CONFIRMATION`, chưa phải `USER_CONFIRMED_CUSTOM`), `NEEDS_INPUT` (khi recognition là `ASK`/`OUT_OF_SCOPE` hoặc thiếu tên bài), `ERROR` (`WF_CATALOG_UNAVAILABLE` khi catalog lỗi/không khả dụng — tách biệt hoàn toàn với `UNMATCHED`).
  - Chuẩn hóa chữ hoa/thường, khoảng trắng, dấu câu, bỏ dấu tiếng Việt nhưng **giữ nguyên từ khóa biến thể/thiết bị/tư thế** (`bulgarian`, `split`, `dumbbell`, `barbell`, `incline`, ...); `"Squat"` không bao giờ gộp với `"Bulgarian Split Squat"`.
  - Khi người dùng chỉ hỏi tên bài (`EXERCISE_IDENTIFY`), không tạo `WorkflowDraft` hoặc ép chọn biến thể. Khi có ý định `PLAN_DAY_PATCH`:
    - `MATCHED`: dùng `CATALOG` (`CATALOG_AUTO_MATCHED`) và dựng thẳng bản đề xuất hoàn chỉnh `WorkflowDraft(PLAN_DAY_PATCH, DRAFT_READY)`.
    - `UNMATCHED`: tự tạo `ExerciseReference` loại `CUSTOM` với `confirmationState = PENDING_CUSTOM_CONFIRMATION` (chưa ghi `USER_CONFIRMED_CUSTOM` trước khi người dùng bấm xác nhận cuối cùng), giữ nguyên tên và provenance nhận diện, và dựng thẳng bản đề xuất hoàn chỉnh `WorkflowDraft(PLAN_DAY_PATCH, DRAFT_READY)` (không bắt xác nhận `CUSTOM` riêng).
    - `AMBIGUOUS` (nhiều khả năng khác nhau trong catalog): tạo `WorkflowDraft(PLAN_DAY_PATCH, NEEDS_INPUT)` với `SELECT_EXERCISE_MATCH` để người dùng chọn; sau khi chọn sẽ tự dựng thẳng bản đề xuất hoàn chỉnh `DRAFT_READY`.
  - Khi người dùng xác nhận qua `AiWorkflowCommandService.clarifyDraft(..., "SELECT_EXERCISE_MATCH", ...)`: kiểm tra `optionId` nằm trong `clarification.options[]`, **revalidate** `catalogExerciseId`/`catalogVariationId` qua `ExerciseCatalogUseCase.getDetail` tại thời điểm chọn (trả `409 WF_SOURCE_VERSION_CONFLICT` nếu bài/biến thể bị tắt hoặc không thuộc bài gốc), hoặc xác nhận `CUSTOM` (`catalogExerciseId = null`, `catalogVariationId = null`, `confirmationState = USER_CONFIRMED_CUSTOM`), rồi tự động chọn nguồn/thông số và dựng `DRAFT_READY` (trừ trường hợp đặc biệt như `LEGACY_UNMAPPABLE_DAYS` hoặc `TARGET_OUTSIDE_SOURCE_RANGE`).

### 3.3a `PlanDayPatch` (WF-12 + Hardening + Single-Confirm UX)
- **Đọc nguồn qua domain port:** `MonthlyPlannerReadPort` (implemented read-only bởi `MonthlyPlannerService`, không gọi `saveTemplate`/`saveMonth`/`saveCalendars`/`apply`). `PlannerTemplateSnapshot` hỗ trợ metadata chuẩn `schemaVersion`, `templateKind`, `startDate`, `endExclusive`, `timezone`.
- **Nhận diện intent tự nhiên & phân tách câu hỏi kiến thức (UAT Scenario A):**
  - `AgentDateResolver` + `AgentWorkflowRouter` nhận diện các diễn đạt tự nhiên một bài – một ngày như `"Tôi muốn tập bài này trong ngày mai"`, `"Mai tôi tập bài này"`, `"Cho bài vừa rồi vào giáo án ngày mai"`, `"Tôi muốn tập lat pulldown vào thứ sáu"` về `PLAN_DAY_PATCH` (giữ `PLAN_RANGE_CREATE` riêng cho khoảng nhiều ngày/tuần/tháng) và phân biệt câu hỏi kiến thức (`"Bài này tập ngày mai có phù hợp không?"`) về `KNOWLEDGE_QUERY`.
  - Khi câu yêu cầu tập bài chưa có mốc ngày (`NO_DATE_EXPRESSION`), router phát sinh `PLAN_DAY_PATCH` draft `NEEDS_INPUT` kèm câu hỏi ngày đích và quick-reply (`SELECT_PERIOD`); khi ảnh/context có nhiều khả năng, `SELECT_EXERCISE_MATCH` tạo draft `NEEDS_INPUT` để chọn bài thay vì đoán. Không có câu lệnh nào bị gán nhầm thông báo `"chính sách an toàn"` khi `reasonCode` là `WF_FEATURE_DISABLED`, `WF_COACHING_AUTHORITY_DENIED`, `UNVERIFIED_*` hoặc `PROCESSING_ERROR`.
- **Đồng bộ capability & profile `dev` (UAT Scenario B):**
  - Profile `dev` (`application-dev.yml` và `run-dev.ps1`) bật `ai.exercise-image.enabled=true`, `ai.workflow.dated-planner-enabled=true` và `ai.workflow.plan-range-generate-enabled=true` (kèm `PLAN_RANGE_PROVIDER=simulated` ở `services/ai-service/.env` để test cục bộ không gọi model trả phí), đồng thời giữ nguyên default `false` trong `application.yml` production.
  - Khi `capabilities.planRangeCreateEnabled=false`, Mobile (`InlineWorkflowCard`, `WorkflowDraftPreviewSheet`) ẩn form thông số và nút `"Gửi thông tin & tạo giáo án"` để tránh dead-end sau khi nhập liệu, đồng thời giữ draft an toàn; backend `AiWorkflowCommandService.clarifyDraft` vẫn tự kiểm tra cờ và trả `503 WF_FEATURE_DISABLED` nếu client gửi `requireGeneration=true` với capability cũ.
- **Hỏi ngắn & thẻ giáo án gọn trong chat (`InlineWorkflowCard` + `WorkflowDraftPreviewSheet` + `PlannerLibrary`):**
  - Cả `StudentChatbotTabScreen` và `AiAgentConversationScreen` đồng bộ trạng thái draft từ server qua `GET /api/v1/ai/workflows/drafts/{draftId}`, hiển thị câu hỏi ngắn + 2–4 nút chọn nhanh khi `NEEDS_INPUT`, và hỗ trợ trả lời trực tiếp bằng tin nhắn văn bản (`tryContinuePendingDraftFromChat`: giữ `draftId`, `revision`, `commandKey`, kiểm quyền, hỏi phân biệt `WF_AMBIGUOUS_DRAFT_TARGET` khi có >1 draft mở, và cho phép chuyển chủ đề).
  - Khi `DRAFT_READY` hoặc `SAVED_TO_LIBRARY` với `PLAN_DAY_PATCH` / `PLAN_RANGE_CREATE`, chat hiển thị **thẻ giáo án gọn** theo phong cách `ChatContentCard` gồm tên giáo án, khoảng ngày/giờ ngắn và hai nút đặt cạnh nhau: `"Xem giáo án"` và `"Lưu vào kho"` (không hiển thị nút `"Mở trong kho giáo án"` trên thẻ chat; không đổ danh sách bài tập/thông số dài hay `"Thu hồi chia sẻ"` vào bong bóng chat; không hiển thị `NEEDS_INPUT`, `DRAFT_READY`, `CUSTOM`, `LIMITATIONS_NOT_SPECIFIED` hay `DUMBBELL`/`RESISTANCE_BAND`). Tạo đề xuất chỉ tạo `WorkflowDraft` trong `ai_workflow_drafts`, **không** tự ghi `monthly_planner_templates`; bấm `"Xem giáo án"` chỉ mở popup đọc lịch và đóng bằng icon `X` không gây mutation; chỉ bấm `"Lưu vào kho"` mới gọi `ACCEPT` (`expectedRevision` + `commandKey` ổn định theo `(draftId, revision)`, khóa double-tap `"Đang lưu..."`, chuyển sang trạng thái `"Đã lưu"` sau xác nhận backend, giữ nguyên đề xuất để retry nếu lỗi và vô hiệu hóa nút lưu nếu thiếu quyền/capability/validation).
  - Bấm `"Xem giáo án"` mở popup tối giản có backdrop (`WorkflowDraftPreviewSheet` ở chế độ `Lịch giáo án`): chỉ chứa tiêu đề, icon đóng `X` (`accessibilityLabel="Đóng"`), lưới lịch 7 cột chung (`DatedRangeCalendar` với `ScheduleDayCell` + điều hướng tháng cho `DATED_RANGE`, chọn sẵn ngày đích cho `PLAN_DAY_PATCH`, chặn chọn ngoài range) và chi tiết bài tập/bữa ăn của ngày đang chọn qua `PlannerDaySummary` (giữ đủ giờ, hiệp × reps/thời lượng, tải + đơn vị, `loadGuidance`, `restSeconds`, biến thể và `"Bài ngoài thư viện"`). Không chứa banner bản nháp, khối nguồn/timezone/metadata, danh sách giả định/validation, form chỉnh sửa, nút lưu/hủy/bỏ hay link mở kho.
  - Trong `PlannerLibrary` (Kho giáo án), giáo án `DATED_RANGE` sau khi lưu dùng **chung cùng màn hình, editor và thao tác** với giáo án `LEGACY_30_DAY`: đổi tên, chạm ngày mở `PlannerDayEditor` dùng chung (thêm/sửa/xóa bài tập và bữa ăn, giờ, hiệp, reps/thời lượng, tải, `restSeconds` 0–600, bảo toàn `loadUnit`/`loadGuidance`/`variantLabel`/`parameterSources`), nhấc/kéo-thả di chuyển/hoán đổi ngày thực theo ISO key (hỗ trợ bước qua tháng khi kéo gần nút `‹`/`›`, thùng rác xác nhận xóa, giữ nguyên ngày 31/tháng 2 năm nhuận 2028 và thường 2027), giữ `sourceMetadata` khi `PUT /api/v1/planner/templates/{id}` cập nhật bản ghi, hiển thị đúng trạng thái **`Đang sử dụng`** dựa trên `GET /api/v1/planner/active-selection` (`fitness.monthly_planner_selections`, `V91`), và nút **`Áp dụng`** kèm hộp thoại xác nhận phạm vi để gọi `POST /api/v1/planner/templates/{id}/apply` cho cả `LEGACY_30_DAY` và `DATED_RANGE` (chặn lưu/áp dụng khi có thay đổi chưa lưu, quá khứ hoặc thiếu quyền kèm lý do rõ). Chỉnh sửa template trong kho **không** tự cập nhật lịch đang sử dụng (`syncStatus = TEMPLATE_UPDATED`).
- **Tự chọn nguồn dựng đề xuất (luồng thông thường không hỏi chọn nguồn):**
  1. Nguồn người dùng chỉ định rõ trong hội thoại (tên mẫu thuộc sở hữu, `"lịch tháng"`, hoặc `"giáo án mới"`).
  2. Nếu không chỉ định: snapshot lịch tháng chứa `targetDate` (`CURRENT_MONTH`) khi có quyền đọc (`SELF_DIRECTED` và `actorId == subjectId`) và tháng đó có dữ liệu (`version > 0` hoặc có ngày).
  3. Nếu không có nguồn phù hợp (hoặc `HUMAN_COACH`): tạo đề xuất mới (`NEW_TEMPLATE`) cho `targetDate`. Không tự chọn ngẫu nhiên một mẫu trong kho; không tự thay đổi nguồn hay áp dụng lịch.
  - Luồng `clarify(SELECT_SOURCE_TEMPLATE)` vẫn được giữ để xử lý các trường hợp ngoại lệ (như `LEGACY_UNMAPPABLE_DAYS`, `TARGET_OUTSIDE_SOURCE_RANGE`).
- **Tự đề xuất thông số tập (`PlanDayPatchParameterAdvisor`, `0` LLM calls):**
  - Thứ tự ưu tiên: (1) Thông số người dùng nói rõ trong tin nhắn → (2) Lịch sử gần nhất của đúng bài/biến thể (`WorkoutExecutionQueryUseCase`, có kiểm tra recency và continuity) → (3) Hồ sơ/mục tiêu/continuity (`GetStudentProfileUseCase`, `GetCurrentFitnessGoalUseCase`, `ProgressEngineQuery`) → (4) Mặc định có căn cứ (`3 hiệp × 10 lần`, `restSeconds = 60` hoặc `90`, giờ tham khảo `18:00`).
  - Giờ tập tránh xung đột với bài tập/bữa ăn đã có trên `targetDate` và lịch tập đã lên lịch (`WorkoutScheduleCalendarQuery`), không tuyên bố khung giờ đã được xác nhận rảnh khi chưa có bằng chứng.
  - Mức tạ: không suy ra kg từ ảnh hoặc InBody; không điền `0` kg thay cho thiếu dữ liệu; nếu chưa đủ căn cứ kg thì để `load = ""` kèm `loadGuidance` theo RIR/RPE (`RIR 2–3 / RPE 7–8`). Phân biệt nguồn từng thông số qua `parameterSources` và `assumptions`.
  - Siết tái sử dụng tải từ lịch sử: không mặc định `loadUnit` bị thiếu là `KG` (chỉ dùng `KG` hoặc quy đổi `MASS` có căn cứ như `LB`/`LBS` → `kg`); cùng bài tập nhưng khác hoặc không xác định biến thể (`catalogVariationId`) không tái sử dụng tải; `CUSTOM` phải rõ tên và khớp biến thể mới tái sử dụng tải; loại bỏ bản ghi tương lai (`performedDate > targetDate`).
- **Snapshot & Map ngày ISO (Bảo toàn dữ liệu & phạm vi):**
  - `LEGACY_30_DAY` (`"1".."30"`): bắt buộc `legacyAnchorMonth` (`YYYY-MM`); nếu thiếu giữ `NEEDS_INPUT` (`LEGACY_ANCHOR_MONTH_REQUIRED`). Nếu có ngày `29`/`30` chứa nội dung mà tháng chọn không đủ ngày (ví dụ tháng 2 không nhuận/nhuận), **không âm thầm cắt hay dồn sang tháng sau**: trả `NEEDS_INPUT` (`LEGACY_UNMAPPABLE_DAYS`) liệt kê rõ ngày/số bài/số bữa bị ảnh hưởng, cho phép chọn lại tháng đủ ngày hoặc xác nhận tường minh `unmappableDaysAction = "DROP_UNMAPPABLE_DAYS"` (khi đó ghi `droppedLegacyDays` vào `diff`). Hành vi `Apply` legacy giữ nguyên.
  - `DATED_RANGE`: phạm vi chuẩn `[startDate, endExclusive)` **bắt buộc** lấy từ metadata `startDate`/`endExclusive` đã xác minh, **không suy từ min/max keys của `days`**. Mọi key trong `days` phải là ISO `YYYY-MM-DD` nằm trong `[startDate, endExclusive)` (key ngoài phạm vi bị chặn `422 WF_VALIDATION_FAILED`). Template rỗng phân loại theo metadata, giữ đủ `[startDate, endExclusive)` (kể cả ngày nghỉ đầu/cuối). Nếu `targetDate` ngoài phạm vi nguồn thì hỏi `rangeExpansion` (`TARGET_OUTSIDE_SOURCE_RANGE`).
  - **Lưu trữ & Apply `DATED_RANGE` (`V87` + `V91`):** Bảng `monthly_planner_templates` đã bổ sung `schema_version`, `template_kind`, `start_date`, `end_exclusive`, `timezone`, `source_metadata` với ràng buộc nhất quán và giữ nguyên `LEGACY_30_DAY` (`schema_version=1`). Bảng `fitness.monthly_planner_selections` (`V91`, unique partial index `WHERE status = 'ACTIVE'` theo `student_id`) là nguồn sự thật duy nhất xác định giáo án đang sử dụng của học viên (giữ lịch sử `SUPERSEDED`); `GET /api/v1/planner/active-selection` trả selection hiện hành và `syncStatus` (`NONE | IN_SYNC | TEMPLATE_UPDATED | CALENDAR_MODIFIED | OUT_OF_SYNC`). `GET /api/v1/planner/templates` mặc định chỉ trả `LEGACY_30_DAY` (truyền `?includeDated=true` để đọc cả `DATED_RANGE`); client cũ không thể ghi đè/downgrade `DATED_RANGE` (`409`). Từ `10/12/2026` (`WF-O06a` L1), `POST /api/v1/planner/templates/{id}/apply` hỗ trợ `DATED_RANGE` (`ai.workflow.dated-planner-apply-enabled=false` mặc định production ở `application.yml`, `true` ở `application-dev.yml`; backend chặn `503` khi cờ tắt): khóa theo học viên, kiểm phiên bản lựa chọn + các tháng bị ảnh hưởng (`expectedSelectionVersion`, `expectedMonthVersions`), hỗ trợ `scopeMode` (`FULL_RANGE` mặc định — chặn `409` nếu `startDate < localToday`; `FROM_TODAY` khi người dùng xác nhận `"Áp dụng từ hôm nay đến hết giáo án"` — tính phạm vi hiệu lực `[max(startDate, localToday), endExclusive)` mà không sửa template gốc hay ngày quá khứ), kiểm buổi tập đã bắt đầu/hoàn thành trong phạm vi hiệu lực, thay thế atomic snapshot (xóa bài/bữa cũ ở ngày trống trong phạm vi hiệu lực, giữ nguyên ngày ngoài phạm vi và không đụng Actual Workout / Food Log / Nutrition Target / Measurement / InBody), hủy `SCHEDULED` occurrences chưa bắt đầu trong phạm vi và ghi `audit_logs` (`MONTHLY_PLANNER_TEMPLATE_APPLIED`). `SHIFT_START_DATE` tiếp tục chưa mở. Cap dev/test tạm thời là `ai.workflow.dated-planner-max-days=90` (chờ `WF-O05`).
- **Dedup chỉ trong `targetDate` & No-op:**
  - `CATALOG`: so `catalogExerciseId` + `catalogVariationId` (khác biến thể không trùng; item legacy thiếu `catalogVariationId` hỏi bảo thủ `LEGACY_VARIATION_AMBIGUOUS`: `NOOP_TREAT_AS_SAME` hoặc `ADD_AS_DISTINCT_VARIATION`).
  - `CUSTOM`: so tên + biến thể đã chuẩn hóa và xác nhận (`USER_CONFIRMED_CUSTOM`).
  - Nếu trùng: `noOp = true`, `operationStatus = "NO_OP"`, giữ nguyên bài cũ (`sets`/`count`/`load`/`time`/thứ tự), bữa ăn và mọi ngày khác.
  - Nếu chưa có: thêm 1 item với `itemId` xác định (`"wf12-" + UUID.nameUUIDFromBytes(...)`). Trong luồng tự động, `PlanDayPatchParameterAdvisor` điền sẵn `time`, `sets`, `kind`, `count`, `restSeconds`, và `load` hoặc `loadGuidance` để draft vào thẳng `DRAFT_READY`.
- **Structured `diff`:** Tính bằng code từ snapshot trước/sau (`targetDate`, `rangeStart`, `rangeEndExclusive`, `totalRangeDays`, `action: ADDED | NO_OP`, `noOpReason`, `addedExercises`, `preservedExercisesOnTargetDay`, `preservedMealsOnTargetDay`, `preservedOtherDaysCount`, `totalDaysInSnapshot`, `droppedLegacyDays`, `sourceVersion`, `draftRevision`).
- **Source-version conflict:** Nếu `sourceTemplateVersion` thay đổi sau snapshot, `PATCH`/`ACCEPT` trả `409 WF_SOURCE_VERSION_CONFLICT`.
- **Một lần `ACCEPT` cuối cùng:** `PlanDayPatchAcceptHandler` chấp nhận cả `PENDING_CUSTOM_CONFIRMATION` (do agent đề xuất) lẫn `USER_CONFIRMED_CUSTOM` cho `CUSTOM`, ghi nhận xác nhận cuối trong `sourceMetadata` (`customExerciseConfirmedByAccept = true`), và tự đề xuất tên giáo án nếu người dùng không nhập `templateName`.
- **Bảo toàn thông số qua lưu kho & đọc lại:** `PlanDayPatchAcceptHandler` → `MonthlyPlannerTemplateCommandPort` → `MonthlyPlannerService` (`Exercise` / `PlannerExerciseSnapshot`) → `GET /api/v1/planner/templates?includeDated=true` → Mobile `PlannerLibrary` bảo toàn đầy đủ `sets`, `kind`, `count`, `load`, `loadUnit`, `loadGuidance`, `restSeconds`, `time`, `catalogVariationId`, `variantLabel`, `notes`, `parameterSources`, và trạng thái `CUSTOM` (`Bài ngoài thư viện`). Dữ liệu legacy thiếu các trường mới giữ nguyên `null`/unknown (không tự điền `0` hay mặc định `kg`).
- **Mobile Preview / Diff / Edit & No-op (WF-13):**
  - Mở từ `TurnView.workflowDraftSummary` qua `GET /api/v1/ai/workflows/drafts/{draftId}` (authoritative server state; giữ giá trị thiếu là `"Chưa nhập"`, không ép `0`; hiển thị nhãn `"Bài ngoài thư viện"` thay vì tên enum kỹ thuật `CUSTOM`/`NEEDS_INPUT`).
  - Luồng thông thường mở thẳng bản đề xuất hoàn chỉnh (`DRAFT_READY`) gồm ngày/giờ, tên bài, hiệp × reps/thời lượng, mức tải hoặc hướng dẫn chọn tải, thời gian nghỉ, ghi chú giả định & diff.
  - Hành động chính: `"Xác nhận lưu vào kho"` (`ACCEPT`), phụ: `"Chỉnh sửa"` (mở các trường tùy chọn `sets`, `kind`, `count`, `load`, `restSeconds`, `time`, `templateName`, `saveMode`), bỏ đề xuất theo đúng state (`"Bỏ đề xuất"`/`REJECT` khi `DRAFT_READY`, `"Hủy đề xuất"`/`CANCEL` khi `NEEDS_INPUT` — không hiển thị đồng thời hai nút), và `"Đóng"` chỉ đóng màn hình giữ draft.
  - Sửa qua `PATCH` (`changes.exerciseUpdates`) cho phép các trường `sets`, `kind`, `count`, `load`, `restSeconds`, `time`, `notes` trên `addedItemId`; giữ `commandKey` + `expectedRevision` khi retry, chặn double-click, giữ bản sửa cục bộ khi `409`, cảnh báo `202 IN_FLIGHT`, chặn đóng khi còn sửa chưa lưu, và reset state khi đổi `authEpoch`/`capabilityEpoch`.
  - **Đọc & Apply kho (`PlannerLibrary` / `MonthlyPlannerController`):** `GET /api/v1/planner/active-selection` (nguồn sự thật giáo án đang sử dụng + `syncStatus`), `POST /api/v1/planner/templates/{id}/apply` hỗ trợ `LEGACY_30_DAY` và `DATED_RANGE` trực tiếp `[startDate, endExclusive)` khi `datedPlannerApplyEnabled=true`; `ACCEPT` trong chat vẫn chỉ lưu kho (`SAVED_TO_LIBRARY`), tách biệt khỏi `Apply`.

```json
{
  "source": "CUSTOM",
  "catalogExerciseId": null,
  "catalogVariationId": null,
  "displayName": "Bulgarian Split Squat",
  "variantLabel": "Bodyweight",
  "matchMethod": "USER_CONFIRMED_CUSTOM",
  "confirmationState": "USER_CONFIRMED_CUSTOM",
  "sourceMediaId": "8f3c2d10-4b2a-4c9e-9d1a-111111111111",
  "recognitionTurnId": "2a7e9b01-3c4d-4e5f-8a9b-222222222222",
  "recognitionId": "9c1b2a3d-4e5f-6789-abcd-333333333333"
}
```

### 3.4 `RecognitionContextItem` / `RecognitionSummary` (WF-10: lưu ngữ cảnh cho `"bài này"` & cache/reuse)
Mỗi lần nhận diện ảnh trả kết quả có cấu trúc (`SUPPORTED | ASK | OUT_OF_SCOPE`) từ `recognition` trong payload FastAPI (không suy từ `assistant_message`), Spring xác thực (`ExerciseRecognitionContextService.validateAndNormalizeFastApiRecognition`) và lưu vào `fitness.ai_conversation_contexts` (`context_type = 'EXERCISE_RECOGNITION'`, `V85`) gắn với `(conversationId, turnId, actorId, subjectId, coachingPeriodId, mediaId, mediaSha256, sourceModelVersion, sourcePromptVersion, sourceSchemaVersion)`:

- **Quy tắc dữ liệu & quyền (WF-10):**
  - Cấm `catalogExerciseId != null` (`catalogMapped = false` ở WF-10; matching thuộc WF-11), cấm bịa `confidence`, cấm nhúng bytes/base64/`data:image/`.
  - `SUPPORTED` bắt buộc có `predictedLabel`; `ASK`/`OUT_OF_SCOPE` bắt buộc `predictedLabel = null` và không bao giờ được suy thành bài đã xác định.
  - Kiểm tra `mediaId` và `imageSha256` khớp digest server từ `ExerciseImageMediaPort.findOwnedCleanMediaMetadata`.
- **Tham chiếu `"bài này"` (`resolveExerciseReference`):**
  - Lọc theo `(conversationId, actorId, subjectId)` và chỉ giữ bản ghi có `mediaId` hiện còn thuộc quyền sở hữu + trạng thái `CLEAN`.
  - Khử trùng theo `(mediaSha256, normalizedLabel)` với `decision = 'SUPPORTED'`: `1` kết quả -> `RESOLVED`; `>1` -> `AMBIGUOUS` (`422/CLARIFICATION_REQUIRED`, `WF_AMBIGUOUS_EXERCISE_REFERENCE`, liệt kê `recognitionId`); `0` -> `MISSING` (`WF_VALIDATION_FAILED`, yêu cầu bổ sung ảnh/tên bài); UUID tường minh không khớp hoặc không phải `SUPPORTED` -> `INVALID_EXPLICIT_ID` (`WF_VALIDATION_FAILED`).
- **Cache/Reuse & Invalidation (`findReusableCacheHit` + `executeExerciseRecognitionWithCache`):**
  - Key cache: `(actorId, subjectId, coachingPeriodId, mediaSha256, modelVersion, promptVersion, schemaVersion, decision='SUPPORTED', resultSource)` kèm cutoff `ai.workflow.recognition-cache-ttl-hours` (nếu `> 0`).
  - Bỏ qua cache khi `ai.workflow.recognition-cache-enabled=false` hoặc câu hỏi yêu cầu nhận diện lại (`"nhận diện lại"`, `"phân tích lại"`, `"đọc lại ảnh"`, ...).
  - Tại thời điểm reuse, kiểm tra quyền sở hữu & `CLEAN` của **cả ảnh đang yêu cầu (`mediaId`) lẫn ảnh gốc của bản ghi cache (`candidate.mediaId()`)**.
  - Cache hit đặt `resultSource = "CACHE"`, `originContextId = hit.recognitionId()`, ghi `cacheHits = 1`, `modelCalls = 0`, `visionCalls = 0`, `providerAttempts = 0`, `tokens = null` (không đếm lại tokens/calls gốc).
  - Coalescing in-flight theo JVM (`inFlightRecognitions`): leader chạy ngoài DB transaction, hoàn tất `CompletableFuture` trong `finally` sau khi `txTemplate` commit/rollback để waiter đọc lại từ DB (không treo `Future`, không giữ DB TX khi chờ Vision, không hứa exactly-once provider call).
  - Trước khi lưu kết quả vào DB, kiểm tra lại tài khoản/conversation/media/`AiRun` (không `CANCELLED`/terminal) và khóa `AccountErasureFence.lockActiveWithoutErasure` trong transaction ghi để chặn lưu sau khi thu hồi quyền hoặc sau erasure cutoff.

```json
{
  "recognitionId": "9c1b2a3d-4e5f-6789-abcd-333333333333",
  "conversationId": "4d5e6f7a-8b9c-0123-def0-444444444444",
  "turnId": "2a7e9b01-3c4d-4e5f-8a9b-222222222222",
  "mediaId": "8f3c2d10-4b2a-4c9e-9d1a-111111111111",
  "mediaSha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "decision": "SUPPORTED",
  "predictedLabel": "Bulgarian Split Squat",
  "observedExercise": "Single-leg split squat with rear foot elevated",
  "reasoningBrief": "Rear foot elevated split squat stance",
  "askReason": null,
  "outOfScopeDetail": null,
  "resultSource": "PROVIDER",
  "originContextId": null,
  "modelVersion": "gpt-4.1-mini-2025-04-14",
  "promptVersion": "open-exercise-llm-vision-v2",
  "schemaVersion": "exercise_image_vision_classification_v2",
  "catalogMapped": false,
  "createdAt": "2026-12-07T16:30:05Z"
}
```

### 3.5 Schema InBody (`InbodyExtractPayload`) — Đối chiếu `inbody-field-schema.json` & `InbodyReportService`
Chi tiết hợp đồng trích xuất, chuẩn hóa đơn vị, trạng thái, provenance và thứ tự ưu tiên được quy định tại [Hợp đồng trích xuất InBody (WF-15)](agent-workflow-extension-inbody-contract.md) (kèm `InbodyExtractionValidatorService` và `services/ai-service/app/schemas/inbody_extract.py`).
Đối chiếu trực tiếp `services/backend/src/main/resources/inbody-field-schema.json` (94 định nghĩa trường) và `InbodyReportService.java`:
- **`report.fields` (94 keys hợp lệ):** Chỉ nhận các key định nghĩa trong `inbody-field-schema.json`, ví dụ: `measuredAt` (`datetime-local`, `YYYY-MM-DDTHH:mm`), `device`, `weightKg`, `skeletalMuscleKg` (`kg`), `bodyFatPercent` (`%`), `bodyFatMassKg` (`kg`), `totalBodyWaterL` (`L`), `proteinKg` (`kg`), `mineralsKg` (`kg`), `bmi`, `bmrKcal`, `visceralFatLevel`, v.v.
- **`report.history` (tối đa 8 dòng):** `InbodyReportService` chỉ cho phép 4 key trên mỗi dòng lịch sử in ở cuối phiếu: `at` (`YYYY-MM-DDTHH:mm`), `weightKg`, `smmKg`, `pbf`.
- **Quy tắc bắt buộc:**
  1. **Không** dùng `smmKg` hoặc `pbf` làm key trong `report.fields`. Nếu adapter trích xuất nhận diện nhãn từ phiếu có tên viết tắt SMM/PBF, adapter phải map sang `skeletalMuscleKg` (`kg`) và `bodyFatPercent` (`%`) cho `report.fields`, còn `smmKg`/`pbf` chỉ dùng trong `historyRows`.
  2. Tách bạch nguồn từng trường trong draft:
     - `extractedFields`: giá trị OCR đọc được từ ảnh (trường mờ/không đọc được để `null` hoặc không đưa vào map, kèm `warnings[]`).
     - `userEditedFields`: giá trị người dùng sửa/bổ sung qua `PATCH`.
     - `preservedPriorFields`: chỉ hiển thị/giữ lại từ bản lưu cũ khi `saveMode = "INBODY_UPDATE_SAME_DATE"` và **cùng ngày đo** (`measuredAt` cùng ngày `YYYY-MM-DD`). Thiếu trường trên ảnh không xóa trường cũ.
  3. **Cấm trộn ngày đo:** Nếu `measuredAt` của ảnh khác ngày đo của phiếu hiện tại, **không** cho phép `INBODY_UPDATE_SAME_DATE` (trả `422 WF_VALIDATION_FAILED`); chỉ cho phép `INBODY_NEW_VERSION`.

### 3.6 `WorkflowDraft` (bản nháp có version, độc lập với `AiRun`)
```json
{
  "draftId": "77777777-8888-4999-aaaa-bbbbbbbbbbbb",
  "draftType": "PLAN_DAY_PATCH",
  "conversationId": "4d5e6f7a-8b9c-0123-def0-444444444444",
  "actorId": "11111111-2222-4333-8444-555555555555",
  "actorRole": "STUDENT",
  "subjectId": "11111111-2222-4333-8444-555555555555",
  "coachingMode": "SELF_DIRECTED",
  "revision": 1,
  "status": "DRAFT_READY",
  "timeContext": {
    "serverNow": "2026-12-07T16:30:00Z",
    "timezone": "Asia/Ho_Chi_Minh",
    "localToday": "2026-12-07",
    "weekStartsOn": "MONDAY",
    "frozenAt": "2026-12-07T16:30:00Z"
  },
  "resolvedPeriod": {
    "status": "RESOLVED",
    "startDate": "2026-12-08",
    "endExclusive": "2026-12-09",
    "inclusiveEndDate": "2026-12-08",
    "totalDays": 1,
    "rawExpression": "ngày mai",
    "resolutionRule": "RELATIVE_TOMORROW_FROM_LOCAL_TODAY",
    "clarificationReason": null,
    "clarificationOptions": []
  },
  "sourceVersions": {
    "sourceTemplateId": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    "sourceTemplateVersion": 3
  },
  "payload": {
    "targetDayKey": "8",
    "operation": "ADD_EXERCISE",
    "dedupResult": "ADDED",
    "addedExercise": {
      "source": "CUSTOM",
      "catalogExerciseId": null,
      "catalogVariationId": null,
      "displayName": "Bulgarian Split Squat",
      "sets": "3",
      "kind": "reps",
      "count": "10",
      "load": "",
      "time": "18:00"
    },
    "preservedItemsCount": 4
  },
  "explanation": "Bổ sung bài Bulgarian Split Squat (tự nhập) vào ngày 2026-12-08; giữ nguyên 4 mục hiện có.",
  "missingData": [],
  "references": {
    "mediaIds": ["8f3c2d10-4b2a-4c9e-9d1a-111111111111"],
    "recognitionIds": ["9c1b2a3d-4e5f-6789-abcd-333333333333"],
    "sourceRefs": ["planner_template:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee@v3"]
  },
  "expiresAt": "2026-12-14T16:30:00Z",
  "createdAt": "2026-12-07T16:31:00Z",
  "updatedAt": "2026-12-07T16:31:00Z"
}
```

### 3.7 `WorkflowDecisionRequest` & `UsageMetrics`
- `WorkflowDecisionRequest`:
  - `expectedRevision` (long >= 1), `commandKey` (string `[A-Za-z0-9:_-]{1,120}`), `action` (`ACCEPT | REJECT | CANCEL`), `saveMode` (tùy chọn theo `draftType`: `SAVE_AS_NEW_TEMPLATE` / `UPDATE_SOURCE_TEMPLATE`, hoặc `INBODY_NEW_VERSION` / `INBODY_UPDATE_SAME_DATE`).
  - **Bất biến:** LLM tuyệt đối không được sinh `WorkflowDecisionRequest`. Chỉ người dùng thực hiện qua UI xác nhận (hoặc câu chat chỉ định rõ `draftId` + `revision` hợp lệ).
- `UsageMetrics` (tính theo từng `step` và tổng hợp — đã triển khai và hardening ở **WF-09** trong `WorkflowRouterModels` + FastAPI `AgentUsageMetrics`):
  - Mỗi step trong `steps[]` ghi: `stepType` (`CODE | LLM_ROUTER | LLM_VISION | LLM_GENERATOR | CACHE_HIT`), `modelCalls` (int: `0` với `CODE`/`CACHE_HIT`/`SimulatedAgentModelAdapter`/lỗi pre-provider), `visionCalls` (int: **tập con của `modelCalls`** dùng cho Vision), `toolCalls` (int), `cacheHits` (int), `providerAttempts` (int, đếm **trước** mỗi `client.post` thực sự gửi provider kể cả retry/timeout/error/cancel), `visionAttempts` (int, tập con của `providerAttempts` dành cho Vision), `retryCount` (int), `inputTokens` (int | null), `outputTokens` (int | null), `totalTokens` (int | null), `tokensComplete` (boolean), `latencyMs` (int), `estimatedCostUsd` (decimal | null).
  - Quy tắc tổng hợp: `totalModelCalls = sum(step.modelCalls)`, `totalVisionCalls = sum(step.visionCalls)`, `totalCacheHits = sum(step.cacheHits)`. `tokensComplete = true` **chỉ khi** mọi provider call trong turn đều trả đủ usage; nếu bất kỳ call nào thiếu tokens (hoặc turn chỉ có code/simulated/cache hit), giữ `tokensComplete = false` và `inputTokens`/`outputTokens`/`totalTokens = null` (không cộng tổng một phần làm số hoàn chỉnh, không giả thành `0`). Nếu chưa có bảng giá xác thực cho model/version, `estimatedCostUsd = null` (hoặc `"UNKNOWN"` trên log). Replay receipt giữ nguyên kết quả cũ, **không** cộng usage lần nữa.

### 3.8 Bảng Router Code-First & Capability (WF-09)
- Router chính đặt tại Spring Boot (`AgentWorkflowRouter`) ngay trong `AiAgentConversationService.sendTurn`, tái sử dụng `AgentDateResolver`:
  - `KNOWLEDGE_QUERY` (`SUPPORTED`): câu hỏi kiến thức (kể cả có ngày/thời lượng như *"Nghỉ 3 ngày có mất cơ không?"*), hỏi lịch hiện tại (`"Lịch ngày mai"` kèm `resolvedPeriod`), hoặc fallback mặc định khi không khớp lệnh workflow đặc thù.
  - `EXERCISE_IDENTIFY` (`SUPPORTED` khi `ai.exercise-image.enabled=true` & có ảnh; `FEATURE_DISABLED` khi tắt; `NEEDS_USER_DATA` khi thiếu ảnh): giữ nguyên ý định kết hợp ngày nếu có `resolvedPeriod`.
  - `PLAN_DAY_PATCH` (`NEEDS_USER_DATA` nếu thiếu/mơ hồ ngày; `NOT_IMPLEMENTED` -> `WF_PLAN_PATCH_NOT_IMPLEMENTED` chờ `WF-11`/`WF-12` khi ngày đã rõ).
  - `PLAN_RANGE_CREATE` (`NEEDS_USER_DATA` nếu thiếu/mơ hồ ngày; từ `WF-20` + Hardening, khi ngày đã rõ, `AiAgentConversationService.sendTurn` gọi `WorkflowRangeContextBuilder` ngoài transaction DB để kiểm tra readiness đa nguồn: đọc độc lập `MeasurementProgressQuery` (`VALID`, 365 ngày) + `InbodyReportContextQuery` (`WF-19`, dedup khi có linkage chính xác `isExactInbodyLinkage`, giữ conflict không tự ưu tiên InBody), phân biệt `bodyweightOnly` vs `equipment + allowBodyweight` vs `UNKNOWN`/`CONFLICT`; thiếu dữ liệu bắt buộc trả `CLARIFICATION_REQUIRED` + `WF_CONTEXT_NEEDS_INPUT` kèm `WorkflowDraft` (`PLAN_RANGE_CREATE`, `NEEDS_INPUT`, `clarificationType="PROVIDE_RANGE_PREFERENCES"`), thiếu quyền trả `BLOCKED` + `WF_COACHING_AUTHORITY_DENIED`, lỗi query trả `FAILED` + `WF_CONTEXT_QUERY_FAILED`. Khi `READY`: nếu tắt `ai.workflow.plan-range-generate-enabled` (`false` mặc định) giữ draft `NEEDS_INPUT` + `INSUFFICIENT_DATA` / `WF_GENERATOR_NOT_IMPLEMENTED` với `0` LLM calls; nếu bật (WF-21 + Hardening), `PlanRangeGenerationService` kiểm ngân sách output token (`min(ai.workflow.plan-range-max-completion-tokens, remainingOutputBudget)` >= `200`, trừ `outputTokens` đã biết từ bước trước trong cùng thao tác; trả `BUDGET_EXCEEDED` / `WF_INSUFFICIENT_TOKEN_BUDGET` với `0` HTTP call nếu thiếu), lấy ứng viên bounded từ `ExerciseCatalogUseCase` (gán `cand-1..cand-N`, không gửi UUID nội bộ), gọi `POST /internal/v1/workflows/plan-range/generate` ngoài DB TX theo `WorkflowOperationBudget`, chạy kiểm tra tối thiểu `validateAndMaterializePlan` (materialize `cand-k` → `CATALOG` UUID, `CUSTOM` chỉ khi có xác nhận, chặn key authority/`ACCEPT`), rồi chạy **WF-22 `PlanRangeDomainValidator`** (0 LLM/Vision calls, 0 ghi domain; trả `PlanRangeValidationReport` với `PASSED | NEEDS_INPUT | BLOCKED | ERROR`, phân biệt validation cấu trúc/domain với chất lượng chuyên môn & không phải chứng nhận y khoa). Chỉ khi `PASSED` mới lưu `WorkflowDraft` `DRAFT_READY` (`validationLevel="WF22_DOMAIN_VALIDATED"`, `wf22ValidationPending=false`); `NEEDS_INPUT` lưu `WorkflowDraft` `NEEDS_INPUT` (`wf22ValidationPending=true`); `BLOCKED`/`ERROR` không tạo `DRAFT_READY` giả và giữ nguyên revision hợp lệ trước đó khi regenerate; `PATCH` nội dung giáo án vô hiệu hóa validation cũ (`WF22_INVALIDATED_BY_EDIT`, `wf22ValidationPending=true`, chuyển `NEEDS_INPUT`), còn `ACCEPT` vẫn trả `501` chờ `WF-24`. Envelope nội bộ `WorkflowRangeContextEnvelope` tách riêng khỏi projection gửi model `ModelFacingRangeContext` không chứa PII/UUID nội bộ. Mobile UI (`WF-23`/`WF-24`) đã nối form `PROVIDE_RANGE_PREFERENCES`, polling hữu hạn `202 IN_FLIGHT`, preview range theo `[startDate, endExclusive)` nhiều tháng/ngày nghỉ, hiển thị `PlanRangeValidationReport`, `PlanRangeEditorCard` (`PATCH rangeDayUpdates` dùng `itemId` ổn định + `REVALIDATE_PLAN_RANGE` ngoài TX), `PlanRangeAcceptHandler` (`SAVE_AS_NEW_TEMPLATE` lưu `DATED_RANGE` vào `monthly_planner_templates`, `planRangeSaveEnabled = datedPlannerEnabled && planRangeCreateEnabled`, giữ chính sách giờ `HH:mm` `WF-O06b`, 0 ghi lịch hoạt động/occurrences/logs; WF-24 Hardening + Source-Guard Concurrency ràng buộc `validationReport.ruleVersion`, `planDigest`, `catalogMetadataDigest`, `validatedRevision == revision` và `sourceVersions` + kiểm tra source drift 3-phase ngoài TX ở `AiWorkflowCommandService.tryExecutePlanRangeAcceptWithSourceGuard` + khóa `SubjectSourceLock` fail-closed khi thiếu TX theo thứ tự thống nhất `users FOR SHARE -> student_profiles FOR NO KEY UPDATE -> wf-src:{subjectId} -> ex-cat:{exerciseId} (sorted)` dùng chung giữa Phase 3 và các writer theo học viên (`MeasurementService`, `InbodyReportService`, `JdbcWorkoutExecutionPersistenceAdapter`, `JdbcWorkoutPlanPersistenceAdapter`, `MonthlyPlannerService.apply`, `FitnessGoalPersistenceAdapter`, `JdbcCoachingStore`) + khóa shared/exclusive `ex-cat:{exerciseId}` giữa `ACCEPT` (shared theo từng `catalogExerciseId`, không khóa toàn catalog hay serialize giữa các học viên) và `JdbcAdminExerciseRepository.findByIdForUpdate` (exclusive) + `verifyRangeSourcesInTx` in-TX đối chiếu `goalId`/`goalVersion`, `activePlanId`/`activePlanVersion`, `coachingMode`/`coachingPeriodId`, `inbodyReportId`/`inbodyReportVersion`/`inbodyMeasuredAt`/`inbodyWatermark` append-only theo effective `measuredAt` — không false conflict với report lịch sử cũ hơn —, `measurementWatermark` qua `MeasurementProgressQuery.queryInTransaction`, `continuityState` qua `ProgressEngineQuery.queryInTransaction` và `scheduledWorkoutDates`; `REVALIDATE_PLAN_RANGE` làm mới `timeContext` theo `Clock` để `m.created_at <= asOf` nhìn thấy dữ liệu vừa thêm và cập nhật `sourceVersions`; replay cùng `commandKey` sau drift vẫn trả receipt cũ) và mở xem `DATED_RANGE` read-only trong `PlannerLibrary` (giữ khóa `Apply DATED_RANGE` chờ `WF-O06a`).
  - `INBODY_EXTRACT` (`NEEDS_USER_DATA` khi thiếu ảnh; `FEATURE_DISABLED` -> `WF_FEATURE_DISABLED` khi tắt `ai.workflow.inbody-extract-enabled`; `SUPPORTED` khi bật ở WF-16 kèm kiểm tra purpose `AI_INBODY_IMAGE`; không bao giờ route sang exercise recognizer).
  - `DRAFT_COMMAND` (`NEEDS_CLARIFICATION` -> `WF_AMBIGUOUS_CONFIRMATION` nếu `"đồng ý"`/`"ok"` thiếu `draftId`+`revision`; `NOT_IMPLEMENTED` -> `WF_DOMAIN_HANDLER_NOT_IMPLEMENTED` cho `ACCEPT`; `SUPPORTED` cho `REJECT`/`CANCEL`).
  - `WF-25 Nutrition Context Builder` (`WorkflowNutritionContextBuilder` & `WorkflowNutritionContextModels`, `0` LLM calls, `0` ghi domain): đọc deterministic `NutritionContextQuery` (`NUTRITION_GOAL` / `NUTRITION_LOGS` trong 7 ngày), `GoalQuery`, `MeasurementProgressQuery` + `InbodyReportContextQuery` (`WF-19`), `ProgressEngineQuery` và `UserAccountStatusQuery`; chưa có bảng lưu dị ứng/sở thích ăn uống trong DB nên chỉ nhận `REQUEST_PROVIDED` (không phải dữ liệu đã xác minh y khoa). **Validation & Giới hạn kỹ thuật (chưa phải ngân sách production):** `allergies`/`dietaryPreferences`/`foodRestrictions` bắt buộc là `List<String>` không rỗng/không `null`/không số hay object (chuẩn hóa khoảng trắng, loại trùng case-insensitive), `noAllergiesReported` bắt buộc là `Boolean`, mâu thuẫn (`allergies` có phần tử + `noAllergiesReported=true`) trả `422 WF_VALIDATION_FAILED`, tối đa `20` phần tử/list, `80` ký tự/phần tử và `1500` ký tự tổng (không âm thầm cắt dị ứng/hạn chế; vượt ngưỡng trả `422 WF_VALIDATION_FAILED`), thiếu trường hoặc `[]` không có `noAllergiesReported=true` giữ `AllergyStatus.UNKNOWN` (không suy thành "không dị ứng"); thiếu nutrition target giữ `SectionAvailability.UNAVAILABLE` (không thành `0` kcal/macros và không tự tính thay); `WF-O02` đã chốt **L2** (`09/12/2026`, chủ dự án xác nhận trong hội thoại) nên `NutritionScopeCapabilities` giữ `wfO02DecisionStatus="DECIDED_L2"`, `newTargetProposalEnabled=false` và `targetBasedSuggestionsEnabled`/`dailyMealPlanEnabled` theo flag `ai.workflow.nutrition-meal-plan-enabled` (`false` mặc định). `toModelContext()` loại bỏ UUID nội bộ & `fitnessGoal.title`, **nhưng vẫn truyền các mảng văn bản tự do (`allergies`, `dietaryPreferences`, `foodRestrictions`) và chưa có bộ dò/redact PII tự động**.
  - `WF-26 Nutrition Meal Plan (NUTRITION_MEAL_PLAN, WF-O02 L2)`: `V89__ai_workflow_nutrition_meal_plan.sql` mở `ai_workflow_drafts.workflow_type`, `NutritionCatalogMealPort` (`NutritionCatalogMealQueryService`), `AgentWorkflowRouter` (pattern thực đơn + `AgentDateResolver`), `NutritionMealPlanService` & FastAPI `POST /internal/v1/workflows/nutrition-meal-plan/propose` (`SimulatedMealPlanProposer` + `OpenAiMealPlanProposer` `strict=True`, `min` token cap `>= 200`, `deadline_monotonic`). Pre-provider chặn thiếu target (`WF_MISSING_NUTRITION_TARGET`), dị ứng `UNKNOWN` (`WF_UNKNOWN_ALLERGIES`), thiếu Food DB (`NO_PUBLISHED_FOODS`). Toàn bộ kcal/macro tính bằng code từ Food DB (`HALF_UP` scale 2), kiểm `RAW`/`COOKED` không tự quy đổi, cảnh báo giới hạn bảng dị ứng/thành phần, giữ thiếu/mơ hồ thành `NEEDS_INPUT` (`totalsComplete=false`, không thay bằng `0`); **`ACCEPT` vẫn trả `501 WF_DOMAIN_HANDLER_NOT_IMPLEMENTED` (chưa có contract domain thực đơn độc lập ở `WF-27`)**, `/capabilities` trả `nutritionMealPlanEnabled` & `nutritionMealPlanSaveEnabled=false`.
  - `WorkflowOperationBudget` giữ cap hữu hạn hiện tại (`maxModelCalls=5`, `maxVisionCalls=1 <= maxModelCalls`, `maxToolCalls=8`, `maxRetries=1`, `totalDeadlineMs=readTimeoutMs`), không reset deadline qua retry. Spring kiểm tra `hasBudgetForModelCall(...)` trước khi gọi FastAPI và truyền nguyên `remainingModelCalls`, `remainingVisionCalls`, `remainingRetries`, `remainingDeadlineMs`, `maxCompletionTokensBudget` sang `AgentTurnRequest` (không làm tròn `0` thành `1`). Output completion tokens được giới hạn theo từng call khi cấu hình `maxCompletionTokensBudget`; pre-check input token tuyệt đối chưa bật (chưa có tokenizer cục bộ) và được ghi nhận qua `tokensComplete`/metrics quan sát. Fallback LLM (`WorkflowIntentFallbackClassifier`) chỉ chạy khi `UNKNOWN` & còn budget, bị chặn nếu output ngoài allowlist route/tool hoặc cố sinh `DRAFT_COMMAND`.

---

## 4. API công khai và nội bộ

### 4.1 Phân loại tái sử dụng vs Endpoint mới

| Nhóm API | Endpoint | Trạng thái | Vai trò & Thay đổi dự kiến |
|---|---|---|---|
| **Public (tái sử dụng)** | `POST /api/v1/ai/conversations`, `GET /api/v1/ai/conversations/{id}`, `POST /api/v1/ai/conversations/{id}/turns`, `POST /api/v1/ai/conversations/{id}/turns/{turnId}/cancel` | Tái sử dụng + mở rộng response | `TurnView` đã bổ sung tùy chọn `workflowDraftSummary` (`draftId`, `draftType`, `revision`, `status`) tại WF-07 (cùng `timeContext` từ WF-05; `null` cho turn legacy); trường `recognition` bổ sung tại WF-10. |
| **Public (tái sử dụng + WF-16)** | `POST /api/v1/ai/media/exercise-images`, `POST /api/v1/ai/media/inbody-images`, `GET /api/v1/ai/media/inbody-images/{mediaId}/bytes` | Đã triển khai (`AiExerciseImageMediaController`) | Giữ upload ảnh tập (`PURPOSE_AI_EXERCISE_IMAGE`); bổ sung upload/đọc ảnh InBody (`PURPOSE_AI_INBODY_IMAGE`, gated bởi `ai.workflow.inbody-extract-enabled=false` mặc định) dùng cùng pipeline object storage + `CLEAN` scan + ownership + size/mime check. |
| **Public (mới — WF-07)** | `GET /api/v1/ai/workflows/drafts/{draftId}?revision=...`, `GET /api/v1/ai/workflows/conversations/{conversationId}/drafts`, `GET /api/v1/ai/workflows/conversations/{conversationId}/contexts` | Đã triển khai ở WF-07 (`AiWorkflowDraftController`) | Tải lại chi tiết bản nháp (revision mới nhất hoặc chỉ định `?revision=`), danh sách draft và structured conversation context theo hội thoại sau restart/reload (kiểm quyền actor/subject/capability/coaching scope). |
| **Public (mới — WF-08)** | `PATCH /api/v1/ai/workflows/drafts/{draftId}` | Đã triển khai ở WF-08 (`AiWorkflowDraftController`) | Người dùng sửa trường cho phép; **0 LLM calls**, kiểm `expectedRevision` + `commandKey`, tăng `revision` lên `+1`. **Chỉ cập nhật workflow**, không ghi domain. |
| **Public (mới — WF-08 / WF-20 / WF-21)** | `POST /api/v1/ai/workflows/drafts/{draftId}/clarify` | Đã triển khai ở WF-08, WF-20 & WF-21 (`AiWorkflowDraftController`) | Người dùng gửi lựa chọn làm rõ có cấu trúc (`SELECT_PERIOD`, `SELECT_SOURCE_TEMPLATE`, `SELECT_EXERCISE_MATCH`, `PROVIDE_MISSING_TIME`, `REFRESH_INBODY_SOURCE`, `PROVIDE_RANGE_PREFERENCES`); riêng `PROVIDE_RANGE_PREFERENCES` chạy lại `WorkflowRangeContextBuilder` ngoài TX (**0 LLM calls** nếu vẫn `NEEDS_INPUT` hoặc tắt `ai.workflow.plan-range-generate-enabled`) và gọi `PlanRangeGenerationService` (WF-21) khi `READY` & bật flag để cập nhật `PLAN_RANGE_CREATE` sang `DRAFT_READY`. *(Mobile UI chưa nối form `PROVIDE_RANGE_PREFERENCES`)*. |
| **Public (mới — WF-08 / WF-14 / WF-16 / WF-18 / WF-24 / V91)** | `POST /api/v1/ai/workflows/drafts/{draftId}/decision`, `GET /api/v1/ai/workflows/capabilities`, `GET /api/v1/planner/active-selection` | Đã triển khai | `ACCEPT` chỉ lưu kho (`SAVED_TO_LIBRARY`) hoặc xác nhận InBody (`INBODY_SAVED`); **0 LLM calls**, **0 tự Apply lịch**. `GET /capabilities` trả trạng thái flag thực tế (`planDayPatchSaveEnabled`, `inbodyExtractEnabled`, `inbodyConfirmSaveEnabled`, `planRangeCreateEnabled`, `datedPlannerApplyEnabled`, `nutritionMealPlanEnabled`, `nutritionMealPlanSaveEnabled`, v.v.). `GET /api/v1/planner/active-selection` trả lựa chọn giáo án đang sử dụng (`V91`) và `syncStatus` cho học viên. |
| **Domain (tái sử dụng nội bộ)** | `MonthlyPlannerService.saveTemplate(...)`, `InbodyReportService.save(...)` | Tái sử dụng qua port nội bộ | `ACCEPT` gọi trực tiếp service/port trong Spring (không gọi `saveMonth`/`saveCalendars`/`apply`). |
| **Internal (mở rộng)** | `POST /internal/v1/agent/turns` (FastAPI) | Mở rộng schema | `AgentRunBinding` thêm `timeContext`, `coachingMode`, `activeDraft`, `recentRecognitions[]`; `AgentTurnResponse` thêm `usage`, `workflowOutput`. |
| **Internal (mới — WF-16 / WF-21)** | `POST /internal/v1/workflows/inbody/extract`, `POST /internal/v1/agent-tools/inbody-image-bytes`, `POST /internal/v1/workflows/plan-range/generate` | WF-16 (InBody, đã hardening) & WF-21 (`plan-range/generate`, đã hardening) đã triển khai | `POST /internal/v1/workflows/inbody/extract` (`LlmInbodyVisionExtractor`, `max_completion_tokens=2500`, `strict: True` schema, `ExerciseImageInferenceLimiter`) chỉ trả JSON trích xuất & telemetry; bytes lấy qua endpoint nội bộ `POST /internal/v1/agent-tools/inbody-image-bytes` có kiểm `runId`/`actorId`/`PENDING`/`AI_INBODY_IMAGE`. **Deadline & Cancel (WF-16 Hardening):** Spring chỉ truyền `remainingDeadlineMs` (duration, không truyền monotonic timestamp xuyên process); FastAPI giữ một `deadline_monotonic` chung qua media fetch → queue wait → mỗi provider attempt/retry (không clamp `<= 0` lên `0.05s`, bound `connect`/`read`/`write`/`pool` theo thời gian còn lại). Khi `TimeoutError`/`CancelledError`: gán `cancel_event` để worker không gửi retry tiếp, giữ `SlotLease` tới khi thread thực sự thoát (không vượt concurrency), hủy kết quả về muộn, trả `OPERATIONAL_ERROR` (`WF_PROVIDER_TIMEOUT`) hoặc propagate `CancelledError`, giữ `providerAttempts`/`visionAttempts` đã gửi với `tokensComplete=false`, `totalTokens=null`. **WF-21 + Hardening (`POST /internal/v1/workflows/plan-range/generate`):** nhận `ModelFacingRangeContext` (không PII/UUID nội bộ) + ứng viên `cand-1..cand-N` từ `ExerciseCatalogUseCase` (`size=15`, tối đa 10 exercises/25 variations) + `imageConstraints` + `budget`; `OpenAiPlanRangeGenerator` dùng **output completion token cap hiệu lực `min(config_cap, max(0, request_cap - total_out))`** (`>= 200`, chỉ áp dụng cho output tokens — không phải tổng input+output vì chưa có tokenizer; trả `WF_INSUFFICIENT_TOKEN_BUDGET` với `0` attempt nếu không đủ), `response_format={"type": "json_schema", "json_schema": PLAN_RANGE_RESPONSE_SCHEMA}` (`strict=True`, `additionalProperties=False`, `required` đầy đủ), validate qua `OpenAiPlanRangeRawOutput(extra="forbid")`, giữ `deadline_monotonic` chung, retry hữu hạn `429`/5xx, fail-closed với `WF_PROVIDER_REFUSAL` / `WF_PROVIDER_OUTPUT_TRUNCATED` (`finish_reason="length"`) / `WF_PROVIDER_EMPTY_RESPONSE` / `WF_PROVIDER_INVALID_OUTPUT`, không fallback giả sang `SIMULATED`, giữ `tokensComplete=false` + `null` khi thiếu usage hoặc lỗi. *(Giới hạn transport synchronous `httpx.Client.post` tương tự WF-16)*. Spring kiểm tra tối thiểu `validateAndMaterializePlan` và chỉ lưu `WorkflowDraft` `PLAN_RANGE_CREATE` (`DRAFT_READY`, `validationLevel="WF21_MINIMUM_ONLY"`, `wf22ValidationPending=true`). |

### 4.2 Chi tiết Contract `PATCH` và `clarify`

#### `PATCH /api/v1/ai/workflows/drafts/{draftId}`
- **Các trường được phép sửa:**
  - Với `PLAN_DAY_PATCH` / `PLAN_RANGE_CREATE`: nội dung bài tập trong nháp (`displayName` với `CUSTOM`, `sets`, `kind`, `count`, `load`, `time`, `notes`, xóa/sắp xếp mục). Từ WF-13, `PLAN_DAY_PATCH` hỗ trợ `changes.exerciseUpdates` (`PlanDayPatchService.applyExercisePatch`) trên `addedItemId` và đồng bộ `diff.addedExercises`.
  - Với `INBODY_EXTRACT` (WF-17 & WF-18): `userEditedFields` (chỉ các key có trong 94 trường `inbody-field-schema.json`), `userClearedFields` (xóa có chủ đích để OCR/prior không tự phục hồi), `historyRows` (tối đa 8 dòng, chỉ keys `at`, `weightKg`, `smmKg`, `pbf`), `saveMode` (`INBODY_NEW_VERSION` / `INBODY_UPDATE_SAME_DATE`), và `sameDateSessionConfirmed`; backend `AiWorkflowCommandService.applyInbodyPatch` chạy lại `InbodyExtractionValidatorService.buildAndValidateDraftPayload` để trả `mergedFields`/`fieldOrigins`/`warnings` authoritative và chỉ chuyển `DRAFT_READY` khi đủ điều kiện. `clarifyDraft` hỗ trợ `REFRESH_INBODY_SOURCE` (0 LLM calls) để làm mới `inbodyReportVersion`/`inbodyPriorReport` từ `InbodyReportCommandPort`. Mobile nối qua `InbodyDraftReviewSheet` + `StudentChatbotTabScreen`/`AiAgentConversationScreen` (nút `Xác nhận lưu InBody` mở khi `inbodyConfirmSaveEnabled=true` và không còn local edit chưa `PATCH`, chuyển tới `/(app)/inbody` sau khi có `reportId`/`version`). Việc map sang `measurements` / Progress Engine thuộc riêng `WF-19`.
- **Các trường bị cấm sửa (trả `422 WF_VALIDATION_FAILED`):** `actorId`, `subjectId`, `ownerId`, `coachingMode`, `status`, `revision`, `timeContext`, `catalogExerciseId` trên bài `CUSTOM`, hoặc key lạ ngoài schema InBody.
- **Idempotency & Concurrency:**
  - Retry cùng `commandKey` và cùng body (`payload_hash` khớp): trả lại kết quả `revision` đã lưu trước đó, **không** tăng `revision` lần thứ hai.
  - Trùng `commandKey` khác body: trả `409 WF_COMMAND_CONFLICT`.
  - Hai `PATCH` cạnh tranh (cùng `expectedRevision`): lock `wf-draft:{draftId}` tuần tự hóa; yêu cầu đến sau gặp `expectedRevision != current_revision` → trả `409 WF_REVISION_CONFLICT`, không ghi đè nhau.
  - Draft ở trạng thái kết thúc (`SAVED_TO_LIBRARY`, `INBODY_SAVED`, `REJECTED`, `CANCELLED`): trả `409 WF_INVALID_STATE_TRANSITION`.

**Ví dụ Request `PATCH` (InBody):**
```json
{
  "expectedRevision": 1,
  "commandKey": "wf-patch-inbody-001",
  "patchType": "EDIT_INBODY_FIELDS",
  "changes": {
    "saveMode": "INBODY_NEW_VERSION",
    "userEditedFields": {
      "bodyFatPercent": "16.8"
    }
  }
}
```

**Ví dụ Response `PATCH` (InBody — `0` LLM calls):**
```json
{
  "draftId": "99999999-1111-4222-8333-444444444444",
  "draftType": "INBODY_EXTRACT",
  "revision": 2,
  "status": "DRAFT_READY",
  "payload": {
    "saveMode": "INBODY_NEW_VERSION",
    "extractedFields": {
      "measuredAt": "2026-12-06T09:15",
      "weightKg": "72.4",
      "skeletalMuscleKg": "33.1"
    },
    "userEditedFields": {
      "bodyFatPercent": "16.8"
    },
    "preservedPriorFields": {},
    "warnings": [
      "Trường bodyFatPercent trên ảnh bị lóa, đã được người dùng nhập tay."
    ]
  },
  "usage": {
    "modelCalls": 0,
    "visionCalls": 0,
    "cacheHits": 0,
    "inputTokens": null,
    "outputTokens": null,
    "totalTokens": null,
    "latencyMs": 14,
    "estimatedCostUsd": null
  }
}
```

#### `POST /api/v1/ai/workflows/drafts/{draftId}/clarify`
- **Tách biệt tác động:** `clarify` chỉ cập nhật trạng thái/revision của workflow (hoặc kích hoạt generator tạo nháp mới), **không** bao giờ ghi trực tiếp vào kho giáo án, lịch hoạt động hay `inbody_reports`.
- **Hành vi & Cách đếm LLM calls:**
  - Ghi nhận lựa chọn của người dùng, kiểm tra `expectedRevision` + `commandKey` + quyền, tăng `revision`.
  - Nếu là lựa chọn xác định được bằng code (`SELECT_SOURCE_TEMPLATE`, `SELECT_EXERCISE_MATCH`, `PROVIDE_MISSING_TIME`), toàn bộ bước xử lý tiêu tốn **`0` LLM calls**.
  - Nếu là `SELECT_PERIOD` cho `PLAN_RANGE_CREATE` (kích hoạt sinh giáo án từ generator), bước ghi nhận lựa chọn dùng code (`0` calls) và bước sinh giáo án tiếp theo gọi generator (`>= 1` `modelCalls`, gắn `AiRun` riêng).
- **Chống gọi generator trùng khi request chưa hoàn tất (triển khai chi tiết tại WF-07/WF-08):**
  1. **Ghi operation trước khi gọi LLM:** Trong transaction ngắn trước khi gọi FastAPI, ghi nhận `AiRun` (`RUNNING`/`QUEUED`) + bản ghi `IN_FLIGHT` trong `ai_workflow_command_receipts` theo `(actor_id, command_key)` và **đóng DB transaction trước khi gọi HTTP/LLM**. Chỉ `PATCH` và `CLARIFY` được dùng `startInFlightOperation`; `CLARIFY` in-flight bắt buộc `aiRunId != null` (`PATCH` cho phép `aiRunId == null`, nếu có vẫn phải kiểm `AiRun`).
  2. **Ràng buộc chặt khi completion & Replay:** `completeInFlightOperation` khớp chặt `(actorId, draftId, commandKey, expectedOperationType, expectedBaseRevision == receipt.expected_revision, aiRunId)` — sai binding trả `409 WF_COMMAND_CONFLICT` mà không đụng draft hay receipt. Nếu `receipt.status == COMPLETED`, trả `ALREADY_COMPLETED` (không tăng revision lần 2). Trước khi ghi, kiểm lại quyền (`ACTIVE`/capability/coaching/media), `expiresAt` và `AiRun`; `nextStatus` chỉ được phép là `NEEDS_INPUT` hoặc `DRAFT_READY` (chỉ `ACCEPT` qua `WorkflowAcceptHandler` mới được chuyển `SAVED_TO_LIBRARY` / `INBODY_SAVED`), và `DRAFT_READY` bị từ chối nếu thiếu dữ liệu/period/plan days.
  3. **Late-completion & Crash recovery:** Nếu draft đã hủy/kết thúc/hết hạn/chuyển revision mới hoặc `AiRun` đã `CANCELLED`/`FAILED`/`REJECTED_BY_VALIDATOR`, completion ghi `FAILED` (`WF_LATE_COMPLETION_DISCARDED` / `WF_DRAFT_EXPIRED`) trên receipt và trả `DISCARDED_LATE`, giữ nguyên draft; `recoverStaleInFlightOperations(maxAge)` chuyển `IN_FLIGHT` quá hạn thành `FAILED` (`WF_OPERATION_INTERRUPTED`), chặn worker cũ ghi đè.
  4. **Giới hạn cam kết:** Thiết kế này chống kích hoạt trùng từ retry/double-click ở tầng Spring, nhưng **không hứa hẹn exactly-once provider calls** ở phía nhà cung cấp LLM bên ngoài nếu provider không hỗ trợ idempotency key.

**Ví dụ Request `clarify` (chọn tháng bắt đầu cho `"1 tháng"`):**
```json
{
  "expectedRevision": 1,
  "commandKey": "wf-clarify-period-001",
  "clarificationType": "SELECT_PERIOD",
  "selection": {
    "optionId": "NEXT_MONTH_FROM_DAY_1",
    "startDate": "2027-01-01",
    "durationExpression": "1 tháng"
  }
}
```

### 4.3 Bảng Error Codes dự kiến

| HTTP | Error Code | Ngữ cảnh xảy ra |
|---|---|---|
| `400` / `422` | `WF_VALIDATION_FAILED` | Payload `PATCH`/`clarify`/extract không hợp lệ theo schema (ví dụ `smmKg` trong `report.fields`, trộn 2 ngày đo, `CUSTOM` có `catalogExerciseId`, sửa trường bị cấm). |
| `403` | `WF_ACCESS_DENIED` | Actor không phải owner/subject, tài khoản bị khóa/erasure, hoặc bị thu hồi quyền đọc media/conversation/draft (kể cả khi replay receipt). |
| `403` | `WF_COACHING_AUTHORITY_DENIED` | `HUMAN_COACH` student cố tạo/sửa/áp dụng plan thuộc quyền Trainer ngoài phạm vi cho phép. |
| `404` | `WF_DRAFT_NOT_FOUND` | `draftId` không tồn tại hoặc đã bị xóa/ẩn theo erasure. |
| `409` | `WF_REVISION_CONFLICT` | `expectedRevision != current.revision` (người dùng đang xem bản nháp cũ hoặc 2 edit/clarify cạnh tranh). |
| `409` | `WF_COMMAND_CONFLICT` | Trùng `commandKey` nhưng khác `draftId` hoặc khác nội dung request (`payload_hash` mismatch). |
| `409` | `WF_SOURCE_VERSION_CONFLICT` | Template nguồn hoặc `InbodyReport` nguồn đã đổi version trong lúc người dùng xem nháp. |
| `409` | `WF_INVALID_STATE_TRANSITION` | Thao tác `PATCH`/`clarify`/`decision` mới (không phải retry idempotent) trên draft đã ở trạng thái kết thúc. |
| `422` | `WF_AMBIGUOUS_CONFIRMATION` | Tin nhắn chat `"đồng ý"` nhưng không gắn được đúng `draftId` + `revision` (hoặc có nhiều draft mở). |
| `422` | `WF_PERIOD_AMBIGUOUS` | Khoảng thời gian thiếu mốc hoặc đụng điểm mở (`WF-O01`/`WF-O03`/`WF-O04`), giữ/chuyển `NEEDS_INPUT` để hỏi. |
| `429` | `WF_BUDGET_EXCEEDED` | Vượt giới hạn model calls/tokens/queue cấu hình (`WF-O05`). |
| `502` / `504` | `WF_PROVIDER_ERROR` / `WF-PROVIDER_TIMEOUT` | Lỗi hoặc timeout từ provider/FastAPI; giữ nguyên revision hợp lệ trước đó nếu có, không tạo draft lỗi. |
| `503` | `WF_FEATURE_DISABLED` | Feature flag của workflow tương ứng đang tắt. |

---

## 5. State Machine và Phân tách vòng đời

### 5.1 Vòng đời `WorkflowDraft`
```mermaid
stateDiagram-v2
    [*] --> NEEDS_INPUT: Thiếu mốc ngày / nguồn / ảnh mờ (ASK)
    NEEDS_INPUT --> NEEDS_INPUT: Clarify vẫn thiếu hoặc đổi lựa chọn
    NEEDS_INPUT --> DRAFT_READY: Đủ thông tin & qua validator
    [*] --> DRAFT_READY: Đủ thông tin ngay lượt đầu
    DRAFT_READY --> DRAFT_READY: PATCH Edit (tạo revision + 1) / Tái tạo lỗi giữ revision cũ
    DRAFT_READY --> NEEDS_INPUT: Sửa làm phát sinh thiếu thông tin bắt buộc
    DRAFT_READY --> SAVED_TO_LIBRARY: ACCEPT (giáo án) -> lưu kho
    DRAFT_READY --> INBODY_SAVED: ACCEPT (InBody) -> Confirm lưu report
    NEEDS_INPUT --> CANCELLED: CANCEL / hết hạn TTL
    DRAFT_READY --> REJECTED: REJECT bởi người dùng
    DRAFT_READY --> CANCELLED: CANCEL bởi người dùng / hết hạn TTL
    NEEDS_INPUT --> FAILED: Tạo mới ban đầu lỗi (chưa có revision hợp lệ)
```

### 5.2 Tách biệt 3 lớp trạng thái
1. **AI Run State (`ai_runs.status`):** `QUEUED → RUNNING → SUCCEEDED | FAILED | REJECTED_BY_VALIDATOR | CANCELLED`. Chỉ phản ánh **một lần thực thi** AI/FastAPI.
2. **Workflow Draft State (`ai_workflow_drafts.status`):** `NEEDS_INPUT → DRAFT_READY → SAVED_TO_LIBRARY | INBODY_SAVED | REJECTED | CANCELLED | FAILED`. Tồn tại qua nhiều lượt chat/UI edit cho tới khi kết thúc.
3. **Domain Lifecycle:** `monthly_planner_templates`, `monthly_planner_months` (chỉ đổi qua Apply riêng), `inbody_reports` (chỉ đổi khi Confirm `INBODY_SAVED`).

### 5.3 Quy tắc bảo vệ trạng thái khi lỗi, về muộn và `"đồng ý"` mơ hồ
- **Tái tạo thất bại:** Khi bản nháp đã có `revision >= 1` hợp lệ ở `DRAFT_READY` và người dùng yêu cầu AI sửa/tái tạo nhưng lần chạy FastAPI gặp lỗi hoặc timeout:
  - `AiRun.status` ghi `FAILED`.
  - `WorkflowDraft` **giữ nguyên `status = DRAFT_READY` tại `revision` hợp lệ trước đó**; tuyệt đối không biến bản nháp đang hợp lệ thành `FAILED`.
  - Trạng thái `FAILED` trên `WorkflowDraft` chỉ xảy ra khi tạo nháp ban đầu thất bại (chưa có revision hợp lệ nào).
- **Guard cho kết quả về muộn (late completion):** Khi kết quả từ FastAPI về sau khi người dùng đã `CANCEL`, `ACCEPT`, `REJECT`, hoặc đã tạo `revision` mới hơn:
  - Transaction hoàn tất của `AiRun` dùng cập nhật có điều kiện: `ai_runs.status = 'RUNNING'` **và** `draft.current_revision == expectedBaseRevision` **và** `draft.status NOT IN ('SAVED_TO_LIBRARY', 'INBODY_SAVED', 'REJECTED', 'CANCELLED')`.
  - Nếu điều kiện không thỏa, kết quả về muộn bị loại bỏ (không ghi đè revision mới hay trạng thái kết thúc).
- **`"đồng ý"` mơ hồ trong chat:** Nếu người dùng nhắn `"đồng ý"` / `"ok"` trong chat mà không qua nút UI xác nhận gắn `(draftId, revision)`, hoặc đang có `0` hoặc `>= 2` draft mở trong hội thoại, hệ thống **không** ghi domain; trả `422 WF_AMBIGUOUS_CONFIRMATION` và hướng dẫn bấm nút xác nhận trên đúng bản nháp.

---

## 6. Ownership và Ma trận phân quyền

**Nguyên tắc cốt lõi:** `actorId`, `actorRole`, `subjectId`, `coachingMode` do Spring Boot xác lập từ JWT + `CoachingAuthorityQuery` + `CurrentCoachingContextQuery`. Tuyệt đối không tin bất kỳ `userId`/`subjectId`/`decision` nào do LLM xuất ra.

| Hành động / Tài nguyên | `SELF_DIRECTED` (Student = Actor = Subject) | `HUMAN_COACH` (Student = Actor = Subject) | `HUMAN_COACH` (Trainer = Actor, Student = Subject) |
|---|---|---|---|
| **Nhận diện ảnh bài tập (`EXERCISE_IDENTIFY`)** | Cho phép trên ảnh thuộc sở hữu mình. | Cho phép trên ảnh thuộc sở hữu mình. | Chỉ cho phép nếu có quyền coaching ACTIVE với Student (nếu dùng ảnh của Student). |
| **Bổ sung bài / Tạo giáo án nháp (`PLAN_DAY_PATCH`, `PLAN_RANGE_CREATE`)** | Tạo, sửa nháp và `ACCEPT` lưu vào kho cá nhân (`owner_id = studentId`). | Có thể tạo nháp tham khảo cá nhân khi được phép, nhưng **không** được tạo/sửa/apply plan thuộc quyền quản lý của Trainer (`WF_COACHING_AUTHORITY_DENIED`). | Cho phép trong coaching period ACTIVE có scope `WORKOUT_PLAN`; `ACCEPT` lưu vào kho của Trainer (`owner_id = trainerId`), không tự áp dụng nếu không qua luồng Trainer/Student hiện hành. |
| **Luồng `Apply` lịch hoạt động** | Riêng biệt với `ACCEPT`; giữ nguyên `MonthlyPlannerService.apply` (`SELF_DIRECTED` only). | Bị chặn bởi `requireSelfDirected` như hiện tại. | Theo quy trình Workout Plan / Proposal hiện có, không qua `ACCEPT` của workflow này. |
| **Trích xuất & Xác nhận InBody (`INBODY_EXTRACT`)** | Cho phép trên phiếu của mình; `ACCEPT` ghi `inbody_reports` của mình. | Cho phép trên phiếu của mình; `ACCEPT` ghi `inbody_reports` của mình. | Chỉ xem nếu Student chia sẻ scope `BODY_METRICS` (`DataScope.BODY_METRICS` trong source; không tự ghi đè phiếu sở hữu của Student nếu không có quyền domain tương ứng). |
| **Reuse Cache nhận diện ảnh** | Chỉ reuse khi khớp `subjectId` + `mediaSha256` + `model/prompt/schemaVersion` + kiểm lại quyền media tại thời điểm dùng. | Như trên; thu hồi quyền hoặc xóa ảnh vô hiệu hóa reuse ngay lập tức. | Không bao giờ dùng cache của tài khoản khác hoặc sau khi kết thúc coaching period. |

---

## 7. Persistence và Quy tắc Transaction / Replay

### 7.1 Tái sử dụng vs Bảng mới (Thực tế WF-07 `V85` vs bảng dự kiến các task sau)
- **Tái sử dụng:** `ai_conversations`, `ai_conversation_turns`, `ai_runs`, `media_files`, `monthly_planner_templates`, `inbody_reports`.
- **Đã triển khai tại WF-07 (`V85__ai_workflow_drafts_and_context.sql`):**
  1. `fitness.ai_workflow_drafts`: `id`, `conversation_id`, `actor_id`, `actor_role`, `subject_id`, `coaching_period_id`, `coaching_mode`, `workflow_type`, `status`, `current_revision`, `creation_operation_key`, `source_turn_id`, `source_ai_run_id`, `expires_at`, `erased_at`, `erasure_request_id`, `created_at`, `updated_at` (kèm `chk_ai_workflow_drafts_erasure_tombstone` và trigger `trg_ai_workflow_drafts_tombstone_guard`).
  2. `fitness.ai_workflow_draft_revisions`: `(draft_id, revision)` PK, `ai_run_id` (nullable), `operation_key` (`UNIQUE (draft_id, operation_key)` khi không null), `request_fingerprint`, `time_context_json`, `resolved_period_json`, `source_versions_json`, `payload_json`, `explanation`, `missing_data_json`, `clarification_json`, `warnings_json`, `references_json`, `created_by_actor_id`, `created_at` (bất biến qua trigger `trg_ai_workflow_draft_revisions_no_update`).
  3. `fitness.ai_conversation_contexts`: `id`, `conversation_id`, `turn_id`, `actor_id`, `subject_id`, `coaching_period_id`, `context_type` (`EXERCISE_RECOGNITION | INBODY_EXTRACTION | PLAN_SOURCE`), `media_id` (`FK -> media_files`, bảo vệ qua `AiWorkflowMediaReferenceService implements NonChatMediaReferencePort`), `media_sha256`, `source_model_version`, `source_prompt_version`, `source_schema_version`, `context_json` (cấm bytes/base64), `created_at`.
  4. `fitness.ai_conversation_turns.workflow_draft_id`: FK tùy chọn (`NULL` với turn legacy) nối turn với draft để resume từ lịch sử hội thoại.
- **Đã triển khai tại WF-08 (`V86__ai_workflow_command_receipts.sql`):**
  - `fitness.ai_workflow_command_receipts` `(actor_id, command_key)` (`IN_FLIGHT | COMPLETED | FAILED`), cùng public endpoints `PATCH`/`clarify`/`decision`, `AiWorkflowException` (`WF_*` error codes) và `WorkflowAcceptHandler` (chưa nối handler thật của WF-14/WF-18).
- **Đã triển khai tại WF-10 (dùng lại `V85` `fitness.ai_conversation_contexts`, không cần migration mới):**
  - `ExerciseRecognitionContextService` lưu/tra cứu ngữ cảnh và cache nhận diện bài tập (`context_type = 'EXERCISE_RECOGNITION'`) trên `fitness.ai_conversation_contexts` kèm `media_sha256` và các cột version; nối với `AiAgentConversationService` và `ExerciseRecognitionOutput` của FastAPI. Không tạo bảng riêng `ai_image_recognition_results`.

### 7.2 Thứ tự bắt buộc cho `PATCH`, `clarify` và `decision` (`ACCEPT`/`REJECT`/`CANCEL`)
**Không gọi LLM trong transaction ghi nghiệp vụ.** Mọi transaction ghi phải chạy đúng 5 bước sau:
1. **Authorization trước tiên (TRƯỚC khi tra receipt):**
   - Kiểm tra tài khoản `ACTIVE` (không trong trạng thái erasure).
   - Kiểm tra `draftId` tồn tại, đúng `actorId`/`subjectId`, kiểm tra `CoachingAuthorityQuery` và quyền media hiện tại.
   - Nếu quyền đã bị thu hồi sau lần chạy trước → trả `403 WF_ACCESS_DENIED` / `WF_COACHING_AUTHORITY_DENIED` ngay; **receipt không bao giờ được trở thành đường vòng vượt quyền**.
2. **Acquire Advisory Locks (tránh race cùng `commandKey` trên 2 draft):**
   - Khóa theo thứ tự cố định: `pg_advisory_xact_lock(hashtextextended('wf-cmd:' || actorId || ':' || commandKey, 0))` rồi tới `pg_advisory_xact_lock(hashtextextended('wf-draft:' || draftId, 0))`.
   - Việc khóa thêm `wf-cmd` bảo đảm nếu client gửi cùng `commandKey` đồng thời lên 2 `draftId` khác nhau, yêu cầu thứ hai sẽ chờ và nhận `409 WF_COMMAND_CONFLICT` do `payload_hash` (có chứa `draftId`) không khớp.
3. **Receipt Lookup & Idempotent Replay:**
   - Tra `ai_workflow_command_receipts(actor_id, command_key)`.
   - Nếu tồn tại và `payload_hash` khớp (bao gồm `draftId`, `expectedRevision`, `operation_type`, request body) → trả nguyên `response_json` cũ (`200 OK`). **Không** kiểm tra `draft.status` hay `current_revision` cho nhánh replay, để retry của lần `ACCEPT` thành công trước đó không bị báo stale dù lần trước đã đổi trạng thái thành `SAVED_TO_LIBRARY` / `INBODY_SAVED`.
   - Nếu tồn tại nhưng `payload_hash` khác → `409 WF_COMMAND_CONFLICT`.
4. **State, Revision & Source Version Validation:**
   - Kiểm tra `draft.status` hợp lệ (`DRAFT_READY` cho `ACCEPT`/`REJECT`/`PATCH`; `NEEDS_INPUT` hoặc `DRAFT_READY` cho `clarify`/`CANCEL`).
   - Kiểm tra `draft.current_revision == expectedRevision` (sai → `409 WF_REVISION_CONFLICT`).
   - Với `ACCEPT`: kiểm tra lại `sourceVersions` hiện tại trong DB (sai → `409 WF_SOURCE_VERSION_CONFLICT`).
5. **Domain Write, Receipt & Audit:**
   - Gọi domain command (`MonthlyPlannerService.saveTemplate` hoặc `InbodyReportService.save`) với `childCommandKey` xác định.
   - Cập nhật `draft.status` / `current_revision`, lưu receipt vào `ai_workflow_command_receipts`, ghi audit (`WF_DRAFT_ACCEPTED`, `WF_INBODY_CONFIRMED`, `WF_DRAFT_REJECTED`).

### 7.3 Retention & Account Erasure (WF-07)
- `AiWorkflowErasure` / `AiWorkflowErasureService` nối vào `AccountErasureService.minimizeCurrentScope` (cùng giao dịch `AccountErasureFence.lockCleanupAuthorized`): xóa `ai_workflow_command_receipts` (WF-08), xóa `ai_conversation_contexts`, xóa `ai_workflow_draft_revisions`, unlink `ai_conversation_turns` (`workflow_draft_id`, `time_context_json`, `proposal_draft_json`), tombstone `ai_workflow_drafts` (`erased_at`, `erasure_request_id`, `creation_operation_key = NULL`, `expires_at = NULL`, status non-terminal -> `CANCELLED`), giữ metadata audit để `AuditAccountErasureService` ẩn danh PII mà không xóa `media_files` đang được domain khác tham chiếu.
- `AiWorkflowDraftService`, `AiWorkflowCommandService` và `ExerciseRecognitionContextService.recordRecognitionInCurrentTx` khóa `AccountErasureFence.lockActiveWithoutErasure` trên `actorId` (và `subjectId` nếu khác actor) trong transaction ghi để ngăn request cạnh tranh tái tạo dữ liệu sau cutoff.
- `ai.workflow.draft-ttl-hours` mặc định `0` (chưa áp đặt TTL tự hủy và chưa xây scheduler cleanup vì `WF-O05` còn `OPEN`; nếu `expiresAt` được đặt rõ và đã quá hạn, `commitRevision` và `AiWorkflowCommandService` từ chối ghi tiếp).
- Dữ liệu nhận diện bài tập WF-10 dùng trực tiếp `fitness.ai_conversation_contexts`, nên đã được `AiWorkflowErasureService` dọn sạch khi erasure và được `AiWorkflowMediaReferenceService` bảo vệ `media_files` khi còn tham chiếu. Post-erasure `sendTurn` bị chặn bởi `AiRunF01Service.revalidateActorAuthorization` (`AccountUnavailableException: "Actor account is not active"` → `403 ACCOUNT_UNAVAILABLE`).

---

## 8. Ba ví dụ xuyên suốt (End-to-End Walkthrough)

### 8.1 Ví dụ A: Ảnh → `"bài này vào ngày mai"` → sửa nháp → lưu kho
1. **Upload ảnh:** Mobile gọi `POST /api/v1/ai/media/exercise-images` → nhận `mediaId = 8f3c...`.
2. **Turn 1 (Nhận diện):** Mobile gửi `POST /api/v1/ai/conversations/{id}/turns` (`message: "Đây là bài gì?"`, `mediaId: "8f3c..."`). Spring chạy FastAPI Vision → lưu `RecognitionContextItem` (`predictedLabel: "Bulgarian Split Squat"`, `source: "CUSTOM"`) vào `ai_image_recognition_results`. Không tạo template.
3. **Turn 2 (Patch ngày):** Mobile gửi `"Thêm bài này vào ngày mai"` (không kèm ảnh mới). Spring cấp `TimeContext` (`localToday = 2026-12-07`), code parser ra `startDate = 2026-12-08`, `endExclusive = 2026-12-09`, `inclusiveEndDate = 2026-12-08`, `totalDays = 1`. Người dùng chọn rõ template nguồn (`sourceTemplateId = aaaa...`, `v3`) qua UI/clarify (không tự mặc định dù chỉ có 1 template); Spring tạo `WorkflowDraft` (`PLAN_DAY_PATCH`, `revision: 1`, `status: DRAFT_READY`) với diff thêm `Bulgarian Split Squat (CUSTOM)` vào ngày 8, giữ nguyên 4 bài/bữa khác.
4. **Edit nháp (UI):** Người dùng sửa `sets: "4"`, `time: "18:00"` qua `PATCH /api/v1/ai/workflows/drafts/{draftId}` (`expectedRevision: 1`, `commandKey: "wf-patch-001"`) → `revision` tăng thành `2` (`0` LLM calls).
5. **Accept lưu kho:** Người dùng bấm "Lưu vào kho" → `POST /api/v1/ai/workflows/drafts/{draftId}/decision` (`expectedRevision: 2`, `action: "ACCEPT"`, `commandKey: "wf-acc-001"`). Spring tạo/cập nhật template trong `monthly_planner_templates`, chuyển draft → `SAVED_TO_LIBRARY`. Lịch tháng đang chạy không đổi.

### 8.2 Ví dụ B: Ảnh InBody → sửa trường → xác nhận lưu
1. **Upload & Trích xuất:** Mobile upload ảnh phiếu InBody → gọi workflow `INBODY_EXTRACT`. FastAPI Vision đọc ảnh theo 94 trường của `inbody-field-schema.json`, trả `extractedFields`: `{"measuredAt": "2026-12-06T09:15", "weightKg": "72.4", "skeletalMuscleKg": "33.1"}`, và để trống `bodyFatPercent` kèm cảnh báo `"Vùng phần trăm mỡ cơ thể bị lóa, vui lòng kiểm tra lại"`. Spring tạo `WorkflowDraft` (`revision: 1`, `status: DRAFT_READY`, `sourceVersions.inbodyLatestVersion: 4`).
2. **Sửa trường (UI):** Người dùng xem ảnh nguồn, nhập `userEditedFields: {"bodyFatPercent": "16.8"}` và chọn `saveMode: "INBODY_NEW_VERSION"` qua `PATCH /api/v1/ai/workflows/drafts/{draftId}` → `revision: 2` (`0` LLM calls).
3. **Xác nhận lưu:** Người dùng bấm "Xác nhận lưu InBody" → `POST .../decision` (`expectedRevision: 2`, `action: "ACCEPT"`, `commandKey: "wf-inbody-acc-001"`). Spring hợp nhất `extractedFields` + `userEditedFields` (không ghép hai ngày đo khác nhau), gọi `InbodyReportService.save` tạo `inbody_reports` version `5`, chuyển draft → `INBODY_SAVED`.

### 8.3 Ví dụ C: Yêu cầu `"1 tháng"` thiếu mốc rõ → Clarification (mùng 1)
1. **Turn 1:** Người dùng nhắn `"Lập cho tôi giáo án tập gym 1 tháng"` (tại `localToday = 2026-12-07`).
2. **Code Parser & `WF-O01`:** Vì câu không nêu tháng bắt đầu và `WF-O01` còn `OPEN`, parser trả `ResolvedPeriod.status = "NEEDS_CLARIFICATION"` với 2 lựa chọn đều bắt đầu từ **mùng 1** (`WF-D07`), không gọi LLM sinh giáo án:
   - Lựa chọn 1 (Tháng hiện tại): `startDate: "2026-12-01"`, `endExclusive: "2027-01-01"`, `inclusiveEndDate: "2026-12-31"`, `totalDays: 31` — kèm lưu ý: *"Tháng hiện tại bao gồm các ngày đã qua (01/12–06/12/2026)."*
   - Lựa chọn 2 (Tháng kế tiếp): `startDate: "2027-01-01"`, `endExclusive: "2027-02-01"`, `inclusiveEndDate: "2027-01-31"`, `totalDays: 31`.
   - Spring tạo `WorkflowDraft` (`PLAN_RANGE_CREATE`, `revision: 1`, `status: NEEDS_INPUT`).
3. **Clarify:** Người dùng chọn Lựa chọn 2 (`"2027-01-01"`) qua `POST /api/v1/ai/workflows/drafts/{draftId}/clarify` (`expectedRevision: 1`, `commandKey: "wf-clarify-period-001"`). Code ghi nhận range `[2027-01-01, 2027-02-01)` (`31` ngày) và gọi Context Builder + Generator sinh nháp (`revision: 2`, `status: DRAFT_READY`). Nếu retry cùng `commandKey`, trả ngay kết quả đã lưu mà không gọi lại generator.

---

## 9. Mapping tới Acceptance IDs (`AT-01` – `AT-38`)

> Lưu ý: Bảng dưới đây phân biệt rõ phần **đã có trong thiết kế contract WF-02** và phần **phụ thuộc WF-03 / các milestone triển khai sau**; chưa có ca nào được chạy nghiệm thu (`NOT_RUN`).

| Acceptance IDs | Mức bao phủ bởi WF-02 Contract | Phụ thuộc thêm (WF-03 / Milestones sau) |
|---|---|---|
| `AT-01`, `AT-30` | Đã thiết kế: ownership matrix, `subjectId`/`actorId` backend-bound, cache scope, erasure. | Triển khai & test tại WF-07, WF-31. |
| `AT-02`, `AT-03`, `AT-33`–`AT-36` | Đã thiết kế: state machine, `PATCH`/`clarify`/replay ordering, dual advisory lock, late completion guard, `"đồng ý"` mơ hồ. | Triển khai & DB integration test tại WF-07, WF-08. |
| `AT-04`–`AT-08`, `AT-37` | Đã thiết kế: `TimeContext` frozen vs new edit, `ResolvedPeriod`, nhánh `NEEDS_CLARIFICATION` cho `WF-O01`/`O03`/`O04`. | Chốt `WF-O01`/`O03`/`O04` và triển khai parser tại WF-05, WF-06. |
| `AT-09`–`AT-16` | Đã thiết kế: `RecognitionContextItem` cho `"bài này"`, `CATALOG`/`CUSTOM`, `ACCEPT` chỉ lưu kho. | Chi tiết kho/merge/dedup & Apply mapping phụ thuộc **WF-03**, triển khai WF-10–14. |
| `AT-17`–`AT-20` | Chỉ mới định nghĩa giao diện `WorkflowDraft` / `TimeContext` / `ResolvedPeriod`. | Phụ thuộc thiết kế kho **WF-03** và Context Builder/Validator tại WF-20–24. |
| `AT-21`–`AT-24` | Đã thiết kế: phân tách 94-field `report.fields` vs `history`, cấm trộn ngày đo, `saveMode`, Confirm mới ghi. | Schema extraction chi tiết tại WF-15 và cổng Measurement tại WF-19. |
| `AT-25`–`AT-27` | Chưa thiết kế chi tiết nutrition trong WF-02. | Chờ quyết định `WF-O02` và thiết kế tại WF-25–27. |
| `AT-28`, `AT-29`, `AT-38` | Đã thiết kế: code-first `0` LLM calls cho parse/edit/decision, metrics theo step không đếm trùng, `null` khi thiếu dữ liệu. | Triển khai instrumentation & benchmark tại WF-09, WF-30 (`WF-O05`). |

---

## 10. Điểm còn mở và Đầu vào cho WF-03, WF-05 – WF-09

### Điểm còn mở (`WF-O01` – `WF-O05`)
- Không tự quyết định trong WF-02. Contract đã thiết kế sẵn nhánh `NEEDS_CLARIFICATION` cho `WF-O01`/`O03`/`O04`, `UsageMetrics` giữ `null` cho `WF-O05`, và tách phần dinh dưỡng cho `WF-O02`.

### Đầu vào bàn giao
- **Cho WF-03 (Kho giáo án & Apply):** Cần chốt cấu trúc `monthly_planner_templates` hỗ trợ range/ngày 31/nhiều tháng, quy tắc khi tháng hiện tại chứa ngày đã qua (như Ví dụ C lựa chọn 1), tùy chọn giờ bài tập khi lưu nháp, và mapping Apply tương thích mẫu 30 ngày cũ.
- **Cho WF-05 / WF-06 (TimeContext & Date Parser):** Implement `TimeContext` (giữ anchor khi retry, cấp mới khi yêu cầu sửa mới) và parser ngày/range.
- **Cho WF-07 / WF-08 (Persistence & Decision):** Implement bảng mới (`V84+` dự kiến), thứ tự auth -> dual lock -> receipt replay -> validation -> domain write, và late completion guard.
- **Cho WF-09 (Router & Metrics):** Implement code-first router và metrics theo step (`modelCalls` vs `visionCalls`, `null` khi thiếu).

## 11. WF-26 hardening — nutrition evidence, daily targets và provider budget

- `totalsComplete` chỉ xác nhận đủ dữ liệu để tính dinh dưỡng; không xác nhận thực đơn phù hợp dị ứng, hạn chế ăn uống hoặc đã đạt target. `validationStatus` và `fullyValidated` biểu diễn kết quả kiểm chứng riêng. Thiếu bằng chứng thành phần/allergen cần thiết là `UNVERIFIED`; tên món không chứa từ khóa không chứng minh không có allergen. Xác nhận chung của người dùng không nâng bằng chứng chưa xác minh thành đã xác minh.
- Target được resolve theo từng ngày qua `NutritionCatalogMealPort.resolveDailyTargetsForRange`, gồm version/khoảng hiệu lực, override và day type từ domain. Day type do LLM cung cấp không phải nguồn thẩm quyền. Khi không xác minh được schedule, phải công khai giới hạn thay vì giả định ngày tập/nghỉ.
- `targetComparison` đối chiếu kcal, protein, carbohydrate và fat khi có target và đơn vị tương thích: thể hiện tổng tính được, target và delta; phân biệt thiếu target với target hợp lệ bằng `0`. Khi chưa có tolerance đã được phê duyệt, `NO_APPROVED_TOLERANCE` không được diễn giải thành đã đạt target hay tự tạo ngưỡng sức khỏe.
- `calculateForFood` dùng transaction cho phép locking read vì `publishedForLogging` lấy `FOR SHARE`. Transaction này chỉ bao quanh đọc catalog và tính toán, không chứa provider call và không ghi Food Log, target hoặc thực đơn domain.
- FastAPI thực thi deadline tổng ở endpoint và kiểm deadline/cancel trước retry, sau HTTP và trước trả `PROPOSED`. Cancellation yêu cầu worker ngừng retry/backoff và loại late output; không bảo đảm ngắt tức thì synchronous socket đang chạy. Socket còn đang chờ chỉ kết thúc khi upstream trả lời hoặc timeout HTTP tương ứng; usage chưa biết giữ `null`/`tokensComplete=false`.
- Mỗi provider attempt phải reserve completion cap trước khi gọi. Usage biết được thì reconcile; usage chưa biết không được coi là `0`, phải giữ reservation cho lần retry. Không biến reservation thành số token thực tế đã đo.
- Phạm vi lưu vẫn là workflow draft: chưa có standalone meal-plan accept handler; `nutritionMealPlanSaveEnabled=false`, ACCEPT không được ghi ngầm sang Food Log hoặc kho giáo án. Live evaluation, Mobile WF-27 và UAT được nghiệm thu riêng.

## 12a. UAT PLAN_RANGE_CREATE — chọn dụng cụ và rà soát bản tham khảo (11/12/2026)

- Clarification dụng cụ là chọn nhiều + nhập thêm, chỉ gửi một `PROVIDE_RANGE_PREFERENCES` khi bấm Tiếp tục. `selection.equipment` là danh sách tên/mã được chuẩn hóa; `bodyweightOnly=true` loại trừ các dụng cụ. Không tạo mục mới trong thư viện thiết bị/bài tập. Không có ngày giáo án thì không hiện nút xem chi tiết.
- Máy cáp dùng `CABLE_MACHINE`; input legacy `CABLE` được chuẩn hóa tương đương trong command/context. Candidate cho generator phải được lọc ở cấp variation theo tất cả REQUIRED và ít nhất một ALTERNATIVE; OPTIONAL không được quảng bá thành requiredEquipment. Bộ lọc tìm kiếm thư viện chỉ là shortlist, không phải bằng chứng variation phù hợp. Validator cuối vẫn chạy; non-generated outcome phải commit receipt FAILED trước trả lỗi, không để rollback thành IN_FLIGHT.
- Clarification hạn chế vận động có mục gợi ý và ô nhập tự do ngay trong chat, cho kết hợp trước khi bấm Tiếp tục. Mỗi dòng hoặc dấu chấm phẩy tạo một mục, giữ dấu phẩy trong mô tả; trim/khử trùng, tối đa 64 ký tự/mục theo backend, báo lỗi không cắt ngầm nội dung. Submit dùng `PROVIDE_RANGE_PREFERENCES`, `selection.limitations`, `noLimitations`, `requireGeneration=true`. Chọn không có hạn chế loại trừ các mục khác; nhập/chọn hạn chế thì `noLimitations=false`. Giữ input khi gửi lỗi; không tự coi nội dung nhập là chẩn đoán hay xác nhận đủ điều kiện y khoa.
- `REVALIDATE_PLAN_RANGE` hỗ trợ lựa chọn owner/reviewer chủ động: `reviewForReferenceSave=true`, `reviewedFindingCodes`, `reviewedPlanDigest`, `reviewedCatalogDigest`, đi kèm `expectedRevision` và `commandKey` như cũ. Chỉ ba finding mang tính rà soát được phép: `WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN`, `WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW`, `WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW`; severity phải là NEEDS_INPUT/UNVERIFIED trong report hiện hành. Không nhận mã khác hoặc digest cũ.
- Backend kiểm authority/replay/revision rồi chạy lại validator không LLM. Chỉ khi plan digest, catalog digest và nguồn domain liên quan còn khớp report đã xem, các finding được xác nhận mới chuyển INFO kèm dấu vết human review. ERROR/BLOCKING, thiết bị thiếu, source drift, missing input hoặc finding ngoài allowlist giữ nguyên. `unverifiedChecks` và phạm vi structural/deterministic cùng medical disclaimer được giữ; PASSED sau human review không phải chứng nhận y khoa hay đã xác minh lịch rảnh.
- Kết quả review lưu `referenceReview` (actor, revision đã xem, thời điểm, codes và digests) trong revision mới; không tự ACCEPT hoặc Apply. Chỉnh nội dung giáo án hủy report/review cũ. `Lưu vào kho` chỉ bật khi DRAFT_READY/PASSED và đủ điều kiện hiện hành; ACCEPT vẫn qua source guard/receipt cũ. Lịch hoạt động chỉ đổi khi người dùng Apply riêng.

## 12c. Danh mục thực phẩm chỉ tham khảo — owner đính chính 11/12/2026

- Quyết định mới này thay điều kiện “phải có thực phẩm PUBLISHED” ở luồng đề xuất thực đơn. AI được đề xuất món và khẩu phần ngoài danh mục, kể cả khi thư viện rỗng. Không tự tạo/publish bản ghi vào danh mục.
- Món chưa đối chiếu đơn nhất, không khai báo catalog ID/key thì giữ `foodNameQuery`, lượng/đơn vị, `foodSource=CUSTOM`, `resolutionStatus=CUSTOM_REFERENCE`. Tên mơ hồ không được tự gán một thực phẩm trong thư viện. ID/key đã khai báo nhưng không tồn tại vẫn là lỗi cần sửa.
- Dinh dưỡng đã đối chiếu tiếp tục tính bằng code cho món có dữ liệu. Món ngoài danh mục hiện giữ `computedNutrients=null`, tổng thiếu dữ liệu giữ null/`totalsComplete=false`, không điền 0 hay tự tuyên bố đạt Target. Chưa bổ sung kcal/macros ước tính do LLM trong phiên này; nếu bổ sung sau phải tách provenance khỏi số đã đối chiếu.
- `UNVERIFIED` có thể lưu tham khảo qua ACCEPT theo WF-27b; giữ cảnh báo và `fullyValidated=false`, không tự ghi Food Log/Target hoặc Apply. Trùng dị ứng/hạn chế trực tiếp vẫn `CONFLICT_DETECTED` và bị chặn, dù món là CUSTOM. Không coi tên món không trùng keyword là bằng chứng an toàn thành phần.
- Provider được phép chọn món tự do, dùng catalog key null ngoài danh mục; ngày/khẩu phần/schema/budget/quyền/source guards giữ nguyên. Danh mục không còn là blocker nghiệm thu positive flow; chất lượng model và UAT thiết bị vẫn cần bằng chứng riêng.

## 12b. Hội thoại thực đơn tối giản — owner yêu cầu 11/12/2026

- “Đề xuất thực đơn” không kèm ngày dùng 3 ngày từ `TimeContext.localToday`; khoảng ngày đã nêu vẫn theo date resolver, mốc mơ hồ thì hỏi lại. Không dùng mặc định này để thay ngày chỉ định rõ.
- Dùng mục tiêu dinh dưỡng hiện có. Thiếu target hiệu lực thì hướng dẫn thiết lập, không tự sinh/ghi strategic Target. Chưa biết dị ứng thì hỏi ngay trong chat, không mặc định là không có. Sở thích/hạn chế được lấy từ tin nhắn và draft cùng conversation đã kiểm quyền; không bắt nhập form.
- Bỏ form `PROVIDE_DIETARY_PREFERENCES` trên Mobile; chưa có món thì không hiện nút xem đề xuất. Trả lời chat dùng cùng draft và revision mới nhất. Nếu có nhiều draft meal đang chờ thì hỏi chọn, không tự gán câu trả lời.
- Yêu cầu đổi món được truyền vào sở thích/hạn chế và sinh lại qua `PROVIDE_DIETARY_PREFERENCES` với `selection.regenerateMeals=true`, ngoài transaction, giữ khoảng ngày. Cập nhật khẩu phần thủ công vẫn dùng deterministic revalidation; không gọi LLM cho phép tính kcal/macros.
- Không tự lưu, không Apply, không sửa Food Log/Target. Chỉ lưu sau ACCEPT hợp lệ theo WF-27b; pending/stale/conflict vẫn bị chặn. Catalog rỗng thì giữ thông tin ăn uống trong draft và báo thiếu dữ liệu, không bịa món/giá trị để vượt prerequisite.

## 12. WF-27 — Mobile preview/edit/revalidation & Đề xuất contract lưu thực đơn độc lập

### 12.1 Contract Editor & Revalidation trên Workflow Draft (`NUTRITION_MEAL_PLAN`)
- **Mở/đọc lại draft:** Tái sử dụng `GET /api/v1/ai/workflows/drafts/{draftId}`, `GET /api/v1/ai/workflows/conversations/{conversationId}/drafts` và `GET /api/v1/ai/workflows/capabilities` (`nutritionMealPlanEnabled`, `nutritionMealPlanSaveEnabled=false`).
- **`PATCH /api/v1/ai/workflows/drafts/{draftId}` (`EDIT_NUTRITION_MEAL_DAY`):**
  - Cho phép khi draft ở `DRAFT_READY` hoặc `NEEDS_INPUT` (khi đã có `days`).
  - Chỉ nhận `summary` và `mealDayUpdates` (`date` trong `[startDate, endExclusive)`, `notes`, `itemOps`: `UPDATE`/`ADD`/`REMOVE` theo `itemId` ổn định với các trường `catalogFoodId`, `foodNameQuery`, `quantity > 0`, `basis` `GRAM|SERVING|MILLILITRE`, `portionLabel`, `preparationState` `RAW|COOKED|UNSPECIFIED`).
  - Cấm tuyệt đối các trường thẩm quyền/tính toán (`totalsComplete`, `validationStatus`, `fullyValidated`, `effectiveTargets`, `nutritionGoalId`, `nutritionGoalVersion`, `nutritionTargetVersion`, `targetComparison`, `totals`, `computedNutrients`, `computedGrams`, `allergenVerificationStatus`, `restrictionVerificationStatus`, `findings`, `unresolvedItems`).
  - Bất kỳ chỉnh sửa món/lượng/đơn vị nào đều làm mất hiệu lực phép tính và kiểm chứng cũ (`totalsComplete=false`, `fullyValidated=false`, `validationStatus="NOT_VALIDATED"`, `mealPlanValidationPending=true`, `status=NEEDS_INPUT`, `clarificationType="REVALIDATE_NUTRITION_MEAL_PLAN"`), đồng thời giữ nguyên các ngày và bữa không sửa.
- **`POST /api/v1/ai/workflows/drafts/{draftId}/clarify`:**
  - `REVALIDATE_NUTRITION_MEAL_PLAN`: chạy 3-phase ngoài DB transaction (`0` LLM calls), đọc lại `WorkflowNutritionContextBuilder`, `resolveDailyTargetsForRange`, đối chiếu Food DB (`NutritionCatalogMealPort`) và `NutritionMealPlanService.revalidateEditedDraft`, trả `candidateOptions` khi `AMBIGUOUS_FOOD_MATCH`, kiểm `expectedRevision` & `WF_LATE_COMPLETION_DISCARDED`.
  - `PROVIDE_DIETARY_PREFERENCES`: nhận `{ allergies, noAllergiesReported, foodRestrictions, dietaryPreferences }` với validation chặt của `WorkflowNutritionContextBuilder`; nếu chưa có `days` thì gọi `proposeAndCompute`, nếu đã có `days` thì chạy `revalidateEditedDraft` (`0` LLM calls).
- **Ranh giới lưu hiện tại:** `nutritionMealPlanSaveEnabled=false`; `ACCEPT` trả `501 WF_DOMAIN_HANDLER_NOT_IMPLEMENTED`. Mobile ẩn nút lưu chính thức để tránh 501, hiển thị rõ trạng thái bản nháp và không ghi `food_log_items`, `nutrition_targets`, `planned_meals` hoặc `monthly_planner_templates`.

### 12.2 Contract lưu thực đơn tham khảo độc lập (`WF-27b` — ĐÃ CHỐT PHẠM VI 09/12/2026)
- **Trạng thái phê duyệt:** Chủ dự án đã xác nhận phạm vi `WF-27b` ngày `09/12/2026`:
  1. Cho lưu bản thực đơn tham khảo còn `UNVERIFIED`, giữ nguyên nhãn, `findings`, `unverifiedChecks` và cảnh báo (tuyệt đối không đổi `fullyValidated=false` thành `true` khi lưu).
  2. Cho lưu nhiều bản tham khảo độc lập, kể cả chồng ngày.
  3. Chưa triển khai `ACTIVE`, chọn thực đơn đang sử dụng hoặc tự áp dụng.
  4. PT/agent chỉ đề xuất; Học viên quyết định cuối cùng việc lưu.
  5. Không tạo Food Log (`food_log_items`), không sửa Nutrition Target (`daily_nutrition_targets`/`nutrition_proposals`) hoặc lịch tập (`monthly_planner_templates`/`workout_schedule_batches`).
- **Phân biệt 3 thực thể dữ liệu:**
  1. **Persistent workflow draft (`fitness.ai_workflow_drafts`, `NUTRITION_MEAL_PLAN`):** Bản nháp đang làm việc/chỉnh sửa trong luồng AI.
  2. **Bản thực đơn tham khảo đã được người dùng lưu (`fitness.nutrition_meal_plans`):** Sở hữu bởi module `nutrition` (Flyway `V90__nutrition_meal_plan_references.sql`), lưu bất biến sau khi Học viên xác nhận lưu từ `ACCEPT`; giữ `owner_id`, `confirmed_by_actor_id`, `title`, `[start_date, end_exclusive)`, `timezone`, `totals_complete`, `validation_status`, `fully_validated`, `unverified_checks_json`, `findings_json`, `target_references_json`, `provenance_json`, `days_json` (từng ngày/bữa/món, food identity/revision, lượng, đơn vị/basis, preparationState, computed nutrients), `source_draft_id`, `source_draft_revision`, `command_key`, `version`, timestamps. Không có cột `ACTIVE`/chọn dùng; không dùng `food_log_items`, `planned_meals` hay `monthly_planner_templates`.
  3. **Nhật ký thực phẩm thực sự đã ăn (`fitness.food_log_items`):** Chỉ ghi khi người dùng log bữa ăn thực tế; không tự sinh từ việc lưu thực đơn tham khảo.
- **Điều kiện lưu theo từng trạng thái (`ACCEPT` qua `NutritionMealPlanAcceptHandler`):**
  - `VALIDATED` (với `!mealPlanValidationPending` & `validatedRevision == revision`): **Được lưu** với `validationStatus=VALIDATED`, `fullyValidated=true`.
  - `UNVERIFIED` do thiếu bằng chứng dị ứng/Food DB/target (với `!mealPlanValidationPending` & `validatedRevision == revision`): **Được lưu làm bản tham khảo** với `validationStatus=UNVERIFIED`, `fullyValidated=false` và toàn bộ `findings`/`unverifiedChecks`/cảnh báo được giữ nguyên.
  - `NEEDS_INPUT` / `NOT_VALIDATED` / `mealPlanValidationPending=true` / `validatedRevision != revision` (validation cũ bị stale sau `PATCH` chỉnh sửa): **Bị chặn** (`422 WF_VALIDATION_REQUIRED` hoặc `409 WF_VALIDATION_STALE`) -> bắt buộc chạy `REVALIDATE_NUTRITION_MEAL_PLAN` trước.
  - `CONFLICT_DETECTED` / `BLOCKED` / `ERROR` / schema sai / quyền sai (`TRAINER` hoặc cross-user) / `409 WF_SOURCE_VERSION_DRIFT` / account erasure: **Bị chặn** — không được lợi dụng chính sách lưu `UNVERIFIED` để bỏ qua lỗi hoặc xung đột đã phát hiện.
- **Quyền, Idempotency, Source Guard & API:**
  - Chỉ Học viên sở hữu (`actorId.equals(subjectId)` và không bị erasure/disable) mới được `ACCEPT` (`MEAL_PLAN_SAVED`) và đọc kho thực đơn tham khảo (`GET /api/v1/nutrition/meal-plans`, `GET /api/v1/nutrition/meal-plans/{planId}`). `TRAINER` chỉ có thể tham gia luồng đề xuất/nháp nếu có scope, **không** được xác nhận lưu thay Học viên (`403`).
  - `AiWorkflowCommandService` chạy 3-phase lock (`wf-draft:{draftId}` + `wf-src:{subjectId}`), replay idempotent theo `commandKey` (không tạo bản lưu trùng), kiểm `expectedRevision`, expiry, quyền và kiểm tra source drift đối với Nutrition Target / Food DB catalog / account status trước commit (không gọi model/provider trong transaction; note: các writer legacy trực tiếp ngoài `AiWorkflowCommandService` chưa dùng `wf-src` lock nên chỉ phát hiện drift tại Phase 2–3 check, không tuyên bố chống TOCTOU toàn diện với writer không dùng fence).
  - Feature flag: `ai.workflow.nutrition-meal-plan-save-enabled` (mặc định `false` trong `application.yml`), phơi bày qua `/api/v1/ai/workflows/capabilities` (`nutritionMealPlanSaveEnabled = nutritionMealPlanEnabled && nutritionMealPlanSaveEnabled`).

### 12.3 Một Kho giáo án — đính chính của chủ dự án 12/12/2026

Quyết định này thay phương án tách nhóm/kho/viewer thực đơn trước đó. “Giáo án” là tên sản phẩm chung cho kế hoạch tập, ăn hoặc cả hai.

- `plannerLibraryApi` là adapter đọc hai domain hiện có thành một collection `PlannerTemplate`, dùng chung query `monthly-planner-templates` theo actor/auth epoch/capability epoch. Màn `PlannerLibraryScreen`, controller `usePlannerLibrary`, danh sách/thẻ `PlannerLibraryContent`, lịch và chi tiết ngày là cùng component cho mọi bản. Không có nhóm/tab/kho thực đơn riêng.
- Nutrition ACCEPT vẫn tạo đúng một bản trong domain nutrition. Adapter không sao chép/ghi lại dữ liệu sang planner, không gộp với bản khác, không thêm bài tập. Các bản nutrition đã lưu trước sửa được đọc bằng ID gốc. Snapshot nguyên bản, provenance, timezone, ngày, món/khẩu phần/đơn vị/dinh dưỡng và cảnh báo được giữ trong model đọc; unknown không thành 0.
- Khi mở bản đã lưu, lịch ở chế độ xem. Chọn ngày hiện `PlannerDaySummary`; bữa ăn đi qua `MealPlanDayTimeline` chung (giờ bên trái/đường tím/viền vàng). Ngày có thể chỉ có bài, chỉ có bữa hoặc cả hai. Giờ fallback là gợi ý hiển thị, không ghi lịch. Cơ chế chỉnh sửa planner có sẵn được vào rõ ràng bằng “Chỉnh sửa giáo án”; không đưa editor vào chế độ xem hay popup đề xuất.
- Thẻ chatbot trước lưu có “Xem chi tiết” / “Lưu giáo án”; sau backend xác nhận thành công hiện “Đã lưu” và vẫn xem chi tiết được. Cả hai loại ACCEPT invalidate cùng cache kho của actor/session. Không có nút mở kho, không tự chuyển màn. Retry giữ commandKey/revision; không optimistic success.
- Việc thống nhất kho không mở rộng writer/Apply. Saved nutrition reference vẫn bất biến theo contract WF-27b; Apply cho nguồn này bị chặn rõ trong controller và hiển thị lý do. Lưu không thay selection ACTIVE/lịch, actual workout, Food Log hoặc Nutrition Target. Quyền, revision, source guard và UNVERIFIED giữ nguyên.
- Endpoint nutrition trả 404 cho bản không thuộc actor. Các route/export legacy chỉ dùng lại màn/controller chung, không còn renderer/kho riêng. Không cần migration.
- Bằng chứng cũ ở `reports/meal-library-save-fix-20261212/` là checkpoint trước đính chính. Bằng chứng hiện hành ở `reports/unified-planner-library-20261212/`. Test renderer và bundle không thay nghiệm thu trên thiết bị.


### 12.4 Apply thực đơn vào lịch chung — owner authorization 12/12/2026

Yêu cầu trực tiếp mới thay giới hạn Apply của mục 12.3; các checkpoint lịch sử vẫn được giữ. ACCEPT vẫn chỉ lưu kho, không Apply. Student có quyền lập lịch hiện tại chủ động chọn ngày bắt đầu và xác nhận phạm vi thay thế.

- `POST /api/v1/planner/nutrition/{id}/apply` đọc bản nutrition đã ACCEPT qua domain port, giữ ID/source gốc, không sao chép thành workout template. Cùng lifecycle/transaction/selection/receipt/audit và API tháng như Apply planner. Backend giữ account authority và SELF_DIRECTED guard hiện có; không mở quyền Student ghi đè lịch HUMAN_COACH.
- `startDate`, `replaceConfirmed=true`, `expectedSelectionVersion` và phiên bản mọi tháng trong preview là bắt buộc cho luồng mới. Giữ độ lệch tất cả ngày từ đầu bản gốc, kể cả ngày nghỉ/khoảng trống và xuyên tháng/năm. Không gộp nguồn thư viện với một bản khác. Client hiển thị ngắn nội dung lane và phạm vi sẽ thay thế trước khi gửi; phiên bản thay đổi sau preview trả 409, không tự ghi đè.
- Mobile gửi planner có ngày bắt đầu tới `POST /api/v1/planner/templates/{id}/apply-range` (cùng service Apply). Backend cũ sẽ 404 route mới thay vì bỏ qua `startDate` rồi áp nhầm ngày cũ. Nutrition dùng `/planner/nutrition/{id}/apply`; client legacy tiếp tục endpoint `/templates/{id}/apply` cũ.
- Apply có startDate yêu cầu REPLACE_ALL. Thay toàn bộ lịch tập và ăn dự kiến cá nhân trong khoảng ngày đã xác nhận, bao gồm ngày trống. Giữ ngày ngoài phạm vi.
- Tháng mới trong `monthly_planner_revisions.days` là nguồn Backend mà Personalize/Home hiện đọc, không tạo thêm hàng `planned_meals` song song gây trùng hai nguồn lịch. `nutritionDay` giữ snapshot gốc, portions/units/null nutrients/CUSTOM_REFERENCE, verification/findings/provenance/source date/timezone. Applied date ở key tháng; source date không bị sửa. Không match lại catalog, không nâng UNVERIFIED hay cần catalog có dữ liệu. Giờ fallback của slot chỉ để hiển thị; giờ chưa lưu được giữ trống trên lịch.
- Retry chính xác body/commandKey trả receipt cũ, kể cả phiên bản lịch đã tăng. Tài khoản bị thu hồi không được replay. Same-key concurrent Apply chỉ tạo một selection/revision set. Kết quả gồm toàn bộ `appliedMonths` và `activeSelection`; chỉ sau commit Mobile cập nhật/invalidate cache theo actor/auth/capability rồi đọc Backend. API workout cũ không có startDate giữ hành vi legacy/FROM_TODAY cho client cũ.
- V92 bổ sung source nutrition có FK thật cho selection, không đổi dữ liệu source/không tạo template giả. Migration được chuẩn bị và chỉ chạy trong Testcontainers; chưa chạy DB dev. Phải áp dụng V92 qua quy trình được owner cho phép trước khi chạy Backend mới.
- Tầng trình bày dùng tên ngắn cho tên AI dạng mô tả (kể cả bản cũ); tên ngắn tự đặt được giữ, DB không rename hàng loạt. Card chỉ tên/range/Apply-status; viewer là popup lịch/day timeline chung, một nhãn “Dinh dưỡng chưa xác minh”, không liệt kê cảnh báo generic lặp. Dị ứng/hạn chế cụ thể vẫn nằm tại món/bữa liên quan. Không gọi AI để đổi tên.

Bằng chứng và giới hạn: `reports/planner-meal-apply-20261212/handoff.md`. Source/renderer/HTTP tests không phải Device UAT.
# Planner Apply runtime supplement — 12/12/2026

The pending V92 also adds nullable `monthly_planner_revisions.replaced_workout_days`. API `replacedWorkoutDays` separates workout-lane replacement from `replacedDays` (any lane). Historical meals-only receipts can have an empty array. REPLACE_ALL includes each affected day. Absent/null follows historical replacement semantics. This changes projection metadata only, with no Food Log, Nutrition Target, execution or active Workout Plan mutation. Runtime update and real API readback were subsequently completed with explicit owner approval; see `reports/planner-apply-runtime-20261212/execution-result.md`. Device UAT remains NOT RUN.

## Reference meal-hour edits — owner request 12/12/2026

Accepted nutrition facts/provenance retain their source. Before promotion, the legacy API lets the owning Student edit local meal time and persist stable per-day mealId through PATCH /nutrition/meal-plans/{planId}/meal-times with source expectedVersion and exact commandKey retry. This edit is neither ACCEPT nor Apply, does not change validation status, and does not modify already applied calendar snapshots. A new Apply uses the latest saved reference version. A missing time permits a separate suggestion. Stable identity is mealId (legacy original-unsorted-index ID), not mealSlot or chronological position. See contracts/openapi/nutrition-reference-times.yaml and reports/planner-meal-times-20261212/handoff.md. V93 was subsequently applied to dev with explicit owner approval; live save/GET/cross-month Apply/GET and retry checks PASS. Device UAT NOT RUN; see reports/planner-meal-times-20261212/execution-result.md.

### Meal suggestion and confirmation

Spring assigns local HH:mm suggestedTime with timeStatus SUGGESTED after provider output validation. The provider does not choose clock authority. Existing edited clocks win, followed by explicit meal times in dietary preferences, then 07:00, 12:00, 15:30 and 19:30 by slot. Repeated slots use distinct available clocks. Old references gain suggestions on read without a migration. An explicit PATCH stores time with EDITED. Chosen-start Apply requires useSuggestedTimes=true for missing meal clocks and stores CONFIRMED in the rich calendar snapshot. The source version, recipe, portions, unknown nutrients and verification status remain unchanged. See reports/planner-suggestions-20261212/handoff.md.

## Quyết định giáo án cá nhân 12/12/2026

Mục này thay thế các quy tắc trước về giới hạn sửa thực đơn và thay thế từng phần. Giáo án chung mặc định có cả tập và ăn. PLAN_RANGE_CREATE giữ days của phần tập và nutritionPlan.days theo cùng ISO date. Ngày nghỉ vẫn có bữa ăn. Khi bổ sung nội dung, giữ draftId và kiểm revision. ACCEPT lưu một giáo án. Không tự Apply.

Thực đơn V90–93 dùng lại ID khi lưu bằng PUT /planner/templates/{id}, expectedVersion của bản gốc, DATED_RANGE, giữ khoảng ngày và timezone. Bản gốc trở thành lịch sử. Biểu diễn danh sách ưu tiên template theo UUID. Apply có startDate cần scopeMode REPLACE_ALL, replaceConfirmed, expectedMonthVersions và expectedSelectionVersion. Hai phần kế hoạch dự kiến cá nhân trong [startDate, endExclusive) được thay cùng nhau kể cả ngày trống. Giờ gợi ý cần xác nhận riêng. Không ghi nhật ký thực hiện hoặc đổi mục tiêu.

## M1 · Hội thoại giáo án (12/12/2026)

Không thêm endpoint hay loại lệnh công khai. Text trong POST turns được Spring kiểm tra và có thể chuyển thành PROVIDE_RANGE_PREFERENCES trên đúng revision. Không mở rộng allowlist selection từ client. Câu trả lời chưa đủ dữ liệu tiếp tục CLARIFICATION_REQUIRED. Không diễn giải đồng ý mơ hồ thành ACCEPT. Đổi mục tiêu tạm không sửa hồ sơ.

- V85 PLAN_SOURCE với source_schema_version pending-plan-v1 dành cho yêu cầu chưa có draft. context_json gồm content, duration (ngày), start (ngày địa phương), slots, waitingFor, cancelled. Giới hạn đọc 24h, không dùng sau khi có turn gắn draft mới. Xác thực theo PLAN_RANGE_CREATE. Sau khi tạo draft, revision là nguồn chính.
- payload.preferences có thể thêm temporaryGoal, trainingLocation, preferredTime (HH:mm), preferredWeekdays, unavailableWeekdays, excludedEquipment, dumbbellQuantity và weightPerDumbbellKg, cùng dữ liệu kiêng/dị ứng đã khai báo. Trường thiếu không phải số 0. Chỉ trường tạm tập được chọn lọc đưa vào modelContext dạng object hiện có. Cấm tự đổi Nutrition Target, tạo lịch hay ghi dữ liệu đã thực hiện.
- V86 FAILED CLARIFY sinh khoảng có thể chứa response_json nội bộ {rangeInput,time,period}. Chỉ dùng làm input khi actor/draft/revision khớp và được kiểm quyền, không phải response thành công. Replay cùng key theo fingerprint, thử sinh mới sau lỗi dùng key mới. Không log nội dung.
- Thời lượng ngày/tuần dùng lịch địa phương, mốc mặc định hôm nay khi cho phép. Sửa điểm bắt đầu giữ số ngày. Ngày kết thúc loại trừ. Mốc tháng chưa rõ cần hỏi lại. Xem [quy tắc](../../reports/agent-conversation-m1-20261212/temporal-resolution.md).

## M2 · Ngữ nghĩa nội bộ 12/12/2026

[PlanIntent và PlanReply](../../reports/agent-conversation-m2-20261212/intent-and-slot-contract.md) chạy trước khi chọn draft. [Phân loại dự phòng](../../reports/agent-conversation-m2-20261212/semantic-fallback.md) chỉ dẫn tới đọc hoặc hỏi lại. Không đổi DTO Mobile, quyền hay quyết định Save/Apply.

## M3 · Chỉnh sửa đề xuất thống nhất

Giữ endpoint và DTO. [Sửa cục bộ](../../reports/agent-conversation-m3-20261212/scoped-plan-editing.md) chỉ cập nhật bản nháp đã kiểm tra revision. Khi phần ăn thiếu ngày, giữ phần tập và hỏi lại theo [quy tắc recovery](../../reports/agent-conversation-m3-20261212/generator-recovery.md). Không tự Save/Apply.

## CV-13 M4.2F · hợp đồng QA nội bộ · IN_REVIEW

Shadow.turn nhận Context từ host tin cậy, thời điểm và message hoặc lựa chọn draft riêng. Không nhận định danh đích từ model. Frame phân biệt intent, domain nội dung, operation, scope đối tượng, reference, resolved, slots, preserve, negative, correction, calendar, evidence, confidence, rejected, missing và question. Slot cục bộ như session, time hoặc grams giữ yêu cầu trước khi chọn đích. Confidence RULE chỉ nguồn luật, không phải xác suất. executable luôn false.

Adapter dùng Interpretation cv13-v3 đã kiểm tra trong test host. Không đổi API public hoặc contract V4.1 niêm phong. Không cập nhật hồ sơ, lịch, nhật ký hoặc draft. Backend vẫn kiểm quyền, revision và xác nhận. [Chi tiết](../../reports\agent-conversation-m4.2f-20261213/context-preservation.md).

## M4.2G · cv13-context-qa1 · IN_REVIEW

Chỉ test host nội bộ dùng POST /internal/v1/workflows/intent/interpret/context. [Hợp đồng, schema và fixture](../../reports\agent-conversation-m4.2g-20261213/semantic-contract.md). Giữ /interpret v3. Spring cung cấp snapshot tối thiểu, kiểm quyền và revision tại chỗ. FastAPI không lưu hội thoại. Không truyền ID vào provider và không nhận lệnh từ kết quả. Shadow không thay response, PendingPlan hoặc draft. Dữ kiện tạm và nhiều thay đổi chưa giải quyết không đủ căn cứ cho bất kỳ mutation nào. Không có thay đổi API công khai.


## M4.2H · 13/12/2026 · CV-13 IN_REVIEW

cv13-context-qa1 giữ schema G. Kiểm evidence độc lập theo trường, fail closed envelope. ContextPreview chỉ test, INFORMATION/NONE, không cấp quyền thực thi. SemanticEdits là proposal nội bộ. [Bằng chứng](../../reports/agent-conversation-m4.2h-20261213/implementation.md).


## M4.2I-A · 13/12/2026 · CV-13 IN_REVIEW

QaMain và QaPreview chỉ trong artifact synthetic. POST conversation/turns giữ assistantMessage, proposal nội bộ gắn ID và revision từ Spring. Không cấp quyền Save/Apply. Không bật ASSIST. [Bằng chứng](../../reports/agent-conversation-m4.2ia-20261213/implementation.md).


## M4.2I-B · 13/12/2026 · CV-13 IN_REVIEW

cv13-ib-1 là prompt QA. Proposal tách Result, ledger tạm chỉ cho loopback, preview CAS theo epoch. Không đổi API sản phẩm hay quyền Save/Apply. [Bằng chứng](../../reports/agent-conversation-m4.2ib-20261213/implementation.md).
