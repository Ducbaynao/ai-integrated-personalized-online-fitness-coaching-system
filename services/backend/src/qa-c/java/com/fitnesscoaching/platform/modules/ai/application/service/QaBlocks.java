package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.net.URI;
import java.net.http.*;
import java.time.*;
import java.util.regex.*;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.*;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaTargets.JSON;

final class QaBlocks implements QaSession.Work {
    private final JdbcTemplate db;
    private final QaSession session;
    private final UUID chat,id;
    private final int version;
    private static final HttpClient HTTP=HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).connectTimeout(Duration.ofSeconds(2)).build();
    private static final Set<String> TASKS=Set.of(System.getenv().getOrDefault("QA_TASKS","workout,meals,semantic,wording").split(","));
    boolean failed;
    QaBlocks(JdbcTemplate db,QaSession s,UUID chat,UUID id,int version){
        this.db=db;session=s;this.chat=chat;this.id=id;this.version=version;
    }
    public QaSession session(){return session;}
    public boolean active(boolean lock){
        boolean found=!db.queryForList("""
            select id from public.qa_job where id=? and actor=? and sid=? and chat=? and state='RUNNING'
            and created>clock_timestamp()-interval '115 seconds'
            """+(lock?" for update":""),id,session.actor(),session.id(),chat).isEmpty()&&(!lock||current());
        // Inside the checkpoint transaction. A waiting cancel must recheck this flag after commit.
        if(found&&lock)db.update("update public.qa_job set published=true where id=?",id);
        return found;
    }
    private boolean current(){
        return db.queryForObject("select coalesce((select version from public.qa_preview where chat=? and actor=?),0)",
            Integer.class,chat,session.actor())==version;
    }
    void guard(){
        if(!active(false)||!current()||!session.valid(db,false))throw stop("STALE");
    }
    private RuntimeException stop(String reason){
        failed=true;
        db.update("update public.qa_job set reason=? where id=?",reason,id);
        return new IllegalStateException(reason);
    }
    private JsonNode call(String task,Map<String,Object> data){
        UUID attempt=UUID.randomUUID();
        int tokens=0;
        for(String stage:List.of("count","generation")){
            guard();
            var body=Map.of("stage",stage,"task",task,"ident",attempt,"payload",data,"tokens",tokens);
            var request=HttpRequest.newBuilder(URI.create("http://127.0.0.1:"+QaMain.port+"/internal/qa/blocks"))
                .header("X-Internal-Service-Key",QaMain.key).header("Content-Type","application/json")
                .timeout(Duration.ofSeconds(13)).POST(HttpRequest.BodyPublishers.ofByteArray(JSON.writeValueAsBytes(body))).build();
            try{
                var response=HTTP.send(request,HttpResponse.BodyHandlers.ofByteArray());
                if(response.statusCode()!=200||response.body().length>65536)throw stop("PROVIDER_"+response.statusCode());
                var result=JSON.readTree(response.body());
                if(!"LOOPBACK".equals(result.path("source").asString()))throw stop("SOURCE");
                guard();
                if(stage.equals("count"))tokens=result.path("tokens").asInt();
                else{
                    if(db.update("""
                        update public.qa_job set progress=progress+1,diagnostics=diagnostics||?,
                        blocks=blocks||jsonb_build_array(jsonb_build_object('task',?::text,'attempt',?::uuid,'result',?::jsonb))
                        where id=? and state='RUNNING'
                        """,task+":LOOPBACK ",task,attempt,JSON.writeValueAsString(result.path("result")),id)!=1)
                        throw stop("CANCELLED");
                    return result.path("result");
                }
            }catch(InterruptedException ex){Thread.currentThread().interrupt();throw stop("INTERRUPTED");}
            catch(java.io.IOException ex){throw stop("NETWORK");}
        }
        throw stop("INCOMPLETE");
    }
    public String interpret(String msg){
        guard();
        if(msg.matches(".*(khong (an|dung|muon an)|tranh an|kieng|loai bo).*(yen mach|chuoi|sua|bi do|dau|rau|com|thit ga).*"))
            return "qa_exclusion_review";
        String normalized=msg.replace("khung tap","lich tap").replace("khong ta","khong co ta").replace("khong an chay","an thuong").replaceAll("\\bkhong phai (?:[1-7]|hai|ba|bon) buoi\\b","").replaceAll("\\bchin ngay\\b","9 ngay").replaceAll("\\bbon buoi\\b","4 buoi")
            .replaceAll("\\bba buoi\\b","3 buoi").replaceAll("\\bhai tuan\\b","2 tuan");
        if(!TASKS.contains("semantic"))return normalized;
        // Do not send chat text. Only isolated evidence spans from a finite vocabulary leave Spring.
        var matches=Pattern.compile("\\b(?:thuc don|khung tap|[1-9] tuan|mot tuan|an thuan thuc vat|an chay|chay|chin ngay|[1-9][0-9]? ngay|tap o nha|tang co|giam can|[1-7] buoi|khong co ta)\\b")
            .matcher(msg);
        List<String> parts=new ArrayList<>();
        while(matches.find()&&parts.size()<10)parts.add(matches.group());
        if(parts.isEmpty()||msg.contains("khong an")||msg.contains("khong phai")||msg.contains("khong muon"))return normalized;
        String phrase=String.join(" ",parts);
        JsonNode facts=call("semantic",Map.of("phrase",phrase));
        String evidence=facts.path("evidence").asString();
        if(phrase.contains(evidence)&&facts.path("vegetarian").asBoolean()&&(evidence.contains("an thuan thuc vat")||evidence.contains("chay"))&&!normalized.contains("chay"))
            normalized+=" an chay";
        if(evidence.contains("mot tuan")&&facts.path("days").asInt(0)==7&&msg.contains("mot tuan"))
            normalized=normalized.replace("mot tuan","7 ngay");
        return normalized;
    }
    public String adapt(Object value,String previous,String msg,String answer){
        var p=(QaPlans.Plan)value;
        var old=previous==null?null:JSON.readValue(previous,QaPlans.Plan.class);
        db.update("update public.qa_job set diagnostics=diagnostics||? where id=?",
            "parser:LOCAL "+(old!=null&&old.id!=null&&old.revision!=p.revision?"edit:LOCAL ":""),id);
        if(p.unsafe)return answer;
        if(old!=null&&old.id!=null&&p.id!=null&&!old.id.equals(p.id))throw stop("DRAFT_CHANGED");
        if(!"WORKOUT".equals(p.domain)&&Boolean.TRUE.equals(db.queryForObject(
            "select trim(allergies)<>'' from public.qa_actor where id=?",Boolean.class,session.actor()))){
            if(p.id!=null)throw stop("ALLERGY_REVIEW");
            p.unsafe=true;
            return "Cần kiểm tra dị ứng và thành phần trước khi tạo thực đơn.";
        }
        if(p.id==null){
            if(TASKS.contains("wording")&&p.phase.equals("COLLECTING")){
                String missing=answer.contains("ngày nào")?"START":answer.contains("dụng cụ")?"EQUIPMENT":answer.contains("mấy buổi")?"FREQUENCY":null;
                if(missing!=null){
                    var question=call("wording",Map.of("missing",missing)).path("question").asString();
                    if(!missing.equals(question))throw stop("QUESTION");
                    return switch(question){
                        case "START" -> "Bạn muốn bắt đầu từ ngày nào?";
                        case "EQUIPMENT" -> "Bạn có dụng cụ nào để tập?";
                        default -> "Bạn muốn tập mấy buổi mỗi tuần?";
                    };
                }
            }
            return answer;
        }
        boolean travel=answer.startsWith("Bạn chọn ngày cụ thể")&&old!=null&&old.id!=null&&!msg.contains("khong di")&&!msg.contains("dung doi")&&msg.matches(".*tuan (?:thu )?(?:hai|2).*cong tac.*")&&msg.contains("khong")&&msg.contains("ta")&&msg.contains("45");
        boolean recalc=old!=null&&old.id!=null&&p.revision!=old.revision&&
            (p.frequency!=old.frequency||p.minutes!=old.minutes||!p.busy.equals(old.busy));
        boolean addMeals=old!=null&&old.id!=null&&old.domain.equals("WORKOUT")&&p.domain.equals("BOTH");
        if(recalc&&(p.savedVersion>1||old.revision>1))throw stop("MANUAL_CONFLICT");
        if(!travel&&!recalc&&!addMeals&&old!=null&&old.id!=null){
            if(p.revision!=old.revision&&p.savedVersion>1&&(p.frequency!=old.frequency||p.minutes!=old.minutes))
                throw stop("MANUAL_CONFLICT");
            return answer;
        }
        if(travel&&(p.length<14||p.domain.equals("MEALS")||p.savedVersion>1))
            throw stop("WEEK_CONFLICT");
        var catalog=db.query("select id,code,name from fitness.exercises where code ~ '^QA43_[1-9](_DB)?$' and admin_status='ACTIVE' and deleted_at is null order by code",
            (rs,i)->new QaPlans.Move(rs.getObject(1,UUID.class),rs.getString(3),rs.getString(2)));
        var candidates=new LinkedHashMap<String,QaPlans.Move>();
        for(var move:catalog)if(!move.code().endsWith("_DB")||p.kg>0&&!travel)candidates.put("E"+candidates.size(),move);
        if(!p.domain.equals("MEALS")&&(candidates.size()<3||p.kg>0&&!travel&&candidates.values().stream().noneMatch(m->m.code().endsWith("_DB"))))throw stop("CATALOG_SHORT");
        var options=new LinkedHashMap<String,String>();
        candidates.forEach((k,v)->options.put(k,v.name()));
        if(!p.domain.equals("MEALS")&&!TASKS.contains("workout"))
            db.update("update public.qa_job set diagnostics=diagnostics||'workout:LOCAL ' where id=?",id);
        if(!p.domain.equals("WORKOUT")&&!TASKS.contains("meals"))
            db.update("update public.qa_job set diagnostics=diagnostics||'meals:LOCAL ' where id=?",id);
        String last="";
        for(int start=travel?7:0;start<(travel?14:p.length);start+=7){
            var days=new ArrayList<Integer>();
            var sessions=new ArrayList<Integer>();
            for(int i=start;i<Math.min(start+7,p.length);i++){
                days.add(i);
                var day=p.days.get(p.start.plusDays(i).toString());
                if(day==null)throw stop("MISSING_DAY");
                if(!day.exercises().isEmpty()){
                    if(p.busy.contains(p.start.plusDays(i).getDayOfWeek().getValue()))throw stop("BUSY");
                    sessions.add(i);
                }
            }
            if(days.size()==7&&!p.domain.equals("MEALS")&&sessions.size()!=p.frequency)throw stop("FREQUENCY");
            if(!addMeals&&!sessions.isEmpty()&&TASKS.contains("workout")){
                int minutes=travel?45:p.minutes;
                var result=call("workout",Map.of("days",sessions,"minutes",minutes,"options",options,
                    "goal",p.goal,"previous",last,"kg",travel?0:p.kg));
                int index=0;
                for(var row:result.path("days")){
                    int i=row.path("day").asInt();
                    if(i!=sessions.get(index++))throw stop("DAY");
                    String key=p.start.plusDays(i).toString();
                    Day day=p.days.get(key);
                    var exercises=new ArrayList<Exercise>();
                    int seconds=0;
                    for(var move:row.path("moves")){
                        last=move.path("ref").asString();
                        var option=candidates.get(last);
                        if(option==null)throw stop("CATALOG_ID");
                        int sets=move.path("sets").asInt(),reps=move.path("reps").asInt(),rest=move.path("rest").asInt();
                        String at=day.workoutTime().isBlank()?"":LocalTime.parse(day.workoutTime()).plusSeconds(seconds).withSecond(0).toString();
                        seconds+=sets*(reps*5+rest);
                        if(seconds>minutes*60||sets<1||reps<1||rest<15)throw stop("TIME");
                        exercises.add(new Exercise(option.id().toString(),option.name(),""+sets,"reps",""+reps,
                            option.code().endsWith("_DB")?""+p.kg:"",at,"CATALOG",UUID.randomUUID().toString(),exercises.size(),
                            null,null,"kg",null,rest,null,null,day.exercises().getFirst().sessionId()));
                    }
                    if(exercises.isEmpty())throw stop("EMPTY");
                    p.days.put(key,new Day(travel?day.title().replaceAll("[0-9]+ phút","45 phút"):day.title(),
                        day.workoutTime(),exercises,day.meals(),day.nutritionDay()));
                }
                if(index!=sessions.size())throw stop("COVERAGE");
            }
            if(!travel&&!recalc&&!p.domain.equals("WORKOUT")&&TASKS.contains("meals"))menu(p,days);
        }
        MonthlyPlannerService.validateDatedDays(p.days,p.start,p.start.plusDays(p.length),false);
        if(travel){
            if(!TASKS.contains("workout"))throw stop("TASK_OFF");
            p.revision++;p.phase="DRAFT_READY";
            return "Đã chỉnh tuần hai, không dùng tạ, tối đa 45 phút mỗi buổi.";
        }
        return answer;
    }
    private void menu(QaPlans.Plan p,List<Integer> days){
        var foods=Map.of("F1","Yến mạch","F2",p.vegetarian?"Chuối":"Sữa chua","F3","Cơm",
            "F4",p.vegetarian?"Đậu phụ":"Thịt gà","F5","Bí đỏ","F6","Đậu phụ","F7","Rau cải");
        var groups=List.of(List.of("F1","F2"),List.of("F3","F4","F5"),List.of("F3","F6","F7"));
        var result=call("meals",Map.of("options",foods,"groups",groups,"days",days,"vegetarian",p.vegetarian));
        int index=0;
        for(var row:result.path("days")){
            int i=row.path("day").asInt();
            if(i!=days.get(index++))throw stop("COVERAGE");
            var date=p.start.plusDays(i);
            Day d=p.days.get(date.toString());
            var rows=(List<Map<String,Object>>)d.nutritionDay().get("meals");
            int slot=0;
            for(var meal:row.path("meals")){
                List<Map<String,Object>> items=new ArrayList<>();
                for(var item:meal){
                    String name=foods.get(item.path("ref").asString());
                    if(name==null)throw stop("FOOD");
                    items.add(QaPlans.dish(name,item.path("grams").asInt()));
                }
                if(items.size()<2)throw stop("DISH");
                rows.get(slot++).put("items",items);
            }
            if(slot!=3)throw stop("MEAL");
            p.days.put(date.toString(),QaPlans.meals(d,rows,date));
        }
        if(index!=days.size())throw stop("COVERAGE");
    }
}
