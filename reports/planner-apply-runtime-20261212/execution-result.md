# Approved runtime update and API readback — 12/12/2026

Owner explicitly approved V92, Backend 8080 cutover and two Apply commands for account ending `424c1cb0`, in 01–10/02/2027. This report supersedes the pending operational status in the preparation handoff; it does not establish Device UAT.

## Runtime/schema: PASS

- Only verified Backend PID 52416 was stopped. New Backend PID **23828** runs `services/backend/target/runtime-update-20261212/backend-planner-apply-20261212.jar`; candidate SHA256 matches reviewed artifact `662fcb06f9d21f2477d3a49ef8731fd3c53fd1e443dff797d789a12a37cfaa24`.
- Flyway applied V92 to **localhost:5433 / digital_fitness / fitness**. History has V92 success and zero failed migrations; both new columns exist. No repair, clean, manual history edits or schema downgrade.
- Health HTTP200/UP via both loopback and `http://192.168.1.9:8080/actuator/health`. Metro remains available at `192.168.1.9:8081`; no Metro, AI or PostgreSQL restart.
- Old JAR and original restore-tested backup retained. A fresh cutover backup was created after stopping old Backend: `services/backend/target/runtime-update-20261212/digital_fitness-cutover-20261212-051241.dump`, SHA256 `e7d9eff54c3427410ca398512451086f0500b600d9f2b1e363b249c04397890c`. Archive-list check PASS; all dumps remain under ignored target, never added to Git.
- Evidence: `cutover-result.json`, `runtime-after.json`.

## Real API Apply/readback: PASS

No provider call. Existing saved references used. Empty future range checked again before writes.

1. Nutrition Apply: POST `/api/v1/planner/nutrition/{id}/apply` HTTP200. Start 01/02/2027, 3 days. GET February returned revision1; source meal snapshots/validation status match and `replacedWorkoutDays=[]`.
2. Retry identical nutrition command: HTTP200, same selection, February still revision1.
3. Workout Apply: POST `/api/v1/planner/templates/{id}/apply-range` HTTP200. Start 01/02/2027, 10 days, end-exclusive 11/02/2027. GET February returned revision2. Nutrition snapshots remain unchanged.
4. Retry identical workout command: HTTP200, same selection, February still revision2. Database contains exactly two February revisions for this account, not four.
5. Additional read-only comparison: all 10 source workout days and 15 exercises match title/time/exercise parameters and shifted date offsets. Applied timezone equals source timezone. Active library selection now points to the tested workout template; the February calendar retains both lanes.
6. December and January retain original versions13 and1. Digests before/after match for meals, food_log_items, nutrition_goals, nutrition_goal_versions, daily_nutrition_targets, workout_plans, workout_plan_versions, planned_workouts and planned_meals. No Food Log, Nutrition Target, actual execution or active Workout Plan mutation.

Evidence: `api-readback.json`, `api-readback-details.json`. Only statuses, identifiers and verification metadata recorded; no tokens or health payloads. One supplemental read-only count query initially used the wrong join key, was corrected from source schema and passed; no Apply was repeated for that correction.

## Source/tests and device status

Source/test results from the preparation handoff remain: 66 relevant Backend tests PASS plus31 narrowed HTTP/apply tests PASS; 206 Mobile suites/1977 tests PASS; typecheck/lint/OpenAPI PASS. No source production code changed in this cutover turn, so those suites were not rerun. Live verification used the reviewed JAR and real Backend/DB/API.

**Device UAT: NOT RUN.** Phone taps, renderer, refresh after entering from another screen and app reopen have not been accepted by the owner. Served Metro availability/API reachability do not prove the phone loaded the bundle.

Owner check: reload the current Expo project at `exp://192.168.1.9:8081` → use account ending `424c1cb0` → Lịch hiện tại → February2027 → days1–3 for meals and1–10 for workout plan content. Open a saved plan in Kho giáo án to check inline error/date picker/calendar behavior; another Apply is a separate user action and may replace lanes in its confirmed range. Close/reopen app and verify persisted days. Keep Device UAT NOT RUN until these are checked.

No Git write, deployment, data deletion or paid model call. Working-tree code changes from earlier implementation preserved.
