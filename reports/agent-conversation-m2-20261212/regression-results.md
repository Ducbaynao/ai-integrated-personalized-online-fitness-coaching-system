# M2 · regression offline

Java 21, Spring test, PostgreSQL 18 Testcontainers. HTTP stub, retrieval và nutrition mock, AI_TEST_MODE=true, RUN_LIVE_OPENAI_TESTS=false, OPENAI_API_KEY trống trong process. Chạy từ services/backend. POM tạm là bản sao pom.xml chỉ đổi build directory. POM replay trỏ tới cùng classes và test-classes m2c với thư mục báo cáo riêng. Sau kiểm thử, POM tạm nằm trong target để không lẫn source. Muốn tái chạy, sao chép về thư mục backend trước.

```powershell
.\mvnw.cmd -o -B -f pom-m2c.xml "-Duser.timezone=UTC" "-Dtest=AgentDateResolverTest,AgentWorkflowRouterTest,PlanTimeTest,AiWorkflowRouterIntegrationTest,AiAgentConversationTimeContextIntegrationTest,AiAgentConversationTimeContextTest,AiAgentConversationAndToolGatewayIntegrationTest,AiWorkflowCommandIntegrationTest,AiWorkflowCommandServiceTest,AiWorkflowDraftIntegrationTest,AiWorkflowDraftServiceTest,AiPlanRangeGenerateIntegrationTest,AiPlanRangeAcceptConcurrencyIntegrationTest,PlanRange*Test,WorkflowRangeContext*Test,WorkflowNutritionContext*Test,AiNutritionMealPlan*IntegrationTest,AiInbodyExtract*IntegrationTest,AiExerciseImageMediaIntegrationTest,MonthlyPlanner*IntegrationTest,WorkflowFeatureFlagsAndRollbackIntegrationTest,MealPlanChatPreferencesTest,AiPlanRangeAcceptIntegrationTest,PlanIntentTest" package
.\mvnw.cmd -o -B -f pom-m2-replay.xml "-Duser.timezone=UTC" "-Dtest=AiPlanRangeAcceptIntegrationTest#conversationBaseline,PlanIntentTest,AgentWorkflowRouterTest" "-Dconversation.baseline=true" "-Dconversation.output=target/m2-replay.json" surefire:test
.\mvnw.cmd -o -B -f pom-m2-replay.xml "-Duser.timezone=UTC" "-Dtest=AiPlanRangeAcceptIntegrationTest#conversationBaseline" "-Dconversation.baseline=true" "-Dconversation.explicitMultiple=true" "-Dconversation.output=target/m2-multiple.json" surefire:test
```

- target/m2-recheck.log kết quả cuối 32 lớp, 153 test, 152 PASS, 0 FAIL, 0 ERROR, 1 SKIPPED do opt-in baseline. Không có lớp bị chặn. target/m2-replay.log 13/13 PASS gồm baseline. target/m2-multiple.log 1/1 PASS. Không cộng dồn các lần chạy lặp. Từ root dùng python reports/agent-conversation-m2-20261212/score.py để chấm.
- Trước khi sửa, m2-regression và m2-candidate dùng code cũ phân loại timeout thành lỗi provider. Đã khôi phục WF_BUDGET_EXCEEDED. AiWorkflowRouterIntegrationTest kiểm không phát HTTP request mới sau cạn thời gian.
- Kiểm tra Spring restart cùng PostgreSQL, pending trước draft, hai chuỗi 6 và 9 lượt, knowledge, nhiều draft, stale form, idempotency, concurrency, erasure và permission theo các test M1. Không suy rằng mọi kết hợp quyền với mọi intent đã được kiểm. Model thật, Device UAT, GitHub Actions, toàn bộ Backend ngoài các lớp dưới đây NOT RUN.

## Lớp và số test (gồm opt-in)

- AiAgentConversationAndToolGatewayIntegrationTest · 5
- AiAgentConversationTimeContextIntegrationTest · 1
- AiExerciseImageMediaIntegrationTest · 3
- AiInbodyExtractAcceptIntegrationTest · 2
- AiInbodyExtractIntegrationTest · 2
- AiNutritionMealPlanIntegrationTest · 4
- AiNutritionMealPlanSaveIntegrationTest · 8
- AiPlanRangeAcceptIntegrationTest · 16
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
- MealPlanChatPreferencesTest · 2
- PlanIntentTest · 2
- PlanRangeAcceptHandlerTest · 1
- PlanRangeDomainValidatorTest · 5
- PlanRangeGenerationServiceTest · 2
- PlanRangeReferenceReviewTest · 3
- PlanTimeTest · 3
- WorkflowNutritionContextBuilderTest · 4
- WorkflowRangeContextBuilderTest · 3
- MonthlyPlannerApplyEndToEndIntegrationTest · 3
- MonthlyPlannerIntegrationTest · 25
- WorkflowFeatureFlagsAndRollbackIntegrationTest · 1
- WorkflowNutritionContextIntegrationTest · 1
- WorkflowRangeContextIntegrationTest · 1

git diff --check · PASS.
