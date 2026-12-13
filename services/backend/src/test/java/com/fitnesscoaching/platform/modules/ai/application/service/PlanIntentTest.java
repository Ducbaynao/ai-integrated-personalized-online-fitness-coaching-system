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
}
