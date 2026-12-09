# Screen Inventory

> Nguồn visual hiện hành: [GymStar prototype](references/gymstar-prototype-reference.md), cập nhật03/12/2026. Các checkpoint Wave/V310 có ngày bên dưới giữ trạng thái source/test tại thời điểm đó; “chưa có Backend”, “chỉ preview”, “chưa triển khai” hoặc NOT RUN không phải kết luận cho mọi checkout hiện tại. Quyết định visual mới không biến implementation thành VERIFIED; kiểm source/runtime/evidence riêng.

## Shared and onboarding

| ID | Màn hình | Ghi chú |
|---|---|---|
| SH-01 | Welcome and Sign In | Email/password; social login là future option |
| SH-02 | Register | Common User Account |
| SH-03 | Choose Current Purpose | Self training, coaching, hoặc cả hai |
| SH-04 | Student Onboarding | Profile, schedule, equipment, limitation, goal |
| SH-05 | Trainer Application | Profile, certificates, verification lifecycle |
| SH-06 | Role Switcher | Chỉ khi capability hợp lệ |

### Shared Coaching QR — F12 / Phase 2 (approved scope 25/11/2026, PLANNED)

| ID | Màn hình | Route dự kiến / ghi chú |
|---|---|---|
| SH-07 | Quét QR huấn luyện | `/(app)/coaching/qr`; camera/ảnh, resolve backend; entry ST-17/TR-01/TR-02 |
| SH-08 | Mã QR của tôi | `/(app)/coaching/my-qr`; QR thật theo tư cách, lưu ảnh/tạo lại mã |
| SH-09 | Hồ sơ từ QR | `/(app)/coaching/qr-profile`; minimal profile và lời mời B03, không tự accept |

Tại checkpoint thiết kế F12 ngày25/11/2026, các route này được ghi PLANNED; cần đối chiếu source/evidence hiện tại trước khi kết luận implementation. [F12 Dev A và QR01–QR10](../07-development/features/phase-2-dev-a-coaching-qr.md) thay UI tìm tên/email, giữ relationship/history/sharing; không friendship.

## Student Mobile

| ID | Màn hình | Core capability |
|---|---|---|
| ST-01 | Student Home | Today workout, session, goal, nutrition, action required |
| ST-02 | Current Goal | Target, timeline, active training time, progress |
| ST-03 | Goal Proposal Detail | Current vs proposed, reason, accept/reject |
| ST-04 | Goal History | Version, transition, previous goals |
| ST-05 | Plan and Calendar | Route `/(app)/workout-plans` là Plan hub; từ chi tiết kế hoạch ACTIVE, `/(app)/workout-plans/[planId]/schedule` cho Student chọn session và xác nhận batch all-or-nothing qua POST `/planned-workout-batches`. `/(app)/workouts/schedule` là Student Planned Workout calendar với backend-derived START/SKIP và occurrence ID/version thật. Detail `/(app)/workouts/schedule/[occurrenceId]` hiển thị lineage, RESCHEDULED/CANCELLED, Student Đổi lịch/Hủy trực tiếp chỉ theo backend `availableActions`, tích hợp modal Đề xuất dời lịch tập AI (F05) và Điều chỉnh bài tập (F03); `/(app)/workout-schedule-proposals` là đề xuất xác nhận cả đợt lịch; `/(app)/workout-change-proposals` và detail là đề xuất Trainer đổi/hủy **một occurrence**, Student ACCEPT/REJECT PENDING với proposal version thật. |
| ST-06 | Workout Plan Detail | Routes `/(app)/workout-plans/[planId]`, `/history`, `/edit`; owner/read context, sessions/prescriptions, immutable versions, SELF_DIRECTED authoring and explicit Trainer-delivered successor |
| ST-07 | Workout Execution | Route `/(app)/workouts/current`; authoritative in-progress execution, set log, substitution, RPE/note và complete/abort. START/SKIP được mở từ ST-05 calendar bằng occurrence identity/version. |
| ST-08 | Workout Result | Routes `/(app)/workouts/history`, `/(app)/workouts/[executionId]`; planned/performed time, backend-derived terminal status và legacy missing-source state. |
| ST-09 | Progress Dashboard | Current Goal/Lifetime, trend, continuity |
| ST-10 | Measurements | Add/history/source/quality |
| ST-11 | Progress Photos | Consent, visibility, comparison |
| ST-12 | Nutrition Today | B07 basic route `/(app)/nutrition`: explicit local day/IANA timezone, completeness and nullable actual nutrient totals; target preview lives separately at `/(app)/nutrition/strategy` and never redefines actual intake |
| ST-13 | Food Log Entry | Same route: private USER_REPORTED food per serving, unquantified description, or a published USDA Foundation catalog revision with explicit supported gram/serving/ml evidence; all-unknown private food stays DRAFT. Catalog log pins its revision and nutrient snapshot; versioned correction/removal and explicit day confirmation remain Student-owned. F06 text ESTIMATE candidate route `/(app)/nutrition/food-analysis` opens from this log with day/timezone/meal context; Student reviews catalog selections, persisted Preview and atomic selected-item Confirm separately from day confirmation. See `../07-development/phase-2-dev-b-f06-mobile-handoff.md` for evidence and limitations. |
| ST-14 | Food Photo Confirmation | AI estimate, confidence, correction |
| ST-15 | Nutrition Goal and Proposal | Route `/(app)/nutrition/strategy`: Student NEW_GOAL/CHANGE_TARGET with explicit effective date/timezone, target versions, pause/resume/end, Trainer proposal ACCEPT/REJECT, day-type preview/selection and version-bound override. Frozen nutrient/day correction shows original/current target and append-only reason/actor history; comparison uses corrected target, not altered actual. 409 requires review again. |
| ST-16 | AI Recommendation Detail | Evidence, missing data, authority-aware action |
| ST-17 | Coaching Profile | Route `/(app)/coaching`; relationship lifecycle, current period, history list, and Student-owned sharing permission management |
| ST-18 | Appointment request and reschedule | Local candidate routes `/(app)/appointments`, `/new`, `/requests/[requestId]`, `/[appointmentId]` and `/[appointmentId]/reschedule`; explicit timezone/offset, bilateral decision, reasoned cancel and separate Planned Workout lifecycle. Backend remains authority for interval, version and current Coaching Period. |
| ST-19 | Chat | `/(app)/chat`, `/(app)/chat/[conversationId]`, `/(app)/chat/new`: one conversation per HUMAN_COACH period; text plus local-candidate JPEG/PNG/PDF ≤10 MiB attachment. Student reads own prior periods; Trainer only current authorized period. Backend checks every upload/download, scans before private S3 storage, and never sends a public URL. Recipient explicitly acknowledges Chat DELIVERED/READ. REST is authoritative; WebSocket only invalidates. |
| ST-20 | Notification Center | `/(app)/notifications`: merged mixed Chat/lifecycle/Attention/Review inbox with generic preview, explicit READ, pagination and authority-checked destination reads. `/(app)/notifications/push` includes a local V54 candidate for independently default-OFF in-app and push opt-ins for Appointment and Planned Workout reminders. The former is Student + current authorized Trainer; the latter is Student only and excludes COACH_REQUIRED. Both target 60 minutes before start; push quiet hours may delay only until before start. Permission loss and stale schedule suppress pending delivery. Expo ticket/receipt are provider facts, not device delivery or in-app READ. Historical 100-day backfill makes signals but no notice. No email or new retention job. |
| ST-21 | Exercise Library | Browse, search/filter active Exercise catalog |
| ST-22 | Exercise Detail | Route `/(app)/exercises/[exerciseId]`; instructions, muscle, equipment, variation and media state |
| ST-23 | Review and Attention | `/(app)/attention`: Student explicitly confirms an IANA timezone for human-period review cycles, reads own review tasks and rule signals across periods, acknowledges a completed review, and reads signal history. Local candidate reads explicit UNKNOWN / NO_QUALIFYING_GAP / DETECTED status for LOW return-after-100-calendar-days evidence from two COMPLETED workouts; no GET materialization and no automatic Plan change. |

Exercise picker là contextual flow dùng lại ST-21/ST-22 trong Plan Builder, không phải một Exercise Library khác. Historical plan có thể mở Exercise archived/unavailable ở read-only state.

**B06 automatic recurrence (local candidate, chưa merge):** ST-05 mở danh sách `/planned-workout-series`, detail `/{seriesId}` và form Student từ `/workout-plans/[planId]/series`; TR-03 mở danh sách `/coaching/[relationshipId]/planned-workout-series`, form `/new` và detail `/{seriesId}`. Form chọn thứ Hai, IANA timezone, session từ published version và local start/end; không tự gắn Appointment. Detail hiển thị outcome từng kỳ, Student quyết định đề xuất hoặc dừng, Trainer chỉ rút PENDING khi còn quyền. DST gap/ambiguous và overlap là kết quả có thể đọc lại, không phải lịch tập được tạo.

## Trainer Mobile

| ID | Màn hình | Core capability |
|---|---|---|
| TR-01 | Trainer Overview | Sessions, review due, attention queue; B03 pending relationships are available from `/(app)/coaching` |
| TR-02 | Student List | Needs attention, on track, inactive, review due |
| TR-03 | Student Coaching Workspace | B03 relationship context at `/(app)/coaching/[relationshipId]`; B04 Program context at `/(app)/coaching/[relationshipId]/program` lists only backend-visible current/history plans and removes Student plan cache on authority loss. B06 Trainer reads confirmed occurrences at `/(app)/coaching/[relationshipId]/workout-schedule` with current WORKOUT_PLAN VIEW+, without START/SKIP or execution/history access. Trainer proposal list/detail use `/(app)/coaching/[relationshipId]/schedule-proposals`; PENDING withdrawal requires current CONTRIBUTE. Create route `/new` uses published source version/session and explicit Trainer-selected IANA timezone, local times and offsets; Student sees these before an all-or-nothing decision. B07 read-only nutrition day is `/(app)/coaching/[relationshipId]/nutrition`, authorized by current NUTRITION_LOGS VIEW and concealed after authority loss. |
| TR-04 | Attention Signal Detail | `/(app)/coaching/[relationshipId]/attention`: current ACTIVE HUMAN_COACH period only; rule evidence/severity/history, ACK, RESOLVE or DISMISS with reason and version. Workout evidence additionally requires current WORKOUT_HISTORY VIEW. |
| TR-05 | Plan Builder | Trainer create/edit DRAFT at relationship/Student-scoped routes; detail/version history and significant complete-snapshot publication under `/(app)/students/[studentId]/workout-plans/[planId]`; occurrence-scoped minor change remains B05 |
| TR-06 | Goal Proposal Builder | Trainer proposes; Student decides |
| TR-07 | Nutrition Proposal Builder | Route `/(app)/coaching/[relationshipId]/nutrition-strategy`: current NUTRITION_GOAL VIEW read; CONTRIBUTE+ proposal only, Student publishes |
| TR-08 | Coaching Review | Same period-scoped route: Trainer completes an OPEN 14-day review task with summary, evidence references and explicitly missing/unknown data; Student acknowledgment is separate and optional. Review does not mutate strategy. |
| TR-09 | Trainer Schedule | Same local-candidate Appointment routes as Student, opened from the current Student relationship; create/request/decision/cancel remain backend-authorized, with no implicit Planned Workout mutation or automatic recurrence. |
| TR-10 | Reschedule Request | Từ TR-03/Trainer calendar mở `/(app)/coaching/[relationshipId]/change-proposals`: Trainer VIEW+ xem proposal đổi/hủy một occurrence do chính mình tạo, lọc/trang/detail; CONTRIBUTE+ chọn occurrence thật, gửi RESCHEDULE với IANA timezone/local start-end/UTC offsets rõ ràng hoặc CANCEL với lý do tùy chọn, hoặc mở modal Đề xuất dời lịch tập AI (F05) để tự động chọn khung giờ phù hợp và áp dụng khi được phân quyền; rút PENDING bằng proposalVersion thật. Backend recheck quyền, seal, Appointment, thời gian và xung đột; Student ACCEPT/REJECT trên Mobile theo authority rules. |
| TR-11 | AI Insight Review | Accept/modify/reject for Trainer workflow |
| TR-12 | Student Data Permission | Route `/(app)/coaching/[relationshipId]/sharing`; authoritative allowed/denied/expired/revoked/not-configured states and VIEW/CONTRIBUTE/MANAGE levels |

## Admin Web

| ID | Màn hình | Core capability |
|---|---|---|
| AD-01 | Dashboard | Action required, AI/system health, platform metrics |
| AD-02 | Users and Roles | Lifecycle, permission, security, audit |
| AD-03 | Trainer Applications | Review queue and decisions |
| AD-04 | Trainer Verification Detail | Verification/activity/certification separated |
| AD-05 | Exercise Library | List/detail và route create/edit Draft; active/archived read-only; duplicate/merge |
| AD-06 | Knowledge Publishing | Draft-review-publish-version/archive |
| AD-07 | AI Operations | Runs, errors, latency, validation, outcomes |
| AD-08 | AI Run Detail and Evaluation | Replay/evaluation without business action |
| AD-09 | Moderation Cases | Report lifecycle and audited actions |
| AD-10 | Support Cases | Data correction through validation workflow |
| AD-11 | Privileged Access | Reason, scope, expiry, step-up |
| AD-12 | Data Operations | Measurement ingestion and data-quality issues |
| AD-13 | Jobs and Integrations | Status, retry/cancel subject to policy |
| AD-14 | Audit Log | Immutable, search/export by permission |
| AD-15 | Configuration and Flags | Staged rollout and critical-change audit |
| AD-16 | Governed Nutrition Catalog | `/nutrition/catalog`: Admin with CATALOG_MANAGE selects a small pinned USDA Foundation subset, reviews source/portion evidence, publishes, revises, and retires with reason and audit; private Student foods never appear here. |

## Ưu tiên triển khai

Phase 1 UI triển khai trước các màn hình shared, ST-01 đến ST-10, ST-12, ST-17 đến ST-20, TR-01 đến TR-10 và các Admin governance cơ bản AD-01 đến AD-06, AD-09, AD-10, AD-14. AI-specific screens có thể triển khai sau nhưng navigation và component boundary phải được chừa sẵn.

## Daily Diary Wave 4 — local QA candidate

Student /exercises uses StudentLibraryScreen (catalog grid); /profile uses StudentPersonalScreen (personal summary and modal). /profile/details preserves the full StudentProfileScreen editor. Trainer catalog/profile and the workout picker retain their existing surfaces. See [API/action/legacy mapping](../07-development/daily-diary-wave4-backend-mapping.md). Media delivery, avatar and social contracts remain gaps.

### Daily Diary Wave 5 local implementation (QA pending)

Existing Student Coach tab now opens scoped public profile, whole-proposal calendar/detail, strategic Nutrition proposal, human Chat and end-confirmation dialogs. No new authority or demo status selector. Home calendar adds a proposed-date move dialog and non-drag alternative. Existing QR, relationship, sharing, Trainer workspace, proposal history, occurrence, appointment and full Chat routes remain entry points. Exact API mapping and verification: `../07-development/daily-diary-wave5-backend-mapping.md`. Native camera/gesture verification remains a separate device gate.

### Student central Chatbot / F01 — Wave 6 (local QA)

Existing `/chatbot` route now hosts prototype-based single-turn F01 questions, response/source states, draft suggestions and local new-conversation confirmation. Menu preserves `/ai-knowledge`, `/progress-summary`, `/nutrition/food-analysis`, `/workout-plans` and Home. No new AI/Backend endpoint or authority. Session history is not server conversation storage; full answer readback, attachment, microphone and streaming are not supported by current F01 contract. Verification and limits: `../07-development/daily-diary-wave6-chatbot-mapping.md`.

## GymStar 3.10 — cập nhật 01/12/2026 (V310-01 đã được chủ dự án duyệt)

Shared Student/Trainer shell: `/` (Home chỉ đọc), `/personalize` (Cá nhân hóa), `/chatbot`, `/messages` (inbox huấn luyện thật), `/profile`. ST-01/TR-01 không chuyển tới dashboard HLV riêng. `/exercises` và `/coach` chuyển ra Stack để giữ deep links; detail/back vẫn tồn tại. `/diary` giữ màn ghi nhật ký ngày cũ; giữ cách đặt điểm vào trong V310-01 đã được chủ dự án duyệt. Cá nhân hóa editor/kho, Messenger social, Cá nhân/application, body map và InBody thuộc V310-02..06, chưa hoàn tất. Toàn app light theo quyết định 01/12. Xem [ma trận nguồn/API và gate](../07-development/gymstar-v310-implementation.md). Browser visual QA 360/390/430 và native NOT RUN do Browser không có quyền; V310-01 đã được chủ dự án duyệt; QA của agent trên bản tích hợp vẫn chưa chạy do thiếu Browser.


V310-02..06 đang triển khai trong các draft PR focused: `/personalize` thêm editor ngày/kho draft và snapshot preview, `/messages` dùng identity coaching thật. `/coach-application` Student-guarded dựng form đầy đủ với trạng thái unsupported cho field thiếu contract và liên kết quy trình verification thật. Body map native SVG nằm trước Logout của Cá nhân; `/inbody` Student-guarded là form92/draft và PDF saved-source. `/measurements` giữ history/correction hiện có. Không cấp Student access từ Trainer shell. Tất cả route mới key theo actor/session; adapter Web/native được kiểm riêng. Xem ma trận, checkpoint và backlog contract tập trung trong tài liệu triển khai; chưa có visual/native PASS hoặc merge.

### Admin GymStar route implementation — 03/12/2026

| Screen | Implemented route extension |
|---|---|
| AD-10 | `/data-corrections/new`: scoped preview and reviewed execution linked from support |
| AD-13 | `/operations/jobs`, `/operations/deliveries`, `/operations/media`, `/operations/health`: shared tabbed infrastructure workspace |
| AD-15 | `/configuration`: governed F01 configuration separated from AI Run explorer |

Source inventory and retained/deferred decisions: [Admin inventory](admin/admin-inventory-20261203.md). Source existence is separate from runtime/browser acceptance.

### Curated catalog and Trainer workout history — 2026-12-09

Exercise browse/picker/detail reuse their existing routes with authenticated thumbnails, ordered image gallery and a light full-image modal. TR-03 adds `/(app)/coaching/[relationshipId]/workout-history` for read-only scoped history/detail, entered from relationship detail. Loading/empty/error/retry and session/focus cleanup remain explicit. This is supplementary GymStar design; source tests do not establish Browser/native acceptance.
