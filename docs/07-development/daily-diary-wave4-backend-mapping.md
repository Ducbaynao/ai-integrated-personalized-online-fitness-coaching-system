# Daily Diary Wave 4 — Library and Personal profile

Status: user QA approved on 2026-11-29; Wave 4 publication authorized. Wave 5 remains a separate QA gate. Baseline is Wave 3 merge 779cde43e34634aa782c30d31e81e8e0b1199f2f (PR #198). This is Phase 1 catalog/identity/profile presentation, not a new AI feature or coaching authority.

## Verified reference and source

Read the actual index.html (HTML, CSS and JavaScript) and BAN-GIAO-FRONTEND.md sections 6, 11 and 12 in fitness-home-prototype (2). Reference screenshots at 390px were captured before implementation. Retain its light purple palette, eyebrow/title, internal unbordered X, external magnifier, muscle chips, two-column cards, initials hero, social placeholders, two facts, goal card and edit/confirm dialogs. Backend constraints replace illustrative prototype limits and fixtures. No demo exercise/photo/profile is imported.

## Action → implementation → actual Backend

All paths below use /api/v1. HTTP identity is the authenticated subject; bodies never select another student. Session and capability epochs guard authenticated requests. UI-only actions make no writes.

| Action | Component / route | Method, request → response | Authority / version / support |
|---|---|---|---|
| Search / submit / muscle chip / advanced filters / continuous scroll | StudentLibraryScreen; /exercises | GET /exercises?query&muscleGroupCodes&…&page&size → ExerciseCatalogPage (items, totalItems, totalPages) | Student/Trainer catalog read, ACTIVE/non-deleted exercises, active variations only. Filter dimensions AND, values within one dimension OR. Query key includes every filter. Server pagination, no client page cap. |
| X | StudentLibraryScreen | UI clears keyword, retains filters, focuses input | No API mutation; debounced old input is cancelled. |
| Detail / Back | /exercises/[exerciseId], ExerciseDetailScreen | GET /exercises/{UUID} → ExerciseDetail, variations/media metadata/guidance; 404 unavailable | Canonical IDs passed intact. Stack Back retains mounted list, filter, input and scroll. Deep-link invalid ID, unavailable, access and transient failures retain existing handling. |
| Advanced filters | Existing ExerciseFilterModal | GET /exercises/filter-metadata → groups/equipment/categories/tags/difficulty | Same API-derived codes as workout picker. Trainer catalog and Wave 2 picker retain original presentation. |
| Display account / DOB / experience | StudentPersonalScreen; /profile | Existing AuthContext current user + GET /student-profiles/me → StudentProfileResponse | Own Student profile. Null is “Chưa cập nhật”; numeric experience remains months, including decimals. |
| Edit / cancel / X | PersonalEditor | UI-only draft; cancelled draft unmounted | No write until Save; synchronous submit lock; mounted editor tied to actor/auth/capability epochs. |
| Save name | personalProfileApi | PATCH /users/me {displayName} → CurrentUserResponse, then AuthContext.refreshUser | Own account, trimmed name 1–160. Absolute PATCH; no version/command-key support. |
| Save DOB / months | personalProfileApi | PATCH /student-profiles/me {only changed dateOfBirth, trainingExperienceMonths} → StudentProfileResponse | Own Student; optional/null DOB, calendar ≤ today; nonnegative numeric(18,6) months. Other profile fields omitted and preserved. |
| Partial save / retry | executePersonalSave | Two distinct PATCHes, not an atomic transaction | Track successful steps; uncertain result freezes exact bodies for retry, without invented command keys. Never replay known successful steps. Read-refresh failure retries refresh. Definitive validation failure retains editable draft and known successful baseline. No stale response continues into another actor’s second PATCH. |
| Goal card / manage | /goals, existing goal screens | GET /fitness-goals/me/current?includePaused=true → FitnessGoal; 404 empty | FitnessGoal lifecycle and version/proposal/approval remain canonical. No profile goal text write. |
| Avatar / social icons | Initials and explicitly unavailable social indicators | No supported avatar binding/read or social fields in CurrentUser/Student APIs | OPEN GAP. No fake picker, base64/localStorage persistence, demo external links, or reuse of private progress-photo media as avatar. Upload MIME/size/race and social URL tests are not applicable until an authorized contract exists. |
| Logout confirm / cancel | StudentProfileFooterHub → AuthContext.logout | Existing DELETE /auth/sessions {refreshToken}, session storage/cache cleanup | Cancel no-op. Confirm uses real session, synchronous lock, epoch guard. Existing AuthContext clears tokens, QueryClient and pending QR intent; stale responses cannot restore newer actor. No history delete. |
| Capability / Trainer | Existing CapabilitySwitcher and /trainer/profile | Existing authenticated capability/profile APIs | Single User, independent Student/Trainer capabilities; no role or permission SQL. |

## Catalog search and media boundaries

The previous query was case-insensitive only. JdbcExerciseCatalogRepository now folds Vietnamese accents using PostgreSQL built-in normalize/NFD plus combining-mark removal and đ→d; Java folds the bound literal similarly. No extension, schema change or migration. Percent, underscore and escape characters remain literal, parameter binding and lifecycle filters are unchanged. The query searches whole-catalog exercise name/code/description and active variation name/code. A dedicated alias source does not exist; do not claim arbitrary alias support.

Catalog response has no image URL/thumbnail identity; detail provides media metadata but no authenticated content retrieval endpoint. Every record remains visible with an honest media fallback. No guessed S3 URL, imported 11 demo assets or 876-record dataset. Existing detail retains instructions, equipment, muscles, guidance and variation identities. Adding authenticated catalog media delivery remains an explicit gap.

Counts say “Đã tải N / total bài tập”, with overlapping-page identity deduplication. Metadata load failure has retry. Empty/error/loading, initial versus next-page errors and terminal access errors are distinct. Search/filter query caches are separate, so an old query response cannot replace the currently observed query.

## Legacy entry preservation

| Existing function | Entry after Wave 4 |
|---|---|
| Gender, experience level, days/week, session duration, full Student editor | Cá nhân → Thông tin hồ sơ chi tiết → /profile/details (original StudentProfileScreen) |
| Workout plans | Cá nhân hub → /workout-plans |
| Schedule / current session / execution history | Cá nhân hub → /workouts/schedule, /workouts/current, /workouts/history |
| Goal / goal history and proposals | Goal card or hub → /goals; original lifecycle screens |
| Nutrition | Cá nhân hub → /nutrition |
| Measurements | Cá nhân hub → /measurements |
| Progress and progress photos | Cá nhân hub → /progress |
| Coaching / attention | Cá nhân hub → /coaching, /attention |
| Notifications / reminder settings | Cá nhân hub → /notifications, /notifications/push |
| Dual capability switch | Cá nhân hub → existing CapabilitySwitcher |
| Activate Trainer / Trainer profile | Existing activation button → /(onboarding)/trainer; Trainer navigation and profile unchanged |
| Workout exercise picker | Existing ExerciseCatalogContent / ExercisePicker, unchanged |
| Home, diary, calendar and nutrition Wave 1–3 | Existing routes/components, unchanged |

## Verification

Focused executable evidence and screenshots are recorded in the external Wave 4 QA report. Remote Wave 3 CI status is reported separately for the exact merge SHA. Web screenshots do not establish native acceptance; no emulator is run. Avatar/social and catalog media gaps above are not reported as completed features. User QA remains required before any Wave 4 staging or publication.

Web preview retains the existing storage.ts security policy: auth tokens stay in memory, so a full page reload requires sign-in again. Authenticated in-app Back is verified separately from full-reload navigation. The QA static server resolves /profile before its nested details directory and serves the dynamic exercise template for direct exercise URLs; it does not expose directory listings for these routes.
