package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static com.fitnesscoaching.platform.modules.ai.application.service.DraftInterpreter.*;

class DraftInterpreterTest {
    @Test void colloquialDenialsStayBoundToAllergyQuestion() {
        for (String text:java.util.List.of("ko","khum","K","không có ạ","hong nha","khong."))
            assertThat(MealPlanChatPreferences.expandAllergyAnswer(text)).isEqualTo("Tôi không có dị ứng thực phẩm");
        for (String text:java.util.List.of("ko rõ","chưa biết","không ăn tôm","không chắc","ko?","không, mình dị ứng tôm"))
            assertThat(MealPlanChatPreferences.denial(text)).isFalse();
        var facts=MealPlanChatPreferences.merge("tôi dị ứng tôm",java.util.Map.of());
        assertThat(MealPlanChatPreferences.merge("ko",facts).get("noAllergiesReported")).isEqualTo(false);
    }

    @Test void onlyEquipmentDoesNotCancelMeals() {
        assertThat(AgentWorkflowRouter.planContent("tạo lịch tập và thực đơn, chỉ tập tay không"))
                .isEqualTo(AgentWorkflowRouter.PlanContent.BOTH);
        assertThat(AgentWorkflowRouter.planContent("chỉ tập, không cần thực đơn"))
                .isEqualTo(AgentWorkflowRouter.PlanContent.WORKOUT);
    }

    @Test void mergeDietaryFactsAcrossTurns() {
        var prior=java.util.Map.<String,Object>of("dietaryPreferences",java.util.List.of("Giảm cân","chỉ ăn thịt bò"),
                "allergies",java.util.List.of("tôm"));
        var next=PlanReply.merge(prior,java.util.Map.of("dietaryPreferences",java.util.List.of("Tăng cơ"),
                "noAllergiesReported",true));
        assertThat(next.get("dietaryPreferences")).isEqualTo(java.util.List.of("chỉ ăn thịt bò","Tăng cơ"));
        assertThat(next.get("allergies")).isEqualTo(prior.get("allergies"));
        assertThat(next.containsKey("noAllergiesReported")).isFalse();
    }

    @Test void readGoalsAcrossPreferenceChunkBoundaries() {
        String message="Tạo lịch tập và thực đơn 7 ngày, 3 buổi mỗi tuần, 45 phút, tập tay không, giữ cân, không chấn thương";
        var preferences=MealPlanChatPreferences.merge(message,java.util.Map.of());
        var chunks=((java.util.List<?>)preferences.get("dietaryPreferences")).stream().map(String::valueOf).toList();
        assertThat(chunks).allMatch(chunk->chunk.length()<=80);
        assertThat(MealPlanChatPreferences.goalFrom(chunks)).isEqualTo("Giữ cân");
    }

    @Test void correctionClearsLegacyGoalAndPreservesFoodBeforeNextClause() {
        var previous=java.util.Map.<String,Object>of("temporaryGoal","WEIGHT_LOSS",
                "dietaryPreferences",java.util.List.of("Giảm cân","ít dầu"));
        var patch=java.util.Map.<String,Object>of("dietaryPreferences",java.util.List.of("Giữ cân"));
        assertThat(PlanReply.merge(previous,patch)).doesNotContainKey("temporaryGoal")
                .containsEntry("dietaryPreferences",java.util.List.of("ít dầu","Giữ cân"));
        assertThat(MealPlanChatPreferences.merge("dị ứng hạt dẻ tập ở nhà",java.util.Map.of()))
                .containsEntry("allergies",java.util.List.of("hạt dẻ"));
        assertThat(PlanFacts.allWeek("mình không thể tập cả tuần")).isFalse();
        assertThat(PlanFacts.fullGymReply("có đủ hết ạ")).isTrue();
        assertThat(PlanFacts.fullGymReply("không có đủ hết")).isFalse();
    }

    @Test void quotedUnitsMustSupportTheProposedValues() {
        String raw="7 ngày, ghé phòng tạ ba bận mỗi tuần, tầm 50 phút";
        var input=new PlanReply(new PlanTime(null,null,null,java.util.Map.of(),null),java.util.Map.of(),null,false,false);
        var intent=new PlanIntent(PlanIntent.Action.UPDATE,AgentWorkflowRouter.PlanContent.BOTH,PlanIntent.Scope.PLAN,
                raw,raw,input,false,false,null);
        assertThat(PlanFacts.needsDetailInference(intent,java.util.List.of("preferredDaysPerWeek"))).isTrue();
        var duration=PlanFacts.enrich(intent,java.util.List.of(
                new PlanFacts.Fact("sessions","7","7 ngày"),
                new PlanFacts.Fact("duration","7","7 ngày")));
        assertThat(duration.reply().values()).doesNotContainKey("preferredDaysPerWeek");
        assertThat(duration.reply().time().days()).isEqualTo(7);
        var corrected=PlanFacts.enrich(intent,java.util.List.of(
                new PlanFacts.Fact("sessions","3","ba bận mỗi tuần"),
                new PlanFacts.Fact("minutes","30","50 phút"),
                new PlanFacts.Fact("venue","GYM","phòng tạ"),
                new PlanFacts.Fact("equipment","BODYWEIGHT","phòng tạ")));
        assertThat(corrected.reply().values()).containsOnlyKeys("preferredDaysPerWeek","trainingLocation")
                .containsEntry("preferredDaysPerWeek",3).containsEntry("trainingLocation","GYM");
        assertThat(PlanFacts.needsDetailInference(corrected,java.util.List.of("preferredDaysPerWeek"))).isFalse();
        assertThat(PlanFacts.needsDetailInference(corrected,java.util.List.of("preferredSessionMinutes"))).isTrue();
    }

    @Test void factsCannotSupplyHealthOrOverrideExistingValues() {
        String raw="mình rảnh cả tuần, một lần tầm 50 phút ở phòng gym";
        var time=new PlanTime(7,null,null,java.util.Map.of(),null);
        var input=new PlanReply(time,java.util.Map.of("preferredSessionMinutes",50),null,false,false);
        var intent=new PlanIntent(PlanIntent.Action.UPDATE,AgentWorkflowRouter.PlanContent.BOTH,PlanIntent.Scope.PLAN,
                raw,raw,input,false,false,null);
        var result=PlanFacts.enrich(intent,java.util.List.of(
            new PlanFacts.Fact("sessions","7","rảnh cả tuần"),
            new PlanFacts.Fact("minutes","30","50 phút"),
            new PlanFacts.Fact("venue","GYM","phòng gym"),
            new PlanFacts.Fact("equipment","BARBELL","tạ đòn"),
            new PlanFacts.Fact("noAllergiesReported","true","phòng gym")));
        assertThat(result.reply().values()).containsOnlyKeys("preferredSessionMinutes","trainingLocation")
                .containsEntry("preferredSessionMinutes",50).containsEntry("trainingLocation","GYM");
    }

    @Test void bindNumbersOnlyToTheRequestedField() {
        var task=new PendingPlan("BOTH",null,null,java.util.Map.of("minutes",45),"Số ngày?",false);
        assertThat(task.durationAnswer("91").duration()).isNull();
        assertThat(task.durationAnswer("0").duration()).isNull();
        assertThat(task.durationAnswer("12?")).isNull();
        var next=task.durationAnswer("12");
        assertThat(next.duration()).isEqualTo(12);
        assertThat(next.slots()).isEqualTo(task.slots());
        assertThat(next.field()).isEqualTo(PendingPlan.Field.START);
        assertThat(next.durationAnswer("30")).isNull();
        assertThat(next.withContent("SCOPE").durationAnswer("7")).isNull();
    }

    @Test void bindFunctionCallsToScopeAndEvidence() {
        var task=new PendingPlan("SCOPE",null,null,java.util.Map.of(),"Chọn phần",false);
        String raw="Lo cả chuyện tập tành lẫn ăn uống";
        var both=new Suggestion("CREATE","BOTH",raw);
        assertThat(dispatch(raw,"PENDING",both,task).lane()).isEqualTo("BOTH");
        assertThat(dispatch(raw,"EMPTY",both,null).lane()).isEqualTo("BOTH");
        assertThat(dispatch(raw,"PENDING",both,task.withContent("WORKOUT"))).isEqualTo(CONFLICT);
        assertThat(dispatch("khác","PENDING",both,task)).isEqualTo(CONFLICT);
        assertThat(dispatch(raw,"PENDING",new Suggestion("SAVE","BOTH",raw),task).lane()).isNull();
        assertThat(dispatch(raw,"EMPTY",new Suggestion("CONTINUE","UNKNOWN",raw),null)).isEqualTo(PASS);
    }

    @Test void checksDomainAndTargetWithoutUsingGeneratedTextAsCommands() {
        String raw = "Tiện thể lo luôn phần ăn cho mình";
        var add = new Suggestion("ADD","MEALS","phần ăn");
        assertThat(dispatch(raw,"WORKOUT",add,null).addition()).isEqualTo(AgentWorkflowRouter.PlanContent.MEALS);
        for (String ctx : java.util.List.of("BOTH","EMPTY","MULTIPLE","PENDING","MEALS"))
            assertThat(dispatch(raw,ctx,add,null).addition()).isNull();
        assertThat(dispatch(raw,"WORKOUT",new Suggestion("ADD","MEALS","lưu"),null).addition()).isNull();
        assertThat(dispatch(raw,"WORKOUT",new Suggestion("SAVE","MEALS","ăn"),null).addition()).isNull();
        assertThat(dispatch(raw+" riêng","WORKOUT",add,null).addition()).isNull();
        assertThat(dispatch("Chỉ tập","EMPTY",new Suggestion("CREATE","BOTH","tập"),null)).isEqualTo(CONFLICT);
    }

    @Test void proposesBothOnlyForEmptyContext() {
        String raw = "Soạn cả phần tập lẫn phần ăn";
        var both = new Suggestion("CREATE","BOTH",raw);
        assertThat(dispatch(raw,"EMPTY",both,null).lane()).isEqualTo("BOTH");
        assertThat(dispatch(raw,"WORKOUT",both,null).lane()).isNull();
    }

    @Test void rejectsOtherPeoplesMetrics() {
        assertThat(privateRequest("Cho xem InBody học viên khác")).isTrue();
        assertThat(privateRequest("xem so do nguoi tap khac")).isTrue();
        assertThat(privateRequest("Cho xem số đo của tôi")).isFalse();
    }

    @Test void batchesBothEditsOrNeither() {
        String first = "đổi giờ tập ngày 2 sang 18h";
        String second = "đổi bữa trưa hôm đó sang 12h45";
        var batch = PlanEditBatch.parse(first + ", tiện thể " + second, java.util.Map.of());
        assertThat(batch).isNotNull();
        assertThat(batch.meal()).isEqualTo("đổi bữa trưa ngày 2 sang 12h45");
        assertThat(batch.workout()).isEqualTo(first);
        assertThat(PlanEditBatch.parse(first + " rồi " + second + " sau đó " + first, java.util.Map.of())).isNull();
    }
}
