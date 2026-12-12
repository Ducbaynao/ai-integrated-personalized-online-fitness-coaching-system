# Regression M4.1 · candidate m41f

Maven offline, JVM UTC, PostgreSQL Testcontainers, provider giả lập, Spring RANDOM_PORT. Hai nhóm release và regression không trùng lớp. Các lượt khác bật cờ chuyên biệt, không cộng điểm lặp.

- m41f-release.log · [INFO] Tests run: 62, Failures: 0, Errors: 0, Skipped: 5
- m41f-regression.log · [INFO] Tests run: 151, Failures: 0, Errors: 0, Skipped: 1
- m41f-replay.log · [INFO] Tests run: 5, Failures: 0, Errors: 0, Skipped: 0
- m41f-multiple.log · [INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 0
- m41f-semantic.log · [INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 0
- m41f-isolated.log · [INFO] Tests run: 2, Failures: 0, Errors: 0, Skipped: 0
- m41f-long.log · [INFO] Tests run: 1, Failures: 0, Errors: 0, Skipped: 0
- m41f-blind.log · [INFO] Tests run: 2, Failures: 0, Errors: 0, Skipped: 0

Lượt toàn Backend m41-all trước bản sửa định tuyến bị gián đoạn sau khi bắt đầu 38 lớp. JVM biên dịch đồng thời báo hết bộ nhớ native trong m41f-focused. Hai ca AiPlanDayPatchIntegrationTest lỗi trong lần chạy rộng đã PASS trên bản cuối. Chưa có kết quả toàn Backend. Maven chạy lại giới hạn heap, cache Spring 3 cho nhóm regression. Các POM riêng lưu tại services/backend/target, đặt lại cạnh pom.xml nếu muốn tái hiện. JAR và manifest xem candidate-and-rollback.md.

Mobile Jest 210 suites, 2013 PASS. TypeScript PASS. ESLint 0 lỗi, 31 cảnh báo. AI Service Ruff PASS, pytest 260 PASS, 1 skipped, 3 warnings. npm run validate:contracts PASS gồm 14 schemas, 52 fixtures. git diff --check PASS. Xem m41-jest, m41-type, m41-lint, m41-ruff, m41-python và m41-openapi trong target. Không chạy model thật, GitHub Actions hoặc Device UAT.

## Lớp kiểm thử trên candidate

- com.fitnesscoaching.platform.AiPlanDayPatchIntegrationTest
- com.fitnesscoaching.platform.AiPlanRangeAcceptIntegrationTest
- com.fitnesscoaching.platform.modules.ai.application.service.SemanticClassifierIntegrationTest
- com.fitnesscoaching.platform.AiAgentConversationAndToolGatewayIntegrationTest
- com.fitnesscoaching.platform.AiAgentConversationTimeContextIntegrationTest
- com.fitnesscoaching.platform.AiExerciseImageMediaIntegrationTest
- com.fitnesscoaching.platform.AiInbodyExtractAcceptIntegrationTest
- com.fitnesscoaching.platform.AiInbodyExtractIntegrationTest
- com.fitnesscoaching.platform.AiNutritionMealPlanIntegrationTest
- com.fitnesscoaching.platform.AiNutritionMealPlanSaveIntegrationTest
- com.fitnesscoaching.platform.AiPlanRangeGenerateIntegrationTest
- com.fitnesscoaching.platform.AiWorkflowCommandIntegrationTest
- com.fitnesscoaching.platform.AiWorkflowDraftIntegrationTest
- com.fitnesscoaching.platform.AiWorkflowRouterIntegrationTest
- com.fitnesscoaching.platform.modules.ai.application.service.AgentDateResolverTest
- com.fitnesscoaching.platform.modules.ai.application.service.AgentWorkflowRouterTest
- com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationTimeContextTest
- com.fitnesscoaching.platform.modules.ai.application.service.AiPlanRangeAcceptConcurrencyIntegrationTest
- com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandServiceTest
- com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftServiceTest
- com.fitnesscoaching.platform.modules.ai.application.service.IndependentIntentTest
- com.fitnesscoaching.platform.modules.ai.application.service.MealPlanChatPreferencesTest
- com.fitnesscoaching.platform.modules.ai.application.service.PlanIntentTest
- com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeAcceptHandlerTest
- com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeDomainValidatorTest
- com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeGenerationServiceTest
- com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeReferenceReviewTest
- com.fitnesscoaching.platform.modules.ai.application.service.PlanTimeTest
- com.fitnesscoaching.platform.modules.ai.application.service.ScopedPlanEditTest
- com.fitnesscoaching.platform.modules.ai.application.service.WorkflowNutritionContextBuilderTest
- com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRangeContextBuilderTest
- com.fitnesscoaching.platform.MonthlyPlannerApplyEndToEndIntegrationTest
- com.fitnesscoaching.platform.MonthlyPlannerIntegrationTest
- com.fitnesscoaching.platform.WorkflowFeatureFlagsAndRollbackIntegrationTest
- com.fitnesscoaching.platform.WorkflowNutritionContextIntegrationTest
- com.fitnesscoaching.platform.WorkflowRangeContextIntegrationTest
