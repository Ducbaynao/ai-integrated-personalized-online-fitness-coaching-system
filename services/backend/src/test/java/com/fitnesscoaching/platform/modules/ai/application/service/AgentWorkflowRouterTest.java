package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowIntentFallbackClassifier.FallbackClassification;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.ResolutionMethod;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowCapabilityStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowRoute;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowRoutingDecision;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AgentWorkflowRouterTest {
    @Test
    void naturalGymAndMenuRequestKeepsBothParts() {
        var intent = PlanIntent.parse("Tôi muốn tập gym trong 7 ngày từ t2 tuần sau tại nhà, không có tạ. Đồng thời lên thực đơn cho tôi, tôi thích ăn thịt bò",
                fixedTimeContext(), new AgentDateResolver());
        assertEquals(Boolean.TRUE, intent.reply().values().get("bodyweightOnly"));
        assertEquals(PlanIntent.Action.CREATE,intent.action());
        assertEquals(AgentWorkflowRouter.PlanContent.BOTH,intent.domain());
    }
    @org.junit.jupiter.api.Test
    void resolvesPlanContentBeforeRouting() {
        var router = new AgentWorkflowRouter(new AgentDateResolver(), mock(WorkflowIntentFallbackClassifier.class),true,true,true);
        for (String duration : List.of("7 ngày","4 tuần")) {
            var result = router.route("Tạo giáo án tăng cơ trong " + duration, false, fixedTimeContext(), defaultBudget(), List::of);
            assertEquals(WorkflowRoute.PLAN_RANGE_CREATE, result.route());
            assertEquals(duration.equals("7 ngày") ? 7 : 28, result.resolvedPeriod().totalDays());
        }
        for (String request : java.util.List.of("Lên cho tôi giáo án giảm cân trong 7 ngày", "Tạo giáo án tăng cơ trong 4 tuần",
                "Tạo lịch tập và ăn uống cho tôi trong 10 ngày")) {
            org.junit.jupiter.api.Assertions.assertEquals(AgentWorkflowRouter.PlanContent.BOTH, AgentWorkflowRouter.planContent(request));
        }
        for (String request : java.util.List.of("Lên lịch tập gym 5 ngày", "Tạo giáo án chỉ tập luyện, không cần thực đơn")) {
            org.junit.jupiter.api.Assertions.assertEquals(AgentWorkflowRouter.PlanContent.WORKOUT, AgentWorkflowRouter.planContent(request));
        }
        for (String request : java.util.List.of("Lên thực đơn giảm cân 3 ngày", "Tôi chỉ cần chế độ ăn")) {
            org.junit.jupiter.api.Assertions.assertEquals(AgentWorkflowRouter.PlanContent.MEALS, AgentWorkflowRouter.planContent(request));
        }
    }


    private static AgentTimeContext fixedTimeContext() {
        Instant now = Instant.parse("2026-12-07T10:00:00Z");
        return new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY", now);
    }

    private static WorkflowOperationBudget defaultBudget() {
        return new WorkflowOperationBudget(5, 1, 8, 1, 25_000L, System.nanoTime());
    }

    @Test
    void routesOwnerMealProposalWordingBeforeKnowledgeWithoutModel() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true, true, true);
        AgentTimeContext tc = fixedTimeContext();
        for (String verb : List.of("Đề xuất", "Để xuất", "Gợi ý", "Lập", "Tạo")) {
            var decision = router.route(verb + " thực đơn 3 ngày từ hôm nay dựa trên mục tiêu dinh dưỡng hiện tại của tôi",
                    false, tc, defaultBudget(), List::of);
            assertEquals(WorkflowRoute.NUTRITION_MEAL_PLAN, decision.route());
            assertEquals(WorkflowCapabilityStatus.SUPPORTED, decision.capabilityStatus());
            assertEquals(ResolutionMethod.CODE, decision.resolutionMethod());
            assertEquals(tc.localToday(), decision.resolvedPeriod().startDate());
            assertEquals(tc.localToday().plusDays(3), decision.resolvedPeriod().endExclusive());
            assertEquals(0, decision.stepMetric().modelCalls());
        }
        var missingDate = router.route("Đề xuất thực đơn cho tôi", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.NUTRITION_MEAL_PLAN, missingDate.route());
        assertEquals(tc.localToday(), missingDate.resolvedPeriod().startDate());
        assertEquals(tc.localToday().plusDays(3), missingDate.resolvedPeriod().endExclusive());
        AgentWorkflowRouter disabled = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true, true, false);
        var unavailable = disabled.route("Đề xuất thực đơn 3 ngày từ hôm nay", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.NUTRITION_MEAL_PLAN, unavailable.route());
        assertEquals(WorkflowCapabilityStatus.FEATURE_DISABLED, unavailable.capabilityStatus());
        verifyNoInteractions(fallback);
    }

    @Test
    void routesOwnerRangeProposalWordingBeforeKnowledgeKeywordsWithoutModel() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true);
        Instant now = Instant.parse("2026-12-11T00:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 11), "MONDAY", now);
        for (String verb : List.of("đề xuất", "gợi ý")) {
            WorkflowRoutingDecision decision = router.route(
                    "Dựa trên chỉ số cơ thể và mục tiêu hiện tại của tôi, hãy " + verb
                            + " giáo án 10 ngày từ hôm nay, tập 4 buổi mỗi tuần, mỗi buổi khoảng 60p tại phòng gym",
                    false, tc, defaultBudget(), List::of);
            assertEquals(WorkflowRoute.PLAN_RANGE_CREATE, decision.route());
            assertEquals(ResolutionMethod.CODE, decision.resolutionMethod());
            assertEquals(LocalDate.of(2026, 12, 11), decision.resolvedPeriod().startDate());
            assertEquals(LocalDate.of(2026, 12, 21), decision.resolvedPeriod().endExclusive());
            assertEquals(0, decision.stepMetric().modelCalls());
        }
        WorkflowRoutingDecision missingDate = router.route(
                "Hãy đề xuất giáo án cho tôi", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.NEEDS_CLARIFICATION, missingDate.route());
        assertEquals(WorkflowRoute.PLAN_RANGE_CREATE, missingDate.secondaryRoute());
        verifyNoInteractions(fallback);
    }

    @Test
    void routesClearIntentsByCodeWithoutInvokingFallback() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true);
        AgentTimeContext tc = fixedTimeContext();

        // 1. Knowledge query containing days/duration is NOT blocked as scheduling
        WorkflowRoutingDecision knowledge = router.route(
                "Nghỉ 3 ngày có mất cơ không?", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.KNOWLEDGE_QUERY, knowledge.route());
        assertEquals(ResolutionMethod.CODE, knowledge.resolutionMethod());
        assertEquals(WorkflowCapabilityStatus.SUPPORTED, knowledge.capabilityStatus());
        assertEquals(0, knowledge.stepMetric().modelCalls());

        // 2. Image identification + combined scheduling preserves both intents
        WorkflowRoutingDecision imgCombined = router.route(
                "Thêm bài này vào ngày mai", true, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.EXERCISE_IDENTIFY, imgCombined.route());
        assertEquals(WorkflowRoute.PLAN_DAY_PATCH, imgCombined.secondaryRoute());
        assertEquals(WorkflowCapabilityStatus.SUPPORTED, imgCombined.capabilityStatus());
        assertEquals(LocalDate.of(2026, 12, 8), imgCombined.resolvedPeriod().startDate());

        // 3. InBody extract never routes to exercise recognizer; asks for media or reports FEATURE_DISABLED when flag is off
        WorkflowRoutingDecision inbodyNoMedia = router.route(
                "Đọc phiếu InBody giúp tôi", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.INBODY_EXTRACT, inbodyNoMedia.route());
        assertEquals(WorkflowCapabilityStatus.NEEDS_USER_DATA, inbodyNoMedia.capabilityStatus());

        WorkflowRoutingDecision inbodyWithMedia = router.route(
                "Đọc phiếu InBody này", true, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.INBODY_EXTRACT, inbodyWithMedia.route());
        assertEquals(WorkflowCapabilityStatus.FEATURE_DISABLED, inbodyWithMedia.capabilityStatus());
        assertEquals("WF_FEATURE_DISABLED", inbodyWithMedia.reasonCode());

        // 4. Plan range create with clear period returns NOT_IMPLEMENTED (WF-21), never fake plan
        WorkflowRoutingDecision planCreate = router.route(
                "Lập giáo án 10 ngày từ ngày mai", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.PLAN_RANGE_CREATE, planCreate.route());
        assertEquals(WorkflowCapabilityStatus.NOT_IMPLEMENTED, planCreate.capabilityStatus());
        assertEquals("WF_GENERATOR_NOT_IMPLEMENTED", planCreate.reasonCode());

        // 5. Ambiguous "đồng ý" or mentioning draft never triggers save
        WorkflowRoutingDecision ambiguousOk = router.route(
                "đồng ý", false, tc, defaultBudget(), () -> List.of(UUID.randomUUID(), UUID.randomUUID()));
        assertEquals(WorkflowRoute.NEEDS_CLARIFICATION, ambiguousOk.route());
        assertEquals("WF_AMBIGUOUS_CONFIRMATION", ambiguousOk.reasonCode());

        // 6. Explicit draftId + revision ACCEPT reports WF_DOMAIN_HANDLER_NOT_IMPLEMENTED
        UUID draftId = UUID.randomUUID();
        WorkflowRoutingDecision explicitAccept = router.route(
                "xác nhận lưu " + draftId + " rev 2", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.DRAFT_COMMAND, explicitAccept.route());
        assertEquals(WorkflowCapabilityStatus.NOT_IMPLEMENTED, explicitAccept.capabilityStatus());
        assertEquals("WF_DOMAIN_HANDLER_NOT_IMPLEMENTED", explicitAccept.reasonCode());

        verifyNoInteractions(fallback);
    }

    @Test
    void routesInbodyExtractAsSupportedWhenFeatureFlagEnabled() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true, true);
        AgentTimeContext tc = fixedTimeContext();

        WorkflowRoutingDecision inbodyWithMedia = router.route(
                "Đọc phiếu InBody này", true, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.INBODY_EXTRACT, inbodyWithMedia.route());
        assertEquals(WorkflowCapabilityStatus.SUPPORTED, inbodyWithMedia.capabilityStatus());
        assertEquals("NONE", inbodyWithMedia.reasonCode());
        verifyNoInteractions(fallback);
    }

    @Test
    void featureDisabledBlocksExerciseIdentifyByCode() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, false);

        WorkflowRoutingDecision decision = router.route(
                "Đây là bài gì?", true, fixedTimeContext(), defaultBudget(), List::of);
        assertEquals(WorkflowRoute.EXERCISE_IDENTIFY, decision.route());
        assertEquals(WorkflowCapabilityStatus.FEATURE_DISABLED, decision.capabilityStatus());
        assertEquals("WF_FEATURE_DISABLED", decision.reasonCode());
        assertEquals(0, decision.stepMetric().modelCalls());
        verifyNoInteractions(fallback);
    }

    @Test
    void controlledFallbackValidatesAllowlistTokensAndRespectsBudget() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true);
        AgentTimeContext tc = fixedTimeContext();

        // 1. Disallowed route (DRAFT_COMMAND) or forbidden tool (sql_exec) rejected by validator
        when(fallback.classify(anyString(), anyBoolean(), anyLong())).thenReturn(
                new FallbackClassification("DRAFT_COMMAND", List.of("sql_exec"), 40, 10, 50, 1, 0, null));
        WorkflowOperationBudget budget1 = defaultBudget();
        WorkflowRoutingDecision badFallback = router.route("làm giúp tôi", false, tc, budget1, List::of);
        assertEquals(WorkflowRoute.NEEDS_CLARIFICATION, badFallback.route());
        assertEquals("WF_VALIDATION_FAILED", badFallback.reasonCode());
        assertEquals(1, budget1.usedModelCalls());
        assertEquals(4, budget1.remainingModelCalls());

        // 2. Valid allowlisted fallback with null tokens does NOT fabricate 0
        when(fallback.classify(anyString(), anyBoolean(), anyLong())).thenReturn(
                new FallbackClassification("KNOWLEDGE_QUERY", List.of("search_knowledge"), null, null, null, 2, 1, null));
        WorkflowOperationBudget budget2 = defaultBudget();
        WorkflowRoutingDecision okFallback = router.route("câu ngắn mơ hồ", false, tc, budget2, List::of);
        assertEquals(WorkflowRoute.KNOWLEDGE_QUERY, okFallback.route());
        assertEquals(WorkflowCapabilityStatus.SUPPORTED, okFallback.capabilityStatus());
        var summary = budget2.toSummary(okFallback.route(), okFallback.resolutionMethod(), okFallback.capabilityStatus(), false, "NONE");
        assertEquals(1, summary.modelCalls());
        assertEquals(2, summary.providerAttempts());
        assertEquals(1, summary.retryCount());
        assertNull(summary.inputTokens());
        assertNull(summary.totalTokens());

        // 3. Exhausted budget never calls fallback
        WorkflowIntentFallbackClassifier noCallFallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter routerNoCall = new AgentWorkflowRouter(new AgentDateResolver(), noCallFallback, true);
        WorkflowOperationBudget exhausted = new WorkflowOperationBudget(0, 0, 0, 0, 1000L, System.nanoTime());
        assertFalse(exhausted.hasBudgetForModelCall(false));
        WorkflowRoutingDecision budgetExceeded = routerNoCall.route("câu ngắn mơ hồ", false, tc, exhausted, List::of);
        assertEquals("WF_BUDGET_EXCEEDED", budgetExceeded.reasonCode());
        verifyNoInteractions(noCallFallback);

        // 4. Budget tracks visionCalls strictly as subset of modelCalls and deadline never resets
        WorkflowOperationBudget b = defaultBudget();
        b.recordModelUsage(2, 1, 1, 0, 3, 1, 1, 100, 25, 125);
        assertEquals(2, b.usedModelCalls());
        assertEquals(1, b.usedVisionCalls());
        assertTrue(b.usedVisionCalls() <= b.usedModelCalls());
        assertEquals(0, b.remainingRetries());
        var summary4 = b.toSummary(WorkflowRoute.EXERCISE_IDENTIFY, ResolutionMethod.CODE, WorkflowCapabilityStatus.SUPPORTED, false, "NONE");
        assertNotNull(summary4);
        assertTrue(summary4.tokensComplete());
        assertEquals(1, summary4.visionAttempts());
        verify(fallback, org.mockito.Mockito.times(2)).classify(anyString(), anyBoolean(), anyLong());
    }

    @Test
    void budgetEnforcesZeroCallsZeroDeadlineRetriesAndPartialTokenCompleteness() {
        // 1. Partial token usage across multiple calls -> tokensComplete=false and totalTokens=null
        WorkflowOperationBudget partialBudget = defaultBudget();
        partialBudget.recordModelUsage(1, 0, 0, 0, 1, 0, 0, 40, 10, 50);
        partialBudget.recordModelUsage(1, 0, 0, 0, 1, 0, 0, null, null, null);
        var partialSummary = partialBudget.toSummary(
                WorkflowRoute.KNOWLEDGE_QUERY, ResolutionMethod.CODE, WorkflowCapabilityStatus.SUPPORTED, false, "NONE");
        assertFalse(partialSummary.tokensComplete());
        assertNull(partialSummary.inputTokens());
        assertNull(partialSummary.outputTokens());
        assertNull(partialSummary.totalTokens());

        // 2. remainingRetries decrements and 0 blocks retries
        WorkflowOperationBudget retryBudget = new WorkflowOperationBudget(5, 2, 4, 1, 5000L, System.nanoTime());
        assertEquals(1, retryBudget.remainingRetries());
        retryBudget.recordModelUsage(1, 0, 0, 0, 2, 0, 1, 10, 5, 15);
        assertEquals(0, retryBudget.remainingRetries());

        // 3. hasBudgetForModelCall returns false when remainingModelCalls=0 or remainingDeadlineMs=0
        WorkflowOperationBudget zeroCalls = new WorkflowOperationBudget(0, 1, 1, 1, 5000L, System.nanoTime());
        assertFalse(zeroCalls.hasBudgetForModelCall(false));
        assertFalse(zeroCalls.hasBudgetForModelCall(true));

        WorkflowOperationBudget zeroDeadline = new WorkflowOperationBudget(3, 1, 1, 1, 0L, System.nanoTime() - 1_000_000L);
        assertEquals(0L, zeroDeadline.remainingDeadlineMs());
        assertFalse(zeroDeadline.hasBudgetForModelCall(false));
        assertFalse(zeroDeadline.hasBudgetForModelCall(true));
    }

    @Test
    void routesNaturalSingleDayExercisePhrasesToPlanDayPatchAndNotPlanRangeOrBlocked() {
        WorkflowIntentFallbackClassifier fallback = mock(WorkflowIntentFallbackClassifier.class);
        AgentWorkflowRouter router = new AgentWorkflowRouter(new AgentDateResolver(), fallback, true);
        AgentTimeContext tc = fixedTimeContext();

        for (String msg : List.of(
                "Tôi muốn tập bài này trong ngày mai.",
                "Mai tôi tập bài này.",
                "Cho bài vừa rồi vào giáo án ngày mai.",
                "Tôi muốn tập lat pulldown vào thứ sáu."
        )) {
            WorkflowRoutingDecision dec = router.route(msg, false, tc, defaultBudget(), List::of);
            assertEquals(WorkflowRoute.PLAN_DAY_PATCH, dec.route(), "Expected PLAN_DAY_PATCH for: " + msg);
            assertEquals(AgentResolvedPeriod.Status.RESOLVED, dec.resolvedPeriod().status());
            assertEquals(1, dec.resolvedPeriod().totalDays());
        }

        WorkflowRoutingDecision noDate = router.route("Tôi muốn tập bài này", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.NEEDS_CLARIFICATION, noDate.route());
        assertEquals(WorkflowRoute.PLAN_DAY_PATCH, noDate.secondaryRoute());
        assertEquals("MISSING_TARGET_DATE", noDate.reasonCode());

        WorkflowRoutingDecision question = router.route(
                "Bài này tập ngày mai có phù hợp không?", false, tc, defaultBudget(), List::of);
        assertEquals(WorkflowRoute.KNOWLEDGE_QUERY, question.route());

        verifyNoInteractions(fallback);
    }
    @Test void structuredFallbackCannotAuthorizeActions() {
        String valid="""
                {"intent":"READ","scope":"PLAN","domain":"BOTH","slots":[],"confidence":0.95,
                 "evidence":"giúp","negated":false,"correction":false,"requiresClarification":false}
                """;
        for (var json:List.of(valid,"{",valid+valid,valid.replace("PLAN","BAD"),valid.replace("READ","CREATE"),
                valid.replace("0.95","0.4"),valid.replace("giúp","khác"),valid.replace("[]","[999]"),
                valid.replace("false","true"),valid.replace("{","{\"draftId\":1,"))) {
            StructuredIntentClassifier classifier=(text,remaining)->json;
            var router=new AgentWorkflowRouter(new AgentDateResolver(),classifier,true);
            var budget=defaultBudget();
            assertEquals(json.equals(valid)?WorkflowRoute.KNOWLEDGE_QUERY:WorkflowRoute.NEEDS_CLARIFICATION,
                    router.route("làm giúp tôi",false,fixedTimeContext(),budget,List::of).route());
            assertEquals(1,budget.usedModelCalls());
        }
        for (String phrase : List.of("giúp mình gỡ rối chút nhé", "mình cần bạn giúp một tay")) {
            var calls = new java.util.concurrent.atomic.AtomicInteger();
            StructuredIntentClassifier controlled = (text, remaining) -> {
                calls.incrementAndGet();
                return valid;
            };
            var router = new AgentWorkflowRouter(new AgentDateResolver(), controlled, true);
            assertEquals(WorkflowRoute.KNOWLEDGE_QUERY, router.route(phrase, false,
                    fixedTimeContext(), defaultBudget(), List::of).route());
            assertEquals(1, calls.get());
        }
        StructuredIntentClassifier slow=(text,remaining)->{
            try { new java.util.concurrent.CountDownLatch(1).await(); }
            catch (InterruptedException stopped) { Thread.currentThread().interrupt(); }
            return valid;
        };
        var deadline=new WorkflowOperationBudget(2,1,1,1,150L,System.nanoTime());
        assertEquals("WF_BUDGET_EXCEEDED",new AgentWorkflowRouter(new AgentDateResolver(),slow,true)
                .route("làm giúp tôi",false,fixedTimeContext(),deadline,List::of).reasonCode());
        StructuredIntentClassifier down=(text,remaining)->{throw new IllegalStateException();};
        assertEquals("WF_PROVIDER_ERROR",new AgentWorkflowRouter(new AgentDateResolver(),down,true)
                .route("làm giúp tôi",false,fixedTimeContext(),defaultBudget(),List::of).reasonCode());
    }

    @org.junit.jupiter.api.Test
    void recognizesMealFollowUpsWithoutReinterpretingSeparateRequests() {
        for (String message : java.util.List.of("lên cả thực đơn cho tôi đi tôi thích ăn thịt bò",
                "lập kèm thực đơn", "tạo luôn thực đơn", "lên thực đơn cho mình nữa"))
            org.assertj.core.api.Assertions.assertThat(AgentWorkflowRouter.requestsCompanionMeals(message)).as(message).isTrue();
        for (String message : java.util.List.of("đừng lên cả thực đơn", "lên thực đơn riêng",
                "tạo lịch tập và lên thực đơn", "tại sao phải lên thực đơn?"))
            org.assertj.core.api.Assertions.assertThat(AgentWorkflowRouter.requestsCompanionMeals(message)).as(message).isFalse();
    }
}
