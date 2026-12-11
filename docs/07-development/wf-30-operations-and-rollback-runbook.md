# WF-30: Hướng dẫn Vận hành, Feature Flags, Benchmark Offline và Rollback

**Ngày cập nhật:** 09/12/2026 (UTC+7)  
**Trạng thái:** `IN_PROGRESS` (đã hoàn tất kiểm tra instrumentation, benchmark offline, cost-model audit và test rollback/flag trên backend; chưa có phép đo live/production vì phụ thuộc `WF-29` và quyết định `WF-O05`).

> [!IMPORTANT]
> Tài liệu này **không** thay thế cho đánh giá model thật (`WF-29`) hoặc UAT thiết bị thật (`AT-31`). Mọi số liệu latency trong tài liệu này đều là **offline mock**, không dùng để suy ra `p50`/`p95` của OpenAI/production. Không tự động bật bất kỳ feature flag nào trên staging/production.

---

## 1. Ma trận Feature Flags & Rollback Procedure

### 1.1. Bảng ánh xạ Flag across Spring — FastAPI — Mobile

| Spring Property (`application.yml`) | Mặc định | FastAPI Setting (`config.py`) | Mobile Capability (`WorkflowCapabilitiesView`) | Hành vi khi `false` | Ảnh hưởng tới draft/request đang chạy |
|---|---|---|---|---|---|
| `ai.exercise-image.enabled` | `false` | `ai_exercise_image_enabled` (`false`) | *(không lộ qua `/capabilities`)* | Chặn upload/nhận diện ảnh bài tập; trả `503 AI_EXERCISE_IMAGE_DISABLED` | Không tạo context/vision call mới; ảnh đã nhận diện từ trước chỉ đọc lại nếu còn quyền |
| `ai.workflow.dated-planner-enabled` | `false` | — | `datedPlannerEnabled`, `planDayPatchSaveEnabled`, `planRangeSaveEnabled` (kết hợp `planRangeGenerateEnabled`) | Chặn lưu `DATED_RANGE` (`ACCEPT` -> `503 WF_FEATURE_DISABLED`), ẩn nút lưu kho trên Mobile | Draft `PLAN_DAY_PATCH`/`PLAN_RANGE_CREATE` đã lưu vẫn đọc/xem được ở dạng read-only; template đã lưu vẫn đọc được qua `PlannerLibrary` |
| `ai.workflow.dated-planner-max-days` | `90` | — | `datedPlannerMaxDays` (`90`) | Giới hạn độ dài range tối đa được phép xử lý | Không ảnh hưởng bản ghi lịch sử |
| `ai.workflow.plan-range-generate-enabled` | `false` | `plan_range_provider` (`"auto"`) | `planRangeCreateEnabled`, `planRangeSaveEnabled` | Chặn `PLAN_RANGE_CREATE` mới & `PROVIDE_RANGE_PREFERENCES` (`503 WF_FEATURE_DISABLED`) | In-flight operation nếu flag vừa tắt sẽ không ghi domain khi hoàn tất; draft cũ chỉ xem được |
| `ai.workflow.inbody-extract-enabled` | `false` | `ai_inbody_extract_enabled` (`false`) | `inbodyExtractEnabled` | Chặn upload ảnh InBody & `INBODY_EXTRACT` (`503 WF_FEATURE_DISABLED`), ẩn nút `+ Phiếu InBody` | InBody report đã Confirm (`fitness.inbody_reports`) vẫn đọc bình thường |
| `ai.workflow.inbody-confirm-enabled` | `false` | — | `inbodyConfirmSaveEnabled` | Chặn `ACCEPT` lưu phiếu InBody (`503 WF_FEATURE_DISABLED`), khóa nút Confirm trên Mobile | Draft InBody đang mở không thể ghi vào `fitness.inbody_reports` |
| `ai.workflow.nutrition-meal-plan-enabled` | `false` | `nutrition_meal_plan_provider` (`"auto"`) | `nutritionMealPlanEnabled` | Chặn tạo mới & clarify `NUTRITION_MEAL_PLAN` (`503 WF_FEATURE_DISABLED`) | Draft đã tạo vẫn đọc/hiển thị được; không gọi provider |
| `ai.workflow.nutrition-meal-plan-save-enabled` | `false` | — | `nutritionMealPlanSaveEnabled` (`nutritionMealPlanEnabled && nutritionMealPlanSaveEnabled`) | Chặn `ACCEPT` `NUTRITION_MEAL_PLAN` (`503 WF_FEATURE_DISABLED`), ẩn nút `"Lưu bản tham khảo"` trên Mobile | Bản thực đơn tham khảo đã lưu (`fitness.nutrition_meal_plans`, `V90`) vẫn đọc bình thường qua `GET /api/v1/nutrition/meal-plans` |
| `ai.workflow.dated-planner-apply-enabled` | `false` (dev: `true`) | — | `datedPlannerApplyEnabled` (`datedPlannerEnabled && datedPlannerApplyEnabled`) | Khi đặt `false`: `Apply DATED_RANGE` bị chặn tại backend (`503`) | Mẫu `LEGACY_30_DAY` vẫn Apply bình thường; lựa chọn `ACTIVE` trong `monthly_planner_selections` giữ nguyên |

### 1.2. Quy trình Rollback an toàn

1. **Tắt flag tại Spring Backend trước** (ví dụ đặt biến môi trường hoặc cấu hình về `false` cho các flag `ai.workflow.*` và `ai.exercise-image.enabled`) và reload/restart service. Backend là điểm chặn có thẩm quyền (`503 WF_FEATURE_DISABLED`), không phụ thuộc việc client đã cập nhật `/capabilities` hay chưa.
2. **Tắt kèm cờ tương ứng ở FastAPI** (`AI_EXERCISE_IMAGE_ENABLED=false`, `AI_INBODY_EXTRACT_ENABLED=false`) nếu đang rollback luồng Vision.
3. **Tuyệt đối KHÔNG:**
   - Không xóa `ai_workflow_drafts`, `ai_workflow_command_receipts`, `ai_runs` hay lịch sử hội thoại để "giả lập rollback".
   - Không sửa hoặc rollback các migration Flyway đã áp dụng (`V84`–`V91`).
   - Không bật `nutritionMealPlanSaveEnabled` nếu chưa có contract thương mại/luồng xác nhận bổ sung ngoài scope đã chốt.
4. **Xác minh sau rollback:**
   - `GET /api/v1/ai/workflows/capabilities` trả `false` cho các cờ đã tắt.
   - Request mới tới endpoint bị tắt trả `503 WF_FEATURE_DISABLED` (0 provider HTTP calls, 0 domain writes).
   - Dữ liệu lịch sử (`monthly_planner_templates`, `inbody_reports`) vẫn đọc được bình thường theo quyền hiện có.

### 1.3. Bằng chứng kiểm thử Flag & Rollback

- **Backend Integration Test:** `services/backend/src/test/java/com/fitnesscoaching/platform/WorkflowFeatureFlagsAndRollbackIntegrationTest.java`
  - Lệnh: `cd services/backend; .\mvnw.cmd test "-Dtest=WorkflowFeatureFlagsAndRollbackIntegrationTest"`
  - Kiểm chứng: (1) `/capabilities` trả toàn bộ cờ `false` (`datedPlannerMaxDays=90`); (2) tắt flag chặn tạo draft `INBODY_EXTRACT`/`PLAN_RANGE_CREATE`/`NUTRITION_MEAL_PLAN` bằng `503 WF_FEATURE_DISABLED` và chặn `ACCEPT` ngay cả khi client giữ draft cũ; (3) `INBODY_EXTRACT` trả `503` không gây domain write muộn; (4) `PATCH` replay cùng `commandKey` vẫn idempotent (`revision` không tăng); (5) dữ liệu lịch sử (`monthly_planner_templates`, `inbody_reports`) vẫn đọc được qua `MonthlyPlannerReadPort` và `InbodyReportCommandPort`.

---

## 2. Kết quả Benchmark Offline (Mock Provider)

- **Công cụ:** `services/ai-service/app/evaluation/wf30_offline_benchmark.py`
- **Lệnh tái lập:**
  ```powershell
  cd services/ai-service
  $env:AI_EXERCISE_IMAGE_ENABLED="false"
  .\.venv\Scripts\python.exe -m app.evaluation.wf30_offline_benchmark --warmup 3 --iterations 20
  ```
- **Môi trường chạy:** `Windows-11-10.0.26300-SP0`, Python `3.12.10`, CPU cores: `16`, `warmup=3`, `iterations=20`, `mode="OFFLINE_MOCK_ONLY"`, `liveProviderBaseline="UNKNOWN"`, `domainWritesPerformed=0`.

| Kịch bản | `minMs` | `p50Ms` | `p95Ms` | `maxMs` | Ghi chú hành vi đo được |
|---|---:|---:|---:|---:|---|
| `code_only_parse` | 0.015 | 0.017 | 0.031 | 0.034 | `modelCalls: 0`, `status: "PARTIAL"` (parse thuần code, không gọi model) |
| `cache_miss_then_hit` | 0.000 | 0.000 | 0.000 | 0.001 | `cacheHit: true`, `modelCalls: 0` |
| `bounded_provider_retry_mock` | 3.218 | 3.480 | 4.013 | 4.228 | `providerAttempts: 2`, `retryCount: 1`, `status: "PROPOSED"` (simulated 429 retry có cap) |
| `cancel_before_dispatch_guard` | 0.010 | 0.011 | 0.012 | 0.016 | `errorCode: "WF_OPERATION_CANCELLED"`, `providerAttempts: 0` |
| `cross_month_31_day_range_sim` | 0.135 | 0.137 | 0.146 | 0.179 | `daysCount: 31`, `modelCalls: 0` (`SimulatedPlanRangeGenerator`) |
| `nutrition_l2_cross_month_sim` | 0.040 | 0.041 | 0.043 | 0.196 | `daysCount: 3`, `modelCalls: 0` (`SimulatedMealPlanProposer`, revalidate không gọi LLM) |

> [!WARNING]
> Các giá trị `p50Ms`/`p95Ms` trên chỉ phản ánh chi phí xử lý local CPU/Python trong chế độ mock (`0` HTTP call ra mạng). Độ trễ provider thật và production SLO vẫn là `UNKNOWN`.

---

## 3. Instrumentation & Cost Model cho `WF-O05`

### 3.1. Audit Instrumentation hiện có
- Không tạo hệ thống telemetry song song: dùng `WorkflowStepMetric`, `WorkflowTurnMetrics` (`WorkflowRouterModels.java`) và bảng `ai_runs`.
- `visionCalls` / `visionAttempts` là tập con của `modelCalls` / `providerAttempts` (không đếm trùng qua Spring/FastAPI).
- `tokensComplete = sawProviderCall && allCallsHaveTokens`: khi thiếu usage ở bất kỳ call nào, `inputTokens`/`outputTokens`/`totalTokens` giữ `null` (không bao giờ ép thành `0`).
- Payload audit/log không lưu ảnh thô, secret hoặc thông tin cơ thể thô không cần thiết.

### 3.2. Phân biệt 4 khái niệm chi phí (`wf29_runner.py` — đối chiếu tài liệu OpenAI ngày 09/12/2026)
1. **Local bound (Enforceable cục bộ):** `max_cases`, `max_attempts` (giới hạn `effective_retries` trên cả 4 adapter) và `max_output_tokens_budget` (trừ reservation trước dispatch).
2. **Provider limit (Phía OpenAI Platform):** Giới hạn **Organization / Project** khi bật **"Enforce a hard limit"** (`429 organization_spend_limit_exceeded` / `project_spend_limit_exceeded`, khác với **Spend Alerts** chỉ gửi email). Tuy nhiên OpenAI ghi nhận có độ trễ vài phút trong hệ thống đo lường nên không phải hard stop tức thời cho vòng lặp tốc độ cao; API key chủ yếu để theo dõi/phân bổ, nên cô lập pilot bằng **Project** riêng.
3. **Estimate (`estimated_cost_usd`):** Ước tính từ `estimated_input_tokens_per_call=2000` và bảng giá. **Không bảo đảm trần USD cứng ở local (`inputTokensBoundedLocally=false`, `hardCostCeilingEnforceable=false`)** vì cấu hình hiện tại dùng `gpt-4.1-mini-2025-04-14` (`detail="high"`) cho Vision — tính theo **patch-based `32px × 32px` × `1.62` (làm tròn lên)** (khác với công thức **tile-based `512px × 512px`** của dòng `gpt-4o`/`gpt-4o-mini-2024-07-18`).
4. **Actual usage / actual cost:** Lấy từ `usage` thực tế trong provider response có bằng chứng; nếu thiếu -> `null`/`UNKNOWN`, tuyệt đối không đổi thành `0`.

---

## 4. Giá trị Operational còn `UNKNOWN` (chờ `WF-29` & `WF-O05`)

- Độ trễ `p50`/`p95` thực tế của provider OpenAI (Vision Exercise, InBody OCR, Plan Range, Meal Plan L2).
- Phân bố `input_tokens` (đặc biệt image detail `high`) & `output_tokens` thực tế trên bộ mẫu có quyền.
- Bảng giá hiệu lực & trần ngân sách pilot (`WF-O05`: số case, `max_attempts`, `max_output_tokens`, `max_estimated_cost_usd`).
- Tỷ lệ chấp nhận/từ chối/hỏi lại trên thiết bị thật (`UAT-01`–`UAT-07`).

---

## 5. Cài đặt & Chạy Môi trường Dev / Test

### 5.1. Dependency & Cấu hình bắt buộc (không chứa secret)
- **PostgreSQL 18 + pgvector:** Test dùng Testcontainers image `pgvector/pgvector:pg18`; môi trường dev/staging cần PostgreSQL với schema `fitness` và Flyway migrations `V1`–`V89` (gồm `V84`–`V89` cho workflow extension).
- **Java 21 & Maven Wrapper (`services/backend`):** Spring Boot modular monolith, Flyway bật mặc định, `ai.workflow.*` và `ai.exercise-image.enabled` mặc định `false`.
- **Python 3.12+ (`services/ai-service/.venv`):** FastAPI service; chế độ dev/test dùng `f01_provider="simulated"`, `f02_provider="simulated"`, `AI_EXERCISE_IMAGE_ENABLED=false`, `AI_INBODY_EXTRACT_ENABLED=false`. Khi thử live mới cấu hình `OPENAI_API_KEY` qua secret manager/env (tuyệt đối không commit vào repo).
- **Mobile (`apps/mobile`):** Node/Expo/React Native; đọc capability từ `GET /api/v1/ai/workflows/capabilities`.

### 5.2. Lệnh chạy kiểm thử chuẩn (Offline/Mock/DB Integration)
- **Backend:** `cd services/backend; .\mvnw.cmd test "-Dtest=<TestClass>"` (yêu cầu Docker Desktop đang chạy cho Testcontainers).
- **AI Service (Python):** `cd services/ai-service; $env:AI_EXERCISE_IMAGE_ENABLED="false"; .\.venv\Scripts\python.exe -m pytest -q`
- **Mobile:** `cd apps/mobile; npx jest --runInBand; npx tsc --noEmit; npx expo lint`

---

## 6. Quy trình Bật thử có Kiểm soát & Kiểm tra sau Bật

1. **Điều kiện trước khi bật:** Chỉ bật khi `WF-O05` (ngân sách + ngưỡng), artifact/UAT hoặc mục tiêu pilot đã được chủ dự án duyệt; bật trên môi trường thử nghiệm trước, không bật đồng loạt.
2. **Thứ tự bật từng capability:**
   - Bật tại FastAPI trước nếu là luồng Vision (`AI_EXERCISE_IMAGE_ENABLED=true` hoặc `AI_INBODY_EXTRACT_ENABLED=true`) và chọn provider đích.
   - Bật flag tương ứng tại Spring (`application.yml` / env): ví dụ `ai.workflow.dated-planner-enabled=true`, `ai.workflow.inbody-extract-enabled=true`, `ai.workflow.inbody-confirm-enabled=true`, `ai.workflow.plan-range-generate-enabled=true`, `ai.workflow.nutrition-meal-plan-enabled=true`.
   - **Không bật** `nutritionMealPlanSaveEnabled` nếu chưa mở phát hành `WF-27b`; giữ `ai.workflow.dated-planner-apply-enabled` theo cấu hình `DATED_RANGE` Apply đã phê duyệt (`10/12/2026`).
3. **Kiểm tra sau bật:**
   - Gọi `GET /api/v1/ai/workflows/capabilities` xác nhận các cờ khớp cấu hình mong muốn.
   - Chạy smoke test 1 lượt có kiểm soát; kiểm tra bảng `ai_runs` (`status`, `input_token_count`, `output_token_count`), `ai_workflow_drafts`, và log không chứa ảnh thô/secret/PII dư thừa.
4. **Tắt lại nhanh (Rollback):** Đặt flag Spring về `false` trước để chặn ngay tại API boundary (`503 WF_FEATURE_DISABLED`), sau đó tắt FastAPI flag.

---

## 7. Chẩn đoán Lỗi, Timeout, Retry, Cancel & Source Drift

- **Truy vết qua ID:**
  - `requestId` / trace log HTTP: đối chiếu endpoint, actor, status (`403`, `409`, `422`, `501`, `503`).
  - `aiRunId` (`fitness.ai_runs`): kiểm tra trạng thái run (`RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `REJECTED_BY_VALIDATOR`), `error_code`, `input_token_count`, `output_token_count`.
  - `draftId` (`fitness.ai_workflow_drafts`) & `commandKey` (`fitness.ai_workflow_command_receipts`): kiểm tra `revision`, `status` (`NEEDS_INPUT`, `DRAFT_READY`, `IN_FLIGHT`, `SAVED_TO_LIBRARY`, `INBODY_SAVED`, `REJECTED`, `CANCELLED`), và kết quả replay idempotent.
- **Xử lý Timeout / Retry / Cancel:**
  - `WF_OPERATION_CANCELLED` / `WF_LATE_COMPLETION_DISCARDED`: request bị hủy hoặc hoàn tất sau khi revision/trạng thái draft đã đổi -> kết quả muộn bị loại bỏ, không ghi domain.
  - `WF_PROVIDER_TIMEOUT` / `WF_INSUFFICIENT_TOKEN_BUDGET`: hết deadline tổng hoặc không đủ budget token tối thiểu (`< 200`) -> giữ trạng thái draft hợp lệ trước đó, không tạo fake success.
- **Xử lý `409` Revision & Source Drift:**
  - `409 WF_REVISION_CONFLICT`: draft có revision mới hơn -> Mobile giữ local edit và hiển thị nút `Tải lại bản mới nhất` (`GET /drafts/{draftId}`).
  - `409 WF_SOURCE_VERSION_DRIFT` (`PLAN_RANGE_CREATE`) hoặc `409 WF_SOURCE_VERSION_CONFLICT` (`INBODY_EXTRACT`): dữ liệu nguồn (Goal/Plan/InBody/Measurement/Schedule/Catalog) đã thay đổi sau khi validate -> chạy `REVALIDATE_PLAN_RANGE` hoặc `REFRESH_INBODY_SOURCE` trước khi `ACCEPT`.

---

## 8. Yêu cầu Migration, Backup, Recovery & Giới hạn Người dùng

- **Migration & Backup/Recovery trước phát hành:**
  - Backup đầy đủ PostgreSQL (kèm kiểm chứng restore trên bản clone) trước khi áp dụng `V84`–`V91` lên môi trường thật.
  - Toàn bộ migration `V84`–`V91` là **forward-only**: tuyệt đối không sửa file migration đã áp dụng hay xóa bảng `ai_workflow_*` hoặc `monthly_planner_selections` khi rollback flag.
  - Dữ liệu `monthly_planner_templates` cũ (`LEGACY_30_DAY`) vẫn đọc/Apply bình thường song song với `DATED_RANGE` (`V87`).
- **Giới hạn chức năng người dùng hiện gặp:**
  - Thực đơn `NUTRITION_MEAL_PLAN` chỉ xem, chỉnh sửa và tính/kiểm chứng lại trên bản nháp (`nutritionMealPlanSaveEnabled=false`, chưa lưu thực đơn chính thức).
  - Giáo án `DATED_RANGE` hỗ trợ lưu kho và **Apply thay thế phạm vi trực tiếp** `[startDate, endExclusive)` (tối đa 1 giáo án đang sử dụng/học viên qua `V91`); chế độ dời mốc `SHIFT_START_DATE` vẫn chưa mở.
  - Phiếu InBody đã Confirm lưu vào `fitness.inbody_reports` nhưng **chưa tự động đồng bộ** sang bảng `fitness.measurements`.
  - Thiếu dữ liệu dinh dưỡng/đo lường luôn hiển thị `Chưa nhập` / `UNKNOWN`, không hiển thị `0` và không kết luận `"đạt target"` khi chưa có ngưỡng được duyệt.
