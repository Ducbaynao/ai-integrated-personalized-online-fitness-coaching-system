# GymStar chat on current main — 12/12/2026

## v4 update · chat-main-20261212-v4

- The owner reference supersedes earlier ring designs. A single SVG circle per eligible avatar uses a unique gradient, mostly blue with a soft lavender highlight around 1–2 o'clock. Unit coverage includes initials, image error fallback, size and ineligible peers. Chat DTOs currently supply initials only.
- PASS locally for 34 tests in four mobile suites, typecheck, lint (29 warnings), UX docs, contract validation/tests and three skill validations.
- BLOCKED for v4 screenshots and two-sided browser sends. Chrome and in-app Browser reported local browser access unavailable. No demo recipient or coaching permissions were changed. Recheck the horizontal list, inbox, header and details at 360/390/430 with both photo and initials fixtures. Compare stroke, inset and row height with the reference. Test both plan formats and selected measurements with two controlled accounts, reopen on receipt and check retry deduplication.
- Native UI NOT RUN. Verify keyboard, safe areas, scrolling, draft and pinned actions on device.
- Prior v3 Browser PASS retained for unaffected flows at 360/390/430 and short 360×540/400. Coaching stayed mounted 185 s, paginated 30 to 60 with stable anchor and no receipt loop. SOCIAL retained draft and focus for 185 s. Switching legacy → dated (28/12/2026–03/01/2027) → legacy kept the sheet open. Footer stayed fixed through the last item. Empty day, two of three selected readings, back and day reset passed. No messages sent during this check.
- Web reload at messages/chat and opening a new tab required sign-in on v3. Internal navigation retained auth. Home/profile reload not separately exercised. See daily-diary-wave4-backend-mapping.md and services/storage.ts in the mobile source. Per-tab memory is lost on document reload. Consider a separate server-backed HttpOnly cookie session with CSRF protection. No auth change here.

## Historical baseline

Base fetched from origin/main: `17e612c4df5062845bf8647f27f4d7d01c41efa8`.
Branch: `codex/gymstar-chat-main-20261212`.
Checkout: `C:\Users\ADMIN\.codex\worktrees\gymstar-chat-main-20261212\gymstar`.
Owner QA checkout stays on main; its four untracked launcher/readme files are untouched.
This is a scoped B08/SOCIAL/shared-template correction, not an F06, catalog42 or coach-history extension.
PR223 was used as reference for selected chat changes, not merged/cherry-picked.

## Follow-up after Chrome QA of 049f7900

Owner trace v1 showed 30 → 0 → 30 rows in one component/document with 240 failed receipt writes. On the demo DB the thread has 60 messages, 30 per author, and zero recipient receipt rows. ChatService.acknowledge checks a visible non-sender participant and updates an existing recipient row. No matching row means 404. An ended period by itself does not prohibit a student receipt. A former coach loses read access. No rows were backfilled or permissions changed.

The page now projects receiptAllowed in its existing join. Missing/false means no action. DELIVERED runs once per eligible ID per mounted session, one in flight and at least 750 ms between completion and the next start. READ remains explicit. A denied write suppresses further actions on that ID without evicting the reader. Realtime hints are coalesced over 1.5 s and polling remains at 15 s. A denied detail or message read drops the private subtree, draft and zero-retention queries. Retry opens a fresh read. Component tests cover 403/404/503 writes, full pages and actual denied reads.

PostgreSQL 18 + pgvector test containers, unchanged budgets, same ChatAndAiHistoryOptimizationIntegrationTest:

| SQL statements | main 17e612c4 | before fix | corrected |
| --- | ---: | ---: | ---: |
| SOCIAL inbox, 20 threads | 10 | 13 | 10 |
| SOCIAL history, 30 messages | 8 | stopped at inbox assertion | 8 |
| Coaching inbox | 17 | 20 | 20 |

TrainerEligibilityService.canCoachAll adds three batched reads for account status, active role and trainer profile. SOCIAL now collects member IDs, latest text and unread counts against one bounded page. Only names are requested for message senders. The benchmark checks the continuation page of five, uniqueness and capability presence. All 38 tests in the benchmark, ChatNotification, ChatContent and ChatUpdatesSocket suites passed. The first repackage hit a Windows lock on the old JAR. Stopping the PR-only API and rebuilding resolved it.

HTTP on the rebuilt API and active demo DB verified LAN and loopback readiness, both CORS origins, login with Web origin, 30+30 distinct messages with zero receiptAllowed, 15 friends including five eligible coaches and three unchanged saved templates. Both legacy previews and the dated preview match stored days. Dec 12 has no measurements. Dec 9 and Nov 26 each have three valid readings and selecting two returns two sections. No live send, receipt write, apply, seed, revoke or coaching transition. Mutating tests used isolated fixtures.

### Presentation and time review

- Changed TemplateSharePicker, SharedTemplateCalendar, SharedSnapshotView, PlannerLibrary and DatedRangeCalendar. One structured range ends on the inclusive day, e.g. 28/12/2026 – 03/01/2027. The title is preserved. Date-only views omit raw zones, repeated instructions and the redundant direct destination. Groups keep the destination. Nutrition IDs stay separate.
- ChatSharePicker uses a calendar and app-local day. Queries are scoped by day, zone, session and thread. Up to 16 valid, distinct IDs can be explicitly selected. SharedMeasurements renders the frozen v2 lines with local time and recorded offset. No live measurements are fetched to reopen a snapshot.
- Keep execution context on ChatScreens linked workouts/appointments, HomeScheduleTimeline, StudentDailyDiaryHome non-default zone, monthlyPlanner apply confirmation, coach proposals/rescheduling, workout recurrence, schedule/change proposals, nutrition entry, PushSettings and Attention confirmations. WorkoutHistoryScreen and WorkoutExecutionScreen retain explicit unknown-zone UTC via scheduleDisplay. No global formatter or DST change.
- Separate follow-up candidates include InbodyDraftReviewSheet input (around line 856), WorkflowDraftPreviewSheet hints and calculation context (1381, 1481, 1772), and AttentionReviewScreen cycle labels (195). Preserve source validation and confirmed zones when revisiting these flows.

Browser evidence is version-specific. The previous Chrome tab identified itself as v1. Home was inspected at innerWidth 390. Browser access then disconnected. The automated Metro command was blocked by approval review. Verify trace **chat-main-20261212-v2** before repeating the acceptance matrix below. No responsive or physical-device acceptance inferred from the automated checks. See the PR for the latest CI and runtime evidence.

## Prior implementation and evidence at 049f7900

| Requirement | Implementation / verification boundary |
| --- | --- |
| Same coaching/SOCIAL presentation | `ConversationUi` owns the main SOCIAL header/avatar/geometry/palette and both callers use it. Coaching standalone, new-period route and embedded CoachChatModal all use one conversation render branch. Composer/media/viewer/player and loading/error presentation share components. Modal retains a visible back action during lookup loading/error; proposal design stays in conversation details. Different relationship/read-only subtitles remain real backend facts. Source/component verified; new Browser/native visual acceptance pending. |
| Eligible coach ring | Blue/lavender `CoachRing` shared at unchanged avatar sizes. `SocialIdentityQuery.Person.canCoach`, SOCIAL members and `ChatConversation.counterpartyCanCoach` come from current backend eligibility. Relationship summary includes the same minimal flag for a not-yet-open coaching chat. Batch identity/eligibility reads serve list pages; no HTTP request per avatar. Test checks one batch and no single canCoach call for SOCIAL list enrichment. Ring never changes channel/authority. |
| Open newest, older on upward scroll | Server first page is latest-first/keyset30; combined pages are deduplicated and rendered oldest-to-newest. Initial pin waits through viewport/content layout; initial programmatic scroll cannot trigger older fetch. User gesture releases initial pin. Delayed media follows only while at bottom. New thread/session keys reset local scroll state. No bulk fetch to find the end. |
| History position | Automatic near-top fetch, in-flight/cursor guard and small fixed loading/retry slot; no visible “Tải tin cũ”. Web measures the visible whole row and restores before paint with browser anchoring disabled. Native delegates prepend to maintainVisibleContentPosition. Pending refetch/prepend/incoming races are tested. These are source/unit assertions, not physical scroll acceptance. |
| Message time | Tap text toggles persistent centered HH:mm above the whole row,24px/140ms gap and token-based stronger surface. Reduced motion stays static. Media is a neutral group, with no clock button; tap spare surface, keyboard Enter/Space, or media long-press/custom accessibility action inspects time. Media's ordinary activation only opens/plays content. Details/buttons are outside text button; no outer role=button around inner controls. Actual pointer/screen-reader/device acceptance remains pending. |
| Fixed time groups | Server exact instants, app display timezone Asia/Ho_Chi_Minh; invalid timestamps stay unknown. Fixed local-day separator; same-day >=2h gap creates HH:mm.2h is the initial task choice. Comparison includes page seams; tapped clock matching fixed clock is not duplicated. Inspection and fixed marker are independent; inspection never sends receipts or requests a scroll. |
| Complete template picker | Uses `plannerLibraryApi.list(binding,false)`, whose planner source includes `includeDated:true`. The live demo has2 legacy +1 dated. Saved templates and applied calendar are not equated. Empty/loading/API error are separate. Empty has the existing `/planner-library` entry. Nutrition reference IDs are unsupported by the chat selection contract and are never submitted as planner template IDs; the picker explains this boundary. |
| Dated preview/detail | Shared renderer reuses `DatedRangeCalendar` and `PlannerDaySummary`, actual ISO keys and endExclusive; legacy retains30 numbered days. Backend snapshot uses the dated source timezone/range and preserves its full template. No new save/apply/import endpoint. |
| Choose/send/retry | Choose another returns to a freshly fetched list, makes a new preview/version/key and does not send. Transport/408/429/5xx freeze selection/version/key and keep retry pending, including sheet close lock; definitive409 discards old preview and requests a fresh choice.403 conceals/stops actions. No source/library mutation or automatic calendar application on receive. |
| Polling/lifecycle | Cached successful reads survive classified transient errors. Polling15s and realtime remain enabled. Authority/unknown read failures conceal content; denial clears draft/sheet/selection and message caches. The detail denial/error state remains for explicit retry instead of resetting into a loading flash. Opt-in DEV trace logs only counts, booleans, epochs, instance/document start and scroll offsets. |

## Findings and review

- Main's `MessageBubble` wrapped a content button in another role=button. The live main tab also exposed two nested “Xem lịch” buttons. Both source structure and owner Browser evidence support this finding. New neutral interactive groups avoid invalid button nesting; child activation no longer calls the old reveal-details context.
- Main called `templates(binding)` and rendered30 numeric cells regardless of template kind. Regression against the original picker fails4/10 cases (dated inclusion,408/429 retry and refreshing another choice). Updated picker passes those cases.
- The original scroll hook could accept an initial top/layout scroll as leaving the bottom after its eager scrollToEnd. New initial-layout/gesture tests pin newest without preloading history. This is a source-confirmed risk; the owner's actual initial-scroll symptom still needs the new runtime.
- CoachChatModal replaced a previously loaded conversation on any query error. It now retains the same instance/draft for0/408/429/503 and unmounts on403. Standalone/SOCIAL tests exercise draft, sheet and selected clock through multiple refetches, including transient failure. These do not prove the sole cause of the reported10–20s reset.
- Self-review corrected an authority-denial loading flash, inspection-generated scroll re-enabling bottom-follow, unresolved retry closing/losing identity, and incorrect dated summary/empty/error states. No unresolved source failure is being classified as a Browser pass.
- Reload finding stays **OPEN**: prior127s success is owner evidence from main, not this change. New code must still be checked for document navigation, instance remount, focus cleanup, loading replacement and scroll independently at actual360/390/430 for >=2min, including transient network failure.

## Verification layers

| Layer | Result |
| --- | --- |
| Mobile chat regression |164 tests /24 suites PASS; final source checks and CI state recorded in PR/chat. |
| Shared consumers |37 tests /3 suites PASS: AI conversation, dated-range library workflow, nutrition library. |
| Backend |21 tests PASS: ChatContentIntegrationTest, ChatUpdatesSocketTest, CoachingErrorAdviceTest. Fresh disposable PostgreSQL18+pgvector; no owner DB fixtures seeded/reset. Includes dated preview → send → recipient reopen, immutable source snapshot, replay,409,403/410 visibility and SOCIAL coach metadata. |
| Build/static/contracts | Backend package PASS; TypeScript, focused lint, OpenAPI/schema validation and22 contract tests recorded with final check results in PR/chat. |
| Live HTTP | API18082, DB `report_demo_20261209_171244`:3 templates(2 legacy,1 dated),15 accepted contacts(5 eligible coaches), capability metadata on SOCIAL/coaching;1 historical coaching thread remains read-only. Dated preview start2026-12-28/endExclusive2027-01-04/timezone/day content/version match source. Only login session and read-only preview were created; no live share/save/apply/reset/seed. |
| Storage | No new upload/byte/scanner acceptance performed. Existing S3/ClamAV configuration reused; unchanged storage behavior is not re-certified by source tests. |
| Browser new build | **NOT RUN**: Browser reconnected and read the current main tab, but automatic Expo18083 startup was rejected as “blocked by policy”. Manual start requested. No actual360/390/430,2min focus/scroll, transient network or new-build send/reopen PASS claimed. |
| Expo Go | **NOT RUN**: no physical device/platform result. Responsive Browser never counts as native. |

Local evidence logs are outside Git under `C:\Users\ADMIN\.codex\tmp\chat-main-*`.
No tokens, passwords or private chat bodies are included in diagnostics/this report/Git.

## Correct runtime and manual startup

Main remains Web18081 / API18080 / AI18000. Task runtime uses API18082 and Web/Expo18083;
AI18000 and existing private storage remain the configured dependencies. No migration was added.
The first task backend launch used the old default QA DB; it was stopped after checking its
missing cleanup-table error. It was restarted using the active demo DB above with Flyway off.
Readiness alone is not database/source verification; the HTTP checks above verified the corrected runtime.

The new backend JAR has already been built. To restart it manually, use a separate PowerShell window:

```powershell
Set-Location 'C:\Users\ADMIN\.codex\worktrees\gymstar-chat-main-20261212\gymstar'
$chatQaRoot = 'C:\VScode\CodePTIT\Đồ Án Tốt Nghiệp\qa-main-current\infrastructure\data\qa-local'
$chatQaSettings = Get-Content -LiteralPath (Join-Path $chatQaRoot 'backend.env.local.json') -Raw | ConvertFrom-Json
foreach ($chatQaProperty in $chatQaSettings.PSObject.Properties) {
    [Environment]::SetEnvironmentVariable($chatQaProperty.Name, [string]$chatQaProperty.Value, 'Process')
}
$chatQaActive = Get-Content -LiteralPath (Join-Path $chatQaRoot 'report-demo-active.local.json') -Raw | ConvertFrom-Json
$env:DATABASE_URL = 'jdbc:postgresql://127.0.0.1:15486/' + $chatQaActive.database
$env:SERVER_ADDRESS = '0.0.0.0'
$env:SERVER_PORT = '18082'
$env:CORS_ALLOWED_ORIGINS = 'http://localhost:18083,http://127.0.0.1:18083'
$env:SPRING_FLYWAY_ENABLED = 'false'
& 'C:\Users\ADMIN\.jdks\ms-21.0.8\bin\java.exe' -Xms128m -Xmx512m -XX:+UseSerialGC -jar '.\services\backend\target\backend-0.0.1-SNAPSHOT.jar'
```

Do not launch a second process if18082 is already listening. Stop only the task-owned process/window
when restarting. The main processes/checkouts and existing DB/storage containers remain in place.

In another PowerShell window, start Metro (the automatic command was rejected; owner must run it):

```powershell
Set-Location 'C:\Users\ADMIN\.codex\worktrees\gymstar-chat-main-20261212\gymstar'
$env:EXPO_PUBLIC_API_BASE_URL = 'http://192.168.1.6:18082/api/v1'
$env:EXPO_PUBLIC_WEB_API_BASE_URL = 'http://127.0.0.1:18082/api/v1'
$env:EXPO_PUBLIC_CHAT_DIAGNOSTICS = '1'
$env:NODE_OPTIONS = '--max-old-space-size=2048'
$env:CI = '1'
$env:BROWSER = 'none'
npm --prefix apps/mobile run start -- --go --lan --web --clear --port 18083 --max-workers 1
```

Then Web: http://localhost:18083; Expo Go on the same LAN: `exp://192.168.1.6:18083`
(use the actual Metro URL if the machine's Wi-Fi address changes).
CI=1 disables source watching: after any source change, Ctrl+C only this Metro, run the command again,
then reload Web and Expo Go. Do not remove CI=1 to work around the prior EMFILE limitation.

Replay on student and coach, SOCIAL/direct and authorized coaching/new/modal/history entry points:
record actual CSS innerWidth360/390/430, viewport height/zoom, source HEAD/API/DB and console trace.
Open latest, scroll/prepend, keep draft+focus and a chosen time/sheet/day for >=2min across polls,
receive incoming while reading old content, introduce a transient read failure, then repeat choosing
legacy → dated → another legacy, explicit send and recipient reopen. Check year boundary/endExclusive,
sheet footer/keyboard, immutable snapshot, source conflict, denied/revoked visibility and retry identity.
Record actual physical platform/device separately for Expo Go. Do not resume coaching to manufacture a sendable thread.
