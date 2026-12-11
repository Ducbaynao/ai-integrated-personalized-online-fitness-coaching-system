# PR #224 Backend CI repair

Baseline: `bf44bf38d55a34ce057ed47eeb2beed81579bc51`, Actions run `48853380613`, job `150224574498`.

## Verified causes and changes

- Three nutrition/feature-flag fixtures mixed host `LocalDate.now()` with an `Asia/Ho_Chi_Minh` time context. Derive the context date and period bounds from the same instant in that zone. Production time validation is unchanged.
- Four goal adapter unit tests directly instantiated a transactional adapter, bypassing Spring's proxy. Use a Spring transaction lifecycle around the mocked JDBC calls, retain student/deleted-row/CAS assertions, and add a regression that direct calls without a transaction still fail. The workout concurrency fixture writer now wraps both source lock and mutation in the existing transaction template. Runtime goal and reschedule writers already declare transactions; source-lock enforcement is unchanged.
- Catalog workflow assertions described the former source-selection/custom-confirmation lifecycle. The fixture also omitted `PlanDayPatchService` by calling an older constructor. Supply the real dependency and check ready exact/alias/catalog-selected/CUSTOM proposals, correct day and parameters, pending CUSTOM provenance, revision, complete JSON replay/readback, authorization, inactive variations, erasure, and absence of automatic domain writes. JSON comparisons normalize integral Java wrapper types after persistence without omitting payload fields.
- Running that fixture with runtime dependencies exposed catalog revalidation overwriting auto/alias-match provenance with `USER_SELECTED_CATALOG`. `PlanDayPatchService` now preserves the original validated confirmation state and match method after checking current catalog availability. Exact/alias assertions remain strict regressions; selection revalidation still rejects disabled variations.
- A broad `RuntimeException` handler converted account/authority/media revocation after provider execution into `INSUFFICIENT_DATA/PROCESSING_ERROR`. Handle `AiRunAccessDeniedException` and `AccountUnavailableException` first: return `FAILED`, `BLOCKED/WF_ACCESS_DENIED`, and no assistant text, citations, recognition or proposal. Controlled race tests retain strict null-content assertions and also verify stored content/context absence. The subsequent-tool test still requires denial before a domain read.
- Six Backend FastAPI integration fixtures support optional `-Dfitness.test.python=<executable>` for an isolated CI-compatible Python environment. Actions defaults remain its own `services/ai-service/.venv`; the developer environment is not modified.

## Validation environment

Windows, Java 21, JVM `-Duser.timezone=UTC` and `TZ=UTC`; Python 3.12.10 with isolated FastAPI 0.167.0, httpx 0.29.0 and Pydantic 2.14.4 (same package versions observed in the failed Actions job; Actions uses Ubuntu/Python 3.12.16). Windows additionally needs `tzdata`.

Run Maven from `services/backend` using the Windows wrapper equivalent of `./mvnw -B test`:

```text
.\mvnw.cmd -B -Duser.timezone=UTC -Dfitness.test.python=D:/Projects/pr224-ci-python/Scripts/python.exe test
```

Focused selection: `AiNutritionMealPlanIntegrationTest,WorkflowFeatureFlagsAndRollbackIntegrationTest,WorkflowNutritionContextIntegrationTest,FitnessGoalPersistenceAdapterUnitTest,WorkoutExecutionConcurrencyIntegrationTest,AiExerciseCatalogMatchIntegrationTest,AiAgentCrossLayerHttpE2EIntegrationTest,AiExerciseImageCrossLayerE2EIntegrationTest`.

Focused selection plus `AiPlanDayPatchIntegrationTest,PlanDayPatchServiceTest`: **56 tests, 0 failures, 0 errors, 0 skipped; BUILD SUCCESS**, JVM UTC. Log: `D:/Projects/pr224-backend-focused.log`. Before repair, the eight failing classes reproduced **48 tests, 8 failures, 4 errors** locally under UTC (`D:/Projects/pr224-backend-before.log`).

Full Backend command above: **2,490 tests, 0 failures, 0 errors, 5 skipped; BUILD SUCCESS**, exit 0, 27:14 minutes. Log: `D:/Projects/pr224-backend-all.log`. Skips are existing environment-gated ClamAV (1) and live/real embedding testbeds (4); none was disabled by this repair.

The failed Actions checkout was the PR merge snapshot `986d86a` (merging `bf44bf38` into `61d2cb41`), while this authorized working tree is at `bf44bf38`. Its summary has two additional `AdminTrainerApplicationIntegrationTest` cases (30 versus 28 in this HEAD); this repair adds one goal transaction guard test (4 to 5). Thus 2,490 local versus 2,491 in the failed merge-snapshot run is accounted for without removing tests. The merge snapshot/new Actions run is not locally certified here.

Final working-tree scope: 14 modified tracked Backend files, plus new `FastApiTestSupport.java` and this handoff document; tracked diff 186 additions/69 deletions. `git diff --check` passes. HEAD is unchanged and no files were staged.

Database tests use disposable Testcontainers. Provider settings are simulated/offline; HTTP model/vision/rerank fixtures point to loopback replay servers. No paid model invocation, developer DB migration, deployment, phone-environment restart or Git write is part of this repair. No UI is changed. Local results do not establish a green GitHub Actions run; a new Actions run is required.
