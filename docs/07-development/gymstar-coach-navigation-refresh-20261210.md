# GymStar — coach navigation and presentation follow-up, 10/12/2026

## Owner request and source

Owner requested usable Back and Home actions, an audit of coach navigation, and a less text-heavy presentation matching the actual Home, Personal and Messages screens. The follow-up explicitly requires the same clean light palette and icon language. This is a presentation/navigation change to the existing coaching workspace, not a new authority or coaching workflow.

Source checkout: `codex/gymstar-curated-catalog-history-20261209`, starting HEAD `f4586bc2`. Main remains `61d2cb41`. The two live relationship screens were compared at CSS559x840; their existing presentation matched. The old relationship cards/rows predate this branch (`88fcf761`, 27/11/2026). This does not make their visual consistency or missing navigation acceptable.

Followed core/UI/mobile/trainer/testing skills and the canonical GymStar reference. Directly inspected authenticated Student Home, Personal and Messages on main Web18081 using the synthetic demo account. Reference screenshots are in the private evidence directory. Inspected the owner-provided prototype `index.html`, its imports and the mapped Home/profile/messages surfaces; uncovered coach pages are a documented design extension. Read the exact Expo SDK58 reference and Stack API before changing navigation. Existing React Native SVG, `MessengerAvatar`, `MessengerBackground`, AppIcon and palette/font tokens are reused; no new icon package, decorative metrics or fabricated activity.

## Navigation audit

The application Stack had `headerShown: false` for all screens. Several coach pages had neither their own Back action nor tab navigation. Other pages used `router.back()` without a cold-link fallback. Styling individual relationship cards did not address this route-level failure.

`coachRouteNavigation` now provides a shared icon header with Back and Home for all 28 `coaching/**` routes, including routes that redirect to QR. It also covers Trainer profile, appointments, notifications, knowledge, progress summaries and student plan detail/builder routes. The header belongs to the navigator, so loading, permission denial and errors do not remove the exit actions. Header actions use normal router dispatch; existing draft-discard guards remain responsible for navigation from dirty editors.

| Route family | Safe fallback when there is no Back stack |
| --- | --- |
| Coaching hub | Main tabs/Home |
| Relationship | Coaching hub |
| Relationship domain page | Same relationship |
| Proposal/recurrence form or detail | Same relationship's corresponding list |
| New student plan | Same relationship's program |
| Student plan builder | Same student's plan detail, retaining relationship context |
| Trainer profile and top-level tools | Home or the existing tool list |

Back preserves an existing stack. Home dismisses to the shared main tabs. Chat and the five-tab shell retain their existing navigation. The header does not load a student's private domains. Top safe-area ownership was adjusted for covered stack screens; Trainer profile retains its top inset when hosted inside the Personal tab.

## Presentation inventory and changes

| Surface/family | Change |
| --- | --- |
| Trainer Home | Existing Home-style wash and profile avatar; short entry tiles; verified/blocked eligibility remains truthful; required verification CTAs and refresh are retained. Removed repeated descriptions from the normal overview. |
| Coaching hub | Messages-style search and avatar rows; QR/add actions use the shared icon buttons. Search only filters already authorized, loaded relationships; pagination remains available. |
| Relationship workspace | Profile-style identity/status card, six concise primary entries; goal/tools, connection metadata and append-only history use explicit disclosures. All previous actor/status guards and lifecycle confirmations remain. |
| Trainer workout history | Styled native text throughout, compact timestamp/status rows and icon refresh. Detail displays actual set results with units, including timed exercises; null stays unknown and recorded zero remains zero. Pagination appears only when needed. |
| Program | Short authority summary and icon entry tiles for confirmed schedule and proposals; decision ownership, historical context, paused/denied states and AI proposal approval remain explicit. |
| Sharing/profile/goal/nutrition | Shorter repeated explanatory copy, shared icon Back, clean light cards; current permissions, windows, form labels, warnings and confirmation semantics remain. |
| Proposal/recurrence/plan screens using CoachingUi or WorkoutUi | Scoped workspace card/button variants reuse the shared design system instead of the old outlined primitives. Domain fields and approved decisions remain unchanged. |
| AI/attention/progress and related coach screens using AppCard/AppButton | Scoped compact presentation and persistent navigator exits; provenance, uncertainty, missing data, read-only states and confirmation explanations are retained. |
| Exercise detail added/changed in the catalog work | Replaced the textual back-arrow glyph with the existing AppIcon. Authenticated gallery and source/license information remain. |

The workspace presentation context changes shared primitives only in the coach workspace/active Trainer experience. Student Home/profile/messages keep their own presentation. UI uses the existing system font, white surfaces, light canvas, soft purple and thin icons; danger stays semantic. Expanded data remains readable rather than being truncated or discarded to reduce words.

## Verification at this checkpoint

- PASS: first navigation regression run failed before the header implementation existed; after implementation, 30 focused tests across navigation, coaching lifecycle/authority, Trainer Home, history revocation and actual-set formatting passed.
- PASS: focused lint of changed/new TypeScript files.
- PASS: initial TypeScript check of the new header/workspace implementation. A later check was interrupted by Windows process memory exhaustion; rerun and final checks are recorded below when complete.
- Browser references/main comparison: observed as described above. Post-change Browser360/390/430 remains pending a Metro restart, because CI mode disables watch/reloads. It is not inferred from source, geometry or unit results.
- Native Expo Go: NOT RUN by the agent; no physical device connected. QR generation/Metro readiness does not establish native acceptance.

No original demo plan/history is edited for visual checks; any disposable QA authoring uses the isolated clone and a separate QA template/draft. No F06 feature or model-quality evaluation is restored.

## Follow-up source checks

- PASS: broader focused Mobile run, 61 suites / 519 tests, covering coaching, Trainer, plan, exercise, navigation/draft blockers, nutrition and AI/progress presentation dependencies. A stale top-inset assertion in Trainer profile was updated to reflect navigator ownership; the tab-hosted profile still retains its own top inset.
- PASS: a route-registry check resolves every coach workspace fallback against actual app routes, including the student-plan builder and new-plan parent. Navigation suite has three tests after this addition.
- PASS: final overview/disclosure/header follow-up, 29 tests / three suites. Required verification guidance and refresh remain available; normal verified status uses a compact icon refresh row.
- PASS: TypeScript after all source changes, with Node heap768 MiB and sequential checks. The earlier process-memory failure is retained as an environment failure, not counted as a passing run.
- PASS: UX docs validator (18 required files).
- Browser post-change remains pending restart of Metro18091 in CI mode. The existing process was still PID19932 at the last readiness check; no post-change screenshots are claimed.

## Browser retry and runtime recovery

The first return to Browser Use found the old tab's renderer crash page. A fresh tab loaded sign-in but login failed: the isolated PostgreSQL container had stopped, with backend JDBC connection refusal on15496. Existing QA PostgreSQL, storage, Mailpit and scanner containers were started again without recreation, migration, bootstrap or data reset. Backend readiness returned200 and UI coach login succeeded.

The subsequent DOM visibly still contained the old Trainer Home heading `Chào Minh — HLV Demo` and verbose introductory cards, which are absent from the working-tree implementation. Thus the running CI-mode Metro still served its old cached graph. Post-change Browser acceptance remains BLOCKED_STALE_METRO_SOURCE pending restart; source/test success does not certify the new UI. A manual restart request with complete PowerShell command was sent to the owner because the earlier automated Metro launcher was blocked by policy. No alternative launcher was used to bypass that rejection.

Private evidence: `coach-refresh-browser-attempt-20261210.json` and reference screenshots in `C:\Users\ADMIN\.codex\tmp\gymstar-catalog-implementation-20261209`. No screenshot of the new coach UI is represented as captured at this checkpoint.

## Shared-screen navigation review

A follow-up review found that some reusable screens already had a local Back action. A separate navigator-presence context now hides only those page-level Back controls when the shared header exists, and leaves standalone/Student/tab-hosted controls and top insets intact. Confirmation buttons, the QR rescan action and embedded camera controls remain. The standalone Goal Back fallback points to its actual relationship. The QR scanner also drops the old visible NHỊP TẬP branding and repeated role copy in favor of GymStar and the concise target-role caption.

Full local Mobile run after the shared-screen fix: **198 suites /1,912 tests PASS**. A new test verifies that navigator-backed Trainer profile uses the navigator's Back/top inset without duplicating its local Back, while standalone profile retains its original navigation. Header-path tests distinguish coaching routes from Personal/Messages/main tabs and Student-owned profile entry. This is component/source evidence, not native-device or Browser visual acceptance. Subsequent QR copy-only validation is recorded separately.

Final shared-screen/source checks: QR/profile/navigation follow-up **50 tests/5 suites PASS**, TypeScript PASS, focused lint PASS, UX docs18files PASS and whitespace check PASS. The full198-suite/1,912-test run above covers the functional navigation/context changes; the subsequent QR change only shortens visible branding/copy. No test counts are added across repeated runs. Browser360/390/430 of this implementation and native checks remain pending the runtime step already described.
