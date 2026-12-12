# Regression M3

JVM UTC Java 21, Spring và PostgreSQL 18 Testcontainers, HTTP stub và mock. AI_TEST_MODE=true, RUN_LIVE_OPENAI_TESTS=false, OPENAI_API_KEY rỗng ở process test. POM tạm trong services/backend chỉ cô lập build directory, replay dùng classes m3 và output test riêng. Đã chuyển POM tạm vào target sau khi chạy. Sao chép về backend nếu cần tái lập.

- mvnw.cmd -o -f pom-m3.xml -B "-Duser.timezone=UTC" "-Dtest=AgentDateResolverTest,AgentWorkflowRouterTest,PlanTimeTest,AiWorkflowRouterIntegrationTest,AiAgentConversationTimeContextIntegrationTest,AiAgentConversationTimeContextTest,AiAgentConversationAndToolGatewayIntegrationTest,AiWorkflowCommandIntegrationTest,AiWorkflowCommandServiceTest,AiWorkflowDraftIntegrationTest,AiWorkflowDraftServiceTest,AiPlanRangeGenerateIntegrationTest,AiPlanRangeAcceptConcurrencyIntegrationTest,PlanRange*Test,WorkflowRangeContext*Test,WorkflowNutritionContext*Test,AiNutritionMealPlan*IntegrationTest,AiInbodyExtract*IntegrationTest,AiExerciseImageMediaIntegrationTest,MonthlyPlanner*IntegrationTest,WorkflowFeatureFlagsAndRollbackIntegrationTest,MealPlanChatPreferencesTest,AiPlanRangeAcceptIntegrationTest,PlanIntentTest,IndependentIntentTest,ScopedPlanEditTest" package · 34 lớp, 160 test, 159 PASS, 0 FAIL, 1 SKIPPED (opt-in). target/m3-final.log
- mvnw.cmd -o -f pom-m3-replay.xml -B "-Duser.timezone=UTC" "-Dtest=AiPlanRangeAcceptIntegrationTest#conversationBaseline" "-Dconversation.baseline=true" "-Dconversation.output=target/m3-replay.json" surefire:test · PASS. Lần riêng thêm -Dconversation.explicitMultiple=true và output m3-multiple.json PASS. Chấm từ root qua python reports/agent-conversation-m3-20261212/score.py.
- Sau khi khởi chạy suite trên, mở rộng riêng PlanRangeGenerationServiceTest và chạy lại bằng pom-m3-guards.xml, 3/3 PASS, gồm BAD_ORDER, BAD_TIME, 429, timeout và coverage. Không đổi production sau suite. Không cộng dồn các lần chạy.
- npm --prefix apps/mobile test -- --runInBand · 210 suites, 2013 PASS. npm run typecheck:mobile PASS. npm run lint:mobile 0 lỗi, 31 cảnh báo.
- AI Service python -m pytest -q với --basetemp mới trong backend/target · 259 PASS, 1 SKIP, 3 warnings. Lần đầu 10 lỗi quyền ghi temp. Duyệt tự động ngoài sandbox bị từ chối do credit. Thực hiện trong sandbox với thư mục riêng thành công.
- git diff --check PASS. GitHub Actions, live model, UAT và toàn bộ Backend ngoài suite chọn NOT RUN.

- AiAgentConversationAndToolGatewayIntegrationTest · 5
- AiAgentConversationTimeContextIntegrationTest · 1
- AiExerciseImageMediaIntegrationTest · 3
- AiInbodyExtractAcceptIntegrationTest · 2
- AiInbodyExtractIntegrationTest · 2
- AiNutritionMealPlanIntegrationTest · 4
- AiNutritionMealPlanSaveIntegrationTest · 8
- AiPlanRangeAcceptIntegrationTest · 20
- AiPlanRangeGenerateIntegrationTest · 3
- AiWorkflowCommandIntegrationTest · 9
- AiWorkflowDraftIntegrationTest · 5
- AiWorkflowRouterIntegrationTest · 2
- AgentDateResolverTest · 9
- AgentWorkflowRouterTest · 10
- AiAgentConversationTimeContextTest · 2
- AiPlanRangeAcceptConcurrencyIntegrationTest · 9
- AiWorkflowCommandServiceTest · 3
- AiWorkflowDraftServiceTest · 4
- IndependentIntentTest · 1
- MealPlanChatPreferencesTest · 2
- PlanIntentTest · 2
- PlanRangeAcceptHandlerTest · 1
- PlanRangeDomainValidatorTest · 5
- PlanRangeGenerationServiceTest · 2
- PlanRangeReferenceReviewTest · 3
- PlanTimeTest · 3
- ScopedPlanEditTest · 2
- WorkflowNutritionContextBuilderTest · 4
- WorkflowRangeContextBuilderTest · 3
- MonthlyPlannerApplyEndToEndIntegrationTest · 3
- MonthlyPlannerIntegrationTest · 25
- WorkflowFeatureFlagsAndRollbackIntegrationTest · 1
- WorkflowNutritionContextIntegrationTest · 1
- WorkflowRangeContextIntegrationTest · 1
