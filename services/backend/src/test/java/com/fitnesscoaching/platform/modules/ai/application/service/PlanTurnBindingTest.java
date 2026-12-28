package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class PlanTurnBindingTest {
    private final AgentTimeContext clock = new AgentTimeContext(Instant.parse("2026-12-21T06:00:00Z"), "Asia/Ho_Chi_Minh",
            LocalDate.of(2026,12,21), "MONDAY", Instant.parse("2026-12-21T06:00:00Z"));
    private final AgentDateResolver resolver = new AgentDateResolver();
    private final PlanTurn.Decision create = new PlanTurn.Decision("CREATE", "BOTH",
            List.of("WORKOUT", "MEALS"), List.of(), "OK");

    @Test void graphChoosesBothEvenWhenLegacyRouterDoesNotRecognizeTheVerb() {
        var raw = "Lo cho mình cả ăn lẫn tập 19 ngày từ ngày mai, mỗi tuần 3 buổi, mỗi buổi 45 phút";
        var intent = PlanTurnBinding.intent(raw, clock, resolver, create);
        var plan = PlanTurnBinding.bind(create, intent, null);
        assertThat(plan.content()).isEqualTo("BOTH");
        assertThat(plan.duration()).isEqualTo(19);
        assertThat(plan.start()).isEqualTo(LocalDate.of(2026,12,22));
        assertThat(plan.slots()).containsEntry("preferredSessionMinutes",45);
        assertThat(plan.waitingFor()).isNull();
    }

    @Test void addKeepsOriginalMeaningAndDoesNotStartASecondDraft() {
        var add = new PlanTurn.Decision("ADD","MEALS",List.of("MEALS"),List.of(),"OK");
        var intent = PlanTurnBinding.intent("lên thêm thực đơn",clock,resolver,add);
        assertThat(intent.text()).isEqualTo("lên thêm thực đơn");
        assertThat(intent.action()).isEqualTo(PlanIntent.Action.UPDATE);
        assertThat(PlanTurnBinding.bind(add,intent,null)).isNull();
    }

    @Test void workoutDurationBelongsToNewQuestionNotOlderMealDraft() {
        var plan = new PendingPlan("WORKOUT", null, null, Map.of(), "Bao nhiêu ngày?", false);
        var answer = PlanIntent.parse("2 tuần", clock, resolver);
        assertThat(plan.acceptsCalendarReply(answer, "NUTRITION_MEAL_PLAN")).isTrue();
        assertThat(plan.transition(answer, true).duration()).isEqualTo(14);
        assertThat(plan.acceptsCalendarReply(answer, "PLAN_RANGE_CREATE")).isFalse();
        assertThat(plan.acceptsCalendarReply(PlanIntent.parse("hủy", clock, resolver), "NUTRITION_MEAL_PLAN")).isFalse();
        assertThat(plan.withContent("MEALS").acceptsCalendarReply(answer, "PLAN_RANGE_CREATE")).isTrue();
    }

    @Test void shortAnswerOnlyFillsTheRequestedField() {
        var question = new PendingPlan("BOTH",null,null,Map.of("preferredSessionMinutes",45),"duration",false);
        var state = PlanTurnBinding.State.from(0,null,question);
        assertThat(state.pendingScope()).isEqualTo("BOTH");
        assertThat(state.missing()).containsExactly("DURATION");
        var answer = new PlanTurn.Decision("CONTINUE","BOTH",create.tasks(),List.of(),"OK");
        var days = PlanTurnBinding.bind(answer,PlanTurnBinding.intent("14",clock,resolver,answer),question);
        assertThat(days.duration()).isEqualTo(14);
        assertThat(days.waitingFor()).contains("bắt đầu");
        var finalPlan = PlanTurnBinding.bind(answer,PlanTurnBinding.intent("ngày mai",clock,resolver,answer),days);
        assertThat(finalPlan.slots()).containsEntry("preferredSessionMinutes",45);
        assertThat(finalPlan.content()).isEqualTo("BOTH");
        assertThat(finalPlan.start()).isEqualTo(LocalDate.of(2026,12,22));
    }

    @Test void oldRouterIsPreservedWhenGraphIsDisabled() {
        var text = "lên thêm thực đơn";
        assertThat(PlanTurnBinding.intent(text,clock,resolver,null))
                .isEqualTo(PlanIntent.parse(text,clock,resolver));
    }

    @Test void unresolvedDurationDoesNotDefaultToAWholePlan() {
        var intent = PlanTurnBinding.intent("Lo cho mình cả ăn lẫn tập",clock,resolver,create);
        assertThat(PlanTurnBinding.bind(create,intent,null).waitingFor()).contains("bao nhiêu ngày");
    }

    @Test void unmeteredTurnReservesItsWorstCaseButDoesNotInventUsage() {
        var b = new WorkflowRouterModels.WorkflowOperationBudget(5, 1, 8, 1, 30000, System.nanoTime());
        b.recordUnmeteredTurn();
        assertThat(b.tokensComplete()).isFalse();
        assertThat(b.hasOutputBound()).isTrue();
        assertThat(b.outputAllowance(1000)).isEqualTo(744);
        assertThat(b.remainingModelCalls()).isEqualTo(4);
        b.recordModelUsage(1,0,0,0,1,0,200,300,500);
        assertThat(b.outputAllowance(1000)).isEqualTo(444);
        assertThat(b.toSummary(null,null,null,false,"NONE").totalTokens()).isNull();
        b.recordModelUsage(1,0,0,0,1,0,null,null,null);
        assertThat(b.hasOutputBound()).isFalse();
        assertThat(b.outputAllowance(100)).isZero();
    }
}
