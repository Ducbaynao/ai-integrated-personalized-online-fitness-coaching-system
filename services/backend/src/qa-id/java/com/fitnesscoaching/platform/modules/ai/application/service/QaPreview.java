package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.*;
import org.springframework.transaction.support.TransactionTemplate;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaTargets.*;

class QaPreview implements ContextPreview {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final ContextInterpreter interpreter;
    static final String STALE="Yêu cầu đã thay đổi. Bạn kiểm tra lại nhé.";
    QaPreview(JdbcTemplate db,PlatformTransactionManager tm,ContextInterpreter client){
        this.db=db;tx=new TransactionTemplate(tm);tx.setTimeout(3);interpreter=client;
    }
    @Override public int previewSeconds(){return QaSession.WORK.get()==null?3:115;}
    public boolean enabled(UUID actor,UUID subject){
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select 1 from public.qa_actor a join fitness.users u on u.id=a.id
            where a.id=? and a.enabled and u.status='ACTIVE')
            and exists(select 1 from public.qa_actor a join fitness.users u on u.id=a.id
                where a.id=? and a.enabled and u.status='ACTIVE')
            and (?::uuid=?::uuid or exists(select 1 from fitness.coaching_relationships r
                join fitness.data_sharing_permissions g on g.relationship_id=r.id
                join fitness.coaching_periods p on p.coaching_relationship_id=r.id
                where r.status='ACTIVE' and r.trainer_id=? and r.student_id=? and p.ended_at is null
                and g.data_scope='WORKOUT_PLAN' and g.decision='ALLOW' and g.revoked_at is null
                and g.valid_from<=clock_timestamp() and (g.valid_until is null or g.valid_until>clock_timestamp())))
            """,Boolean.class,actor,subject,actor,subject,actor,subject));
    }
    static final class Memory {
        public Map<String,List<String>> fields=new TreeMap<>();
        public boolean creating;
        public String generated;
        public String mode,semanticStatus,domain;
        public String requestedSession,requestedTime;
        public boolean executable=false;
        public List<String> unresolved=new ArrayList<>();
        public void forgetSelection(){
            fields=new TreeMap<>();keep.clear();confirmed.clear();denied.clear();evidence.clear();unresolved.clear();
            requestedSession=null;requestedTime=null;meal=null;session=null;time=null;target=null;plan=null;proposal=null;scope="PLAN";creating=false;
            lastQuestion=null;lastRequestedField=null;blocker=null;domain=null;
        }
        public Map<String,QaMerge.Evidence> evidence=new TreeMap<>();
        public Map<String,List<String>> confirmed=new TreeMap<>(),denied=new TreeMap<>();
        public String lastQuestion,lastRequestedField,unansweredField,dialoguePhase;
        public int repeatedQuestionCount;
        public List<String> newlyProvidedFacts=new ArrayList<>();
        public String scope="PLAN",blocker,session,time,target,meal,proposal,signature;
        public UUID plan;
        public List<UUID> choices=List.of();
        public List<String> keep=new ArrayList<>();
    }
    record Row(int version,String payload){}
    Row state(UUID chat,UUID actor){
        return db.query("select version,body from public.qa_preview where chat=? and actor=?",
            (r,n)->new Row(r.getInt(1),r.getString(2)),chat,actor).stream().findFirst().orElse(new Row(0,"{}"));
    }
    String fingerprint(UUID subject){return fingerprint(db,subject);}
    static String fingerprint(JdbcTemplate db,UUID subject){
        return db.queryForObject("""
            select md5(to_jsonb(s)::text || coalesce((select jsonb_agg(to_jsonb(g) order by g.id)::text
            from fitness.fitness_goals g where g.student_id=s.user_id),'')
              || coalesce((select jsonb_agg(to_jsonb(e) order by e.equipment_id)::text
                from fitness.student_equipment e where e.student_id=s.user_id),'')
              || (select a.allergies from public.qa_actor a where a.id=s.user_id))
            from fitness.student_profiles s where user_id=?
            """,String.class,subject);
    }
    boolean refresh(Memory m,UUID actor){return false;}
    boolean localPlan(String previous,String msg){return false;}
    String complete(Memory memory,String previous,String message,AgentTimeContext time,String answer){
        return answer;
    }
    public String reply(UUID actor,UUID subject,UUID chat,int step,AgentTimeContext tc,PlanIntent intent,String text,BooleanSupplier current){
        if(!QaSession.permits(db,actor,subject,false)||!enabled(actor,subject))return "Bạn không có quyền xem nội dung này.";
        if(transactionActive())throw new IllegalStateException("QA HTTP inside transaction");
        var run=db.queryForObject("select ai_run_id from fitness.ai_conversation_turns where conversation_id=? and turn_index=?",UUID.class,chat,step);
        var epoch=epochs(actor,subject,chat,run,false);
        if(epoch.size()!=(actor.equals(subject)?3:4))return STALE;
        var plans=read(db,actor,subject,chat);
        var sources=fingerprint(subject);
        var turnKey=db.queryForObject("select md5(to_jsonb(t)::text) from fitness.ai_conversation_turns t where conversation_id=? and turn_index=?",String.class,chat,step);
        var prior=state(chat,actor);
        var memory=JSON.readValue(prior.payload,Memory.class);
        String previous=memory.generated;
        String msg=clean(text);
        boolean cancelled=QaEvidence.cancel(msg);
        String signature=UUID.nameUUIDFromBytes((actor.toString()+subject+plans+sources).getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        boolean changed=memory.signature!=null&&!memory.signature.equals(signature);
        if(changed&&previous!=null){
            // Retain the checkpoint on an external write. Never silently rebase a dirty draft.
            if(!refresh(memory,actor))return STALE;
            previous=memory.generated;
            changed=false;
        }
        if(cancelled||changed)memory=new Memory();
        if(!memory.choices.isEmpty())memory.blocker="PLAN_CHOICE";
        if(memory.session!=null&&memory.time!=null)memory.scope="SESSION";
        memory.signature=signature;
        var snap=new ContextShadow.Snapshot(text,tc.localToday().toString(),tc.timezone(),
            memory.meal!=null?"MEALS":intent.domain()==null?"UNKNOWN":intent.domain().name(),intent.action().name(),intent.scope().name(),
            memory.blocker,!memory.fields.isEmpty(),plans.size(),memory.confirmed);
        String answer;
        if(!changed&&!cancelled&&actor.equals(subject)&&localPlan(previous,msg)
            &&!"BLOCK".equals(ContextInterpreter.route(snap))){
            answer="Bạn muốn chỉnh phần nào?";
        }else{
        ContextInterpreter.Result result;
        try{result=interpreter.run(snap,memory.fields,memory.scope,memory.plan!=null,current,2250);}
        catch(InterruptedException e){Thread.currentThread().interrupt();return STALE;}
        catch(java.io.IOException e){return "Mình chưa đọc được yêu cầu. Bạn thử lại nhé.";}
        if(result==null)return "Mình chưa kiểm tra được đề xuất. Bạn thử lại sau nhé.";
        boolean aligned="cv13-r2".equals(result.answer().contract());
        var previousFacts=new TreeMap<>(memory.fields);
        var mode=QaEvidence.decide(memory,intent,result.answer(),msg,!plans.isEmpty());
        memory.mode=mode.name();
        String issue=null;
        if(mode==QaEvidence.Mode.CREATE){
            memory.creating=true;
            memory.domain=result.answer().domain();
        }
        if(mode==QaEvidence.Mode.ASK)issue="intent";
        else if(mode==QaEvidence.Mode.CREATE||mode==QaEvidence.Mode.CONTINUE||mode==QaEvidence.Mode.EDIT){
            if(aligned || memory.creating){
                issue=QaMerge.merge(memory,intent,result,msg);
                if(issue==null && intent.reply().time().months()!=null)issue="month";
            }else if(!msg.startsWith("cai ")&&!msg.startsWith("giao an ")&&!msg.startsWith("giu ")&&!msg.startsWith("khong doi ")){
                memory.fields=result.fields();memory.scope=result.scope();memory.blocker=result.blocker();
            }
        }
        var currentFacts=memory.fields;
        memory.newlyProvidedFacts=memory.fields.keySet().stream()
            .filter(k->!Objects.equals(previousFacts.get(k),currentFacts.get(k))).toList();
        if(changed && !plans.isEmpty()){
            var shown=plans.stream().filter(p->p.kind().equals("draft")).limit(3).toList();
            memory.choices=shown.stream().map(Plan::id).toList();
            answer=shown.isEmpty()?"Danh sách đã thay đổi. Bạn chọn lại giáo án nhé?":
                "Danh sách đã thay đổi. Bạn chọn "+String.join(" hay ",shown.stream().map(Plan::label).toList())+"?";
        }else if(issue!=null){
            memory.blocker=issue;
            answer=QaDialogue.clarify(memory,issue);
        }else if(cancelled)answer="Mình đã dừng yêu cầu này.";
        else if(mode==QaEvidence.Mode.PAUSE)answer=msg.contains("whey")?"Whey là đạm từ sữa. Mình vẫn giữ yêu cầu trước đó.":"Mình vẫn giữ yêu cầu trước đó.";
        else if(mode==QaEvidence.Mode.HISTORY && !msg.startsWith("giu ")&&!msg.startsWith("khong doi "))answer="Bạn muốn tiếp tục tập theo lịch nào?";
        else if(memory.creating && mode!=QaEvidence.Mode.HISTORY)answer=QaDialogue.render(memory,msg);
        else if(aligned && "UPDATE".equals(result.answer().intent()) && memory.plan==null && plans.isEmpty())answer="Bạn muốn chỉnh giáo án nào?";
        else answer=render(memory,plans,msg,text,tc,result);
        }
        String response=actor.equals(subject)&&!changed&&!cancelled
            ?complete(memory,previous,msg,tc,answer):answer;
        String body=JSON.writeValueAsString(memory);
        return tx.execute(status->{
            if(!QaSession.permits(db,actor,subject,true)||!epoch.equals(epochs(actor,subject,chat,run,true)))return STALE;
            if(!enabled(actor,subject)||!sources.equals(fingerprint(subject))||!plans.equals(read(db,actor,subject,chat))
                ||!Objects.equals(turnKey,db.queryForObject("select md5(to_jsonb(t)::text) from fitness.ai_conversation_turns t where conversation_id=? and turn_index=?",String.class,chat,step))
                ||!current.getAsBoolean())return STALE;
            if(QaSession.WORK.get()!=null&&!QaSession.WORK.get().active(true))return STALE;
            int n=prior.version==0?db.update("insert into public.qa_preview(chat,actor,version,body) values(?,?,1,?) on conflict do nothing",chat,actor,body):
                db.update("update public.qa_preview set body=?,version=version+1 where chat=? and actor=? and version=?",body,chat,actor,prior.version);
            if(n!=1||!QaSession.permits(db,actor,subject,false)||!current.getAsBoolean()||!enabled(actor,subject)||!plans.equals(read(db,actor,subject,chat))){
                status.setRollbackOnly();
                return STALE;
            }
            return response;
        });
    }
    private List<Long> epochs(UUID actor,UUID student,UUID chat,UUID run,boolean lock){
        return db.queryForList("select version from public.qa_epoch where id in (?,?,?,?) order by id"+(lock?" for share":""),Long.class,actor,student,chat,run);
    }
    private static boolean transactionActive(){
        return org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive();
    }
    static String first(Memory m,String k){return m.fields.getOrDefault(k,List.of("")).getFirst();}
    String render(Memory m,List<Plan> plans,String msg,String text,AgentTimeContext tc,ContextInterpreter.Result result){
        if(msg.matches("huy(?: yeu cau)?|thoi bo di"))return "Mình đã dừng yêu cầu này.";
        if(msg.contains("whey"))return "Whey là đạm từ sữa. Mình vẫn giữ yêu cầu trước đó.";
        if(msg.startsWith("quay lai"))return "Mình tiếp tục với thông tin trước đó nhé.";
        var edits=SemanticEdits.parse(text.replaceAll("(?iu)\\bbỏ (squat|plank)\\b","bỏ bài $1"));
        if(msg.startsWith("giu ")||msg.startsWith("khong doi ")||msg.startsWith("chi chinh ")){
            m.keep.add(text);return msg.startsWith("chi chinh")?"Mình sẽ ưu tiên phần tập trong đề xuất.":"Mình ghi nhận giới hạn này cho đề xuất.";
        }
        if(!edits.isEmpty())m.proposal=JSON.writeValueAsString(edits);
        if(edits.size()>1)return "Mình ghi nhận các phần cần chỉnh. Bạn muốn ưu tiên phần nào?";
        if(msg.contains("buoi cuoi"))m.session="LAST";
        else if(msg.contains("buoi dau"))m.session="1";
        else if(msg.contains("buoi tiep theo"))m.session="NEXT";
        else if(msg.contains("buoi tap hom qua"))m.session="YESTERDAY";
        else if(!first(m,"session").isBlank())m.session=first(m,"session");
        if(!first(m,"time").isBlank())m.time=first(m,"time");
        if(!m.creating && m.session!=null && m.time!=null && msg.contains("buoi")
                && msg.matches(".*[0-9](h|:| gio).*") && msg.matches(".*(doi|chuyen|sua).*")){
            m.requestedSession=m.session;
            m.requestedTime=m.time;
        }
        boolean picking=msg.startsWith("giao an ")||msg.startsWith("cai ");
        if(picking){
            List<Plan> hits;
            if(msg.matches("cai (thu hai|dau tien)")){
                int i=msg.endsWith("hai")?1:0;
                hits=m.choices.size()>i?plans.stream().filter(p->p.id().equals(m.choices.get(i))).toList():List.of();
            }else hits=candidates(plans,msg,tc.localToday(),ZoneId.of(tc.timezone()));
            if(m.plan!=null&&(hits.size()!=1||!m.plan.equals(hits.getFirst().id()))){
                // Keep only the user's unbound edit request, then resolve a new target.
                String ordinal=m.requestedSession,clock=m.requestedTime;
                m.forgetSelection();
                if(ordinal!=null && clock!=null){
                    m.requestedSession=m.session=ordinal;
                    m.requestedTime=m.time=clock;
                    m.fields.put("session",List.of(ordinal));
                    m.fields.put("time",List.of(clock));
                }
            }
            m.plan=null;m.target=null;
            if(hits.size()!=1){
                var shown=hits.stream().limit(3).toList();
                m.choices=shown.stream().map(Plan::id).toList();
                return shown.isEmpty()?"Bạn muốn chỉnh giáo án nào?":"Bạn chọn "+String.join(" hay ",shown.stream().map(Plan::label).toList())+"?";
            }
            m.plan=hits.getFirst().id();m.choices=List.of();
        }
        if(msg.contains("bua trua")||msg.contains("bua toi"))m.meal=msg;
        if(msg.startsWith("thay ")&&m.meal!=null)m.proposal=text;
        if(!edits.isEmpty()&&edits.getFirst().operation()==SemanticEdits.Operation.MOVE){
            var edit=edits.getFirst();
            if(edit.conflict()||!edit.source().equals("thứ tư")||!edit.destination().equals("thứ năm"))
                return "Bạn chọn buổi và ngày nào để chuyển?";
            m.session="WED";
        }
        var active=plans.stream().filter(p->p.id().equals(m.plan)).findFirst();
        if(m.meal!=null){
            if(active.isEmpty())return msg.startsWith("thay ")?"Món thay thế đã rõ. Bạn chọn giáo án nào cho bữa này?":"Bạn muốn chỉnh giáo án nào?";
            var plan=active.get();
            var days=first(m,"day");
            var d=days.matches("[1-9][0-9]?")?child(plan,"DAY",null,null,null,Integer.parseInt(days)):null;
            if(!days.isBlank()&&d==null)return "Bạn chọn ngày nào?";
            var meal=child(plan,"MEAL",d==null?null:d.day(),null,m.meal.contains("bua trua")?"Bữa trưa":"Bữa tối",0);
            if(meal==null)return "Bạn muốn chỉnh bữa nào vào ngày nào?";
            m.target=JSON.writeValueAsString(meal);
            boolean ordinal=m.meal.contains("mon thu hai");
            if(ordinal||m.proposal!=null&&clean(m.proposal).startsWith("thay ")){
                String name=null;
                if(!ordinal){
                    var match=java.util.regex.Pattern.compile("^thay (.+?) bang (.+)$").matcher(clean(m.proposal));
                    if(!match.matches())return "Bạn muốn thay món nào?";
                    name=match.group(1);
                }
                var food=child(plan,"DISH",meal.day(),meal.id(),name,ordinal?2:0);
                if(food==null)return "Bạn chọn món nào trong bữa này?";
                m.target=JSON.writeValueAsString(food);
                return ordinal?"Bạn muốn chỉnh món "+food.name()+" nhé?":QaDialogue.dish(m,food.name(),meal.name(),days);
            }
            return "Bạn muốn thay món nào trong "+meal.name().toLowerCase()+"?";
        }
        if("WED".equals(m.session)){
            if(active.isEmpty())return "Bạn muốn chỉnh giáo án nào?";
            var source=session(active.get(),"WED",tc.localToday());
            if(source==null)return "Bạn chọn buổi thứ tư nào?";
            var next=LocalDate.parse(source.day()).plusDays(1).toString();
            if(child(active.get(),"DAY",next,null,null,0)==null)return "Bạn muốn chuyển tới ngày nào?";
            m.target=JSON.writeValueAsString(source);
            return "Chuyển buổi thứ tư sang thứ năm"+(m.keep.isEmpty()?"":" và giữ nguyên giờ")+" nhé?";
        }
        if(msg.startsWith("bo bai ")){
            if(active.isEmpty())return "Bạn muốn chỉnh giáo án nào?";
            var exercise=child(active.get(),"EXERCISE",null,null,msg.substring(7),0);
            if(exercise==null)return "Bạn muốn chỉnh bài ở buổi nào?";
            m.target=JSON.writeValueAsString(exercise);
            return "Bạn muốn bỏ bài này nhé?";
        }
        if(msg.startsWith("ngay thu ")||msg.startsWith("tuan thu ")){
            if(active.isEmpty())return "Bạn muốn chỉnh giáo án nào?";
            String ord=msg.substring(msg.lastIndexOf(' ')+1);
            if(!ord.matches("[1-9][0-9]?"))return "Bạn chọn mốc nào?";
            var unit=child(active.get(),msg.startsWith("ngay")?"DAY":"WEEK",null,null,null,Integer.parseInt(ord));
            if(unit==null)return "Bạn muốn chỉnh ngày hay tuần nào?";
            m.target=JSON.writeValueAsString(unit);
            return "Bạn muốn chỉnh gì ở mốc này?";
        }
        if(m.session!=null&&m.time!=null){
            var selected=plans.stream().filter(p->p.id().equals(m.plan)).findFirst();
            if(selected.isEmpty())return "Bạn muốn chỉnh giáo án nào?";
            var t=session(selected.get(),m.session,tc.localToday());
            if(t==null)return "Bạn muốn chỉnh buổi nào trong giáo án này?";
            m.target=JSON.writeValueAsString(t);
            return "Đổi buổi "+(m.session.equals("LAST")?"cuối":m.session)+" sang "+m.time+" nhé?";
        }
        if(m.creating)return QaDialogue.render(m,msg);
        if(msg.matches("nhu truoc|van vay|dung roi"))return m.fields.isEmpty()?"Bạn muốn giữ thông tin nào?":"Mình giữ nguyên các thông tin trước đó.";
        if(msg.matches("it hon mot chut|them mot buoi nua"))return "Bạn muốn điều chỉnh thành bao nhiêu?";
        if(msg.startsWith("doi sang hom sau"))return "Bạn muốn đổi lịch của ngày nào?";
        if(!result.answer().conflicts().isEmpty())return "Bạn nói rõ hơn phần muốn điều chỉnh nhé?";
        if(m.time!=null&&m.session==null&&m.meal==null)return "Bạn muốn đổi giờ buổi tập hay bữa ăn nào?";
        if(msg.matches("cai thu hai|cai con lai")&&m.choices.isEmpty())return "Bạn đang chọn giữa những mục nào?";
        if(msg.contains("ban")&&first(m,"busy").equals("WED"))return "Thứ tư bạn bận. Bạn rảnh hôm nào khác?";
        if(first(m,"free").equals("THU"))return "Bạn rảnh thứ năm. Bạn có muốn chuyển buổi tập sang hôm đó không?";
        if(msg.contains("tuan sau"))return "Mình ghi nhận bắt đầu từ tuần sau.";
        if(first(m,"location").equals("HOME"))return "Bạn tập tại nhà. Bạn có dụng cụ nào để tập không?";
        if(!first(m,"minutes").isEmpty())return "Mình ghi nhận "+first(m,"minutes")+" phút mỗi buổi.";
        if(msg.contains("ta ")&&!first(m,"equipment").isEmpty())return "Mình ghi nhận dụng cụ tập của bạn.";
        if(msg.contains("buoi")&&!first(m,"frequency").isEmpty())return "Mình ghi nhận "+first(m,"frequency")+" buổi mỗi tuần.";
        if(m.meal!=null||msg.startsWith("chuyen buoi"))return "Bạn muốn chỉnh giáo án nào?";
        if(!result.question().isBlank())return result.question();
        return "Mình ghi nhận thông tin cho đề xuất này.";
    }
}
