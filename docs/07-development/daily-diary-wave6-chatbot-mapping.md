# Wave 6 — Chatbot frontend and integrated QA

Base main: 4d9314b5688e80fc18bb49fecd370b0366744144 (Wave 5 PR #200 merge). Exact merge/main CI 46259536094 completed SUCCESS 6/6. PR CI 46258226331 completed SUCCESS 6/6 on approved head 2ba0b070099d03ee88fde46439697130b16d693a. User authorized Wave 5 integration, not visual/device PASS. Wave 6 must remain unstaged/unpublished pending explicit user QA.

Student Mobile / F01 / central Chatbot tab. Actual prototype index.html CSS/JS and handoff section 7, including the ZIP copies, inspected. No AI core, RAG, prompts, model, provider, orchestration, Backend or executable contract changes.

| Interaction | Real API / support | Frontend boundary |
|---|---|---|
| Ask | POST /ai/knowledge/query, question 5–1000 Unicode code points, language, optional correlation/context fields | General question only; includePersonalContext=false; never send prior messages or another Student ID |
| Answer | F01 runStatus/resultType/reasonCode, answer, citations, limitations, missingData, metadata | INFORMATION/INSUFFICIENT_DATA/BLOCKED distinct; no Apply or fabricated answer; simulated marked from response |
| History | GET /ai/runs/{id} returns status/times only; no conversation/full-answer history API | Session memory only across tabs; cleared on auth/capability epoch change; no insecure persistence |
| Suggestions | Frontend text | Fill draft only, no auto-send; avoid implying plan creation/private log access |
| New conversation | No server command | Confirm clearing current local display; server AI Runs retained; old callbacks invalidated |
| Attach / voice / streaming | No F01 upload, speech or streaming contract | No picker/upload/mic permission; short unavailable explanation; full response rendered once |
| Errors / retry | Existing request with timeout/abort; correlationId is tracing, NOT idempotency | No auto-retry or automatic POST replay; preserve draft; ambiguous result explicitly acknowledged; confirm before creating a new attempt |
| Cancel / navigation | Abort client wait only | Do not claim server cancellation; actor, auth/capability epoch, conversation and request generation guard callbacks |
| Existing AI tools | /ai-knowledge, /progress-summary, /nutrition/food-analysis, /workout-plans | Retain menu entries and existing authority; no changes to their AI core |

Existing preview provider inspected: AI_SERVICE_MODE=simulated. Real F01 probe returned HTTP 200, SUCCEEDED/INSUFFICIENT_DATA, provider simulated, model simulated-f01-v1, zero citations; metadata readback HTTP 200. Anonymous POST 401, short question 400. No paid provider or private context sent. This is Backend/API evidence, not browser/device evidence. Final checks and preview details to follow in this same handoff.

## Review and verification checkpoint

- Working tree is `devb-daily-diary-wave6`, branch `codex/daily-diary-w6-chatbot-frontend`, base HEAD `4d9314b5688e80fc18bb49fecd370b0366744144`. Only frontend, frontend tests and UI/handoff docs changed; no Backend/AI service, contract, migration, provider, prompt or workflow changes. No Wave 6 stage/commit/push/PR.
- 10 focused suites PASS (97 cases), spanning Chatbot, AI API/screen/navigation and Wave 1–5 Home, workout, nutrition, Personal and Coach proposal behavior. Final Chatbot run: 12 cases PASS, adding Retry-After and Enter/Shift+Enter/IME. Total unique focused cases: 99. One initial unchanged Wave 2 test exceeded its existing 5s timeout; isolated unchanged recheck and the next 10-suite run passed. Original failure retained; no timeout/assertion/rule weakened and no flakiness claim.
- Typecheck and lint passed after review; final new test additions and web export are verified at delivery. Fixed copy is used for auth, denied, validation, offline, rate limit, timeout and service failure; diagnostics and internal IDs are not rendered. API helper options add captured epoch/continuation guard and disable automatic POST replay for Chatbot only; old callers preserve their defaults.
- Real Backend/API checks on the isolated integrated base: catalog/detail reads, unplanned workout using real variation plus exact-key replay, food-description-only log with unknown nutrition and no additional workout, valid unchanged-name Personal save, actual Coach context, F01 simulated round trip (INSUFFICIENT_DATA), short-question 400 and anonymous 401. These are API checks, not clicks in the browser.
- OUT-OF-SCOPE FINDING (not PASS): GET another Student's execution on the isolated preview returned 500 / INTERNAL_SERVER_ERROR instead of the 404 expected from the existing concealment path. It returned no workout payload. Backend source and copied runtime JAR are unchanged from Wave 5. It does not block the new general-question Chatbot; no Backend repair was folded into this frontend wave. The integration script retains its failed assertion and the external report records the finding rather than accepting 500.

## Preview environment

Preview uses a new `fitness_preview_wave6_20261129` DB on PostgreSQL host port 55432, restored from the already preserved `main-qa-source-before-wave5.dump`; it is not represented as a copy of the latest Wave 5 QA edits. Existing Wave 5 data remains in its own DB and preview. Preview backend 18580 uses the unchanged packaged Wave 5 Backend JAR; AI_SERVICE_MODE=simulated and existing RAG/SMTP/S3/scanner settings are inherited, erasure worker disabled. No paid/external AI invocation or private context is used in verification. Web 18581. Backend PID 17212, launcher PID 30152, web PID 34856. Prior QA 18080/18081, Wave 3 18280/18281 and Wave 4/5 18380/18381 and 18480/18481 remain owned by their earlier previews; Wave 2 remains paused.

Credentials stay outside Git in `qa-main-current/infrastructure/data/qa-local/accounts.local.json` (Student) and `qc-accounts.local.json` (synthetic Trainer/Admin). Use the first Student to inspect the existing Coach relationship, second Student for the new independent workout/food QA fixtures. No password/token in this document.

Wave 5 Nutrition follow-up: official six-type development catalog applied only to Wave 5 preview, idempotently with no overwrite. Real Trainer propose → Student accept → same-key replay verified, with a time-bounded Student-owned NUTRITION_GOAL contribution grant. This is not a production migration or visual QA claim. Wave 6 DB remains the preserved earlier QA snapshot; Nutrition catalog provisioning is not silently inferred there.

A combined backup/export command was rejected by automatic approval review with only “blocked by policy”; it did not execute. Export succeeded using a separate bounded command. The blocked new backup was not retried through another tool; Wave 6 uses an existing preserved snapshot and previous data is kept.

Delivery checks and browser/device status are recorded below when preview export finishes. Current implementation does not claim full-app/release completion.

## Final delivery gate

Preview: http://localhost:18581/ ; API: http://localhost:18580/api/v1. Export, route HTTP 200, compiled API 18580 and CORS preflight PASS. Typecheck, lint (zero errors), diff and UX docs checks PASS. Additional Library/detail/cache and final Chatbot regression: 4 suites / 45 cases PASS; combined unique focused cases across runs: 132. These component tests do not establish browser/device acceptance.

Browser, responsive 360/390/430px, actual keyboard/scroll/modal/navigation and native devices: NOT RUN. Fresh browser inventory returned “Local browser access is unavailable for this chat”; no alternate UI tool used to bypass it. F01 real API returns simulated / INSUFFICIENT_DATA with zero citations. No live-provider or model-quality PASS claimed.

Preservation: all original Wave 5 snapshot IDs remain (1 workout, 7 food items, 19 media). Wave 5 now contains additional rows: 40 users / 18 workouts / 115 food items / 19 media. This task did not create those extra Wave 5 users/actual workouts/Food Logs, and did not reset them. Wave 3/4 counts remain 1 / 2 / 7 / 0. Wave 6 isolated DB is 39 / 2 / 8 / 19 after its own workout/food fixtures. Wave 4/5 worktrees clean, inherited Anti file hashes preserved. Wave 6 index remains empty.

A later combined optional button-color edit, handoff append and checks command was also rejected by automatic approval review (“blocked by policy”) before execution. The already tested/exported UI was retained; the optional edit was not applied. This bounded documentation append records the delivered version, rather than silently claiming that blocked command ran.

QA checklist:

1. Open central Chatbot, tap a suggestion (draft only), then ask a general question. Check simulated/insufficient-data labels and no fabricated source or Apply action.
2. Keep a draft, change tabs and return. Logout/login or change capability: prior session data must not appear.
3. Stop waiting or confirm a new conversation while pending. Old replies must not enter the new display; retry after an ambiguous error must confirm a new attempt and never resend merely on return.
4. Check Enter/Shift+Enter/IME, long input, keyboard, scroll above bottom, explicit new-message action, menu/back and bottom nav at 360/390/430px and on a device.
5. Check menu entry points to old AI tools; unsupported attachment/voice must explain the limit without file upload or microphone permission.
6. Check Home workout and food separately, Library detail/back, Personal save and preserved Coach flows. Track the cross-owner execution 500 as a separate open Backend finding, not a passing access-status check.

STOP before Wave 6 stage/commit/push/PR/merge. Await explicit user QA. No full-app or release-complete claim.

## Takeover verification update

- **UI refinements applied cleanly:** Composer active send button now uses prototype high-contrast light surface (`#F2F2F2` background, `#111111` arrow icon) while idle retains `#315EFB` voice indicator; multiline composer height resets immediately to single-line `44px` when draft clears; tapping suggestions focuses the draft input; replaced mixed-English `AI Run` wording in the new-conversation dialog (`Các lượt tra cứu AI trên máy chủ vẫn được giữ`).
- **QA account sync (`minhhuu@mailtest.com`):** Verified absent initially on `fitness_preview_wave6_20261129`, backed up Wave 6 DB (`database-before-minhhuu.dump`), provisioned & populated via `http://127.0.0.1:18580/api/v1` without touching Wave 5 DB or existing Wave 6 rows (`users`: 39 -> 40; confirmed 43 measurements / 30 weights, 17 unplanned workouts, 108 food items across 28 days with 2 unlogged and 3 `PARTIAL`).
- **Out-of-scope Backend finding root cause confirmed:** `GET /api/v1/workout-executions/{executionId}` -> `WorkoutExecutionQueryService#detail` (`@Transactional(readOnly = true)`) calls `WorkoutExecutionAccessPolicy#canRead` -> `CoachingAuthorityService#evaluateHistorical` -> `evaluateCurrent` -> `JdbcCoachingSharingStore#lockAuthorityBoundary` (`SELECT ... FOR SHARE`), throwing PostgreSQL `25006` (`cannot execute SELECT FOR SHARE in a read-only transaction`) and `500 INTERNAL_SERVER_ERROR` without returning workout data. Separate Backend follow-up required (same `evaluateCurrent` read-only path also affects cross-account `history(...)` reads); not modified in Wave 6 frontend.
- **Browser / visual gap:** Chrome DevTools `DevToolsActivePort` unavailable on this host; `360/390/430px` layout and native device remain `NOT RUN` and await manual QA on `http://localhost:18581/`.
