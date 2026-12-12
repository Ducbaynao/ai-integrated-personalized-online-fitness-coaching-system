# Preserve explicitly chosen meal times — 12/12/2026

**Operational update:** owner subsequently approved V93 and Backend cutover. Migration/runtime and live save→GET→cross-month Apply→GET/retry verification completed successfully; see [execution-result.md](execution-result.md). Pending statements below describe preparation before that approval. Device UAT remains **NOT RUN**.

## Scope and verified causes

F06/P2-M4 reference meal plans plus shared Phase1 planner prerequisite. Owning Student explicitly edits reference schedule times; existing Apply authority remains separate. No AI/provider call, automatic Apply, Food Log or Target change. Initial HEAD39f92a0 and all pre-existing dirty files preserved, including the previous Apply/runtime implementation and handoffs. No Git write.

1. `nutritionLibraryPlan` replaced every source meal time with `''` and assigned index IDs even if source already had stable mealId. A failing regression reproduced both losses.
2. `MealPlanDayTimeline` rendered slot-based defaults as timeline hours when time was missing. A failing regression reproduced LUNCH12:00 despite no persisted time. It now says **Chưa chọn giờ**; no fallback is stored or shown as scheduled.
3. Accepted nutrition references had GET/list/ACCEPT but no post-save time edit endpoint; library disabled editing them. Added an explicit time-only edit mode and API rather than inventing confirmed times for old snapshots.
4. Mixed planner edits changed flat `meals[].time` while the rich `nutritionDay.meals` snapshot retained old times. Backend now synchronizes these by stable meal identity; Home joins rich details by ID instead of array position. It also preserves a valid rich source time when an old flat projection is empty.

Runtime inspection is separate evidence: PID23828 still serves the reviewed V92 JAR; actual Android bundle virtual environment resolves `http://192.168.1.9:8080/api/v1`, Metro host192.168.1.9:8081. That JAR lacks `/meal-times`. The existing inspected reference has12 meals and0 valid stored times. This establishes missing source times for that reference; it does not prove what a phone user selected in transient state. No phone tap capture or Device UAT claim.

## Implementation

- `plannerLibraryApi.ts`: preserve valid time and source mealId; no blank/fallback override.
- `aiAgent.ts`: official optional local HH:mm time and stable per-day mealId. Legacy identity is `meal-{original unsorted index}`, assigned before any display sorting and persisted by an explicit edit. Same mealSlot is never a join key.
- `PlannerLibrary.tsx`, `PlannerMealTimeEditor.tsx`, `PlannerTimePicker.tsx` reuse: existing list/calendar/edit lifecycle with time-only nutrition edit, then explicit Lưu giáo án. Picker default is not written until user confirms it. No food/edit/delete controls are added to proposal/view mode. Save uses Backend response and account-scoped invalidation; uncertain retry keeps command/body, double submission is locked,409 preserves chosen times. Existing plan and calendar Apply stay separate.
- `plannerDraft.ts`: edits synchronize rich meal times by ID. `HomeScheduleTimeline.tsx`: rich content lookup by ID; unknown meal time says Chưa chọn giờ. `MealPlanDayTimeline.tsx`: only recorded valid times, ordered chronologically with stable original order for unknown/tied times.
- `NutritionMealPlanReferenceController`, new `NutritionReferenceMealTimeService`: PATCH `/api/v1/nutrition/meal-plans/{planId}/meal-times` with expectedVersion, commandKey and changes(date,mealId,time). Empty time explicitly clears it. Locks account/profile, shared subject source fence and planner fence in the established order. Revalidates active ownership/version before mutation; commits all time changes, version and time-only audit/receipt together. Replay checks exact hash and returns latest authoritative reference without another mutation. Erased/revoked users cannot replay a write.
- `MonthlyPlannerService`: preserves IDs and hours from nutrition source; reconciles mixed flat/rich times before persistence. Date shifting still moves dates only, retains source timezone/hours/gaps; no new timezone conversion or default hours.
- Contract: `contracts/openapi/nutrition-reference-times.yaml`; root OpenAPI links route. Reference facts/provenance/verification and previously applied calendar snapshots remain unchanged by saving source hours.

## Verification actually run

- Before fix: new adapter/time-render regressions both FAIL, demonstrating blank times/changed ID and misleading fallback.
- Final Backend: **34 tests,0 failure/error/skipped, BUILD SUCCESS**. Classes: AiNutritionMealPlanSaveIntegrationTest, MonthlyPlannerIntegrationTest, MonthlyPlannerApplyEndToEndIntegrationTest, NutritionMealPlanReferenceHttpTest. JVMUTC, PG18 Testcontainers, mocked/offline provider.
- HTTP PATCH→GET source→Apply→GET month exercised with08:15,12:45,16:10,20:20; second source day13:15; four same-slot meals deliberately out of chronological order. Source days Jan1/Jan3 shift to Jan31/Feb2. Readback checks every ID/time, missing times remain empty, retry does not increment revision twice, protected domain digests unchanged. Source-only clearing does not rewrite applied calendar. Tests include stale version/key mismatch/cross-user/revoked account and mixed save/reload/apply with different flat/rich meal ordering.
- Mobile full: **207 suites/1983 tests PASS**. New tests cover explicit picker/save/request version+command, remount/refetch, double-save/uncertain same-command retry,409 retaining edits, identity mapping, no slot default. These are automated component tests, not a phone restart/UAT.
- Typecheck PASS; lint PASS,0 errors/31 existing warnings; OpenAPI valid; diff check PASS. Original single-controller test harness was updated for the added service constructor. A wrong ApiError test-fixture argument order was corrected; production status handling was not loosened.
- Logs copied under ignored `services/backend/target/meal-time-update-20261212/{backend-protected,mobile-full,typecheck,lint}.log`. Aggregates in verification.json. No full Backend/AI/Admin pipeline rerun or GitHub CI claim.

## Prepared runtime/schema update — NOT EXECUTED

Candidate: `services/backend/target/meal-time-update-20261212/backend-planner-meal-times-20261212.jar`.
SHA256 **b260aa9ef31376d0f9abd1fed18d1523dd56a6b6cc31283ec9a7ca3c1f71fd25**. Archive includes new route/service and source-identical V93 (hash in candidate.json); not started.

Target: localhost:5433, database **digital_fitness**, schema **fitness**, Flyway92→93. V92 is already installed and has not been edited by this task. Pending migration **V93__nutrition_reference_meal_times.sql** creates one new table `nutrition_reference_time_commands`: owner/plan FKs with erasure cascades, unique owner+command, hash, expected/resulting versions, before/after time-only metadata and timestamp. No backfill, table rewrite, chosen-hour inference or data deletion. Needs brief FK schema locks. No extension or domain data migration.

Flyway read-only validate/info: V1–V92 valid, only93 PENDING, no errors. Backup of actual V92 DB: `services/backend/target/meal-time-update-20261212/digital_fitness-before-v93.dump`, SHA256 **711ab4df2a65feba7b514c5e9e650490d01d7e878b4375d38e9e4678d63ac7f8**. Ignored/sensitive; do not commit/print contents. Restore plus V93 SQL rehearsal PASS on disposable network-none PG18 clone;3 references/29 calendar revisions preserved and new command table empty. An initial clone restore failed without a captured diagnostic; a fresh clone restored the identical backup successfully. Do not infer its cause. Dev database never altered by this rehearsal.

Once owner approves runtime update:

1. Recheck actual PID/JAR/hash, health, DB identity/Flyway92 and validation. Abort if drift. Preserve current V92 JAR and both old backups. Take fresh cutover backup with no Backend writer running.
2. Stop only Backend8080 and launch new candidate with original environment/options, Flyway enabled, schemas/default-schema fitness, target93, clean disabled. No repair/clean/history manipulation. Do not restart Metro, AI, PostgreSQL or phone.
3. Verify new PID/JAR, health via loopback/LAN, Flyway93 and new table. Probe route availability safely; no arbitrary source hour changes on the owner's account. Guarded ignored `update-runtime.py --execute-approved` is prepared and syntax-checked, **not executed**.
4. If startup fails before any new time edits, restart preserved V92 JAR with Flyway disabled and leave additive schema in place. After new source edits, preserve DB/stop writes and assess forward repair before reverting; never restore backup automatically. Full restore requires separate explicit approval because it overwrites subsequent user data.
5. Owner: reload Metro → Kho giáo án → reference → Chỉnh giờ bữa ăn → select day and confirm different hours → Lưu giáo án → close/reopen reference → Apply to chosen date → current calendar day → close/reopen app. Then read back source and calendar API to compare the owner's actual chosen hours. This step awaits updated runtime and actual user values; do not enter guessed hours into an existing real reference.

Status: source/tests PASS; runtime still V92; new live PATCH/save/Apply time readback **NOT RUN**; Device UAT **NOT RUN**. Owner explicitly reserved migration/restart approval in the latest request, so earlier V92 approval does not authorize this V93 cutover.
