# Apply runtime completion — 12/12/2026

**Operational update:** owner subsequently approved the cutover and verification. V92 and Backend update completed; both real Apply/readback/retry checks passed. See [execution-result.md](execution-result.md). Preparation/pending statements below describe the state before that approval. Device UAT remains **NOT RUN**.

## Verified cause and current state

HEAD `39f92a0`; prior dirty changes preserved. No Git write, paid provider call, dev migration or dev service restart performed.

- Backend 8080: PID 52416, `services/backend/target/backend-meal-library-fix.jar`, profile dev, Flyway disabled. Its controller class has neither new Apply route and its archive lacks V92.
- Authenticated safe probes returned 404 NOT_FOUND for POST `/api/v1/planner/nutrition/{id}/apply` and `/api/v1/planner/templates/{id}/apply-range`. Probes used zero UUID and invalid body, never a valid mutation. Health and planner GETs returned 200. These are controlled probes, not captured phone taps.
- Actual Android Metro bundle uses virtual environment API base `http://192.168.1.9:8080/api/v1`; manifest host is `192.168.1.9:8081` (Metro PID 34860). Both new route strings exist in served bundle. This does not prove a phone loaded the latest bundle.
- Process connections and datasource configuration identify PostgreSQL `localhost:5433/digital_fitness`, schema `fitness`, container `digital-fitness-postgres`. Read-only checks: Flyway V91, no failed migrations; V92 columns absent. Not a cache-only diagnosis.
- Evidence: `runtime-before.json`, `candidate.json`, `flyway-preflight.json`, `backup.json`, `update-scope.json`. No credentials or health payloads included.

## Source fixes beyond prior implementation

- `PlannerLibrary.tsx`, `monthlyPlannerErrors.ts`: inline errors in active detail/confirmation modal; classify unsupported Backend, connection, authority, conflict and system failures; preview retry; uncertain Apply retains exact command identity. No fake success or local fallback.
- `PlannerLibraryScreen.tsx`, `PlannerSession.tsx`: use committed start date to select correct calendar month/day after Apply.
- `MonthlyPlannerService.java`, `monthlyPlannerApi.ts`, `monthlyPlanner.ts`, `StudentDailyDiaryHome.tsx`, `PersonalizationTabScreen.tsx`: persist/read `replacedWorkoutDays` to prevent meal-only Apply from hiding executable workouts. Null retains old behavior; empty array preserves workouts.
- Pending V92 now alters TWO tables: selection source FK/check/index, plus nullable JSONB workout-lane replacement metadata on revisions. No rewriting existing source/revision rows. Source nutrition, CUSTOM_REFERENCE, unknown nutrients, timezone and provenance remain intact. No Food Log, Nutrition Target or active Workout Plan change.
- Regression tests cover visible missing-route errors under modal, retry/conflict, committed day selection and meal-only workout preservation. Existing source-specific routes, offset/month versions, transaction/ownership/idempotency tests retained.

## Actual verification

- Backend relevant suite: 66 tests PASS, JVM UTC, fake/offline provider, PG18 Testcontainers (`D:/Projects/planner-final-backend.log`). After extra readback assertions: 31 HTTP/apply tests PASS (`planner-final-backend-protected.log`). Entire Backend suite not rerun in this task.
- Mobile: 206 suites / 1977 tests PASS (`D:/Projects/planner-final-mobile-full.log`); typecheck PASS; lint PASS, 31 existing warnings, zero errors.
- Candidate package BUILD SUCCESS; route and migration bytes inspected. Read-only Flyway validation succeeds for V1–V91 with only V92 pending.
- Backup restore and V92 SQL rehearsal PASS on isolated disposable PG18 clone, network disabled, no host ports. Existing reference/revision counts preserved. Dev DB untouched.
- Runtime/schema update: NOT RUN, awaiting explicit approval. Real valid Apply and API readback on dev: NOT RUN. Phone/open-app-again UAT: NOT RUN. No GitHub CI or Device UAT PASS claimed.

## Reviewable update scope — approval required

Target: only Backend listener 8080 and schema `fitness` in `localhost:5433/digital_fitness`. No Metro, AI, phone environment or PostgreSQL restart.

Candidate: `services/backend/target/runtime-update-20261212/backend-planner-apply-20261212.jar`.
SHA256 `662fcb06f9d21f2477d3a49ef8731fd3c53fd1e443dff797d789a12a37cfaa24`.
Contains both new routes and source-identical `V92__planner_nutrition_selection.sql` (SHA256 `ccc0215493649c7e550ccfe3abfb78ad5e8c0963163d3e9fc0f09df9a47833e2`).

Preserved old JAR: `services/backend/target/backend-meal-library-fix.jar`, SHA256 `fa01f13e76c3e4d60b42a3ec4cb2e0f37aeb5382c128a0ae345041d4fe9557e0`.
Sensitive backup remains ignored under `services/backend/target/runtime-update-20261212/digital_fitness-before-v92.dump`; SHA256 and successful restore evidence in `backup.json`. Never commit or print dump contents.

After approval:

1. Recheck PID/JAR/hash, DB identity, Flyway validation and target version91. Stop if changed or validation fails. Retain current JVM/options/environment in memory without printing secrets.
2. Stop only verified Backend PID8080, take fresh timestamped backup, then launch candidate with preserved options and Flyway enabled, schema/default schema fitness, target92, clean disabled. Do not repair, clean or manually edit Flyway history. Migration entails short table locks; stop on migration failure.
3. Check health, new listener/process/JAR, successful Flyway92 history and both columns. Inspect sanitized status/error metadata only. The prepared ignored script `apply-runtime-update.py --execute-approved` implements guarded cutover; review before execution.
4. If approved as part of the same scope, perform two actual Apply writes using existing owner account ending `424c1cb0`, nutrition reference (3 days), then workout template (10 days), starting **01/02/2027**, window **01–10/02/2027**. Exact IDs in `update-scope.json`. Read-only preflight found zero month revisions and zero active workouts in this future window. Recheck immediately; abort on unexpected occupancy/version changes. These writes change library active selection; they do not touch December/January calendar or actual workout/nutrition records. This is an existing owner account, not a synthetic QA account.
5. GET every affected month, compare source offsets/content/timezone and preserved meal lane, replay same commands and verify unchanged selection/revision counts. Verify protected domain digests unchanged. Prepared ignored `verify-apply-runtime.py --execute-approved` is gated; do not run before approval. Preserve results on failure, never silently restore or bypass conflict checks.
6. Owner phone check: reload current Metro bundle → Kho giáo án → Áp dụng → select date/confirm → Lịch hiện tại on committed day → reopen app. Inspect both meals and workouts. Record Device UAT only after owner verification.

## Recovery

If candidate fails before valid Apply writes, stop it and restart preserved old JAR with original arguments/Flyway disabled. Additive V92 may remain; do not downgrade schema or alter history. Guarded cutover attempts this rollback if health fails and no new workout-lane metadata rows exist. Unexpected failure between stopping old service and launching candidate requires manual relaunch with captured original environment/options.

Once new Apply writes exist, old runtime cannot safely represent all new semantics: do not automatically revert. Preserve DB and stop writes; prefer forward repair. Full backup restore is disaster recovery only, requires separate owner approval because it would overwrite changes since backup. Clone rehearsal does not authorize restoring dev data.

Approval is requested because the user explicitly reserved migration/service restart. Source and tests are ready; real runtime behavior remains unverified until that step.
