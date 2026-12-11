# Báo cáo khảo sát hiện trạng mở rộng agent theo workflow (WF-01)

**Ngày khảo sát:** 07/12/2026 (UTC+7)  
**Task:** WF-01 (Milestone WF-M0)  
**Đặc tả tham chiếu:** [Đặc tả mở rộng agent theo workflow](../08-ai/agent-workflow-extension-spec.md) · [Roadmap](agent-workflow-extension-roadmap.md) · [Tiến độ](agent-workflow-extension-progress.md) · [Nghiệm thu](agent-workflow-extension-acceptance.md)

---

## 1. Baseline và phạm vi đã kiểm tra

### 1.1 Git & Workspace Baseline
- **Branch:** `feat/fitness-agent-upgrade` (up to date with `origin/feat/fitness-agent-upgrade`)
- **Commit HEAD:** `4f3f455`
- **Thay đổi đang có trong working tree trước khi khảo sát (đã giữ nguyên):**
  - Modified: `docs/07-development/README.md`, `docs/08-ai/README.md`
  - Untracked: `docs/07-development/agent-workflow-extension-acceptance.md`, `docs/07-development/agent-workflow-extension-progress.md`, `docs/07-development/agent-workflow-extension-roadmap.md`, `docs/08-ai/agent-workflow-extension-spec.md`
- **Lưu ý môi trường cục bộ:** File `services/ai-service/.env` cục bộ đang bật `AI_EXERCISE_IMAGE_ENABLED=true` (làm test `test_default_disabled_does_not_import_torch` trong `tests/test_exercise_image_adapter.py` fail khi chạy pytest mặc định). Không thay đổi cấu hình trong phiên khảo sát này.

### 1.2 Phạm vi đã kiểm tra
1. Agent loop, model adapter, tool gateway và API hội thoại (`services/ai-service`, `services/backend/.../modules/ai`, `apps/mobile`).
2. Nhận diện bài tập từ ảnh, kết quả có cấu trúc và khả năng tham chiếu "bài này" ở lượt chat sau.
3. Kho giáo án, lịch cá nhân hóa, bài `CATALOG`/`CUSTOM`, giới hạn 30 ngày và luồng `Apply`.
4. Schema, biểu mẫu, API, version và cơ chế lưu InBody.
5. Nguồn dữ liệu cho cá nhân hóa: mục tiêu, measurement, tiến độ, lịch sử tập, thiết bị, lịch rảnh và dinh dưỡng.
6. Quyền Student/Trainer, ownership, retry/idempotency, concurrency, cancellation và kiểm thử hiện có.
7. Contracts, Flyway migrations và cấu hình giới hạn liên quan.

---

## 2. Bảng hiện trạng theo 7 mảng khảo sát

| Thành phần | Hành vi hiện có | Bằng chứng file / symbol | Phần tái sử dụng | Phần còn thiếu | Thay đổi dự kiến |
|---|---|---|---|---|---|
| **1. Agent loop, model adapter, tool gateway & API hội thoại** | - FastAPI `BoundedAgentRunner` chạy loop giới hạn (`maxModelTurns=5`, `maxToolCalls=8`, `maxSearchCalls=2`, `deadlineSeconds=45.0`), có kiểm `is_cancelled` và `asyncio.timeout`.<br>- `OpenAiAgentModelAdapter` gọi `/v1/chat/completions` với `json_schema` strict (`AGENT_FINAL_RESPONSE_SCHEMA`), `parallel_tool_calls=False`, `store=False`.<br>- `ToolGateway` kiểm allowlist, validate args bằng Pydantic, gọi lại Spring `/internal/v1/agent/tools/*` kèm `X-Internal-Service-Key`.<br>- Spring `AiAgentConversationService` quản lý conversation/turn (`ai_conversations`, `ai_conversation_turns`), giữ `operation_key` idempotency, cancel race guard (`AiRunStatus.CANCELLED`), và history tối đa 12 messages (6 turns). | - `services/ai-service/app/agent/loop.py` (`BoundedAgentRunner`)<br>- `services/ai-service/app/agent/model_adapter.py` (`OpenAiAgentModelAdapter`, `SimulatedAgentModelAdapter`)<br>- `services/ai-service/app/agent/tools.py` (`ToolGateway`)<br>- `services/ai-service/app/agent/schemas.py` (`AgentRunBinding`, `AgentTurnRequest`, `AgentTurnResponse`, `ProposedActionDraft`)<br>- `services/ai-service/app/api/routes/internal_agent.py` (`execute_agent_turn`)<br>- `services/backend/.../ai/application/service/AiAgentConversationService.java`<br>- `services/backend/.../ai/adapter/in/web/AiAgentConversationController.java` (`/api/v1/ai/conversations`)<br>- `apps/mobile/src/services/aiAgentApi.ts`, `apps/mobile/src/types/aiAgent.ts` | - Cơ chế `AiRun` binding, `operation_key` idempotency, cancel race guard, không giữ DB transaction khi gọi HTTP.<br>- `ToolGateway` pattern (allowlist + Spring authorization trên từng tool call).<br>- `AiAgentConversationController` & Mobile `aiAgentApi` (kèm auth/capability epoch guard). | - Chưa có workflow router (code-first) và persistent workflow `Draft` / `revision` độc lập với `AiRun`.<br>- `AgentRunBinding` chưa có `TimeContext` (serverNow, timezone, localToday snapshot); trường `coachingMode` đã có trong schema Python (`schemas.py`) nhưng Spring `executeViaFastApi` chưa truyền vào `binding`.<br>- `internal_agent.py` gọi `runner.run(request)` chưa truyền `is_cancelled`.<br>- `OpenAiAgentModelAdapter` không trích xuất/trả về token usage (`inputTokens`/`outputTokens`) trong `AgentTurnResponse`.<br>- `ProposedActionDraft` chỉ hỗ trợ `F03_WORKOUT_ADJUSTMENT` và `F05_WORKOUT_RESCHEDULE`. | - Mở rộng `AgentRunBinding` thêm `TimeContext`, `coachingMode`, `activeDraftRef`.<br>- Thêm workflow state/draft persistence bảng mới ở Spring, tách riêng khỏi `AiRun`.<br>- Bổ sung token/cost/latency metrics vào `AgentTurnResponse` và `AgentStepTrace`.<br>- Thêm deterministic router & workflow endpoints cho Draft/Decision (`Accept`/`Edit`/`Reject`/`Cancel`). |
| **2. Nhận diện bài tập từ ảnh & tham chiếu "bài này"** | - `LlmExerciseImageRecognizer` nhận diện open-vocabulary (`SUPPORTED`, `OUT_OF_SCOPE`, `ASK`) trả `predicted_label` (1–120 ký tự), không bịa rep/load/completion.<br>- `ExerciseImageInferenceLimiter` giới hạn concurrency/queue (`max_concurrency=2`, `max_queue_size=8`).<br>- Spring lưu `attached_media_id` trên `ai_conversation_turns` (tối đa 1 ảnh/turn) và `ToolGateway` chặn gọi lặp `recognize_exercise_image` trong cùng turn.<br>- Adapter trả câu text tiếng Việt: `"Ảnh cho thấy bài <label>."` kèm limitation chưa đối chiếu catalog. | - `services/ai-service/app/services/exercise_image_vision.py` (`LlmExerciseImageRecognizer`, `ExerciseVisionOutput`)<br>- `services/ai-service/app/services/exercise_image_limiter.py` (`ExerciseImageInferenceLimiter`)<br>- `services/ai-service/app/agent/model_adapter.py` (`_build_decision_from_image_observation`)<br>- `services/backend/.../ai/adapter/in/web/AiExerciseImageMediaController.java`<br>- `services/backend/.../db/migration/V70__ai_exercise_image_media_binding.sql` | - `LlmExerciseImageRecognizer` (schema strict, `ASK`/`OUT_OF_SCOPE` fail-closed, prompt injection guard).<br>- `ExerciseImageInferenceLimiter` & media binding (`attached_media_id`, `ExerciseImageMediaPort`). | - Kết quả nhận diện chỉ lưu dạng câu text `assistant_message`; không lưu structured recognition result (`predictedLabel`, `decision`, `mediaId`, `hash`) vào context để lượt sau hiểu "bài này".<br>- Chưa có bước đối chiếu `CATALOG` (ID/alias/biến thể) vs `CUSTOM` bằng code.<br>- Chưa có cache kết quả đọc ảnh theo `(subjectId, mediaHash, model/prompt/schemaVersion)`. | - Lưu structured recognition artifact gắn `conversationId` + `mediaId` + `turnId` để multi-turn ("bài này") dùng lại không cần gọi Vision lại.<br>- Thêm matcher code-first đối chiếu Exercise Catalog; không khớp thì đề xuất `CUSTOM` (không insert catalog).<br>- Thêm cache có kiểm quyền mỗi lần reuse. |
| **3. Kho giáo án, lịch cá nhân hóa, CATALOG/CUSTOM & luồng Apply** | - `MonthlyPlannerService` quản lý:<br>  + `templates`: `monthly_planner_templates`, giới hạn cứng **tối đa 30 ngày** (`validateDays(input.days(), 30, true)`), bắt buộc `time` (`HH:mm`) cho mọi bài tập và bữa ăn có nội dung, chống trùng giờ trong cùng ngày.<br>  + `Exercise` hỗ trợ `source="CATALOG"` (UUID kiểm qua `ExerciseCatalogUseCase.getDetail`) hoặc `source="CUSTOM"` (`id` phải rỗng).<br>  + `apply`: chỉ `SELF_DIRECTED` (`requireSelfDirected`), chỉ áp dụng vào **tháng hiện tại** theo timezone, ghi đè ngày 1..30 (`replaceDays` xóa ngày trống trong template), gọi `cancelReplacedWorkouts` hủy executable occurrences.<br>  + `saveMonth`/`saveCalendars`: cho phép đến `lengthOfMonth()` (có ngày 31), `requireItemTimes=false`. | - `services/backend/.../workout/application/service/MonthlyPlannerService.java`<br>- `services/backend/.../workout/adapter/in/web/MonthlyPlannerController.java` (`/api/v1/planner`)<br>- `services/backend/.../db/migration/V78__monthly_planner_library.sql`<br>- `apps/mobile/src/services/monthlyPlannerApi.ts` | - Mô hình `Exercise` (`CATALOG` vs `CUSTOM`), `Meal`, `Day`, optimistic locking (`expectedVersion`), idempotency (`monthly_planner_receipts` + `commandKey` + `payload_hash`), `pg_advisory_xact_lock`.<br>- Quyền `authorize(actor, false)` cho phép cả Student và Trainer lưu template riêng.<br>- Luồng `apply` tách biệt hoàn toàn với `saveTemplate`. | - `saveTemplate` chặn ngày 31 (`max=30`) và chưa biểu diễn date-range / nhiều tháng / mốc bắt đầu.<br>- `saveTemplate` bắt buộc `time` (`requireItemTimes=true`), gây xung đột nếu giáo án AI đề xuất chưa có giờ cụ thể (cần hỏi hoặc cho phép chưa gán giờ).<br>- `apply` chỉ nhận tháng hiện tại và thay cứng ngày 1..30 (`replaceDays`), chưa có mapping cho template theo range hoặc tháng thiếu ngày (ngày 31).<br>- Chưa có helper code-first merge/patch 1 ngày (dedup `CATALOG` theo ID, `CUSTOM` theo tên/alias đã xác nhận, giữ nguyên bài/bữa/ngày khác). | - WF-03 chốt thiết kế mở rộng `monthly_planner_templates` (hỗ trợ >30 ngày / range / nhiều tháng nhưng vẫn tương thích mẫu 30 ngày cũ) và mapping khi Apply.<br>- Tạo domain helper patch/merge/dedup bằng code.<br>- Accept giáo án từ workflow chỉ gọi lưu template kho, tuyệt đối không gọi `saveMonth`/`saveCalendars`/`apply`. |
| **4. Schema, biểu mẫu, API, version và cơ chế lưu InBody** | - `InbodyReportService` quản lý bảng `fitness.inbody_reports` (append-only version `1, 2, ...`, `UNIQUE(owner_id, version)`).<br>- Schema 92 trường định nghĩa tại `inbody-field-schema.json` (backend) và `inbodySchema.ts` (mobile).<br>- `PUT /api/v1/inbody-reports/latest` kiểm `expectedVersion`, `commandKey` (`inbody_report_commands`), advisory lock, validate kiểu/khoảng số/`ref_*_low <= ref_*_high` và tối đa 8 dòng `history` (`at`, `weightKg`, `smmKg`, `pbf`), ghi audit `INBODY_REPORT_SAVED`.<br>- `InbodyReportErasureService` xóa commands và rỗng hóa `fields`/`history` khi xóa tài khoản.<br>- `inbody_reports` tách biệt hoàn toàn với `MeasurementService` time-series. | - `services/backend/.../measurement/InbodyReportService.java`<br>- `services/backend/.../measurement/InbodyReportController.java`<br>- `services/backend/.../measurement/InbodyReportErasureService.java`<br>- `services/backend/.../db/migration/V73__profile_caption_and_saved_inbody.sql`<br>- `apps/mobile/src/features/measurements/inbodySchema.ts`<br>- `apps/mobile/src/features/measurements/InbodyScreen.tsx` | - Schema 92 trường dùng chung giữa Mobile & Backend.<br>- Cơ chế versioning append-only (`expectedVersion`), idempotency (`commandKey`), advisory lock, audit và account erasure.<br>- Validation số/select/datetime-local sẵn có trong `InbodyReportService`. | - Chưa có Vision adapter đọc ảnh phiếu InBody theo schema.<br>- `inbody_reports` chưa lưu provenance (`mediaId`, nguồn OCR vs user-edited, `measuredAt` tách riêng) và chưa phân biệt rõ cập nhật phiếu cùng ngày đo với tạo phiên bản mới.<br>- Chưa có cổng mapping/quality từ `InbodyReport` sang `Measurement` time-series để Progress Engine / AI Context sử dụng (tránh ghi đè Current Value hoặc tạo trùng). | - Thêm Vision extractor + normalizer cho phiếu InBody (trả draft có trường trống + cảnh báo).<br>- Mở rộng contract/UI sửa từng trường, xem ảnh nguồn, diff bản lưu và chọn tạo mới vs cập nhật.<br>- Mở rộng `InbodyReport` provenance và xây cổng domain đồng bộ sang `Measurement` có quality/dedup (WF-19). |
| **5. Nguồn dữ liệu cho cá nhân hóa** | - **Goal:** `GetCurrentFitnessGoalUseCase` (active goal + `currentVersion`).<br>- **Measurement & Progress:** `ProgressEngineQuery` (adherence, volume, continuity `daysSinceLastWorkout`, `MeasurementProgressQuery` trends).<br>- **Workout Plan & History:** `WorkoutPlanQueryUseCase`, `WorkoutCompletionEvidenceQuery`, `WorkoutScheduleCalendarQuery`.<br>- **Profile/Equipment/Availability:** `F02ContextBuilder` lấy `StudentProfile` (`trainingExperienceLevel`), nhưng `daysPerWeek`, `sessionMinutes`, `equipment`, `limitations`, `startDate` đang lấy từ `inputPreferences` của request F02 chứ chưa có persistence profile đầy đủ.<br>- **Nutrition:** `NutritionStrategyService` (target có version + `effectiveFrom`/`effectiveUntil` + approval), `NutritionCatalogService` (Food DB + tính toán), `NutritionBasicService` (Food Log). | - `services/backend/.../ai/application/service/F02ContextBuilder.java`<br>- `services/backend/.../ai/application/service/F04ContextBuilder.java`<br>- `services/backend/.../ai/application/service/AgentToolGatewayService.java`<br>- `services/backend/.../measurement/application/service/MeasurementService.java`<br>- `services/backend/.../nutrition/NutritionStrategyService.java`<br>- `services/backend/.../nutrition/NutritionCatalogService.java` | - `F02ContextBuilder` (kiểm goal, coaching authority, continuity state, missing=unknown never zero).<br>- `ProgressEngineQuery` & `AgentToolGatewayService` (`getCurrentPlan`, `getProgressSummary`, `getAvailability`).<br>- `NutritionStrategyService` (versioned targets) & `NutritionCatalogService` (deterministic Food DB calculation). | - `AgentToolGatewayService` hiện chưa có tool/context builder thống nhất đọc: Fitness Goal chi tiết, Equipment/Limitations mặc định, Measurement hợp lệ mới nhất, và Nutrition Target/Preferences hiện hành.<br>- `F02WorkoutProposalRequest` chỉ hỗ trợ `durationWeeks=1`, tối đa 7 sessions, không hỗ trợ bài `CUSTOM` (chỉ nhận `exerciseVariationId` UUID) và không gắn ngày cụ thể/range nhiều tháng.<br>- Chưa có cổng đọc InBody đã xác nhận thành dữ liệu hợp lệ cho context. | - Xây Context Builder thống nhất theo scope & quyền (WF-20), tái sử dụng `F02ContextBuilder` + `ProgressEngineQuery` + `NutritionStrategyService`.<br>- Mở rộng generator/validator hỗ trợ range nhiều ngày, bài `CATALOG` + `CUSTOM`, và kiểm tra từng ngày bằng code. |
| **6. Quyền Student/Trainer, ownership, retry/idempotency, concurrency, cancellation & kiểm thử** | - **Quyền:** `AiAgentConversationService` & `AgentToolGatewayService` kiểm `actorId`, `subjectId`, `CoachingAuthorityQuery` (`DataScope`); `MonthlyPlannerService` chặn `HUMAN_COACH` tự apply/saveMonth (`requireSelfDirected`).<br>- **Idempotency & Concurrency:** `operation_key` (conversation turns), `commandKey` + `payload_hash` (`monthly_planner_receipts`, `inbody_report_commands`), `pg_advisory_xact_lock`, `expectedVersion` optimistic locking.<br>- **Cancellation:** `cancelTurn` chuyển trạng thái `CANCELLED` trước và kiểm tra điều kiện khi finalize để không ghi đè.<br>- **Kiểm thử:** có 212 tests Python (`ai-service`), ~58 test classes AI/Planner/InBody ở Backend, ~44 test files liên quan ở Mobile. | - `AiAgentConversationService.java` (`sendTurn`, `cancelTurn`)<br>- `AgentToolGatewayService.java` (`verifyRunAndResolveSubject`, `requireCoachingScope`)<br>- `MonthlyPlannerService.java` (`lock`, `replay`, `receipt`, `requireSelfDirected`)<br>- `InbodyReportService.java` (`pg_advisory_xact_lock`, `inbody_report_commands`)<br>- `services/ai-service/tests/test_*.py`<br>- `services/backend/src/test/.../*Test.java`<br>- `apps/mobile/src/__tests__/*.test.ts(x)` | - Pattern idempotency (`commandKey` + `payload_hash` -> 409 on conflict), `pg_advisory_xact_lock`, `expectedVersion` -> 409, và cancel race guard ở `AiAgentConversationService`.<br>- Coaching authority checks (`HUMAN_COACH` vs `SELF_DIRECTED`). | - Chưa có workflow `Draft` + `revision` + stale revision conflict tests.<br>- FastAPI `internal_agent.py` chưa nối cancellation signal từ Spring trong lúc loop đang chạy.<br>- Chưa có test suite cho AT-01..AT-32 của phần mở rộng (date resolver, patch/dedup, InBody OCR/confirm, multi-month planner, token/cost budget). | - Bổ sung unit/integration/contract tests đi kèm từng task WF-02..WF-31 theo checklist AT-01..AT-32.<br>- Truyền/kiểm cancellation token hoặc check status giữa các turn trong `BoundedAgentRunner`. |
| **7. Contracts, Flyway migrations & cấu hình giới hạn** | - **Flyway:** migrations hiện tại đến `V83` (`V67` conversations, `V70` media binding, `V73` inbody_reports, `V78` monthly_planner_library).<br>- **Cấu hình giới hạn:** `application.yml` (`ai.agent.enabled=true`, `proposals-enabled=false`, `exercise-image.enabled=false`, `read-timeout-ms=25000`, `orphan-recovery.timeout-threshold-seconds=120`); `config.py` (`openai_overall_timeout_seconds=22.0`, `openai_max_completion_tokens=800`, `f02_overall_timeout_seconds=60.0`, `exercise_image_max_bytes=10MB`, `max_concurrency=2`, `max_queue_size=8`). | - `services/backend/src/main/resources/application.yml`<br>- `services/ai-service/app/core/config.py`<br>- `services/backend/src/main/resources/db/migration/V67..V83*.sql`<br>- `docs/05-api/*.md`, `docs/08-ai/*.md` | - Feature flags (`ai.agent.enabled`, `proposals-enabled`, `exercise-image.enabled`) và giới hạn kích thước ảnh 10MB, timeout/retry hữu hạn. | - Chưa có OpenAPI/schema contracts cho workflow `Draft`, `TimeContext`, `ResolvedPeriod`, `InbodyExtractionDraft`, `MultiDayPlanDraft`.<br>- Chưa có Flyway migrations cho workflow drafts/revisions, image recognition cache/results, planner >30 ngày / range, và InBody provenance.<br>- `read-timeout-ms=25000` (giá trị mặc định trong cấu hình `application.yml`/`AiServiceProperties`, chưa đo giá trị runtime) nhỏ hơn `deadlineSeconds=45.0` ở FastAPI nếu chạy nhiều turn/vision. | - Chốt contracts tại WF-02, WF-03.<br>- Bổ sung forward Flyway migrations từ `V84+` (không sửa migration đã apply).<br>- Rà lại budget/timeout đồng bộ giữa Spring và FastAPI tại WF-04 / WF-O05. |

---

## 3. Luồng dữ liệu hiện tại (Mobile → Spring → FastAPI → Domain/Data)

```mermaid
flowchart LR
    M[Mobile App] -->|JWT + REST| SB[Spring Boot Controllers]
    subgraph Spring Boot
        SB --> C1[AiAgentConversationController /api/v1/ai/conversations]
        SB --> C2[MonthlyPlannerController /api/v1/planner]
        SB --> C3[InbodyReportController /api/v1/inbody-reports/latest]
        C1 --> AS[AiAgentConversationService]
        AS -->|Create/Complete AiRun| DB[(PostgreSQL: fitness.*)]
        C2 --> MPS[MonthlyPlannerService] --> DB
        C3 --> IRS[InbodyReportService] --> DB
        IT[InternalAgentToolController /internal/v1/agent/tools/*] --> ATG[AgentToolGatewayService] --> DB
    end
    AS -->|POST /internal/v1/agent/turns + X-Internal-Service-Key| FA[FastAPI ai-service]
    subgraph FastAPI
        FA --> BAR[BoundedAgentRunner]
        BAR --> MA[AgentModelAdapter: Simulated / OpenAI]
        BAR --> TG[ToolGateway]
        TG -->|search_knowledge| RAG[RetrievalPipeline]
        TG -->|recognize_exercise_image| VIS[LlmExerciseImageRecognizer + Limiter]
    end
    TG -->|Tool callbacks| IT
```

1. **Hội thoại Agent & Ảnh bài tập:** Mobile upload ảnh qua `AiExerciseImageMediaController` → nhận `mediaId`, sau đó gọi `POST /api/v1/ai/conversations/{id}/turns` kèm `message`, `turnId`, `operationKey`, `mediaId`. Spring tạo `AiRun` + `ai_conversation_turns` (`PENDING`), gọi `POST /internal/v1/agent/turns` sang FastAPI. FastAPI `BoundedAgentRunner` gọi `AgentModelAdapter` và `ToolGateway`. Khi dùng tool domain hoặc ảnh, `ToolGateway` gọi ngược về Spring `/internal/v1/agent/tools/*` để lấy dữ liệu/bytes ảnh có kiểm quyền. Kết quả trả về Spring được `AgentCitationValidator` kiểm tra rồi lưu vào `ai_conversation_turns` và `ai_runs`.
2. **Kho giáo án & Lịch cá nhân hóa:** Mobile (`monthlyPlannerApi.ts`) gọi `PUT /api/v1/planner/templates/{id}` để lưu mẫu (tối đa 30 ngày, `CATALOG` + `CUSTOM`, bắt buộc giờ từng mục) vào `monthly_planner_templates`. Khi người dùng chủ động áp dụng, Mobile gọi `POST /api/v1/planner/templates/{id}/apply` (chỉ `SELF_DIRECTED`, chỉ tháng hiện tại) → `MonthlyPlannerService` ghi snapshot vào `monthly_planner_revisions` / `monthly_planner_months` và hủy `SCHEDULED` occurrences bị thay thế.
3. **Phiếu InBody:** Mobile (`InbodyScreen.tsx`) hiển thị 92 trường từ `inbodySchema.ts` và gọi `PUT /api/v1/inbody-reports/latest` với `expectedVersion` + `commandKey`. `InbodyReportService` validate dựa trên `inbody-field-schema.json`, chèn phiên bản mới vào `fitness.inbody_reports` và lưu receipt vào `inbody_report_commands`. Chưa có bước OCR từ ảnh hay đồng bộ sang `MeasurementService`.

---

## 4. Contracts và Migrations có thể bị ảnh hưởng

### 4.1 Contracts & Schemas cần mở rộng (dự kiến cho WF-02 / WF-03)
- **Spring ↔ Mobile REST DTOs:**
  - `AiAgentConversationController.TurnView` / `apps/mobile/src/types/aiAgent.ts`: cần hỗ trợ workflow `draft` (loại `PLAN_PATCH`, `PLAN_CREATE`, `INBODY_EXTRACT`, `EXERCISE_IDENTIFY`), `revision`, `timeContext`, `clarification` có cấu trúc, và endpoints `Accept`/`Edit`/`Reject`/`Cancel` draft.
  - `MonthlyPlannerController` (`Template`, `SaveTemplate`, `Apply`) / `apps/mobile/src/services/monthlyPlannerApi.ts`: cần hỗ trợ ngày >30 hoặc date-range / multi-month, tùy chọn giờ bài tập khi lưu nháp/template, và quy tắc mapping khi Apply.
  - `InbodyReportController` (`Save`, `Report`): cần mở rộng metadata provenance (`mediaId`, `sourceType`, `userEditedFields`, `measuredAt`) và phân biệt tạo phiên bản mới vs cập nhật phiếu cùng ngày đo.
- **Spring ↔ FastAPI Internal Schemas:**
  - `services/ai-service/app/agent/schemas.py` (`AgentRunBinding`, `AgentTurnRequest`, `AgentTurnResponse`, `ProposedActionDraft`): cần thêm `timeContext`, `coachingMode`, `conversationContext` (kết quả nhận diện ảnh trước đó), `usage` (tokens/cost/latency), và schema cho workflow steps/drafts mới.
  - Bổ sung schema mới cho trích xuất InBody (dựa trên `inbody-field-schema.json`) và giáo án đa ngày (thay vì nới lỏng `f02_schemas.py` đơn thuần).

### 4.2 Flyway Migrations liên quan (hiện có đến `V83`)
- **Các bảng hiện hữu liên quan (không sửa migration đã apply):**
  - `V51`, `V52`, `V60`: `ai_recommendations` (draft revisions, source snapshot, sharing) — dành cho F02/F03/F05/F06.
  - `V67`, `V70`, `V83`: `ai_conversations`, `ai_conversation_turns`, `attached_media_id`.
  - `V73`: `inbody_reports`, `inbody_report_commands`.
  - `V78`: `monthly_planner_templates`, `monthly_planner_revisions`, `monthly_planner_months`, `monthly_planner_receipts`.
- **Forward migrations dự kiến (`V84+`):**
  1. Bảng lưu workflow drafts, revisions, idempotency receipts và structured media/exercise recognition context (gắn `conversation_id`, `actor_id`, `subject_id`, `expires_at`/erasure).
  2. Bảng/cột cache kết quả nhận diện ảnh có scope `(actor/subject, media_sha256, model_version, prompt_version, schema_version)`.
  3. Mở rộng `monthly_planner_templates` (hoặc thêm metadata range/multi-month tương thích ngược với cột `days jsonb` cũ) sau khi chốt WF-03.
  4. Mở rộng `inbody_reports` thêm provenance (`source_media_id`, `extraction_metadata`) và bridge/mapping sang `measurements` nếu tách bảng theo WF-03/WF-19.

---

## 5. Kiểm thử hiện có, khoảng trống kiểm thử và Acceptance IDs liên quan

### 5.1 Kiểm thử hiện có
- **AI Service (`services/ai-service/tests`):** 18 file `test_*.py` bao gồm `test_agent_loop.py`, `test_exercise_image_tool.py`, `test_exercise_image_adapter.py`, `test_exercise_image_limiter.py`, `test_f02_provider.py`, `test_f03_*`, `test_f04_*`, `test_f05_*`, `test_f06_food_text.py`, `test_ai_lockdown.py`.
- **Backend (`services/backend/src/test`):** Có các integration/unit tests cho `AiAgentConversationAndToolGatewayIntegrationTest`, `AiAgentCrossLayerHttpE2EIntegrationTest`, `AiExerciseImageCrossLayerE2EIntegrationTest`, `MonthlyPlannerIntegrationTest`, `ExerciseImageValidationTest`, `AiExerciseImageMediaServiceTest`, `WorkoutPlanDomainTest`, v.v.
- **Mobile (`apps/mobile/src/__tests__`):** Có `aiAgentApi.test.ts`, `aiAgentConversation.test.tsx`, `gymstarInbody.test.ts`, `gymstarInbodyScreen.test.tsx`, `monthlyPlannerErrors.test.ts`, `monthlyPlannerLibrary.test.tsx`, `personalPlannerCalendar.test.tsx`, `savePlannerTemplateButton.test.tsx`.

### 5.2 Khoảng trống kiểm thử & Ánh xạ Acceptance IDs (`AT-01` – `AT-32`)
- **Nền tảng workflow & quyền (`AT-01`–`AT-03`, `AT-30`):** Chưa có test cho persistent workflow draft/revision, stale revision conflict, mơ hồ "đồng ý" không lưu, và erasure cho workflow drafts/image cache.
- **Thời gian & Date Resolver (`AT-04`–`AT-08`):** Chưa có clock-injected `TimeContext` từ Spring và parser ngày/range (ngày mai, thứ Sáu tuần sau, 10 ngày, nửa tháng, tháng 2 nhuận, ngày 31).
- **Ảnh bài tập & Patch ngày (`AT-09`–`AT-16`):** Chưa có test multi-turn "bài này", match `CATALOG` vs `CUSTOM`, dedup khi patch ngày, giữ nguyên ngày/bữa khác, và chứng minh Accept giáo án không chạm lịch hoạt động / catalog.
- **Cá nhân hóa đa ngày & Kho (`AT-17`–`AT-20`):** Chưa có test range >7 ngày, ngày 31, nhiều tháng, tương thích ngược mẫu 30 ngày, và Context Builder đa nguồn.
- **InBody (`AT-21`–`AT-24`):** Chưa có test OCR trích xuất 92 trường, sửa nháp/diff, không trộn ngày đo, và cổng mapping sang `Measurement` time-series.
- **Dinh dưỡng (`AT-25`–`AT-27`):** Chưa có test meal suggestion tính lại bằng Food DB và tách biệt target/plan/actual.
- **Chi phí, resilience & vận hành (`AT-28`–`AT-32`):** Chưa có test đếm 0 model calls cho thao tác code-first, đo tokens/cost/latency trong `AgentTurnResponse`, physical-device UAT và rollback flags mới.

---

## 6. Rủi ro, quyết định còn chờ và đề xuất đầu vào cho WF-02 / WF-03

### 6.1 Rủi ro phát hiện thêm từ source
- **R01 (đã xác nhận trong code):** `MonthlyPlannerService.saveTemplate` cứng `max=30` và `requireItemTimes=true`; `apply` chỉ cho tháng hiện tại và `replaceDays` xóa mọi ngày không có trong template trong khoảng `1..30`.
- **R02 (đã xác nhận trong code):** `InbodyReportService` lưu JSONB `fields`/`history` tách rời hoàn toàn với `MeasurementService`; chưa có provenance media hay cổng đồng bộ sang Progress Engine.
- **R03 (môi trường & working tree):** Có thay đổi docs sẵn trong git và `.env` cục bộ ở `ai-service` đang bật `AI_EXERCISE_IMAGE_ENABLED=true`.
- **R05 (mới ghi nhận):** `OpenAiAgentModelAdapter` và `AgentTurnResponse` chưa ghi nhận `usage` (input/output tokens); Spring `executeViaFastApi` chưa truyền `coachingMode` vào `AgentRunBinding`; giá trị mặc định trong cấu hình `ai.service.read-timeout-ms=25000` (chưa kiểm chứng runtime) nhỏ hơn FastAPI `deadlineSeconds=45.0`.

### 6.2 Quyết định còn mở (`WF-O01` – `WF-O05`)
- Không tự quyết định trong WF-01. Các điểm `WF-O01`..`WF-O05` tiếp tục giữ `OPEN` trong `agent-workflow-extension-progress.md`:
  - `WF-O01`: Mặc định tháng bắt đầu cho "10 ngày" / "1 tháng" không nêu mốc (tháng hiện tại hay tháng sau) — có thể làm nhánh clarification trong lúc chờ chốt.
  - `WF-O02`: Phạm vi dinh dưỡng (chỉ gợi ý theo target hiện có hay sinh target mới) — chặn nhánh WF-25–27, không chặn WF-02/WF-03.
  - `WF-O03`: Ý nghĩa "nửa tháng" (15 ngày liên tiếp hay nửa đầu/nửa sau tháng lịch).
  - `WF-O04`: Quy tắc "1 tháng từ ngày 31" ở tháng thiếu ngày.
  - `WF-O05`: Budget, ngưỡng tokens/latency/accuracy và chi phí thử thật.

### 6.3 Đề xuất đầu vào cho WF-02 và WF-03
- **Cho WF-02 (Contract workflow/draft/decision/ownership):**
  1. Chuẩn hóa `TimeContext` do Spring cấp và đóng băng theo request/draft để retry không lệch ngày.
  2. Tách `workflow_drafts` (+ `revision`, `command_key`, `source_versions`, `expires_at`) khỏi `ai_runs` và `ai_recommendations`.
  3. Bổ sung `structuredRecognition` vào conversation/draft context để hỗ trợ "bài này" và cache có kiểm quyền.
  4. Đồng bộ timeout Spring (`read-timeout-ms`) với FastAPI `deadlineSeconds` và bổ sung `usage` metrics vào `AgentTurnResponse`.
- **Cho WF-03 (Kho có mốc ngày, compatibility và mapping Apply):**
  1. Giữ tương thích đọc/sửa/Apply cho các `monthly_planner_templates` 30 ngày hiện có.
  2. Cho phép template lưu nháp giáo án AI không bắt buộc gán sẵn `time` cho từng bài nếu người dùng chưa chọn, hoặc yêu cầu chọn giờ ở bước Preview/Apply.
  3. Xác định rõ semantics của `Apply` cho giáo án theo range ngày cụ thể (không tự xóa trắng các ngày ngoài phạm vi giáo án nếu chỉ bổ sung/áp dụng một khoảng ngày).

---

## 7. Các lệnh kiểm tra đã chạy và giới hạn kết luận

| Lệnh đã chạy | Phạm vi & Môi trường | Kết quả quan sát |
|---|---|---|
| `git status` & `git rev-parse --short HEAD` | Toàn repo | Branch `feat/fitness-agent-upgrade`, commit `4f3f455`; có 2 file modified và 4 file untracked từ phiên lập kế hoạch trước. |
| `.venv\Scripts\python.exe -m pytest -q` (tại `services/ai-service`) | Unit/API tests FastAPI (simulated provider, không gọi live OpenAI) | **210 passed, 1 failed, 1 skipped** (10.03s). Case fail: `test_default_disabled_does_not_import_torch` do `.env` cục bộ đặt `AI_EXERCISE_IMAGE_ENABLED=true` khác mặc định `False`. |
| `npx jest src/__tests__/aiAgentApi.test.ts src/__tests__/aiAgentConversation.test.tsx src/__tests__/gymstarInbody.test.ts src/__tests__/monthlyPlannerErrors.test.ts --silent` (tại `apps/mobile`) | 4 suite unit/component Mobile liên quan | **4/4 suites passed (29/29 tests)** (3.064s). |

**Giới hạn kết luận:**
- Chưa chạy Maven backend integration/unit tests (không khởi động PostgreSQL/Docker hay server trong phiên chỉ khảo sát).
- Chưa chạy live model evaluation có tính phí hay UAT trên thiết bị thật.
- Mọi mô tả hành vi Backend và DB dựa trên đọc trực tiếp source code và Flyway migrations hiện hành, không lấy số liệu test từ tài liệu cũ làm bằng chứng chạy mới.
