# WF-31: Rà soát Toàn Roadmap, Release Gates, Cost Control & Bàn giao Cuối

**Đối chiếu ngày 12/12/2026.** [Tiến độ hiện hành](agent-workflow-extension-progress.md) và [AT-31](agent-workflow-extension-acceptance.md) thay thế thông tin chờ Apply, kho riêng và chưa UAT trong bản rà soát ngày 09/12 bên dưới. Đã có kho chung, chọn ngày bắt đầu, thay toàn bộ lịch dự kiến cá nhân trong khoảng xác nhận và [kiểm chứng lưu trên Backend dev V93](../../reports/planner-save-20261212/execution-result.md). Chủ dự án xác nhận luồng giáo án hoạt động. Còn đánh giá model, kiểm thử thiết bị theo từng ca, đo chi phí và kiểm chứng rollback.

**Bản rà soát gốc ngày 09/12/2026 (UTC+7)**
**Trạng thái `WF-31`:** `IN_PROGRESS` (đã hoàn tất rà soát kỹ thuật, phân loại roadmap, rà quyền/ranh giới domain, runbook vận hành, phương án kiểm soát chi phí và gói quyết định `WF-27b`; **không** đóng `DONE` toàn bộ khi các release gate live/UAT/sản phẩm vẫn đang mở).

> [!IMPORTANT]
> Hệ thống mở rộng Agent theo workflow hiện đạt mức **sẵn sàng kiểm thử kỹ thuật (offline/mock/DB integration)**, **CHƯA sẵn sàng phát hành production**. Không dùng kết quả mock/Testcontainers thay cho live model evaluation (`WF-29`) hoặc UAT thiết bị thật (`AT-31`).

---

## 1. Đối chiếu Trạng thái Toàn Roadmap (`32` Tasks)

Tổng số trong [agent-workflow-extension-progress.md](agent-workflow-extension-progress.md): **32 tasks** (`28 DONE kỹ thuật` / `1 IN_REVIEW` / `3 IN_PROGRESS` / `0 TODO`). Tỷ lệ số task không phải tỷ lệ effort hoặc mức sẵn sàng phát hành.

| Nhóm trạng thái | Danh sách Task | Phạm vi & Căn cứ thực tế |
|---|---|---|
| **1. `DONE` kỹ thuật (`28/32`)** | `WF-01`, `WF-02`, `WF-03`, `WF-05`–`WF-28` (`WF-27a`, `WF-27b`) | Đã có code, DB migration/contract (`V84`–`V90`) và executable tests PASS trong phạm vi deterministic/offline/mock/Docker `pgvector:pg18` (`0` live LLM calls). `WF-27b` đã hoàn tất lưu thực đơn tham khảo độc lập (`10/10` Backend + `17/17` Mobile Jest + `tsc`/`expo lint` 0 errors). Live eval (`WF-29`) và UAT thiết bị thật (`AT-31`) tách riêng ở release gate. |
| **2. Chờ quyết định / `IN_REVIEW` (`1/32`)** | `WF-04` | Decision log và giới hạn scope/budget (`WF-O01`, `WF-O03`, `WF-O04`, `WF-O05`, `WF-O06a`, `WF-O06b` vẫn `OPEN`; `WF-O02 = L2` và phạm vi `WF-27b` đã chốt ngày 09/12/2026). Không tự đóng `WF-04`. |
| **3. Đang thực hiện (`IN_PROGRESS`, `3/32`)** | `WF-29`, `WF-30`, `WF-31` | `WF-29` sẵn sàng nhận artifact/ngân sách/thiết bị đã chuẩn bị để chạy live eval & UAT; `WF-30` hoàn tất benchmark offline & rollback drill, chờ phép đo live từ `WF-29`; `WF-31` giữ `IN_PROGRESS` tới khi đóng các gate phát hành. |
| **5. Chờ quyết định sản phẩm** | `WF-O01`, `WF-O03`, `WF-O04`, `WF-O05`, `WF-O06a`, `WF-O06b`, `contracts.md` mục `12.2` | Xem [agent-workflow-extension-decisions.md](agent-workflow-extension-decisions.md) và Mục 5 bên dưới (`WF-O02 = L2` đã được chủ dự án chốt ngày 09/12/2026). |
| **6. Deferred ngoài phạm vi đã chốt** | `Apply DATED_RANGE` / `SHIFT_START_DATE` / `REPLACE_RANGE`; InBody auto-ingestion sang `measurements`; AI tạo/sửa strategic Nutrition Target | `Apply DATED_RANGE` chờ `WF-O06a`; `WF-19` chỉ read-only context (`0` ghi `measurements`); `WF-O02 = L2` cấm AI sinh/sửa target. |

---

## 2. Rà Quyền, Dữ liệu và Ranh giới Domain (Tái sử dụng Evidence WF-28 & WF-30)

### 2.1. Các đường kiểm soát an ninh & tính toàn vẹn đã chứng minh bằng test
- **Owner / Trainer / Cross-user & `HUMAN_COACH`:** `AiWorkflowDraftIntegrationTest` (`AT-01`), `AiPlanDayPatchAcceptIntegrationTest` (`AT-16`: `HUMAN_COACH` bị `403` khi sửa `CURRENT_MONTH`), `InbodyReportContextIntegrationTest` (`AT-24`: Trainer fail-closed ngoài cửa sổ `BODY_METRICS`), `WorkflowRangeContextIntegrationTest` (`AT-17`: cross-student `RESTRICTED`, Trainer thiếu `NUTRITION_GOAL` bị chặn nutrition).
- **Thu hồi quyền, Account Erasure & Draft/Cache:** `AiWorkflowCommandIntegrationTest` (`AT-34`: `403` khi replay sau thu hồi quyền), `AiExerciseRecognitionContextIntegrationTest` (`AT-30`: xóa `ai_conversation_contexts`, chặn `sendTurn` sau erasure), `AccountErasureHttpIntegrationTest` (`18/18` PASS), `InbodyReportErasureService`.
- **Chống giả mạo từ Client:** `AiWorkflowCommandService` từ chối client override `actor`, `subject`, `validationStatus`, `totals`, `resolvedPeriod`, `sourceVersions` (`AiPlanRangeGenerateIntegrationTest`, `AiNutritionMealPlanIntegrationTest`).
- **Revision, Receipts, Replay & Late Completion:** `AiWorkflowCommandIntegrationTest` (`AT-33`–`AT-36`: `expectedRevision`, `commandKey` idempotent replay, `409 WF_COMMAND_CONFLICT` khi khác body/cross-draft, loại bỏ `WF_LATE_COMPLETION_DISCARDED`).
- **Source Guards tại thao tác lưu:** `PlanRangeAcceptHandler` + `AiPlanRangeAcceptConcurrencyIntegrationTest` (`9/9` PASS, `SubjectSourceLock` + `ex-cat:{id}` + `409 WF_SOURCE_VERSION_DRIFT`); `InbodyExtractAcceptHandler` + `AiInbodyExtractAcceptIntegrationTest` (`WF_SOURCE_VERSION_CONFLICT` + kiểm media `CLEAN`).
- **AI chỉ đề xuất:** Không có node/tool FastAPI nào ghi trực tiếp PostgreSQL domain; mọi mutation đi qua Spring command và bị chặn `503 WF_FEATURE_DISABLED` khi tắt flag (`WorkflowFeatureFlagsAndRollbackIntegrationTest` `1/1` PASS).

### 2.2. Phân biệt rõ 5 Ranh giới Domain
1. **Lưu kho giáo án (`monthly_planner_templates`, `DATED_RANGE`)** vs **Apply lịch tập (`monthly_planner_selections` + `monthly_planner_months` / `workout_schedule_batches`)**: `PlanDayPatchAcceptHandler` và `PlanRangeAcceptHandler` chỉ lưu template kho (`SAVED_TO_LIBRARY`), `0` ghi lịch hoạt động; khi người dùng chủ động bấm `Áp dụng` + xác nhận trên `PlannerLibrary`, `POST /api/v1/planner/templates/{id}/apply` áp dụng `DATED_RANGE` (`[startDate, endExclusive)`) hoặc `LEGACY_30_DAY` (`1..30` tháng hiện tại) với tối đa 1 giáo án `ACTIVE` trên mỗi học viên (`V91`), `datedPlannerApplyEnabled=true`. `SHIFT_START_DATE` giữ ngoài phạm vi.
2. **Lưu bản nháp thực đơn (`ai_workflow_drafts`, `NUTRITION_MEAL_PLAN`)** vs **Lưu thực đơn chính thức (`WF-27b`)**: Hiện chỉ lưu/sửa/revalidate trên bản nháp (`WF-27a`), `ACCEPT` giữ `501`, `nutritionMealPlanSaveEnabled=false`.
3. **Thực đơn đề xuất** vs **Food Log đã ăn (`food_log_items`)**: Không có thao tác nào ghi `food_log_items`.
4. **Report InBody đã xác nhận (`inbody_reports` + `provenance_json`)** vs **Measurement (`measurements`)**: Confirm ghi version mới vào `inbody_reports`, `0` ghi `measurements` (`WF-19` chỉ đọc song song & báo xung đột nếu có).
5. **Nutrition Target (`daily_nutrition_targets` / `nutrition_proposals`)** vs **Thực đơn**: Theo `WF-O02 = L2`, hệ thống dùng target hiện có để tính delta, không tạo/sửa target chiến lược.

---

## 3. Release Gates có Bằng chứng

| Gate | Điều kiện đạt | Evidence hiện có | Phần còn thiếu | Ai cung cấp / quyết định | Trạng thái |
|---|---|---|---|---|---|
| **G0 — Design & Scope** | Contract, planner schema, decision log rõ và được chốt theo lát cắt | `WF-01`–`WF-03` DONE kỹ thuật; `WF-O02 = L2` đã chốt (09/12/2026) | Phê duyệt `WF-02`/`WF-03` & chốt `WF-O01`, `WF-O03`, `WF-O04`, `WF-O05`, `WF-O06a`, `WF-O06b` | Chủ dự án | `WAITING_DECISION` |
| **G1 — Nền tảng Workflow** | TimeContext, date parser, persistent draft/receipt, router/metrics | `WF-05`–`WF-09` DONE kỹ thuật (`WF-28` regression PASS) | Chốt quyết định `WF-O01`/`O03`/`O04` cho nhánh ngày mơ hồ & đo `p50`/`p95` live (`AT-29`) | Chủ dự án | `NOT_RUN` (phần nền kỹ thuật đạt, chờ live/O01-O04) |
| **G2 — Ảnh → Patch → Kho** | Exercise Vision -> MATCH/CUSTOM -> PATCH -> Save Template | `WF-10`–`WF-14` & `WF-28` deterministic tests PASS | Live model accuracy (`AT-09`/`AT-10` trong `WF-29`) & UAT thiết bị thật (`AT-31`) | Chủ dự án (ảnh có quyền + `WF-O05` + UAT) | `NOT_RUN` |
| **G3 — InBody → Confirm** | Extract -> Review/Edit -> Confirm `inbody_reports` -> Read-only context | `WF-15`–`WF-19` & `WF-28` tests PASS (mocked OCR) | Live OCR eval (`AT-21`/`AT-22` trên phiếu thật đã duyệt nhãn) & UAT (`UAT-03`) | Chủ dự án + Specialist reviewer | `NOT_RUN` |
| **G4 — Range Plan & Kho** | Context -> Generate -> Validate -> Edit -> Save `DATED_RANGE`; Apply/Migration | `WF-20`–`WF-24` (`WF-24` DONE kỹ thuật) + `V84`–`V89` clean/upgrade PASS | Live quality eval (`WF-29`), quyết định `Apply DATED_RANGE` (`WF-O06a`) & UAT (`UAT-04`) | Chủ dự án | `NOT_RUN` |
| **G5 — Dinh dưỡng L2** | Context -> Propose -> Food DB calc -> Edit/Revalidate -> Save tham khảo (`WF-27b`) | `WF-25`, `WF-26`, `WF-27a`, `WF-27b` DONE kỹ thuật (`V90`, `10/10` Backend + `17/17` Mobile Jest PASS) | Live eval (`WF-29`) & UAT thiết bị thật (`AT-31`) | Chủ dự án (`WF-29`) | `NOT_RUN` (phần kỹ thuật đã xong, chờ live/UAT) |
| **G6 — Eval, Cost, UAT & Ops** | Live eval holdout đạt ngưỡng, UAT thiết bị thật PASS, cost cap & rollback xác minh | `WF-28` regression PASS; `WF-30` offline benchmark + backend flag/rollback test PASS + Runbook | **Live eval (`WF-29`) chưa chạy**, **UAT (`AT-31`) chưa chạy**, **giá trị latency/quality/cost = `UNKNOWN`**, **holdout `PENDING_SPECIALIST_REVIEW`** | Chủ dự án (`WF-O05`, artifacts, nhãn, thiết bị UAT) | `NOT_RUN` |

---

## 4. Khép Vấn đề Cost-Control cho `WF-O05` (Đối chiếu Tài liệu OpenAI 09/12/2026)

### 4.1. Phân biệt 4 khái niệm kiểm soát chi phí
1. **Local bound (Enforceable được ngay trong code):** `max_cases`, `max_attempts` (giới hạn `effective_retries` trên cả 4 adapter) và `max_output_tokens_budget` (trừ reservation trước dispatch, giữ `min(config_cap, remaining_budget) >= 200`).
2. **Provider limit (Phía OpenAI Platform — `platform.openai.com/settings/organization/limits`):**
   - **Organization & Project level:** Cho phép cấu hình monthly budget và bật nút **"Enforce a hard limit"** (chặn request bằng `429 organization_spend_limit_exceeded` / `project_spend_limit_exceeded`), khác hoàn toàn với **Spend Alerts** (chỉ gửi email thông báo và **không** chặn traffic) và khác với **Monthly Usage Limit** hệ thống tự gán theo tier tài khoản (`organization_usage_limit_exceeded`).
   - **API Key level:** Chủ yếu phục vụ theo dõi/phân bổ chi phí trên Usage/Costs dashboard; ranh giới chi tiêu cứng nên cô lập bằng **Project** riêng.
   - **Độ trễ enforcement:** Theo tài liệu OpenAI Platform (kiểm tra ngày `09/12/2026`), hệ thống đo lường chi tiêu phân tán có **độ trễ vài phút** trước khi hard stop chặn request, nên vòng lặp tự động tốc độ cao vẫn có thể vượt nhẹ trần nếu chỉ dựa vào limit phía provider (hoặc trả trước credit hết số dư).
3. **Estimate (`estimated_cost_usd`):** Chỉ là con số ước tính dựa trên heuristic `estimated_input_tokens_per_call=2000` và bảng giá hiệu lực (chưa có bảng giá được duyệt -> `UNKNOWN`). **Trần USD tổng chưa enforce cứng ở local (`hardCostCeilingEnforceable=false`)** do:
   - Cấu hình hiện tại trong [config.py](file:///D:/Projects/ai-integrated-personalized-online-fitness-coaching-system/services/ai-service/app/core/config.py) dùng **`gpt-4.1-mini-2025-04-14`** (`detail="high"`) cho cả Exercise Vision và InBody Vision — tính token theo cơ chế **patch-based `32px × 32px` nhân hệ số `1.62×` (làm tròn lên)** (theo tài liệu OpenAI Image Inputs cho `gpt-4.1-mini`, kiểm tra ngày `09/12/2026`), **khác** với cơ chế **tile-based `512px × 512px`** của dòng `gpt-4o` / `gpt-4o-mini-2024-07-18` (dùng cho Plan Range & Meal Plan text). Vì chưa có bộ đếm patch/tokenizer cục bộ trước dispatch, ảnh độ phân giải cao có thể vượt `2000` input tokens/call.
4. **Actual cost:** Tính từ `usage` thực tế trong provider response có bằng chứng nhân bảng giá hiệu lực; thiếu usage giữ `UNKNOWN`/`null`.

### 4.2. Phương án khả thi đề xuất trước khi mở Live Pilot
1. **Kiểm soát đầu vào & reservation bảo thủ phía ứng dụng:**
   - Giới hạn cứng `max_cases=40`, `max_attempts=60`, `max_output_tokens_budget=80,000`, `max_completion_tokens` (`300` cho Exercise Vision, `2500` cho InBody/Plan/Meal), kích thước ảnh `<= 10MB`.
   - Khi mở rộng estimator ở `wf29_runner.py`, tính riêng upper-bound cho `gpt-4.1-mini` (`ceil(patches_32x32 * 1.62)` từ kích thước pixel ảnh) + tokenizer prompt cho `gpt-4o-mini` thay cho con số cố định `2000`.
2. **Cô lập Project & bật Hard Spend Limit trên OpenAI Platform:** Tạo Project riêng cho Pilot `WF-29` và bật **"Enforce a hard limit"** khớp ngân sách `WF-O05` (không nhầm với email Spend Alert).
3. **Chạy Pilot nhỏ có exposure rõ:** Chỉ chạy khi `WF-O05` được duyệt; giữ nguyên `COST_BUDGET_UNVERIFIABLE` chặn live cho tới khi đủ cấu hình và phê duyệt.

---

## 5. Gói Quyết định `WF-27b` (Chờ Chủ dự án chốt — Không tự phê duyệt)

Để mở triển khai `WF-27b` (`nutritionMealPlanSaveEnabled`), chủ dự án cần chốt 3 câu hỏi sản phẩm tại `contracts.md` mục `12.2`:

1. **Lưu khi còn `UNVERIFIED` hay chặn lưu?**
   - *Lựa chọn A:* Cho phép lưu bản tham khảo kèm cờ `UNVERIFIED` / cảnh báo rõ nguồn thiếu (khuyến nghị giữ minh bạch, xác nhận chung không biến `UNVERIFIED` thành verified).
   - *Lựa chọn B:* Chỉ cho lưu chính thức khi toàn bộ món đã đối chiếu Food DB và hết findings `BLOCKED`/`UNVERIFIED`.
2. **Lưu nhiều bản tham khảo độc lập hay có thêm bước chọn/kích hoạt (`ACTIVE`)?**
   - *Lựa chọn A:* Chỉ lưu các bản thực đơn tham khảo độc lập (không cần trạng thái `ACTIVE`/`SUPERSEDED`/`ARCHIVED`).
   - *Lựa chọn B:* Có thêm bước riêng để Học viên chọn 1 bản làm `ACTIVE` (giữ lịch sử `SUPERSEDED`/`ARCHIVED`, tách biệt hoàn toàn với `Food Log` và `Nutrition Target`).
3. **Quyền của PT trong `HUMAN_COACH` (nhất quán với bất biến cốt lõi):**
   - Phải tuân thủ quy tắc chủ dự án: **Agent/PT chỉ đề xuất, Học viên là người quyết định cuối**. Không mở quyền cho PT kích hoạt hoặc áp đặt thực đơn trực tiếp lên Học viên khi chưa có bước Học viên xác nhận.

---

## 6. Bàn giao Cuối: Hiện trạng & Danh sách Công việc Còn lại

### 6.1. Các luồng hiện đã dùng được (trong môi trường Dev/Test khi bật flag phù hợp)
- **Chatbot nhận diện ảnh bài tập -> `PATCH` 1 ngày -> lưu kho `DATED_RANGE`** (`WF-10`–`WF-14`, `0` ghi lịch hoạt động).
- **Trích xuất phiếu InBody -> review/edit 94 trường -> Owner Confirm lưu `inbody_reports` kèm `provenance_json`** (`WF-15`–`WF-19`, `0` ghi `measurements`).
- **Sinh giáo án nhiều ngày (`PLAN_RANGE_CREATE`) -> deterministic validation (`WF-22`) -> sửa/revalidate -> lưu kho `DATED_RANGE` kèm source guards** (`WF-20`–`WF-24`).
- **Đề xuất thực đơn L2 (`NUTRITION_MEAL_PLAN`) -> tính kcal/macro bằng code từ Food DB -> Mobile preview/edit/dietary input/revalidation** (`WF-25`–`WF-27a`, `0` ghi `food_log_items` / `daily_nutrition_targets`).

### 6.2. Những luồng còn thiếu bước cuối
- **Lưu thực đơn chính thức (`WF-27b`):** `ACCEPT` trả `501`, `nutritionMealPlanSaveEnabled=false`.
- **Apply `DATED_RANGE` trực tiếp `[startDate, endExclusive)` (cập nhật 10/12/2026):** Đã triển khai (`V91`, `GET /api/v1/planner/active-selection`, `POST /api/v1/planner/templates/{id}/apply`, Mobile `PlannerLibrary` & cache đồng bộ); **`SHIFT_START_DATE` vẫn deferred** ngoài phạm vi.
- **Đồng bộ InBody -> `measurements`:** `WF-19` mới chỉ đọc context; chưa có ingestion command.
- **Đo lường thực tế (`WF-29` Live Eval & `AT-31` UAT):** Tất cả số liệu chất lượng/latency/cost thật đang `UNKNOWN`.

### 6.3. Lỗi blocking thực tế hiện có
- Không có lỗi compile hay regression fail nào trong phạm vi code đã kiểm (`WF-28` & `WF-30` đều PASS). Blocker hiện tại là **đầu vào sản phẩm/dữ liệu/vận hành** (thiếu artifact có quyền, specialist review, `WF-O05`, thiết bị UAT, và quyết định `12.2`/`WF-O06a`).

### 6.4. Danh sách Công việc Còn lại Hữu hạn (phân nhóm bắt buộc vs deferred)

| Nhóm | Công việc cụ thể | Điều kiện hoàn thành | Dependency | Phân loại |
|---|---|---|---|---|
| **A. Code còn phải triển khai** | 1. Triển khai `WF-27b` (`ACCEPT` lưu thực đơn độc lập + `nutritionMealPlanSaveEnabled` + tests + Flyway forward migration nếu cần) | Có domain contract, permission/lifecycle tests PASS, `nutritionMealPlanSaveEnabled` hoạt động đúng | Chốt `contracts.md` mục `12.2` | Bắt buộc nếu mở save thực đơn |
| **A. Code còn phải triển khai** | 2. *(Tùy chọn kỹ thuật)* Bổ sung patch estimator `gpt-4.1-mini` (`32px×32px × 1.62`) + tokenizer `gpt-4o-mini` trong `wf29_runner.py` | Unit tests estimator PASS (`0` live calls) | Không chặn bởi code khác | Hỗ trợ cost-control trước live |
| **A. Code còn phải triển khai** | 3. Chế độ `SHIFT_START_DATE` / `MERGE` tùy chọn (ngoài Apply trực tiếp `DATED_RANGE` đã xong) | API/UI preview chọn mốc mới nếu được phê duyệt sau | Ngoài phạm vi `WF-O06a` 10/12/2026 | **Deferred** |
| **A. Code còn phải triển khai** | 4. Đồng bộ InBody đã Confirm sang `measurements` (ingestion command) | Domain command + dedup/quality/provenance tests PASS | Sau khi nghiệm thu `WF-19` | **Deferred** |
| **B. Quyết định chủ dự án chưa chốt** | 1. Chốt `WF-O05` (ngân sách pilot, model IDs, Project Hard Spend Limit, bảng giá, ngưỡng chất lượng/latency) | Ghi nhận quyết định trong `decisions.md` | — | **Bắt buộc trước Live Eval (`WF-29`)** |
| **B. Quyết định chủ dự án chưa chốt** | 2. Chốt `WF-27b` (mục `12.2`: `UNVERIFIED`, reference vs `ACTIVE`, quyền PT đề xuất) | Ghi nhận lựa chọn chính thức | — | **Bắt buộc trước code `WF-27b`** |
| **B. Quyết định chủ dự án chưa chốt** | 3. Chốt `WF-O01`, `WF-O03`, `WF-O04`, `WF-O06b` (`WF-O06a` đã chốt `10/12/2026`) | Ghi nhận trong `decisions.md` | — | `O01`/`O03`/`O04`/`O06b` hoàn thiện UX dài hạn |
| **C. Artifact / Nhãn / Model Eval** | 1. Thu thập ảnh bài tập & phiếu InBody có quyền sử dụng, đã khử PII + duyệt nhãn holdout (`APPROVED`) | Manifest `wf29-evaluation-manifest.json` đủ artifact & nhãn được duyệt | Chủ dự án + Specialist reviewer | **Bắt buộc cho `WF-29`** |
| **C. Artifact / Nhãn / Model Eval** | 2. Chạy `WF-29` Live Eval (`--mode live`) cho 4 luồng và tách chất lượng model vs deterministic validator | Báo cáo live PASS ngưỡng `WF-O05` | `B1` + `C1` | **Bắt buộc cho `G2`–`G6`** |
| **D. UAT & Vận hành còn thiếu** | 1. Chạy `UAT-01`–`UAT-07` (`AT-31`) trên thiết bị iOS/Android thật | Ghi thiết bị, OS, build, kết quả PASS toàn bộ UAT | Thiết bị & tài khoản test thật | **Bắt buộc cho `G6` / Release** |
| **D. UAT & Vận hành còn thiếu** | 2. Cập nhật số đo live `WF-30`, kiểm chứng backup/restore clone, bật thử flag có kiểm soát và đóng `WF-31` | `WF-29`, `WF-30`, `AT-31` & các gate `G0`–`G6` đóng | `C2` + `D1` | **Bắt buộc trước Production** |
