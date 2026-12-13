package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import java.nio.file.Path;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import org.springframework.jdbc.core.JdbcTemplate;

/** Exists only on the synthetic test classpath. Synthetic owner is provisioned by the test, never by a header. */
public final class InteractiveHost extends ContextHost implements ContextPreview {
    private final JdbcTemplate db;
    public final AtomicInteger rejected=new AtomicInteger();
    public final AtomicInteger requests=new AtomicInteger();
    public InteractiveHost(JdbcTemplate db){this.db=db;}
    @Override Path hostPath(){return reports.resolve("agent-conversation-m4.2h-20261213/host.py");}
    public void gate(String action)throws Exception{
        var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+workerPort+"/gate/"+action))
            .timeout(Duration.ofSeconds(5)).header("X-Internal-Service-Key",auth).POST(HttpRequest.BodyPublishers.noBody()).build();
        try(var http=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build()){
            if(http.send(request,HttpResponse.BodyHandlers.discarding()).statusCode()!=200)throw new IllegalStateException("gate");
        }
    }
    public void enable(UUID actor){
        db.execute("""
            create table if not exists h_preview_access(actor uuid primary key,epoch bigint default 0, active_chat uuid);
            create table if not exists h_preview_state(actor uuid,chat uuid,step int,stamp text,fields text,scope text,blocker text,selected uuid,proposal text,primary key(actor,chat))
            """);
        db.update("insert into h_preview_access(actor) values(?) on conflict do nothing",actor);
    }
    record Draft(UUID id,int revision,int sessions){}
    List<Draft> drafts(UUID actor,UUID chat){
        return db.query("""
            select dft.id,dft.current_revision,
             (select count(distinct e->>'sessionId') from jsonb_each(case when jsonb_typeof(payload_json::jsonb->'days')='object' then payload_json::jsonb->'days' else '{}'::jsonb end) d,
             lateral jsonb_array_elements(d.value->'exercises') e) as sessions
             from fitness.ai_workflow_drafts dft left join fitness.ai_workflow_draft_revisions rev on rev.draft_id=dft.id and rev.revision=dft.current_revision where dft.actor_id=? and dft.conversation_id=? and dft.erased_at is null
             and status in ('DRAFT_READY','NEEDS_INPUT') and (expires_at is null or expires_at>now()) order by dft.id
            """,(rs,n)->new Draft(rs.getObject(1,UUID.class),rs.getInt(2),rs.getInt(3)),actor,chat);
    }
    record State(int step,String stamp,Map<String,List<String>> fields,String scope,String blocker,UUID selected){}
    State state(UUID actor,UUID chat){
        return db.query("select * from h_preview_state where actor=? and chat=?",(rs,n)->new State(rs.getInt("step"),rs.getString("stamp"),
            JSON.readValue(rs.getString("fields"),new tools.jackson.core.type.TypeReference<Map<String,List<String>>>(){}),rs.getString("scope"),rs.getString("blocker"),rs.getObject("selected",UUID.class)),actor,chat)
            .stream().findFirst().orElse(new State(0,"",Map.of(),"PLAN",null,null));
    }
    String stale(){rejected.incrementAndGet();return "Yêu cầu đã thay đổi. Bạn kiểm tra lại nhé.";}
    static String first(Map<String,List<String>> m,String k){return m.containsKey(k)?m.get(k).getFirst():"";}
    public boolean enabled(UUID actor,UUID subject){
        if(client==null || subject==null)return false;
        return Boolean.TRUE.equals(db.queryForObject("""
            select exists(select 1 from h_preview_access where actor=?)
               and exists(select 1 from h_preview_access where actor=?)
            """,Boolean.class,actor,subject));
    }
    public String reply(UUID actor,UUID subject,UUID chat,int step,AgentTimeContext tc,PlanIntent intent,String text,BooleanSupplier current){
        if(client==null)return null;
        var epochs=db.queryForList("update h_preview_access set active_chat=?,epoch=epoch+case when active_chat is distinct from ? then 1 else 0 end where actor=? returning epoch",Long.class,chat,chat,actor);
        if(epochs.isEmpty())return null;
        if(!actor.equals(subject) && db.queryForList("select epoch from h_preview_access where actor=?",Long.class,subject).isEmpty())return null;
        var before=drafts(actor,chat);
        var prior=state(actor,chat);
        String msg=ContextInterpreter.clean(text);
        boolean fresh=msg.matches(".*(?:tao|lap) .*moi.*");
        boolean changed=prior.step>0&&!prior.stamp.equals(before.toString());
        var fields=new TreeMap<>(prior.fields);
        if(fresh)fields.clear();
        if(changed){
            fields.keySet().retainAll(Set.of("location","equipment","kg","count","allergy","avoid"));
            if(!before.stream().map(x->x.id.toString()).allMatch(prior.stamp::contains) || before.isEmpty())fields.clear();
        }
        UUID target=fresh||changed?null:prior.selected;
        if(before.size()==1 && msg.matches("giao an (?:vua tao|nay)[.!]?"))target=before.getFirst().id;
        var snap=new Snapshot(text,tc.localToday().toString(),tc.timezone(),intent.domain()==null?"UNKNOWN":intent.domain().name(),
            intent.action().name(),intent.scope().name(),fresh||changed?null:prior.blocker,!fields.isEmpty(),before.size(),Map.of());
        var edits=SemanticEdits.parse(text);
        ContextInterpreter.Result r;
        try{
            requests.incrementAndGet();
            r=client.run(snap,fields,fresh||changed?"PLAN":prior.scope,target!=null,current,2600);
        }catch(InterruptedException e){Thread.currentThread().interrupt();return stale();}
        catch(java.io.IOException e){return stale();}
        if(r==null || !current.getAsBoolean() || !before.equals(drafts(actor,chat)))return stale();
        var a=r.answer();
        if(a.intent().equals("CANCEL"))target=null;
        var selected=target;
        String session=first(r.fields(),"session");
        String time=first(r.fields(),"time");
        var selectedDraft=before.stream().filter(d->d.id.equals(selected)).findFirst();
        boolean valid=selectedDraft.isPresent() && session.matches("[1-9]\\d{0,2}") && selectedDraft.get().sessions>=Integer.parseInt(session);
        var proposed=JSON.writeValueAsString(edits);
        int count=db.update("""
            insert into h_preview_state(actor,chat,step,stamp,fields,scope,blocker,selected,proposal)
            select ?,?,?,?,?,?,?,?,? where exists(select 1 from h_preview_access where actor=? and epoch=?)
              and (select max(turn_index) from fitness.ai_conversation_turns where conversation_id=?)=?
            on conflict(actor,chat) do update set step=excluded.step, stamp=excluded.stamp,fields=excluded.fields,scope=excluded.scope,
            blocker=excluded.blocker,selected=excluded.selected,proposal=case when h_preview_state.stamp=excluded.stamp and not ? and excluded.proposal='[]' and excluded.fields<>'{}' then h_preview_state.proposal else excluded.proposal end
            where h_preview_state.step=?
            """,actor,chat,step,before.toString(),JSON.writeValueAsString(r.fields()),r.scope(),r.blocker(),target,proposed,
            actor,epochs.getFirst(),chat,step,fresh,prior.step);
        if(count!=1)return stale();
        if(a.intent().equals("CANCEL"))return "Mình đã dừng yêu cầu này.";
        if(a.intent().equals("PAUSE"))return "Mình tạm dừng ở đây nhé.";
        if(a.intent().equals("READ"))return msg.contains("whey")?"Whey là đạm từ sữa. Mình vẫn giữ yêu cầu trước đó.":"Bạn muốn tìm hiểu thêm phần nào?";
        if(changed)return "Giáo án đã thay đổi. Bạn muốn kiểm tra lại phần nào?";
        if(edits.size()>1)return "Bạn muốn chỉnh phần nào trước? Mình sẽ giữ các phần còn lại.";
        if(!edits.isEmpty() && edits.getFirst().operation()==SemanticEdits.Operation.MOVE){
            var e=edits.getFirst();
            return "Bạn muốn chuyển buổi "+e.source()+" sang "+e.destination()+(e.preserved().contains("time")?", giữ nguyên giờ":"")+" phải không?";
        }
        if(!session.isEmpty() && !time.isEmpty()){
            if(target==null)return "Bạn muốn chỉnh giáo án nào?";
            if(!valid)return "Bạn muốn chỉnh buổi nào trong giáo án này?";
            return "Đổi buổi "+session+" sang "+time+" nhé?";
        }
        if(!r.question().isEmpty())return r.question();
        if(a.intent().equals("RESUME"))return "Mình tiếp tục với thông tin trước đó nhé.";
        if(a.intent().equals("AVAILABILITY"))return "Mình ghi nhận thời gian bận, rảnh. Lịch vẫn giữ nguyên.";
        if(r.fields().containsKey("location"))return "Mình ghi nhận bạn tập "+("HOME".equals(first(r.fields(),"location"))?"tại nhà.":"ở phòng tập.");
        if(r.fields().containsKey("frequency"))return "Dự kiến "+first(r.fields(),"frequency")+" buổi mỗi tuần nhé?";
        return "Mình ghi nhận thông tin cho đề xuất này.";
    }
}
