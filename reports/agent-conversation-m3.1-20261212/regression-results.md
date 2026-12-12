# Regression M3.1 · 12/12/2026

## Backend

Java 21 UTC, PostgreSQL Testcontainers, Maven offline. AI_TEST_MODE=true, RUN_LIVE_OPENAI_TESTS=false, OPENAI_API_KEY rỗng cho process test. POM tạm chỉ cô lập output trong target, không sửa pom.xml dự án. Các POM kiểm tra lưu ở services/backend/target sau khi chạy. Để tái lập đặt bản sao POM tạm ở services/backend.

- Tại services/backend chạy mvnw.cmd -o -f pom-m31.xml -B "-Duser.timezone=UTC" "-Dtest=AgentDateResolverTest,AgentWorkflowRouterTest,PlanTimeTest,AiWorkflowRouterIntegrationTest,AiAgentConversationTimeContextIntegrationTest,AiAgentConversationTimeContextTest,AiAgentConversationAndToolGatewayIntegrationTest,AiWorkflowCommandIntegrationTest,AiWorkflowCommandServiceTest,AiWorkflowDraftIntegrationTest,AiWorkflowDraftServiceTest,AiPlanRangeGenerateIntegrationTest,AiPlanRangeAcceptConcurrencyIntegrationTest,PlanRange*Test,WorkflowRangeContext*Test,WorkflowNutritionContext*Test,AiNutritionMealPlan*IntegrationTest,AiInbodyExtract*IntegrationTest,AiExerciseImageMediaIntegrationTest,MonthlyPlanner*IntegrationTest,WorkflowFeatureFlagsAndRollbackIntegrationTest,MealPlanChatPreferencesTest,AiPlanRangeAcceptIntegrationTest,PlanIntentTest,IndependentIntentTest,ScopedPlanEditTest" package. 34 lớp, 172 PASS, 0 FAIL, 3 SKIPPED opt-in. Log target/m31-release.log.
- Ba bài opt-in được chạy riêng bằng pom-m31-replay.xml và surefire:test. AiPlanRangeAcceptIntegrationTest#conversationBaseline với conversation.baseline=true và conversation.output=target/m31-replay.json. Đối chứng dùng conversation.explicitMultiple=true và output m31-multiple.json. independentEdits với evaluation31=true và evaluationFile=target/m31-last.json. longEdits với evaluationLong=true và longOutput=target/m31-extended.json. Kết quả chấm tách khỏi số test Maven. Tại root chạy python -X utf8 reports/agent-conversation-m3.1-20261212/score.py với các tệp JSON lần đầu và các replay trong target.
- Sau khi suite bắt đầu, mở rộng riêng PlanRangeGenerationServiceTest bằng tham số độ dài, chạy pom-m31-long.xml resources:testResources compiler:testCompile surefire:test trên cùng class production. 7/7 PASS trong target/m31-coverage.log. Không cộng số test lặp vào suite.

## Mobile và AI Service

- npm --prefix apps/mobile test -- --runInBand · 210 suites, 2013 PASS. Lần đầu 2 lỗi gồm timeout plannerLibraryNavigation và assertion Network timeout. Rerun 3 suite 29 PASS sau khi cập nhật assertion sang thông báo an toàn, giữ kiểm tra không lộ lỗi và không tự báo đã lưu. Lượt đầy đủ cuối không tăng timeout.
- npm run typecheck:mobile PASS. npm run lint:mobile 0 lỗi, 31 cảnh báo bằng M3. Không có cảnh báo tại các file Mobile M3.1.
- services/ai-service · python -m pytest -q --basetemp riêng trong backend/target, 259 PASS, 1 SKIPPED, 3 warnings. Không đổi AI Service.
- git diff --check PASS. OpenAPI NOT RUN vì không thay schema giao tiếp. GitHub Actions, Backend ngoài 34 lớp, model trả phí và Device UAT NOT RUN.

## Chi tiết package

|Lớp|PASS|SKIPPED|
|---|---:|---:|
|AiAgentConversationAndToolGatewayIntegrationTest|5|0|
|AiAgentConversationTimeContextIntegrationTest|1|0|
|AiExerciseImageMediaIntegrationTest|3|0|
|AiInbodyExtractAcceptIntegrationTest|2|0|
|AiInbodyExtractIntegrationTest|2|0|
|AiNutritionMealPlanIntegrationTest|4|0|
|AiNutritionMealPlanSaveIntegrationTest|8|0|
|AiPlanRangeAcceptIntegrationTest|28|3|
|AiPlanRangeGenerateIntegrationTest|3|0|
|AiWorkflowCommandIntegrationTest|9|0|
|AiWorkflowDraftIntegrationTest|5|0|
|AiWorkflowRouterIntegrationTest|2|0|
|AgentDateResolverTest|9|0|
|AgentWorkflowRouterTest|10|0|
|AiAgentConversationTimeContextTest|2|0|
|AiPlanRangeAcceptConcurrencyIntegrationTest|9|0|
|AiWorkflowCommandServiceTest|3|0|
|AiWorkflowDraftServiceTest|4|0|
|IndependentIntentTest|1|0|
|MealPlanChatPreferencesTest|2|0|
|PlanIntentTest|2|0|
|PlanRangeAcceptHandlerTest|1|0|
|PlanRangeDomainValidatorTest|5|0|
|PlanRangeGenerationServiceTest|3|0|
|PlanRangeReferenceReviewTest|3|0|
|PlanTimeTest|3|0|
|ScopedPlanEditTest|5|0|
|WorkflowNutritionContextBuilderTest|4|0|
|WorkflowRangeContextBuilderTest|3|0|
|MonthlyPlannerApplyEndToEndIntegrationTest|3|0|
|MonthlyPlannerIntegrationTest|25|0|
|WorkflowFeatureFlagsAndRollbackIntegrationTest|1|0|
|WorkflowNutritionContextIntegrationTest|1|0|
|WorkflowRangeContextIntegrationTest|1|0|
