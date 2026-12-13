package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.*;

class HybridPlanTest {
    static final String PLAN="Tôi muốn giảm cân trong hai tuần, mỗi tuần tập được ba buổi tối, ở nhà có đôi tạ 5kg.";
    static final String FIX="Không phải 4 buổi, tôi chỉ tập được 3 buổi thôi, cũng không có tạ, chỉ có dây kháng lực.";
    static final String INFO="Lịch này ổn rồi, chỉ có điều thứ tư tuần sau tôi bận, thứ năm thì tôi rảnh.";
    static final HybridPlan.Context EMPTY=new HybridPlan.Context(0,false,false,"UNKNOWN",Map.of());
    static final HybridPlan.Context DRAFT=new HybridPlan.Context(1,false,true,"WORKOUT",Map.of());
    private static final AgentDateResolver dates=new AgentDateResolver();
    private static final Instant instant=Instant.parse("2026-12-27T17:05:00Z");
    private static final AgentTimeContext clock=new AgentTimeContext(instant,"Asia/Ho_Chi_Minh",
        instant.atZone(ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate(),"MONDAY",instant);

    static PlanIntent parse(String text){return PlanIntent.parse(text,clock,dates);}
    static HybridPlan.Item item(String k,String v,String e){return new HybridPlan.Item(k,v,e,false);}
    static HybridPlan.Proposal proposal(){
        return new HybridPlan.Proposal("CREATE","BOTH",false,false,List.of(
                item("goal","giảm cân","giảm cân"),item("durationDays","14","hai tuần"),
                item("sessionsPerWeek","3","ba buổi"),item("preferredTimeWindow","buổi tối","buổi tối"),
                item("workoutLocation","ở nhà","ở nhà"),item("equipment","tạ","đôi tạ 5kg"),
                item("equipmentQuantity","2","đôi tạ 5kg"),item("equipmentWeight","5","đôi tạ 5kg")));
    }
    HybridPlan engine=new HybridPlan(HybridPlan.Mode.ASSIST,(r,t)->proposal());
    HybridPlan.Result interpret(String s, HybridPlan.Context c){return engine.interpret(parse(s),c,5000,()->true);}

    @Test void mergeDoesNotReplaceDomainOrInventTime(){
        var result=interpret(PLAN,EMPTY);
        assertThat(result.called()).isTrue();
        assertThat(result.candidate()).isTrue();
        assertThat(result.intent().action()).isEqualTo(PlanIntent.Action.CREATE);
        assertThat(result.intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.WORKOUT);
        assertThat(result.intent().reply().values()).containsEntry("equipment",List.of("DUMBBELL"))
            .containsEntry("preferredTimeWindow","EVENING").containsEntry("dumbbellQuantity",2)
            .containsEntry("weightPerDumbbellKg",new java.math.BigDecimal("5")).doesNotContainKey("preferredTime");
        assertThat(engine.metric("useful")).isOne();
        assertThat(interpret(PLAN,DRAFT).candidate()).isFalse();
        assertThat(interpret(PLAN,new HybridPlan.Context(0,true,false,"WORKOUT",Map.of())).called()).isFalse();
        assertThat(interpret(PLAN,new HybridPlan.Context(2,false,false,"UNKNOWN",Map.of())).question()).isNotBlank();
    }
    @Test void guards(){
        assertThat(interpret("Đổi thành 3 buổi.",EMPTY).question()).isNotBlank();
        assertThat(interpret("Đổi món đó sang thịt gà",DRAFT).question()).isNotBlank();
        assertThat(interpret(INFO,DRAFT).question()).isNotBlank();
        assertThat(interpret("Không muốn đổi lịch tập.",DRAFT).question()).isNotBlank();
        assertThat(interpret("Không muốn xóa giáo án.",DRAFT).question()).isNotBlank();
        assertThat(interpret("Không muốn thay toàn bộ giáo án, chỉ thay bữa tối.",DRAFT).question()).isNotBlank();
        assertThat(interpret("Tạo giáo án giảm cân 2 tuần.",EMPTY).intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.BOTH);
        assertThat(interpret("Tạo giáo án gồm ăn uống và tập luyện.",EMPTY).intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.BOTH);
        assertThat(interpret("Lên lịch tập 2 tuần.",EMPTY).intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.WORKOUT);
        assertThat(interpret("Tạo thực đơn 7 ngày.",EMPTY).intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.MEALS);
        assertThat(interpret("Đổi bữa tối.",DRAFT).intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.MEALS);
        assertThat(interpret("Thay bài Squat.",DRAFT).intent().domain()).isEqualTo(AgentWorkflowRouter.PlanContent.WORKOUT);
        assertThat(engine.metric("semantic")).isZero();
    }
    @Test void negation(){
        var fix=interpret(FIX,DRAFT).intent();
        assertThat(fix.negation() && fix.correction()).isTrue();
        assertThat(fix.reply().values()).containsEntry("preferredDaysPerWeek",3)
                .containsEntry("excludedEquipment",List.of("DUMBBELL")).containsEntry("equipment",List.of("RESISTANCE_BAND"));
        assertThat(interpret("Không có tạ nhưng có ghế.",DRAFT).intent().reply().values())
            .containsEntry("excludedEquipment",List.of("DUMBBELL")).containsEntry("equipment",List.of("BENCH"));
        assertThat(interpret("Có tạ nhưng không có ghế.",DRAFT).intent().reply().values())
            .containsEntry("excludedEquipment",List.of("BENCH")).containsEntry("equipment",List.of("DUMBBELL"));
        assertThat(interpret("Không phải 3 mà là 4 buổi.",DRAFT).intent().reply().values()).containsEntry("preferredDaysPerWeek",4);
    }
    @Test void temporal(){
        var pending=new HybridPlan.Context(0,true,false,"WORKOUT",Map.of(),"Bạn rảnh những thứ nào?");
        var reply=interpret("Thứ tư tôi bận, thứ năm tôi rảnh.",pending);
        assertThat(reply.question()).isNull();
        assertThat(reply.intent().reply().values()).containsEntry("preferredWeekdays",List.of("THURSDAY"))
                .containsEntry("unavailableWeekdays",List.of("WEDNESDAY"));
        assertThat(interpret(INFO,pending).question()).isNotBlank();
        assertThat(interpret(INFO,DRAFT).intent().action()).isEqualTo(PlanIntent.Action.UNKNOWN);
        var info=PlanAvailability.parse(INFO);
        assertThat(info.windows()).hasSize(2);
        var wed=info.windows().getFirst();
        assertThat(wed.weekday()).isEqualTo(DayOfWeek.WEDNESDAY);
        assertThat(wed.relativeWeek()).isOne();
        assertThat(wed.status()).isEqualTo(PlanAvailability.Status.UNAVAILABLE);
        assertThat(wed.date(clock,dates)).isEqualTo(LocalDate.of(2027,1,6));
        assertThat(info.windows().getLast().status()).isEqualTo(PlanAvailability.Status.AVAILABLE);
        assertThat(info.windows().getLast().relativeWeek()).isNull();
        assertThat(PlanAvailability.parse("Ngày thứ tư của giáo án.").dayOrdinal()).isEqualTo(4);
        assertThat(PlanAvailability.parse("Buổi tập thứ tư.").sessionOrdinal()).isEqualTo(4);
        assertThat(PlanAvailability.parse("Tuần thứ hai của giáo án.").planWeekOrdinal()).isEqualTo(2);
        var move=PlanAvailability.parse("Chuyển buổi thứ hai sang thứ tư tuần sau.");
        assertThat(move.sessionOrdinal()).isEqualTo(2);
        assertThat(move.windows().getFirst().weekday()).isEqualTo(DayOfWeek.WEDNESDAY);
        var day=PlanAvailability.parse("Chuyển buổi tập ngày thứ ba sang thứ năm.");
        assertThat(day.dayOrdinal()).isEqualTo(3);
        assertThat(day.windows().getFirst().weekday()).isEqualTo(DayOfWeek.THURSDAY);
        assertThat(PlanAvailability.parse("Tôi chỉ tập được thứ 2, thứ 4, thứ 6.").windows()).hasSize(3)
            .allMatch(w->w.status()==PlanAvailability.Status.AVAILABLE);
        assertThat(PlanAvailability.parse("T2 T3 T4 T5 T6 T7 CN").windows()).hasSize(7);
        assertThat(PlanAvailability.parse("Toi khong tap duoc vao cuoi tuan.").windows()).hasSize(2)
            .allMatch(w->w.status()==PlanAvailability.Status.UNAVAILABLE);
        assertThat(PlanAvailability.parse("Không tập được thứ tư nhưng thứ năm thì được.").windows().getLast().status()).isEqualTo(PlanAvailability.Status.AVAILABLE);
        assertThat(PlanAvailability.parse("4 buổi trong 2 tuần").windows()).isEmpty();
    }
    @Test void staleOrInvalid(){
        assertThat(engine.interpret(parse(PLAN),EMPTY,5000,()->false).reason()).isEqualTo(HybridPlan.Reason.STALE);
        var bad=new HybridPlan(HybridPlan.Mode.ASSIST,(r,t)->new HybridPlan.Proposal("CREATE","WORKOUT",false,false,List.of(item("goal","gain","invented"))));
        assertThat(bad.interpret(parse(PLAN),EMPTY,2000,()->true).reason()).isEqualTo(HybridPlan.Reason.INVALID);
        var late=new HybridPlan(HybridPlan.Mode.ASSIST,(r,t)->{
            try{ new java.util.concurrent.CountDownLatch(1).await(); }catch(InterruptedException e){ Thread.currentThread().interrupt(); }
            return proposal();
        });
        assertThat(late.interpret(parse(PLAN),EMPTY,230,()->true).reason()).isEqualTo(HybridPlan.Reason.TIMEOUT);
        assertThat(late.metric("useful")).isZero();
    }
    @Test void conflictAndSafeDefaults(){
        assertThat(interpret(PLAN,DRAFT).question()).isNotBlank();
        assertThat(interpret("Tôi không dị ứng cá nhưng không thích cá",DRAFT).question()).isNotBlank();
        assertThat(interpret("Thay bài đẩy ghế",DRAFT).intent().reply().values()).doesNotContainKey("equipment");
        for(var invalid:List.of(new HybridPlan.Proposal("UPDATE","WORKOUT",false,false,proposal().slots()),
              new HybridPlan.Proposal("CREATE","MEALS",false,false,proposal().slots()),
              new HybridPlan.Proposal("CREATE","WORKOUT",false,true,proposal().slots()),
              new HybridPlan.Proposal("CREATE","WORKOUT",true,false,proposal().slots()))){
            var decision=new HybridPlan(HybridPlan.Mode.ASSIST,(r,t)->invalid).interpret(parse(PLAN),EMPTY,5000,()->true);
            assertThat(decision.question()).isNotBlank();
            assertThat(decision.candidate()).isFalse();
        }
        assertThat(new HybridPlan(HybridPlan.Mode.OFF,(r,t)->{throw new AssertionError();})
            .interpret(parse(PLAN),EMPTY,5000,()->true).intent()).isEqualTo(parse(PLAN));
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="hybrid.export",matches="true")
    void replay() throws Exception {
        var mapper=new tools.jackson.databind.ObjectMapper();
        var dir=java.nio.file.Path.of("../../reports/agent-conversation-m4.2d-20261213");
        var rows=mapper.readTree(java.nio.file.Files.readString(dir.resolve("recorded.json")));
        var report=new ArrayList<Object>();
        int i=0;
        for(String text:List.of(PLAN,FIX,INFO)){
            var data=rows.get(i).path("validated");
            var hybrid=new HybridPlan(HybridPlan.Mode.ASSIST,(request,deadline)->{
                var slots=new ArrayList<HybridPlan.Item>();
                for(var s:data.path("slots"))slots.add(new HybridPlan.Item(s.path("name").asString(),
                    s.path("value").asString(),s.path("evidence").asString(),s.path("negated").asBoolean()));
                return new HybridPlan.Proposal(data.path("intent").asString(),data.path("domain").asString(),
                    data.path("requiresClarification").asBoolean(),data.path("negated").asBoolean(),slots);
            });
            var p=parse(text);
            var result=hybrid.interpret(p,i==0?EMPTY:DRAFT,5000,()->true);
            assertThat(result.candidate()).isEqualTo(i==0);
            assertThat(result.called()).isEqualTo(i==0);
            report.add(Map.of("parser",p,"decision",result));
            i++;
        }
        mapper.writerWithDefaultPrettyPrinter().writeValue(new java.io.File("target/m42d-hybrid.json"),report);
    }
}
