# Approved V93 cutover and live meal-hour readback — 12/12/2026

Owner explicitly approved V93, Backend8080 update and save→read→cross-month Apply→month GET verification. This supersedes pending runtime statements in the preparation handoff. No Device UAT acceptance is implied.

## Runtime/schema: PASS

- Verified old PID23828/JAR/hash and read-only Flyway validation before interruption. Stopped only Backend8080, took fresh backup, and launched reviewed candidate with preserved environment/options and Flyway target93, schema/default-schema fitness, clean disabled.
- New Backend PID **51320** runs `services/backend/target/meal-time-update-20261212/backend-planner-meal-times-20261212.jar`, SHA256 `b260aa9ef31376d0f9abd1fed18d1523dd56a6b6cc31283ec9a7ca3c1f71fd25`.
- PostgreSQL **localhost:5433/digital_fitness**, schema **fitness**: V93 success, zero failed migrations. No repair/clean/history manipulation or backfill.
- HTTP200/UP at loopback and `http://192.168.1.9:8080/actuator/health`. Metro remains `192.168.1.9:8081`; AI, Metro, PostgreSQL and phone were not restarted.
- Fresh backup retained: `services/backend/target/meal-time-update-20261212/digital_fitness-cutover-20261212-055036.dump`, SHA256 `5ee9c05209cb431c0e53cc93b17b2a5d28eee355488208a1035e9a437c1ede18`. Archive-list check PASS. Original restore-tested V92 backup and old V92 JAR/hash retained. Dumps/journal/logs remain ignored under target, not added to Git.
- Evidence: `cutover-result.json`, `runtime-after.json`.

## Live save/read/Apply/readback: PASS

Used the existing accepted reference on account ending **424c1cb0**, no provider call. Its12 meals initially lacked stored hours. Owner authorized live verification; explicit test hours were saved, not inferred or backfilled by migration. Verification preflight confirmed the target meal lane **28/02–02/03/2027** was empty. It preserves the previously tested01–10/02 range.

1. PATCH `/api/v1/nutrition/meal-plans/{id}/meal-times`: HTTP200, source version1→2,12 explicit times. First source day uses08:15/12:45/16:10/20:20; following days use distinct hours. Stable per-day meal IDs are persisted before display sorting.
2. GET saved reference: HTTP200, all12 times match date+mealId. Comparing the full source excluding only time/mealId/version/updatedAt proves foods, portions, nutrients, original date range/timezone, provenance and verification unchanged. Saving hours alone left calendar content/revisions unchanged (active selection source-version metadata may correctly become out of sync).
3. Repeat identical PATCH: HTTP200, source remains version2; database has exactly one receipt for that command.
4. POST `/api/v1/planner/nutrition/{id}/apply`: HTTP200, start28/02/2027, end-exclusive03/03/2027. GET February and March: versions3 and1. Every flat `meals[].time` matches its source meal ID; rich nutrition meals match the source snapshot exactly, source timezone retained. Day offsets preserved.
5. Repeat identical Apply: HTTP200, same selection; subsequent month GETs unchanged, no duplicate revisions.
6. Before/after comparisons confirm workout lane and other calendar days unchanged. Full-row digests unchanged for meals, food_log_items, nutrition_goals, nutrition_goal_versions, daily_nutrition_targets, workout_plans, workout_plan_versions, planned_workouts and planned_meals. No Food Log, Nutrition Target, actual execution or active Workout Plan mutation.

The selected source now remains version2 with the explicit verification hours. Active library selection now reflects this nutrition Apply; its calendar snapshot remains in28/02–02/03. No automatic undo or data deletion performed.

Evidence: `live-readback.json`. Private command journal is retained under ignored `services/backend/target/meal-time-update-20261212/live-verification-commands.json` so uncertain retries can reuse command identity. Reports contain status/IDs/aggregate checks, not tokens or full health payloads. Verification script refuses blind rerun when that journal exists.

## Source/tests and device status

No production source changed in this cutover turn. Previously completed tests remain34 Backend tests PASS;207 Mobile suites/1983 tests PASS; typecheck/lint/OpenAPI PASS. Those suites were not rerun solely for restart. The live checks above used the actual new Backend and dev database.

**Device UAT: NOT RUN.** No phone tap, native rendering, cache callback or app-reopen acceptance claimed. Source/calendar persistence has been verified via independent HTTP GETs only.

Owner check: reload current Expo project at `exp://192.168.1.9:8081`, use account ending424c1cb0 → Kho giáo án → open the saved reference and inspect recorded hours → Lịch hiện tại →28/02/2027 and01–02/03/2027 → verify each meal/time, then close/reopen app. Avoid another Apply unless intending its confirmed replacement range. Update Device UAT only after the owner performs these checks.

No Git write, deployment, paid model call, data deletion or phone environment restart. Existing working-tree changes preserved.
