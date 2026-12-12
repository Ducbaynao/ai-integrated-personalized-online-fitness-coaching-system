package com.fitnesscoaching.platform.modules.ai.application.service;
import org.junit.jupiter.api.Test;
import java.time.*;
import java.util.*;
import static org.assertj.core.api.Assertions.assertThat;

class PlanTimeTest {
    private final AgentDateResolver resolver = new AgentDateResolver();

    private AgentTimeContext clock(String instant, String zone) {
        Instant now=Instant.parse(instant);
        return new AgentTimeContext(now,zone,now.atZone(ZoneId.of(zone)).toLocalDate(),"MONDAY",now);
    }
    private final AgentTimeContext tc=clock("2026-12-12T05:00:00Z","Asia/Ho_Chi_Minh");

    @Test void ordinalsAreNotRecurringPreferences() {
        for (var phrase: List.of("chuyển buổi thứ ba sang 17h45", "đổi tuần thứ hai sang 18h",
                "tiếp tục thực đơn thứ hai", "ngày thứ tư cho tôi nghỉ")) {
            var parsed=PlanTime.parse(phrase,tc,resolver);
            assertThat(parsed.slots()).doesNotContainKeys("preferredWeekdays","unavailableWeekdays");
            assertThat(parsed.start()).isNull();
        }
        assertThat(PlanTime.parse("tập thứ ba",tc,resolver).slots())
                .containsEntry("preferredWeekdays",List.of("TUESDAY"));
        assertThat(PlanTime.parse("chuyển buổi thứ ba sang 17h45",tc,resolver).slots())
                .containsEntry("preferredTime","17:45");
    }

    @Test void consumesDisjointSpans() {
        var input=PlanTime.parse("Tập 5 buổi mỗi tuần, mỗi buổi 60 phút, bắt đầu từ thứ hai tuần sau và kéo dài 4 tuần.",tc,resolver);
        assertThat(input.days()).isEqualTo(28);
        assertThat(input.start()).isEqualTo("2026-12-14");
        assertThat(input.slots()).containsEntry("preferredDaysPerWeek",5).containsEntry("preferredSessionMinutes",60);
        assertThat(PlanTime.parse("Tạo giáo án 7 ngày",tc,resolver).slots()).doesNotContainKey("preferredDaysPerWeek");
        var month=PlanTime.parse("Tập 4 ngày mỗi tuần trong 1 tháng",tc,resolver);
        assertThat(month.months()).isEqualTo(1);
        assertThat(month.slots()).containsEntry("preferredDaysPerWeek",4);
        assertThat(month.question()).isNotNull();
        for (String text:List.of("hai tuần","mười bốn ngày","14 ngày cho tôi"))
            assertThat(PlanTime.parse(text,tc,resolver).days()).isEqualTo(14);
        assertThat(PlanTime.parse("mười ngày",tc,resolver).days()).isEqualTo(10);
        assertThat(PlanTime.parse("bắt đầu từ tuần sau",tc,resolver).start()).isEqualTo("2026-12-14");
        assertThat(PlanTime.parse("chủ nhật tuần này",tc,resolver).start()).isEqualTo("2026-12-13");
        assertThat(PlanTime.parse("thứ tư tuần tới",tc,resolver).start()).isEqualTo("2026-12-16");
        assertThat(PlanTime.parse("lúc 6 giờ tối",tc,resolver).slots()).containsEntry("preferredTime","18:00");
        assertThat(PlanReply.parse("Đổi giờ tập sang 18 giờ.",tc,resolver).values()).containsEntry("preferredTime","18:00");
        assertThat(PlanTime.parse("tập lúc 7h sáng",tc,resolver).slots()).containsEntry("preferredTime","07:00");
        for (String s:List.of("cuối tuần này","nửa tháng","100 ngày","0 tuần","999999999999999 tuần"))
            assertThat(PlanTime.parse(s,tc,resolver).question()).as(s).isNotNull();
    }

    @Test void localCalendarBoundaries() {
        var hcm=clock("2028-02-28T17:05:00Z","Asia/Ho_Chi_Minh");
        var ny=clock("2028-02-28T17:05:00Z","America/New_York");
        assertThat(PlanTime.parse("2 ngày",hcm,resolver).resolve(hcm,null).endExclusive()).isEqualTo("2028-03-02");
        assertThat(PlanTime.parse("2 ngày",ny,resolver).resolve(ny,null).endExclusive()).isEqualTo("2028-03-01");
        var year=clock("2026-12-31T09:00:00Z","UTC");
        assertThat(PlanTime.parse("từ mai",year,resolver).start()).isEqualTo("2027-01-01");
    }

    @Test void mergeOnlyExplicitValues() {
        var reply=PlanReply.parse("Tôi chỉ có thể tập ở nhà, có hai quả tạ 5kg, tập được 3 buổi mỗi tuần, mỗi buổi 45 phút.",tc,resolver);
        assertThat(reply.values()).containsEntry("trainingLocation","HOME").containsEntry("dumbbellQuantity",2)
                .containsEntry("weightPerDumbbellKg",new java.math.BigDecimal("5"))
                .containsEntry("preferredDaysPerWeek",3).containsEntry("preferredSessionMinutes",45)
                .doesNotContainKey("bodyweightOnly");
        assertThat(PlanReply.parse("Tôi không có máy cáp nhưng có ghế tập.",tc,resolver).values())
                .containsEntry("equipment",List.of("BENCH")).containsEntry("excludedEquipment",List.of("CABLE_MACHINE"));
        assertThat(PlanReply.parse("Tôi không ăn được hải sản",tc,resolver).question()).isNotNull();
        assertThat(PlanReply.parse("Tôi không thích hải sản",tc,resolver).values()).containsKey("foodRestrictions").doesNotContainKey("allergies");
        var prior=PlanReply.parse("Tôi dị ứng hải sản",tc,resolver).values();
        assertThat(PlanReply.merge(prior,PlanReply.parse("Tôi đau đầu gối khi squat",tc,resolver).values()))
                .containsKeys("allergies","limitations");
    }
}
