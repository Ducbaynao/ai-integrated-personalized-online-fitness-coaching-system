# Kiểm chứng M1

Java 21, Maven wrapper, JVM UTC, Spring test, PostgreSQL pgvector pg18 Testcontainers, AI_TEST_MODE=true, RUN_LIVE_OPENAI_TESTS=false, OPENAI_API_KEY trống. POM tạm chỉ đổi thư mục build target/m1 và target/m1b. File tạm đã đưa vào target. Các lần chạy không cộng dồn.

- m1-final.log · package 31 lớp, 148 test, 147 PASS, 0 lỗi, 1 opt-in chạy riêng. Lần trước có lỗi Mockito khi hai lượt Maven dùng chung output, đã dùng thư mục độc lập. Đã sửa lỗi khởi tạo catalog fixture và lỗi hỏi tháng cho 7 ngày, chạy lại thành công.
- Sau suite này đổi Unicode word boundary cho “18 giờ” và thêm lựa chọn dựng hai draft riêng khi đo. m1-replay.log chạy lại PlanTimeTest và baseline với fixture M0, 4/4 PASS. m1-extra.log chạy baseline bổ sung và package offline thành công. Không chạy lại cả 31 lớp sau thay đổi cuối.
- Test restart tạo lại Spring context với cùng PostgreSQL. Kiểm tra scope, hết hạn pending, form cũ, chat/form cùng dữ liệu, retry, thất bại, revision, hai draft. AiWorkflowDraftIntegrationTest kiểm concurrent commit, role, thu hồi, erasure, late completion trên cơ chế draft/context chung. Không mô phỏng mọi race của hai điện thoại. Không khởi động lại hệ điều hành hay JVM dev.
- Không sửa FastAPI, giữ modelContext dict hiện hành. Không sửa Mobile, OpenAPI hoặc Flyway. Các suite riêng này, CI, Device UAT, provider thật và kiểm tra runtime dev với JAR mới NOT RUN. git diff --check trả 0.

Lệnh có thể chạy lại từ services/backend với pom.xml gốc, lần lượt từng lệnh.

```
.\mvnw.cmd -B -Duser.timezone=UTC "-Dtest=AgentDateResolverTest,AgentWorkflowRouterTest,PlanTimeTest,AiWorkflowRouterIntegrationTest,AiAgentConversationTimeContextIntegrationTest,AiAgentConversationTimeContextTest,AiAgentConversationAndToolGatewayIntegrationTest,AiWorkflowCommandIntegrationTest,AiWorkflowCommandServiceTest,AiWorkflowDraftIntegrationTest,AiWorkflowDraftServiceTest,AiPlanRangeGenerateIntegrationTest,AiPlanRangeAcceptConcurrencyIntegrationTest,PlanRange*Test,WorkflowRangeContext*Test,WorkflowNutritionContext*Test,AiNutritionMealPlan*IntegrationTest,AiInbodyExtract*IntegrationTest,AiExerciseImageMediaIntegrationTest,MonthlyPlanner*IntegrationTest,WorkflowFeatureFlagsAndRollbackIntegrationTest,MealPlanChatPreferencesTest,AiPlanRangeAcceptIntegrationTest" package
.\mvnw.cmd -B -Duser.timezone=UTC "-Dtest=PlanTimeTest,AiPlanRangeAcceptIntegrationTest#conversationBaseline" "-Dconversation.baseline=true" "-Dconversation.output=target/m1-actual.json" test
.\mvnw.cmd -B -Duser.timezone=UTC "-Dtest=AiPlanRangeAcceptIntegrationTest#conversationBaseline" "-Dconversation.baseline=true" "-Dconversation.explicitMultiple=true" "-Dconversation.output=target/m1-multiple.json" package
```

## Số test từng lớp (gồm opt-in)
- AiAgentConversationAndToolGatewayIntegrationTest · 5
- AiAgentConversationTimeContextIntegrationTest · 1
- AiExerciseImageMediaIntegrationTest · 3
- AiInbodyExtractAcceptIntegrationTest · 2
- AiInbodyExtractIntegrationTest · 2
- AiNutritionMealPlanIntegrationTest · 4
- AiNutritionMealPlanSaveIntegrationTest · 8
- AiPlanRangeAcceptIntegrationTest · 14
- AiPlanRangeGenerateIntegrationTest · 3
- AiWorkflowCommandIntegrationTest · 9
- AiWorkflowDraftIntegrationTest · 5
- AiWorkflowRouterIntegrationTest · 2
- AgentDateResolverTest · 9
- AgentWorkflowRouterTest · 9
- AiAgentConversationTimeContextTest · 2
- AiPlanRangeAcceptConcurrencyIntegrationTest · 9
- AiWorkflowCommandServiceTest · 3
- AiWorkflowDraftServiceTest · 4
- MealPlanChatPreferencesTest · 2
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
