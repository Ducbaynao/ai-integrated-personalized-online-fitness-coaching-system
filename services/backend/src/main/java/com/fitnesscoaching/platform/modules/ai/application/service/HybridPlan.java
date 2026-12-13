package com.fitnesscoaching.platform.modules.ai.application.service;

import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.LongAdder;
import java.util.function.BooleanSupplier;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/** Bounded proposal only. No repository, workflow command or model-selected identity. */
@Component
@Profile("semantic-qa")
final class HybridPlan {
    enum Mode { OFF, SHADOW, ASSIST }
    enum Reason { DIRECT, UPDATE_WITHOUT_TARGET, MULTIPLE_TARGETS, AVAILABILITY_WITHOUT_ACTION,
        UNRESOLVED_REFERENCE, AMBIGUOUS_SCOPE, NEGATED_ACTION, UNMAPPED_EVIDENCE,
        INCOMPLETE_SLOTS, CONTEXT_CONFLICT, TIMEOUT, INVALID, STALE, NO_BUDGET }
    record Context(int drafts, boolean pending, boolean ready, String domain, Map<String,Object> confirmed, String waitingFor) {
        Context(int drafts,boolean pending,boolean ready,String domain,Map<String,Object> confirmed){
            this(drafts,pending,ready,domain,confirmed,null);
        }
        boolean empty(){return drafts==0 && !pending;}
    }
    record Request(String version,String message,boolean pending,String domain) {}
    record Proposal(String intent,String domain,boolean clarification,boolean negated,List<Item> slots) {}
    record Item(String name,String value,String evidence,boolean negated) {}
    interface Provider { Proposal analyze(Request request, long deadline); }
    record Fact(String key,Object value,String source,String evidence,boolean negated,boolean correction,String status){}
    record Result(PlanIntent intent,Reason reason,boolean candidate,String question,List<Fact> facts,
                  PlanAvailability availability,boolean called) {}
    private static final Pattern PAIR=Pattern.compile("(?U)\\b(?:đôi|hai|2) (?:quả )?tạ(?: đơn)? *(\\d{1,3}(?:[.,]\\d{1,2})?) *kg\\b");
    private static final Pattern WINDOW=Pattern.compile("(?U)\\bbuổi (sáng|trưa|chiều|tối)\\b");
    private static final Pattern SENSITIVE=Pattern.compile("(?iu)\\d{7}|@|https?:|bệnh|đau|dị ứng|chấn thương|inbody|mật khẩu|token|thuốc|địa chỉ|số điện thoại");
    final Mode mode;
    private final Provider provider;
    private final Map<String,LongAdder> counters=new ConcurrentHashMap<>();

    HybridPlan(@Value("${ai.workflow.hybrid-mode:OFF}") Mode mode,Provider provider){
        this.mode=mode;
        this.provider=provider;
    }
    private void count(String name,long n){ counters.computeIfAbsent(name,k->new LongAdder()).add(n); }
    long metric(String name){return counters.getOrDefault(name,new LongAdder()).sum();}
    Result interpret(PlanIntent p,Context ctx,long remaining,BooleanSupplier current) {
        long started=System.nanoTime();
        Result result=decide(p,ctx,remaining,current);
        org.slf4j.LoggerFactory.getLogger(HybridPlan.class).debug(
            "hybrid mode={} trigger={} called={} candidate={} elapsedMs={}",mode,result.reason(),result.called(),result.candidate(),(System.nanoTime()-started)/1_000_000);
        count("turns",1);
        count(result.reason().name(),1);
        count(result.called()?"semantic":"parser",1);
        if(result.question()!=null) count("ask",1);
        if(result.facts().stream().anyMatch(x->x.source().equals("semantic")&&x.status().equals("accepted")))count("useful",1);
        count("latencyNanos",System.nanoTime()-started);
        return result;
    }

    private Result decide(PlanIntent p,Context ctx,long remaining,BooleanSupplier current){
        var raw=p.evidence();
        String s=raw.toLowerCase(Locale.ROOT).strip();
        var calendar=PlanAvailability.parse(raw);
        var facts=new ArrayList<Fact>();
        var patch=new LinkedHashMap<>(p.reply().values());
        boolean create=p.action()==PlanIntent.Action.CREATE;
        boolean edit=p.action()==PlanIntent.Action.UPDATE;
        boolean explicitNew=create && s.matches(".*(?:khác|mới|tạo thêm|lập thêm).*");
        if(mode==Mode.OFF || p.action()==PlanIntent.Action.READ || p.action()==PlanIntent.Action.CANCEL ||
                p.action()==PlanIntent.Action.RESUME || s.endsWith("?") || p.reply().retry())
            return new Result(p,Reason.DIRECT,false,null,List.of(),calendar,false);
        String question=null;
        Reason reason=Reason.DIRECT;
        if(s.matches("(?s).*(?:không muốn|đừng|không cần) (?:đổi|thay|chuyển|xóa|lưu|áp dụng).*")){
            question=s.contains("chỉ thay")?"Bạn muốn thay riêng phần nào, vào ngày nào?":"Bạn muốn giữ nguyên kế hoạch phải không?";
            reason=Reason.NEGATED_ACTION;
        }else if(calendar.statement() && !create){
            reason=Reason.AVAILABILITY_WITHOUT_ACTION;
            boolean answering=ctx.pending() && ctx.drafts()==0 && ctx.waitingFor()!=null
                    && PlanAvailability.fold(ctx.waitingFor()).matches("(?s).*(?:ranh|thu nao|ngay nao co the tap|lich ban).*");
            var days=new LinkedHashMap<String,Object>();
            boolean recurring=answering && !calendar.windows().isEmpty()
                    && calendar.windows().stream().allMatch(w->w.status()!=PlanAvailability.Status.UNKNOWN && w.relativeWeek()==null);
            if(recurring){
                for(var status:List.of(PlanAvailability.Status.AVAILABLE,PlanAvailability.Status.UNAVAILABLE)){
                    var values=calendar.windows().stream().filter(w->w.status()==status).map(w->w.weekday().name()).distinct().toList();
                    if(!values.isEmpty())days.put(status==PlanAvailability.Status.AVAILABLE?"preferredWeekdays":"unavailableWeekdays",values);
                }
                recurring=Collections.disjoint((List<?>)days.getOrDefault("preferredWeekdays",List.of()),
                        (List<?>)days.getOrDefault("unavailableWeekdays",List.of()))
                    && days.entrySet().stream().noneMatch(e->ctx.confirmed().containsKey(e.getKey())&&!Objects.equals(ctx.confirmed().get(e.getKey()),e.getValue()));
            }
            for(var w:calendar.windows())facts.add(new Fact("availability",w,"parser",w.evidence(),
                    w.status()==PlanAvailability.Status.UNAVAILABLE,false,recurring?"accepted":"proposed"));
            question=recurring?null:"Bạn muốn ghi nhận thời gian rảnh hay điều chỉnh buổi tập nào?";
            var reply=new PlanReply(new PlanTime(null,null,null,Map.of(),null),recurring?Map.copyOf(days):Map.of(),null,false,false);
            var info=new PlanIntent(recurring?PlanIntent.Action.UPDATE:PlanIntent.Action.UNKNOWN,p.domain(),PlanIntent.Scope.PLAN,
                    p.text(),raw,reply,p.negation(),false,question);
            return new Result(info,reason,false,question,facts,calendar,false);
        }else if((edit||create) && ctx.drafts()>1 && !explicitNew){
            reason=Reason.MULTIPLE_TARGETS;
            question="Bạn muốn tiếp tục giáo án nào?";
        }else if(s.matches(".*(?:món đó|cái đó|bài kia|món vừa rồi).*")){
            reason=Reason.UNRESOLVED_REFERENCE;
            question="Bạn muốn chỉnh mục nào vào ngày nào?";
        }
        if(question==null && s.contains("không dị ứng") && s.contains("không thích")){
            reason=Reason.CONTEXT_CONFLICT;
            question="Bạn muốn tránh món nào theo sở thích và giữ nguyên thông tin dị ứng hiện tại?";
        }
        if(question==null && ctx.ready() && edit && s.contains("muốn") && patch.containsKey("temporaryGoal")
                && !s.matches("(?s).*(?:đổi|thay|sửa|chỉnh).*")){
            reason=Reason.CONTEXT_CONFLICT;
            question="Bạn muốn chỉnh giáo án hiện tại hay tạo giáo án mới?";
        }
        normalizeEquipment(s,patch);
        var time=p.reply().time();
        boolean wantsPlan=ctx.empty() && edit && p.clarification()==null
                && s.matches("(?s).*(?:muốn|cần|giúp|cho tôi|cho mình).*")
                && !p.negation() && !s.matches("(?s).*(?:đổi|sửa|chuyển|thay|hủy|lưu|áp dụng|xóa|ghi nhận|bài này).*")
                && time.days()!=null && patch.containsKey("temporaryGoal") && patch.containsKey("preferredDaysPerWeek");
        if(question==null && ctx.empty() && edit && !wantsPlan && (p.reply().relevant() || p.localEdit() || s.matches(".*(?:đổi|thay|chuyển|sửa).*"))){
            reason=Reason.UPDATE_WITHOUT_TARGET;
            question="Bạn muốn điều chỉnh giáo án nào?";
        }
        if(question==null && calendar.explicitMove() && (calendar.dayOrdinal()!=null || calendar.sessionOrdinal()!=null) && !calendar.windows().isEmpty()){
            reason=Reason.AMBIGUOUS_SCOPE;
            question="Bạn muốn chuyển buổi nào sang ngày cụ thể nào?";
        }
        if(question==null && ctx.ready() && edit && !p.localEdit() && !p.correction() && !s.matches(".*(?:đổi|sửa|thay|chuyển|dời|thêm|bớt|tăng|giảm|bỏ).*")
                && patch.entrySet().stream().anyMatch(e->ctx.confirmed().containsKey(e.getKey())&&!Objects.equals(e.getValue(),ctx.confirmed().get(e.getKey())))){
            reason=Reason.CONTEXT_CONFLICT;
            question="Bạn muốn thay thông tin đã chọn hay tạo phương án khác?";
        }
        ctx.confirmed().forEach((k,v)->facts.add(new Fact(k,v,"context","",false,false,"prior")));
        patch.forEach((k,v)->facts.add(new Fact(k,v,"parser",raw,k.equals("excludedEquipment"),p.correction(),"accepted")));
        if(question!=null)return new Result(p,reason,false,question,facts,calendar,false);
        var pair=PAIR.matcher(s);
        var window=WINDOW.matcher(s);
        boolean missingPair=pair.find() && !patch.containsKey("dumbbellQuantity");
        boolean missingTime=window.find() && !patch.containsKey("preferredTime") && !patch.containsKey("preferredTimeWindow");
        boolean candidate=p.domain()==AgentWorkflowRouter.PlanContent.WORKOUT
                && (wantsPlan || create && ctx.empty() && (missingPair||missingTime));
        if(candidate && (calendar.statement() || s.matches("(?s).*(?:hoặc|hay là|không chắc|có lẽ).*")
                || missingPair && PAIR.matcher(s).results().limit(2).count()>1
                || missingTime && WINDOW.matcher(s).results().limit(2).count()>1))
            return new Result(p,Reason.AMBIGUOUS_SCOPE,false,"Bạn muốn dùng phương án nào cho lịch tập?",facts,calendar,false);
        if(!candidate || p.negation() || p.clarification()!=null || raw.length()>600 || SENSITIVE.matcher(s).find()){
            var adjusted=withPatch(p,p.action(),patch);
            return new Result(adjusted,Reason.DIRECT,false,null,facts,calendar,false);
        }
        reason=wantsPlan?Reason.UNMAPPED_EVIDENCE:Reason.INCOMPLETE_SLOTS;
        String ask="Bạn muốn tạo giáo án tập luyện mới với các thông tin này không?";
        if(remaining<200)return new Result(p,Reason.NO_BUDGET,false,ask,facts,calendar,false);
        long ms=Math.min(remaining-100,5500);
        var job=new FutureTask<>(()->provider.analyze(new Request("cv13-v3",raw,ctx.pending(),p.domain().name()),ms));
        Thread.startVirtualThread(job);
        Proposal proposal;
        try{
            proposal=job.get(ms,TimeUnit.MILLISECONDS);
        }catch(TimeoutException e){
            job.cancel(true);
            return new Result(p,Reason.TIMEOUT,false,ask,facts,calendar,true);
        }catch(ExecutionException|InterruptedException e){
            job.cancel(true);
            org.slf4j.LoggerFactory.getLogger(HybridPlan.class).debug("interpret failure={}",e.getCause()==null?e.getClass().getSimpleName():e.getCause().getClass().getSimpleName());
            if(e instanceof InterruptedException) Thread.currentThread().interrupt();
            return new Result(p,Reason.INVALID,false,ask,facts,calendar,true);
        }
        if(!current.getAsBoolean())return new Result(p,Reason.STALE,false,"Yêu cầu đã thay đổi. Bạn muốn tiếp tục phần nào?",facts,calendar,true);
        if(proposal==null || proposal.clarification() || proposal.negated() || !"CREATE".equals(proposal.intent())
                || proposal.slots()==null || proposal.slots().size()>32)
            return new Result(p,Reason.INVALID,false,ask,facts,calendar,true);
        if(!p.domain().name().equals(proposal.domain())){
            facts.add(new Fact("domain",p.domain(),"parser",raw,false,false,"conflict"));
            if(!s.contains("tập") || p.domain()!=AgentWorkflowRouter.PlanContent.WORKOUT || !"BOTH".equals(proposal.domain()))
                return new Result(p,Reason.CONTEXT_CONFLICT,false,ask,facts,calendar,true);
        }
        Set<String> accepted=new HashSet<>();
        for(Item slot:proposal.slots()){
            if(slot==null || slot.evidence()==null || slot.evidence().isBlank() || !raw.contains(slot.evidence())
                    || slot.negated() || slot.name()==null || slot.value()==null)
                return new Result(p,Reason.INVALID,false,ask,facts,calendar,true);
            String ev=slot.evidence().toLowerCase(Locale.ROOT);
            String key=slot.name(), v=slot.value();
            boolean supported=switch(key){
                case "equipment" -> missingPair && pair.group().contains(ev) && ev.contains("tạ") && Set.of("DUMBBELL","tạ","tạ đơn").contains(v);
                case "equipmentQuantity" -> missingPair && pair.group().contains(ev) && v.equals("2") && ev.matches(".*(?:đôi|hai|2).*");
                case "equipmentWeight" -> missingPair && pair.group().contains(ev) && ev.contains(pair.group(1)) && ev.contains("kg") && v.equals(pair.group(1)) && new BigDecimal(v.replace(',','.')).signum()>0;
                case "preferredTimeWindow" -> missingTime && window.group().contains(ev) && ev.contains(window.group(1)) && (v.equals(window.group()) || v.equals(windowCode(window.group(1))));
                case "sessionsPerWeek" -> quantity(ev,v,"buổi") && v.equals(String.valueOf(patch.get("preferredDaysPerWeek")));
                case "durationDays" -> quantity(ev,v,"ngày|tuần") && v.equals(String.valueOf(time.days()));
                case "goal" -> supportedLabel(patch.get("temporaryGoal"),v,ev,"WEIGHT_LOSS","giảm cân")
                        || supportedLabel(patch.get("temporaryGoal"),v,ev,"MUSCLE_GAIN","tăng cơ");
                case "workoutLocation" -> supportedLabel(patch.get("trainingLocation"),v,ev,"HOME","ở nhà")
                        || supportedLabel(patch.get("trainingLocation"),v,ev,"HOME","tại nhà")
                        || supportedLabel(patch.get("trainingLocation"),v,ev,"GYM","phòng gym");
                default -> false;
            };
            if(!supported || !accepted.add(key)){
                facts.add(new Fact(key,null,"semantic",slot.evidence(),false,false,"conflict"));
                return new Result(p,Reason.CONTEXT_CONFLICT,false,ask,facts,calendar,true);
            }
        }
        if(missingPair && accepted.containsAll(Set.of("equipment","equipmentQuantity","equipmentWeight"))){
            patch.put("equipment",PlanReply.merge(patch,Map.of("equipment",List.of("DUMBBELL"))).get("equipment"));
            patch.put("dumbbellQuantity",2);
            patch.put("weightPerDumbbellKg",new BigDecimal(pair.group(1).replace(',','.')));
            for(String k:List.of("equipment","dumbbellQuantity","weightPerDumbbellKg"))
                facts.add(new Fact(k,patch.get(k),"semantic",pair.group(),false,false,"accepted"));
        }else if(missingPair)return new Result(p,Reason.INVALID,false,ask,facts,calendar,true);
        if(missingTime && accepted.contains("preferredTimeWindow")){
            patch.put("preferredTimeWindow",windowCode(window.group(1)));
            facts.add(new Fact("preferredTimeWindow",patch.get("preferredTimeWindow"),"semantic",window.group(),false,false,"accepted"));
        }
        else if(missingTime)return new Result(p,Reason.INVALID,false,ask,facts,calendar,true);
        if(wantsPlan && !accepted.containsAll(Set.of("goal","durationDays","sessionsPerWeek")))
            return new Result(p,Reason.INVALID,false,ask,facts,calendar,true);
        return new Result(withPatch(p,PlanIntent.Action.CREATE,patch),reason,true,null,facts,calendar,true);
    }

    private static boolean supportedLabel(Object parsed,String value,String evidence,String code,String label){
        return code.equals(parsed) && (code.equals(value) || label.equals(value)) && evidence.contains(label);
    }
    private static boolean quantity(String ev,String value,String units){
        var m=Pattern.compile(PlanTime.NUMBER+" *("+units+")").matcher(ev);
        if(!m.find())return false;
        int count=PlanTime.number(m.group(1)) * ("tuần".equals(m.group(2)) ? 7 : 1);
        return count>0 && value.equals(Integer.toString(count)) && !m.find();
    }
    private static String windowCode(String s){
        return switch(s){case "sáng"->"MORNING";case "trưa"->"NOON";case "chiều"->"AFTERNOON";default->"EVENING";};
    }
    private static PlanIntent withPatch(PlanIntent p,PlanIntent.Action action,Map<String,Object> patch){
        var r=p.reply();
        return new PlanIntent(action,p.domain(),p.scope(),p.text(),p.evidence(),
                new PlanReply(r.time(),Map.copyOf(patch),r.question(),r.retry(),r.resume()),p.negation(),p.correction(),p.clarification());
    }
    private static void normalizeEquipment(String s,Map<String,Object> patch){
        if(!s.matches("(?s).*(?:có|dùng) (?:một )?ghế(?: tập)?[.! ,]*$"))return;
        String key=s.matches(".*không (?:có|dùng) ghế.*")?"excludedEquipment":"equipment";
        var values=new LinkedHashSet<Object>();
        if(patch.get(key) instanceof List<?> old) values.addAll(old);
        values.add("BENCH");
        patch.put(key,List.copyOf(values));
    }
}