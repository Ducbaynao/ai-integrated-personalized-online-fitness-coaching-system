package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.time.*;
import tools.jackson.databind.*;
import org.springframework.jdbc.core.JdbcTemplate;

final class QaTargets {
    static final ObjectMapper JSON=new ObjectMapper();
    record Plan(UUID id,int revision,String kind,String title,Instant created,Instant edited,String body){
        JsonNode payload(){return JSON.readTree(body);}
        int weeks(){return payload().path("durationDays").asInt(0)/7;}
        String label(){return title+(weeks()>0?" "+weeks()+" tuần":"");}
    }
    record Target(String scope,String day,String parent,String id,String name,int order){}
    static String clean(String s){return ContextInterpreter.clean(s);}
    static List<Plan> read(JdbcTemplate db,UUID actor,UUID subject,UUID chat){
        return db.query("""
            select d.id,d.current_revision,'draft',r.payload_json->>'title',d.created_at,d.updated_at,r.payload_json::text
            from fitness.ai_workflow_drafts d join fitness.ai_workflow_draft_revisions r
            on r.draft_id=d.id and r.revision=d.current_revision
            where d.actor_id=? and d.subject_id=? and d.conversation_id=? and d.erased_at is null
            and d.workflow_type='PLAN_RANGE_CREATE' and d.status='DRAFT_READY'
            and (d.expires_at is null or d.expires_at>clock_timestamp())
            union all select id,version,'library',name,null,updated_at,jsonb_build_object('days',days)::text
            from fitness.monthly_planner_templates where owner_id=? and owner_id=?
            union all select id,selection_version,'active','Đang sử dụng',null,applied_at,jsonb_build_object('days',snapshot_days)::text
            from fitness.monthly_planner_selections where student_id=? and student_id=? and status='ACTIVE'
            and applied_start_date <= (now() at time zone applied_timezone)::date
            and applied_end_exclusive > (now() at time zone applied_timezone)::date
            order by 5 desc nulls last,1
            """,(r,n)->new Plan(r.getObject(1,UUID.class),r.getInt(2),r.getString(3),
            Objects.requireNonNullElse(r.getString(4),"Bản nháp"),r.getTimestamp(5)==null?null:r.getTimestamp(5).toInstant(),
            r.getTimestamp(6).toInstant(),r.getString(7)),actor,subject,chat,actor,subject,actor,subject);
    }
    static List<Plan> candidates(List<Plan> all,String msg,LocalDate today,ZoneId zone){
        String kind=msg.contains("dang su dung")?"active":msg.contains("trong kho")?"library":"draft";
        var list=all.stream().filter(p->p.kind.equals(kind))
            .filter(p->!msg.contains("giam can")||clean(p.title).contains("giam can"))
            .filter(p->!msg.contains("tang co")||clean(p.title).contains("tang co"))
            .filter(p->!msg.contains("o nha")||p.payload().path("location").asString("").equals("HOME"))
            .filter(p->!msg.contains("4 buoi")||p.payload().path("frequency").asInt(0)==4)
            .filter(p->!msg.contains("hom qua")||p.created!=null&&p.created.atZone(zone).toLocalDate().equals(today.minusDays(1)))
            .filter(p->!msg.matches(".*\\d+ tuan.*")||msg.contains(" "+p.weeks()+" tuan"))
            .toList();
        if(list.isEmpty())return list;
        if(msg.contains("vua chinh")){
            var latest=list.stream().filter(p->p.revision>1).map(Plan::edited).max(Instant::compareTo);
            return list.stream().filter(p->p.revision>1&&latest.filter(p.edited::equals).isPresent()).toList();
        }
        if(msg.contains("vua tao")||msg.contains("vua roi")||msg.contains("truoc do")){
            int index=msg.contains("truoc do")?1:0;
            if(index>=list.size())return List.of();
            return list.stream().filter(p->Objects.equals(p.created,list.get(index).created)).toList();
        }
        return list;
    }
    static List<Target> items(Plan p){
        var out=new ArrayList<Target>();
        var days=p.payload().path("days");
        var keys=new ArrayList<>(days.propertyNames());
        keys.sort(Comparator.comparingInt((String s)->s.matches("\\d{1,4}")?Integer.parseInt(s):0).thenComparing(s->s));
        int day=0;
        for(String date:keys){
            var d=days.path(date);
            out.add(new Target("DAY",date,p.id.toString(),date,date,++day));
            if(day%7==1)out.add(new Target("WEEK",date,p.id.toString(),date,"tuần",(day+6)/7));
            var sessions=new HashSet<String>();
            for(String group:List.of("exercises","meals")){
                var entries=new ArrayList<JsonNode>();
                d.path(group).forEach(entries::add);
                entries.sort(Comparator.comparingInt(e->e.path("order").asInt(Integer.MAX_VALUE)));
                for(var e:entries){
                    if(e.path("deleted").asBoolean(false))continue;
                    String id=e.path("itemId").asString(""),sid=e.path("sessionId").asString("");
                    String name=e.path("name").asString("");
                    int index=e.path("order").asInt(-1);
                    if(group.equals("exercises")){
                        if(sid.isBlank())continue;
                        if(sessions.add(sid))out.add(new Target("SESSION",date,date,sid,name,index));
                        if(!id.isBlank())out.add(new Target("EXERCISE",date,sid,id,name,index));
                    }else if(!id.isBlank()){
                        out.add(new Target("MEAL",date,date,id,name,index));
                        for(var food:e.path("items")){
                            String fid=food.path("itemId").asString("");
                            if(!fid.isBlank()&&!food.path("deleted").asBoolean(false))
                                out.add(new Target("DISH",date,id,fid,food.path("name").asString(""),food.path("order").asInt(-1)));
                        }
                    }
                }
            }
        }
        return out;
    }
    static Target child(Plan p,String scope,String day,String parent,String name,int pos){
        var hits=items(p).stream().filter(t->t.scope.equals(scope)
            &&(day==null||day.equals(t.day))&&(parent==null||parent.equals(t.parent))
            &&(name==null||clean(t.name).equals(clean(name)))).sorted(Comparator.comparingInt(Target::order)).toList();
        if(pos==0)return unique(hits);
        if(hits.size()<pos||hits.stream().map(Target::order).distinct().count()!=hits.size()
            ||hits.stream().anyMatch(t->t.order<0))return null;
        return hits.get(pos-1);
    }
    static Target unique(List<Target> hits){return hits.size()==1?hits.getFirst():null;}
    static Target session(Plan p,String ref,LocalDate today){
        var list=items(p).stream().filter(t->t.scope.equals("SESSION")).toList();
        if(ref.equals("LAST"))return list.isEmpty()?null:list.getLast();
        if(ref.equals("NEXT"))return list.stream().filter(t->t.day.matches("\\d{4}-\\d\\d-\\d\\d")&&LocalDate.parse(t.day).isAfter(today)).findFirst().orElse(null);
        if(ref.matches("[1-9]\\d{0,2}"))return Integer.parseInt(ref)>list.size()?null:list.get(Integer.parseInt(ref)-1);
        return unique(list.stream().filter(t->t.day.matches("\\d{4}-\\d\\d-\\d\\d") &&
            (ref.equals("YESTERDAY")?t.day.equals(today.minusDays(1).toString()):
            LocalDate.parse(t.day).getDayOfWeek().name().substring(0,3).equals(ref))).toList());
    }
}
