package com.fitnesscoaching.platform.modules.ai.application.service;
import java.time.*;
import java.util.*;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaPreview.Memory;

public class QaMergeChecks {
    static PlanIntent parse(String text){
        var now=Instant.parse("2026-12-13T04:00:00Z");
        var clock=new AgentTimeContext(now,"Asia/Ho_Chi_Minh",LocalDate.parse("2026-12-13"),"MONDAY",now);
        return PlanIntent.parse(text,clock,new AgentDateResolver());
    }
    static ContextInterpreter.Result semantic(String intent,String key,String value,boolean negative,List<String> bad){
        var facts=new ArrayList<ContextInterpreter.Fact>();
        if(key!=null)facts.add(new ContextInterpreter.Fact(key,value,"fixture","NORMALIZED",null,negative,false,"PROVIDER",true));
        var a=new ContextInterpreter.Answer("cv13-context-qa1",intent,"WORKOUT",intent,"PLAN","","PLAN",facts,
            List.of(),List.of(),List.of(),bad,List.of(),true,"cv13-r2",bad.isEmpty()?"VALID":"PARTIAL",false);
        return new ContextInterpreter.Result(key==null?Map.of():Map.of(key,List.of(value)),"PLAN","","NONE",a,0,0,0,0);
    }
    static void duration(String text,String days){
        var p=parse(text);
        var candidates=QaEvidence.candidates(p,ContextInterpreter.clean(text),true);
        System.out.println(p.reply().time()+" "+p.negation()+" "+candidates);
        assert Objects.equals(candidates.get("days"),days==null?null:List.of(days)):text+" "+candidates;
        System.out.println(text+" "+candidates);
    }
    static String merge(Memory m,String text,ContextInterpreter.Result result){
        return QaMerge.merge(m,parse(text),result,ContextInterpreter.clean(text));
    }
    public static void main(String[] args){
        duration("Lập kế hoạch tập trong 2 tuần.","14");
        duration("Xây dựng lịch tập 1 tháng.",null);
        duration("Cho mình chương trình tăng cơ 6 tuần.","42");
        duration("Tôi muốn tập đều 4 buổi trong 3 tuần.","21");
        duration("Mỗi buổi 45 phút trong 2 tuần.","14");
        duration("Tập buổi tối trong 5 tuần.","35");
        duration("Không phải 5 tuần, chỉ 3 tuần thôi.","21");
        duration("Chỉ đổi buổi thứ 5.",null);
        duration("Đổi ngày thứ 5 trong giáo án.",null);
        duration("Tôi đã nghỉ tập 5 tuần.",null);
        duration("Tôi mới tập được 5 tuần.",null);
        duration("Giữ nguyên giáo án 5 tuần hiện tại.",null);
        duration("Tập trong 15 tuần.",null);
        var m=new Memory();
        var none=semantic("CREATE",null,null,false,List.of());
        var partial=semantic("CREATE","goal","GAIN",false,List.of("window"));
        var phrase="Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.";
        var p=parse(phrase);
        assert p.action()==PlanIntent.Action.UPDATE;
        assert QaEvidence.decide(m,p,partial.answer(),ContextInterpreter.clean(phrase),false)==QaEvidence.Mode.CREATE;
        m.plan=UUID.randomUUID();
        assert QaEvidence.decide(m,p,partial.answer(),ContextInterpreter.clean(phrase),true)==QaEvidence.Mode.ASK;
        m.plan=null;
        m.creating=true;
        assert merge(m,phrase,partial)==null;
        m.domain="UNKNOWN";
        assert merge(m,"Tôi tập ở nhà.",none)==null && m.domain.equals("WORKOUT");
        assert merge(m,phrase,partial)==null;
        assert m.evidence.get("goal").reason().equals("MERGED");
        assert m.evidence.get("days").reason().equals("PARSER");
        assert m.semanticStatus.equals("PARTIAL");
        assert QaDialogue.render(m,"").contains("5 tuần");
        assert merge(m,"Không phải 5 tuần, chỉ 3 tuần thôi.",none)==null;
        assert m.fields.get("days").equals(List.of("21"));
        assert m.fields.get("frequency").equals(List.of("3"));
        assert "goal".equals(merge(m,"Tăng cơ",semantic("CREATE","goal","LOSS",false,List.of())));
        assert m.fields.get("goal").equals(List.of("GAIN"));
        m.confirmed.put("goal",List.of("GAIN"));
        assert "goal".equals(merge(m,"Giảm cân",none));
        assert m.fields.get("goal").equals(List.of("GAIN"));
        assert merge(m,"Tăng cơ",none)==null;
        assert "allergy".equals(merge(m,"Tôi dị ứng",semantic("INFORM",null,null,false,List.of("allergy"))));
        assert "allergy".equals(merge(m,"45 phút",none));
        assert merge(m,"Dị ứng trứng",semantic("INFORM","allergy","EGG",false,List.of()))==null;
        assert merge(m,"Không có tạ",semantic("INFORM","equipment","WEIGHTS",true,List.of()))==null;
        assert merge(m,"Tôi có tạ",none)==null && !m.fields.containsKey("equipment");
        assert merge(m,"Tôi muốn tập",semantic("INFORM","minutes","45",false,List.of()))==null;
        assert m.evidence.get("minutes").reason().equals("SEMANTIC");
        assert merge(m,"Tôi không tập được thứ tư.",none)==null;
        assert m.fields.get("busy").equals(List.of("WED"));
        m.forgetSelection();
        assert m.fields.isEmpty()&&m.confirmed.isEmpty()&&m.denied.isEmpty();
        assert QaDialogue.decide(new Memory())==QaDialogue.Need.GOAL;
        assert QaEvidence.cancel("huy") && !QaEvidence.cancel("khong huy");
        assert ContextInterpreter.wire(Map.of("date",List.of("2026-12-14"))).isEmpty();
        System.out.println("QA MERGE PASS");
    }
}
