package com.fitnesscoaching.platform.modules.ai.application.service;
import org.junit.jupiter.api.Test;
import java.time.*;
import java.util.*;
import static org.assertj.core.api.Assertions.assertThat;

class PlanIntentTest {
    private final AgentDateResolver resolver = new AgentDateResolver();

    private AgentTimeContext clock(String instant, String zone) {
        Instant now=Instant.parse(instant);
        return new AgentTimeContext(now,zone,now.atZone(ZoneId.of(zone)).toLocalDate(),"MONDAY",now);
    }
    private final AgentTimeContext tc=clock("2026-12-12T05:00:00Z","Asia/Ho_Chi_Minh");

    @Test void equipmentNegationStaysWithItsSubject() {
        for (String text : java.util.List.of(
                "Tôi có tạ đơn. Tôi không có hạn chế vận động.",
                "Không có hạn chế vận động! Có tạ đơn",
                "Có tạ đơn\nkhông có hạn chế vận động",
                "Không có hạn chế vận động tôi có tạ đơn",
                "Có tạ đơn nhưng không có tạ đòn")) {
            var values=PlanReply.parse(text,tc,resolver).values();
            assertThat(values.get("equipment")).isEqualTo(java.util.List.of("DUMBBELL"));
            assertThat(values.getOrDefault("excludedEquipment",java.util.List.of()).toString()).doesNotContain("DUMBBELL");
        }
        var negative=PlanReply.parse("Không có tạ đơn. Có ghế tập.",tc,resolver).values();
        assertThat(negative).containsEntry("excludedEquipment",java.util.List.of("DUMBBELL"))
                .containsEntry("equipment",java.util.List.of("BENCH")).doesNotContainKey("noLimitations");
        var corrected=PlanReply.merge(negative,PlanReply.parse("Có tạ đơn",tc,resolver).values());
        assertThat(corrected.get("excludedEquipment")).isEqualTo(java.util.List.of());
        assertThat(PlanReply.parse("Có tạ đơn. Không có tạ đơn.",tc,resolver).question()).isNotNull();
    }

    @Test void weeklyPreferencesAreNotAnExerciseTarget() {
        for (String text : java.util.List.of("bận thứ 5, muốn tập 3 buổi mỗi tuần",
                "muốn tập 4 buổi/tuần tại nhà, trừ thứ hai", "muốn tập tại nhà, bận thứ tư"))
            assertThat(AgentWorkflowRouter.explicitDayPatch(text)).as(text).isFalse();
        assertThat(AgentWorkflowRouter.explicitDayPatch("thêm bài squat vào ngày mai")).isTrue();
        assertThat(AgentWorkflowRouter.explicitDayPatch("tôi muốn tập lat pulldown vào thứ sáu")).isTrue();
    }

    @Test void preserveExclusionsAndCountWithoutGuessingLoad() {
        var time=PlanTime.parse("3 buổi/tuần, trừ T3, T5 và CN",tc,resolver);
        assertThat(time.slots()).containsEntry("unavailableWeekdays", java.util.List.of("TUESDAY","THURSDAY","SUNDAY"))
                .doesNotContainKey("preferredWeekdays");
        for (String weight:java.util.List.of("2 quả tạ 5 kg","1 cặp tạ đơn, tổng 5 kg"))
            assertThat(PlanReply.parse(weight,tc,resolver).values()).containsEntry("dumbbellQuantity",2)
                    .doesNotContainKey("weightPerDumbbellKg");
        assertThat(PlanReply.parse("2 quả tạ đơn, mỗi quả 5 kg",tc,resolver).values())
                .containsEntry("weightPerDumbbellKg",java.math.BigDecimal.valueOf(5));
    }

    @Test void rejectWrongDaysOrFrequencyEvenIfProviderReportsSuccess() {
        var start=tc.localToday();
        var week=new java.util.LinkedHashMap<String,Object>();
        for (int i=0;i<7;i++) week.put(start.plusDays(i).toString(),
                java.util.Map.of("exercises",i%2==1 ? java.util.List.of("workout") : java.util.List.of()));
        assertThat(PlanSchedule.valid(week,java.util.Map.of("preferredDaysPerWeek",3))).isTrue();
        assertThat(PlanSchedule.valid(week,java.util.Map.of("preferredDaysPerWeek",4))).isFalse();
        assertThat(PlanSchedule.valid(week,java.util.Map.of("unavailableWeekdays",
                java.util.List.of(start.plusDays(1).getDayOfWeek().name())))).isFalse();
    }

    @Test void explicitCancellationOfPreviewDoesNotRestartPlanning() {
        String prompt = "Hủy yêu cầu lập giáo án, không lưu hay áp dụng.";
        var intent = PlanIntent.parse(prompt, tc, resolver);
        assertThat(intent.action()).isEqualTo(PlanIntent.Action.CANCEL);
        assertThat(intent.evidence()).isEqualTo(prompt);
        assertThat(intent.text()).isEqualTo("hủy giáo án này");
        assertThat(PlanIntent.parse("Đừng hủy yêu cầu lập giáo án", tc, resolver).action())
                .isNotEqualTo(PlanIntent.Action.CANCEL);
        assertThat(PlanIntent.parse("Hủy yêu cầu lập giáo án?", tc, resolver).action())
                .isNotEqualTo(PlanIntent.Action.CANCEL);
    }

    @Test void previewIsNotAStorageDecision() {
        for (String prompt : new String[]{
                "Gợi ý một lịch tập mẫu 3 buổi trong tuần, chỉ xem trước, không lưu hay áp dụng.",
                "Giáo án mới, chỉ xem trước lịch 3 buổi trong 1 tuần cho bản thân, không lưu hay áp dụng.",
                "Giáo án mới", "Tạo giáo án mới"}) {
            var intent = PlanIntent.parse(prompt,tc,resolver);
            assertThat(intent.action()).as(prompt).isEqualTo(PlanIntent.Action.CREATE);
            assertThat(intent.evidence()).isEqualTo(prompt);
            assertThat(AgentWorkflowRouter.createsPlan(intent.text())).isTrue();
        }
        assertThat(PlanIntent.parse("Không lưu",tc,resolver).action()).isNotEqualTo(PlanIntent.Action.CREATE);
        assertThat(PlanIntent.parse("Không tạo giáo án mới",tc,resolver).action()).isNotEqualTo(PlanIntent.Action.CREATE);
    }

    @Test void scopedTimeAndDecisions() {
        var local=PlanIntent.parse("Chuyển buổi đầu tiên sang 7 giờ sáng.",tc,resolver);
        assertThat(local.localEdit()).isTrue();
        assertThat(local.reply().values()).containsEntry("preferredTime","07:00");
        assertThat(PlanIntent.parse("Đổi tất cả buổi tập sang 7 giờ sáng.",tc,resolver).localEdit()).isFalse();
        assertThat(PlanIntent.parse("Không phải đổi giờ, lưu vào kho",tc,resolver).clarification()).isNotBlank();
        var full=PlanIntent.parse("Tạo giáo án giảm cân trong 2 tuần, bắt đầu từ thứ hai tuần sau, "
                +"tôi chỉ tập ở nhà và có hai quả tạ 5kg, 4b/tuan, mỗi buổi khoảng 45 phút.",tc,resolver);
        assertThat(full.domain()).isEqualTo(AgentWorkflowRouter.PlanContent.BOTH);
        assertThat(full.reply().time().days()).isEqualTo(14);
        assertThat(full.reply().time().start()).isEqualTo(LocalDate.of(2026,12,14));
        assertThat(full.reply().values()).containsEntry("preferredDaysPerWeek",4)
                .containsEntry("trainingLocation","HOME").containsEntry("dumbbellQuantity",2)
                .containsEntry("temporaryGoal","WEIGHT_LOSS").containsEntry("preferredSessionMinutes",45);
    }

    @Test void holdout() throws Exception {
        var mapper=new tools.jackson.databind.ObjectMapper();
        var results=new ArrayList<Map<String,Object>>();
        for (var row:mapper.readValue(getClass().getResourceAsStream("/conversation-m2.json"),Map[].class)) {
            var intent=PlanIntent.parse(row.get("text").toString(),tc,resolver);
            var slots=new LinkedHashMap<>(intent.reply().values());
            slots.put("days",intent.reply().time().days());
            slots.put("start",intent.reply().time().start());
            var expected=row.getOrDefault("slot","").toString().split("=");
            boolean pass=intent.action().name().equals(row.get("intent"))
                    && ("".equals(row.get("scope")) || intent.scope().name().equals(row.get("scope")))
                    && (expected.length==1 || expected[1].equals(String.valueOf(slots.get(expected[0]))));
            results.add(Map.of("case",row,"action",intent.action(),"scope",intent.scope(),"domain",intent.domain(),
                    "slots",slots,"pass",pass));
        }
        mapper.writeValue(new java.io.File(System.getProperty("m2-holdout.output","target/m2-holdout.json")),results);
        assertThat(results.stream().filter(x->Boolean.FALSE.equals(x.get("pass"))).toList()).isEmpty();
    }

    @Test void scopeRepliesStayBoundToAnExplicitChoice() {
        for (String reply : List.of("Chỉ tập thôi", "Mình chọn chỉ tập nhé!", "Tôi muốn chỉ tập thôi ạ",
                "chỉ tập, không cần thực đơn", "Chi tap")) {
            var choice = AgentWorkflowRouter.scopeChoice(PlanIntent.normalize(reply));
            assertThat(choice).contains(AgentWorkflowRouter.PlanContent.WORKOUT);
        }
        assertThat(AgentWorkflowRouter.scopeChoice("Tập kèm thực đơn nhé")).contains(AgentWorkflowRouter.PlanContent.BOTH);
        for (String reply : List.of("Chỉ tập tại nhà", "Chỉ tập được ba buổi", "Không chỉ tập",
                "Đừng chỉ tập", "Chỉ tập thôi?", "Hủy", "Chỉ tập rồi lưu", "Kỹ thuật squat là gì?")) {
            assertThat(AgentWorkflowRouter.scopeChoice(reply)).isEmpty();
        }
    }

    @Test void nestedGenerationCannotExtendTheTurn() {
        long start = System.nanoTime();
        var turn = new WorkflowRouterModels.WorkflowOperationBudget(5,1,8,1,40_000L,start);
        turn.limitDeadline(start,25_000L);
        assertThat(turn.totalDeadlineMs()).isEqualTo(25_000L);
        turn.limitDeadline(start,50_000L);
        assertThat(turn.totalDeadlineMs()).isEqualTo(25_000L);
        turn.limitDeadline(start,0L);
        assertThat(turn.hasBudgetForModelCall(false)).isFalse();
    }
}
