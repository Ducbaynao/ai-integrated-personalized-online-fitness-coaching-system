# UX Requirement Traceability Matrix

Chat owner12/12/2026 (B08/ST-19/SOCIAL/coaching): header/avatar/bubble/composer chung, backend eligibility ring, newest-first entry/automatic older pagination, tap time/group separators, legacy+dated immutable share và transient-read retention. Source/component và disposable PostgreSQL/HTTP evidence: [handoff](../../07-development/gymstar-main-chat-qa-20261212.md). New-build Browser360/390/430 và Expo Go **NOT RUN**, reload finding **OPEN**; không suy authority từ channel/viền hoặc nâng CI thành toàn app PASS.

> Nguồn visual hiện hành: [GymStar canonical](gymstar-prototype-reference.md), cập nhật03/12/2026. Các hàng B/Wave/V310 bên dưới là trace theo checkpoint/source được nêu; “no social backend”, “combined unsupported” hoặc NOT RUN không được áp cho mọi checkout hiện tại. Đọc yêu cầu, implementation và verification thành ba cột riêng; không nâng trạng thái nhờ prose.

| Nghiệp vụ | Bề mặt UI bắt buộc | Actor | Tài liệu chi tiết |
|---|---|---|---|
| Common account và multi-role | Onboarding, role switcher, Become a Trainer | Student/Trainer | `student/student-screens.md` |
| Kho giáo án chung — owner correction 12/12/2026 | Một list/card/calendar/day view tại `/(app)/planner-library` cho tập/ăn/cả hai; chat chỉ Xem chi tiết/Lưu giáo án, không điều hướng sau lưu | Student | [Component spec](../component-specifications.md), [contract 12.3](../../08-ai/agent-workflow-extension-contracts.md), [evidence](../../../reports/unified-planner-library-20261212/handoff.md); native acceptance chờ owner |
| Trainer verification | Application status, review queue, detail | Trainer/Admin | `trainer/trainer-screens.md`, `admin/admin-screens.md` |
| Coaching Period | Coaching status, history, transition | Student/Trainer | Student và Trainer screens |
| F12 Coaching QR — Phase 2, Dev A, PLANNED | SH-07 camera/ảnh → SH-09 hồ sơ thật → lời mời B03 → counterparty chấp nhận; SH-08 QR cá nhân; entry ST-17/TR-01/TR-02 | Student/Trainer | [F12 và QR01–QR10](../../07-development/features/phase-2-dev-a-coaching-qr.md), Student/Trainer flows, screen inventory |
| Data sharing permission | Permission summary và editor | Student/Trainer | Student flows |
| Fitness Goal | Goal dashboard, detail, proposal, version history | Student/Trainer | Student screens |
| Exercise Library | Browse/detail/picker; active, archived, unavailable and canonical mapping states | Student/Trainer/Admin | `screen-inventory.md`, `component-specifications.md`, `admin/admin-screens.md` |
| Workout Plan | Student current/list/detail, SELF_DIRECTED authoring and successor; TR-03 Program authority context; TR-05 Trainer-owned DRAFT builder, activation/lifecycle, immutable history and significant version publication | Student/Trainer | `screen-inventory.md`, `navigation-architecture.md`, `student/student-screens.md`, `trainer/trainer-screens.md` |
| Planned vs Actual Workout | Student tự xác nhận batch nhiều buổi từ plan ACTIVE tại `/(app)/workout-plans/[planId]/schedule`, rồi đọc occurrence thật tại `/(app)/workouts/schedule` và mở B05 START/SKIP theo `availableActions`; Trainer TR-03 đọc lịch đã xác nhận tại `/(app)/coaching/[relationshipId]/workout-schedule` khi có VIEW+ hiện hành, không có execution actions/history; Current và history/detail là Actual Workout riêng | Student/Trainer | Student/Trainer flows, `navigation-architecture.md` |
| Trainer schedule proposal decision | Student xem danh sách/detail với tên nullable từ API tại `/(app)/workout-schedule-proposals`, xác nhận ACCEPT/REJECT toàn bộ; Trainer xem danh sách/detail theo Student tại TR-03, VIEW chỉ đọc, CONTRIBUTE có thể tạo/rút PENDING bằng supervision read metadata đã có. | Student/Trainer | `screen-inventory.md`, `navigation-architecture.md`, Student/Trainer flows |
| Schedule change | Student direct detail/đổi lịch/hủy từng occurrence tại `/(app)/workouts/schedule/[occurrenceId]`, lineage và conflict review; Trainer TR-03 tạo một proposal RESCHEDULE/CANCEL, xem list/detail và rút PENDING tại `/(app)/coaching/[relationshipId]/change-proposals`; Student xem list/detail và ACCEPT/REJECT PENDING tại `/(app)/workout-change-proposals`. | Student/Trainer | `screen-inventory.md`, `navigation-architecture.md`, Student và Trainer flows |
| B06 automatic recurrence (local candidate) | Student từ published plan xác nhận Monday anchor, timezone và selected sessions; Trainer TR-03 chỉ đề xuất, Student quyết định. `/planned-workout-series` và Trainer scoped route có list/detail/outcome từng kỳ, stop/withdraw. V46/job chỉ tạo kỳ trong 30 ngày tới; không sinh COACH_REQUIRED hoặc Appointment. | Student/Trainer | B06 decision record, OpenAPI, ST-05/TR-03 và screen inventory |
| Body measurement | Add measurement, history, provenance, quality | Student/Trainer | Student screens |
| Progress | Current Goal và Lifetime tabs | Student/Trainer | Student screens |
| Dinh dưỡng | Dữ liệu lịch sử chỉ đọc và danh mục thực phẩm dùng để lập thực đơn | Student và Admin theo quyền | AD-16, NutritionBasicIntegrationTest |
| Thực đơn AI | Hỏi mục tiêu và dị ứng trong hội thoại, giữ trong nháp, không tạo chỉ tiêu hay bữa ăn thực tế | Chủ bản nháp | AiNutritionMealPlanIntegrationTest, AiPlanRangeGenerateIntegrationTest |
| AI Assistance | Recommendation detail, evidence, missing data, review | Student/Trainer | Components và actor screens |
| M7 Attention and Coaching Review | `/(app)/attention` for Student history/timezone/ACK; `/(app)/coaching/[relationshipId]/attention` for current-period Trainer review completion and signal ACK/RESOLVE/DISMISS. The B08 local candidate adds RETURN_AFTER_100_DAYS_V1 from two actual COMPLETED workouts in the confirmed IANA timezone; missing evidence is unknown. No Admin coaching access. | Student/Trainer | `screen-inventory.md`, `navigation-architecture.md`, B08 decision record |
| B08 Chat, in-app notice, attachment/push and timed-reminder candidate | Period-scoped Chat from B03 relationship and `/(app)/chat`; Student history survives period transition, Trainer only current period. `/(app)/notifications/push` now offers separately default-OFF in-app/push opt-in for Appointment and eligible Planned Workout reminders in the V54 local candidate. Reminder source and authority are rechecked at dispatch; push quiet hours use confirmed IANA timezone and cannot deliver at/after start. Generic inbox stays on. No email or new retention policy. | Student/Trainer | `screen-inventory.md`, `navigation-architecture.md`, B08 decision record, OpenAPI |
| B06 Appointment / B08 lifecycle notices (local candidate) | `/(app)/appointments` list/request/detail with bilateral ACCEPT/REJECT, confirmed-Appointment cancellation and reschedule request; mixed notification inbox links to B03/B06/B07 sources only after current authority refetch. V45 candidate and A01 independent review are required before merge; recurrence and completion/no-show are excluded. | Student/Trainer | B06/B08 decision records, executable OpenAPI, `navigation-architecture.md` |
| Admin governance | Permission-scoped modules and action workflows | Admin | Admin screens |
| Privileged access | Reason, scope, expiry, step-up authentication | Admin | Admin flows |
| Audit | Immutable event detail/search/export by permission | Admin | Admin screens |

Khi thêm chức năng mới, cập nhật ma trận này trước hoặc cùng pull request với màn hình mới.

## Daily Diary Wave 4 — local QA candidate

Library and Personal profile map to canonical Exercise Catalog, User identity, Student Profile and FitnessGoal. Routes: /exercises, /exercises/[exerciseId], /profile. The separate /profile/details editor is retired. Authority, lifecycle and legacy routes: [Wave 4 mapping](../../07-development/daily-diary-wave4-backend-mapping.md). No new AI authority or media publication.

### Daily Diary Wave 5 local QA trace

| Surface | Domain source and preserved boundary | Implementation / evidence |
|---|---|---|
| Student Coach / public profile / end | B03 lifecycle and sharing, F12 public projections; close authority without deleting history | StudentCoachTabScreen, CoachProfileModal; backend mapping handoff |
| Coach proposals | Published Workout source version and whole schedule decision; strategic Nutrition decision is separate | CoachProposalModal; no actual workout or Food Log on accept |
| Home reschedule | Recorded timezone/offsets, optimistic version, server conflicts and supervision | MonthlyDiaryCalendar, CoachRescheduleModal; tap alternative and pointer/timer ownership |
| Human Chat / QR | Actual period/participant, session guards, real codec/scanner, existing reconnect | CoachChatModal / ChatScreens, CoachingQrScannerScreen; web preview evidence is not native-device PASS |

### Wave 6 frontend trace

| Surface / interaction | Contract and invariant | Verification boundary |
|---|---|---|
| Student Chatbot / F01 question | POST /ai/knowledge/query; 5–1000 Unicode code points; general-only payload; no Apply | Session/request/conversation guards, explicit retry, no automatic POST replay |
| Answer and sources | F01 INFORMATION / INSUFFICIENT_DATA / BLOCKED, run status and metadata | No fixture answers; simulated labelled; only validated HTTPS URLs supplied by API become links |
| Draft/history/new conversation | Authenticated app-layout memory scope; GET AI Run is metadata only | Tabs retain draft; logout/capability epoch clears; confirmed local reset preserves server records |
| Cross-wave navigation | Existing five-tab navigation and AI-tool routes retained | Focused Home/Workout/Nutrition/Personal/Coach/AI regressions; runtime layers reported separately |

## GymStar 3.10 — V310-01 (01/12/2026)

| Yêu cầu | Source / màn | Implementation | Verification |
|---|---|---|---|
| 5 tab mới, shell chung | index.html/unified-role.js; ST-01/TR-01 | TabRouter/StudentTabPager/StudentBottomNav; `/personalize`, `/messages` | Focused real Navigator tests; browser/native NOT RUN |
| ST-12 · Trang chủ và tiến độ tuần | Phương án A ở vùng biểu đồ, giữ bộ chọn ngày và trục giờ Lịch ăn & tập ngày 19/12/2026 | StudentDailyDiaryHome, HomeMetricCards, HomeWeeklyProgress, HomeScheduleTimeline, PlannerEvent | homeWeeklyProgress, homeSelectedDay, gymstarV310Home, homeRoleRouting, workoutExecutionScreens |
| B05 · Buổi đang tập | Hiệp theo giáo án, hiệp bổ sung và xác nhận kết thúc một phần ngày 19/12/2026 | WorkoutExecutionScreen, workoutPlannedSets | workoutExecutionScreens, workoutExecutionApi, homeWeeklyProgress |
| Kho giáo án học viên và HLV | Dòng thời gian và thanh thao tác 19/12/2026 | PlannerLibrary, PlannerDaySummary, ReceivedProgramDetail, LibraryActions, MealPlanDayTimeline | plannerLibraryNavigation, plannerMealTimes, mealPlanDayTimeline |
| Kho giáo án học viên | Chi tiết dùng chung, xem trước khi chủ động áp dụng giáo án HLV 19/12/2026 | PlannerLibraryScreen, PlannerLibrary, ReceivedProgramDetail | plannerLibraryNavigation |
| Cá nhân hóa và Kho giáo án | Soạn ngày 19/12/2026 | PlannerDayEditor, PlannerWorkoutSessionForm, PlannerMealForm, TemplateRangePicker, MonthlyPlannerService | plannerSessions, plannerSessionForms, plannerLibraryNavigation, MonthlyPlannerIntegrationTest |
| Học viên và HLV · Cá nhân hóa và Kho giáo án | Thêm bài tập và món ăn ngoài danh sách | ManualEntry, PlannerWorkoutSessionForm, PlannerMealForm, ExerciseCatalogContent | plannerSessionForms, plannerLibraryNavigation |
| Đề xuất nhiều buổi | Lịch tương tác và nhận lịch phương án C | LibraryProposal, templateSlots, WorkoutScheduleBatchService | templateSlots, trainerCreateScheduleProposal, ScheduleProposalIntegrationTest |
| Chuông và hộp thông báo | Quyết định 15/12/2026 | NotificationBell, NotificationsScreen, /notifications/me | notificationInbox, chatAttentionTimezone, ChatNotificationIntegrationTest. Kiểm tra tổng sau phân quyền, trước phân trang. |
| Quyền xem dữ liệu cá nhân | Session + domain contracts | Tiến độ và số đo chỉ dành cho lịch của chính chủ ở vai học viên. Gỡ các màn nhật ký, quản lý mục tiêu và ước tính bữa ăn. | gymstarV310Home, aiKnowledgeNavigation, NutritionBasicIntegrationTest |
| Theme cuối cùng | Chủ dự án 01/12 | Existing light lock + controlled product palette | Source/tests; no dark Chatbot/QR implementation |
| Remaining gaps and rollout | 3.10 source + actual APIs | [Ma trận 3.10](../../07-development/gymstar-v310-implementation.md) | V310-01 đã được chủ dự án duyệt; 02..06 tự triển khai/QA/CI, visual/native chưa kiểm |

| Planner draft / library preview | personal-planner.js / plan-library.js | Scoped memory draft, catalog selection, rebase snapshot; existing workout commands stay separate | Scope/rebase/validation tests; combined domain unsupported |
| Coaching inbox / chat → planner | student-messenger.js / unified-role.js | Exact participant identity/search, relationship revalidation, preserved real chat writers | Chat/participant regressions; no social backend |
| Personal / application | unified-role.js / coach-application.js | Profile contracts retained; full unsupported draft + real verification confirmation/upload | Profile/upload/session guards; no role grant from submit |
| Body / InBody | native SVG /92field schema/PDF sample | Canonical metrics, one-write rulers, saved-only PDF with provenance | Scope/cancel/geometry/PDF tests; Browser/native NOT RUN |

| Chat owner update03/12/2026 | ST-19/TR chat, SH-SOC direct/group; light header, inline voice, composer reset, meal700, conversation detail categories | Shared ChatVoicePlayer/ConversationDetails; authenticated keyset metadata API; existing snapshot authority | Source tests/Browser/native evidence recorded separately in QA handoff; no automatic acceptance |
| Chat owner update06/12/2026 | ST-19/SH-SOC: unmessaged friends as vertical cards, accent-insensitive contact/thread search, QR camera-first with my QR/image/X, simplified group/header actions, real online avatar dots | MessengerScreen + useChatUpdates + authenticated heartbeat snapshots; accepted friends/current readable coaching peers; no friendship or coaching authority from presence | 33 mobile tests, 5 backend tests, live two-account online/offline; Browser list/search/group/green avatar dot observed with real DB accounts; native QR and exact mobile viewports tracked separately |
| Chat library sharing06/12/2026 | B08/ST-19: plus → own library template → entire 30-day preview → explicit send → compact sender-aligned card → tap for full calendar; no date range or redundant calendar caption; day details read-only | TemplateSharePicker/SharedTemplateCalendar reuse library cells and day summary; server version-3 snapshot from owner-scoped source, audience/receipt/revoke checks preserved | Mobile tests + 6 PostgreSQL integration tests; live Browser template selection, all 30 cells and day details observed before compact-card follow-up; collapsed/open/close regression covered; updated native/360/390/430 visual acceptance and actual two-device send/receive NOT RUN |

### Admin redesign extension — 03/12/2026

| Requirement | Surfaces | Backend/contract evidence |
|---|---|---|
| GymStar light desktop language | AD-01–AD-16 implemented Admin routes | Shared Admin CSS, grouped shell, scoped action guards |
| Governed corrections | AD-10 `/data-corrections/new` | Shared validation preview, row-locked source check, step-up/audit |
| Operational observability | AD-13 infrastructure tabs | Authorized source-module metadata projections and safe health statuses |
| Configuration authority | AD-15 | F01 expected-state/time lock, SYSTEM_CONFIG_MANAGE, reason, step-up/audit |
| Publication authority | AD-06 / F09 P2-M2, T20 | Reviewed content hash, KNOWLEDGE_PUBLISH, step-up, readiness guards and audit |
| AI metadata privacy | AD-07/08 / F10 P2-M6, T19/T20 | Model/prompt refs; provider and validator free text excluded; no live Apply |

See [source inventory](../admin/admin-inventory-20261203.md) for source/API/policy mappings; runtime and Browser statuses live in the task handoff evidence.

Owner extension 12/12/2026: shared-library Apply meals/chosen-start confirmation + compact names/quality label now map to [contract 12.4](../../08-ai/agent-workflow-extension-contracts.md), `PlannerLibrary`, `DatePickerModal`, shared `MealPlanMealContent` and [implementation evidence](../../../reports/planner-meal-apply-20261212/handoff.md). Native/Browser visual acceptance remains NOT RUN.

Meal-hour preservation correction (12/12/2026): shared library time-only edit for accepted nutrition references, explicit Backend save/version/retry, mixed flat/rich identity mapping, and Chưa chọn giờ when missing. Automated save/read/Apply/read tests PASS; runtime V93 and live API readback subsequently PASS with owner approval; Device UAT NOT RUN. See `reports/planner-meal-times-20261212/handoff.md`.

## GymStar v5.3 · Lịch cá nhân và huấn luyện

Chỉ mở yêu cầu AI tạo hoặc đổi lịch trong ChatGiHiHi. Giữ quyền xem đề xuất đã có. Hiển thị người nhận, nút quay lại và trạng thái kế hoạch trước khi cho phép xếp lịch. Phân biệt thiếu kế hoạch với thiếu quyền. Tách lịch cá nhân của HLV khỏi lịch học viên. Dùng bộ lọc nháp chung, thu gọn tiêu chí nâng cao và chỉ hiển thị tổng do API trả về. Xem danh mục trong docs/07-development/gymstar-v53.md.

### GymStar · Lịch học viên và phản hồi trên Web · 15/12/2026

Từ Học viên của tôi, TrainerWorkoutScheduleScreen hiển thị lịch tập cá nhân chỉ đọc cùng buổi huấn luyện theo quyền. Ngày được chọn đi qua TrainerScheduleProposalsScreen đến LibraryProposal khi tạo mới. Bộ chọn đổi hoặc hủy chỉ dùng nguồn huấn luyện. Preview dùng dòng thời gian chung, bộ chọn giờ giữ nút xác nhận bên ngoài nội dung cuộn. Chat đếm số đo thực sự ẩn và InBody hiển thị phản hồi tại trường hoặc nút kiểm tra. Xem [phạm vi và bằng chứng](../../07-development/gymstar-v517.md).

### Tin nhắn và Cá nhân · 16/12/2026

- ST-19, SOCIAL và coaching dùng chung composer. Trên Expo Go, ảnh từ bộ chọn hệ thống vào hàng xem trước. Khi trở lại từ thư viện ảnh, ứng dụng kiểm tra phiên trong nền, giữ bố cục chat với các khối chờ, che nội dung riêng tư và khóa tương tác. Bản nháp được giữ nếu phiên còn hợp lệ. Mỗi ảnh có khóa gửi riêng. Chỉ thử lại những ảnh chưa được xác nhận. Khi chat từ tab HLV, lớp che nằm trong cửa sổ chat. Nếu hội thoại mới xuất hiện giữa lúc gửi, giữ hàng ảnh đến khi hoàn thành hoặc người dùng bỏ bản nháp.
- Tin nhắn giữ QR, lời mời kết bạn và nhóm lịch sử. Đã gỡ quyền tạo nhóm. Xem [đối chiếu 11 ca hồi quy](../../07-development/gymstar-20261216.md) cho các thay đổi hợp đồng. Chỉ người chủ động chặn mới thấy Bỏ chặn trong Chi tiết cuộc trò chuyện riêng. Mục Tất cả cho mở chi tiết của người mình đã chặn ngay cả khi còn trang chưa tải. Khi tải được cuộc trò chuyện thật, chỉ hiển thị một dòng. Lượt chặn cũ không tự cấp quyền đọc lịch sử. Học viên và HLV xử lý lời mời huấn luyện từ Trang chủ → Thông báo → Xem yêu cầu huấn luyện. Không có hàng Quản lý huấn luyện trong hộp thư.
- Xóa bạn ẩn hội thoại riêng ở cả hai phía cho tới khi kết bạn lại. Chặn giữ lịch sử giữa bạn bè và khóa gửi. Quyền đọc tệp và khôi phục tình bạn theo [hợp đồng SOCIAL](../../05-api/coaching-qr-contract.md#social-direct-chat).
- Kiểm tra bằng Jest và PostgreSQL tách biệt với nghiệm thu trên Web và Expo Go. Chưa xác nhận trực quan hoặc gửi nhận trên máy thật.


### Cá nhân hóa · 17/12/2026

| Hành vi | Thành phần trong apps/mobile/src | Kiểm thử |
| --- | --- | --- |
| Áp dụng lại giáo án cùng ngày bắt đầu, không trùng buổi hoặc bản sao khi thử lại | PlannerLibrary, ReceivedProgramDetail | plannerLibraryNavigation, ScheduleProposalIntegrationTest |
| Gỡ lượt áp dụng cũ xuyên tháng, giữ lịch tự soạn ngoài khoảng mới | MonthlyPlannerService, JdbcWorkoutScheduleCalendarReadAdapter, ReceivedProgramDetail | MonthlyPlannerIntegrationTest, ScheduleProposalIntegrationTest |
| Ghi đè cả ngày nghỉ, bữa ăn và buổi đã tập trong khoảng áp dụng | PlannerLibrary, ReceivedProgramDetail, MonthlyPlannerService, PersonalScheduleReplacementService | plannerLibraryNavigation, MonthlyPlannerIntegrationTest, ScheduleProposalIntegrationTest |
| Áp dụng chỉ chọn ngày, chạm ngày mở ngay lịch ăn và tập | PlannerSession, PersonalizationTabScreen, PlannerDayEditor, HomeScheduleTimeline | plannerSessionApply, plannerLibraryNavigation |
| Ngày được chọn, tuần giao tháng, một chấm có lịch, sửa lịch cá nhân cùng ngày đã tập | PlannerSession, plannerDates, ReadOnlyScheduleCalendar | plannerCalendarSurface, plannerSessionApply, personalPlannerCalendar |
| Dải avatar, tìm kiếm và đổi chủ lịch khi phản hồi chậm | PlannerOwners, plannerRoster, PersonalizationTabScreen | plannerLibraryNavigation |
| Vuốt dải avatar, tìm trùng tên và khóa thao tác | PlannerOwners, PlannerUi, plannerRoster | plannerCalendarSurface, plannerLibraryNavigation |
| Nhiều đề xuất cùng ngày, phạm vi người nhận, thử lại khi thiếu nguồn | PlannerProposals, PersonalizationTabScreen | gymstarPlannerProposals, plannerLibraryNavigation |
| Chọn nhiều, thêm từ chi tiết, nhập tay và giữ nháp | ExercisePicker, StudentLibraryScreen, ExerciseDetailScreen, PlannerDayEditor, PlannerActivityRow | ExercisePicker, plannerCalendarSurface, plannerLibraryNavigation |
| Lưu ngày, đổi ngày, kéo thả, lưu kho và áp dụng | PlannerMove, PersonalPlannerCalendar, SavePlannerTemplateButton, PlannerLibrary | personalPlannerCalendar, savePlannerTemplateButton, gymstarPlannerData, plannerSessionApply |
| Đề xuất theo vai trò, quyền, nhiều trang và lịch bị thay thế | PlannerProposals, LibraryProposal | gymstarPlannerProposals, trainerCreateScheduleProposal |

API gửi trả dữ liệu từng học viên. Danh bạ hiện tải theo trang 20 người, kiểm tra quyền theo lô ở server. Nhóm ba chỉ còn dùng khi phản hồi cũ thiếu trường. Hộp đề xuất đã gửi mở thêm từng nhóm ba học viên, giới hạn ba luồng đọc đồng thời. Mỗi nguồn đọc đủ trang trước khi đưa vào tổng. Có nút tải thêm hoặc thử lại khi thiếu dữ liệu. Không thay đổi schema hay quyền. Lịch Cá nhân hóa đọc lịch sử của chủ lịch theo khoảng ngày địa phương, phân trang theo thời gian bắt đầu giảm dần. Trước khi ghi, ứng dụng kiểm tra lại các ngày liên quan và phiên bản từng tháng. Hàng tuần dùng ngày đầy đủ cho cả bảy ô. Nháp đã hoàn tác hết không khóa ngày. Kiểm thử Web và Jest tách biệt với nghiệm thu cảm ứng, bàn phím và trình đọc màn hình trên thiết bị thật.

## GymStar · QR hai chiều · 18/12/2026

| Ca | Giao diện và nguồn | Kiểm tra |
| --- | --- | --- |
| Q01–Q09 | SocialQr, InvitationCard, SocialChatService, CoachingQrService, CoachingLifecycleService | ownerMessenger, CoachingQrIntegrationTest, CoachingLifecycleIntegrationTest |
| N01–N04 | ChatBanner, ChatUpdatesSocket, StudentBottomNav, chuông và push | chatBanner, chatUpdatesWave5, notificationInbox, ChatNotificationIntegrationTest |
| Học viên nhận đề xuất lịch tập | ChatBanner, chuông, PersonalizationTabScreen, PlannerProposals, StudentScheduleProposalDetailScreen, ProposalCalendar, ProposalSessions, ProposalAcceptanceSheet, PlannerLibraryScreen, PlannerLibrary, ConfirmationSheet | ScheduleProposalIntegrationTest, workoutScheduleProposalApi, scheduleNoticeLive, chatBanner, notificationInbox, gymstarPlannerProposals, workoutScheduleProposalScreens, proposalAcceptance, proposalCalendarModel, plannerLibraryNavigation |
| HLV gửi, chỉnh sửa, thay thế và rút lịch | LibraryProposal, ProposalCalendar, ProposalSessionSheet, ProposalStartPicker, TrainerScheduleProposalDetailScreen, ProposalSessions, proposalSource | trainerCreateScheduleProposal, trainerScheduleProposalScreens, templateSlots, proposalTime, proposalCalendarModel, proposalSessionDisplay |
| Học viên xem buổi theo ngày, xác nhận và mở tuần đầu | ProposalSummary, proposalSessionDisplay, PlannerProposals, PersonalPlannerCalendar | proposalSessionDisplay, workoutScheduleProposalScreens, proposalAcceptance, gymstarPlannerProposals, personalPlannerCalendar |
| M01–M03 | MessengerScreen, ContactCard, PeriodConversation, chatParticipants | ownerMessenger, chatScreens, ChatContentIntegrationTest |
| ChatGiHiHi · hỏi đáp và lịch sử | StudentChatbotTabScreen, ChatAnswer, ChatMessageActions, ChoiceControls, aiAgentApi | chatbotWave6, aiAgentConversation, equipmentChoices, limitationsChoices, AiTurnStreamTest, AiAgentConversationAndToolGatewayIntegrationTest |
| P01–P04 · HLV tạo đề xuất và xem các bản chờ phản hồi riêng | PersonalizationTabScreen, plannerRoster, PlannerOwners, TrainerProposalButton, PlannerProposals | plannerCalendarSurface, plannerLibraryNavigation, gymstarPlannerProposals, scheduleNoticeLive, CoachingSharingIntegrationTest |

[Hợp đồng, hạn chế và kiểm tra trên thiết bị](../../07-development/gymstar-qr-connections.md).
