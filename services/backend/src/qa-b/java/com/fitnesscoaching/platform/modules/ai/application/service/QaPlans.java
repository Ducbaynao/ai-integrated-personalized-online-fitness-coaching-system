package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.*;
import java.time.temporal.TemporalAdjusters;
import java.util.*;
import java.util.regex.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.*;
import static com.fitnesscoaching.platform.modules.ai.application.service.QaTargets.JSON;

/** Synthetic only. The generation result stays in the existing CAS checkpoint until explicit Save. */
@RestController
@RequestMapping("/api/v1/ai/qa-plans")
class QaPlans implements QaMain.Extension {
    private final JdbcTemplate db;
    private final MonthlyPlannerService planner;
    QaPlans(JdbcTemplate db, MonthlyPlannerService planner){this.db=db;this.planner=planner;}

    public boolean allowed(String method,String path){
        String template="/api/v1/planner/templates/[a-f0-9-]{36}";
        String plan="/api/v1/ai/qa-plans/[a-f0-9-]{36}";
        if("OFFLINE".equals(System.getenv("QA_BLOCKS")) &&
            (method.equals("GET") && path.matches(plan+"/jobs(?:/[a-f0-9-]{36})?") ||
             method.equals("POST") && path.matches(plan+"/jobs(?:/[a-f0-9-]{36}/cancel)?")))return true;
        return switch(method){
            case "GET" -> path.matches(plan+"|/api/v1/planner/(templates|active-selection|months/[0-9]{4}-[0-9]{2})");
            case "POST" -> path.matches(plan+"/save|"+template+"/apply-range");
            case "PUT" -> path.matches(template);
            default -> false;
        };
    }
    public ContextPreview preview(JdbcTemplate db, PlatformTransactionManager tm, ContextInterpreter client){
        return new QaPreview(db,tm,client){
            @Override boolean refresh(Memory memory,UUID actor){
                var p=JSON.readValue(memory.generated,Plan.class);
                if(p.id==null||!p.phase.equals("SAVED"))return false;
                var saved=planner.templates(actor,true).stream().filter(x->p.id.equals(x.id())).findFirst().orElse(null);
                if(saved==null||saved.version()<=p.savedVersion||!p.start.equals(saved.startDate())||
                    !p.start.plusDays(p.length).equals(saved.endExclusive()))return false;
                p.days=new TreeMap<>(saved.days());
                p.savedVersion=saved.version();
                p.name=saved.name();
                p.revision++;
                memory.generated=JSON.writeValueAsString(p);
                return true;
            }
            @Override boolean localPlan(String previous,String msg){
                if(msg.contains("whey"))return false;
                if(previous==null)return msg.contains("thuc don")||msg.contains("lich tap")||msg.contains("giao an")&&msg.contains("tuan");
                var p=JSON.readValue(previous,Plan.class);
                return p.id!=null||p.phase.equals("AWAITING_CONFIRMATION")||p.phase.equals("COLLECTING");
            }
            @Override String complete(Memory m,String previous,String msg,AgentTimeContext tc,String fallback){
                Plan p=previous==null?new Plan():JSON.readValue(previous,Plan.class);
                String response;
                try {
                    var work=QaSession.WORK.get();
                    String normalized=work==null?msg:work.interpret(msg);
                    if(work!=null&&normalized.equals("qa_exclusion_review"))
                        {
                            p.unsafe=true;
                            m.generated=JSON.writeValueAsString(p);
                            return "Bạn chọn món thay thế nhé. Mình chưa thể đối chiếu thành phần món cần loại trừ.";
                        }
                    response=transition(p,m,normalized,tc,fallback);
                    if(work!=null)response=work.adapt(p,previous,normalized,response);
                } catch (ResponseStatusException|DateTimeException invalid) {
                    m.generated=previous;
                    return "Thời gian hoặc nội dung bị xung đột. Bạn chọn lại nhé.";
                }
                m.generated=JSON.writeValueAsString(p);
                return response;
            }
        };
    }

    static class Plan {
        public UUID id;
        public String phase="IDLE", domain="BOTH", name, timezone, goal, equipment, location;
        public int revision, minutes, frequency, length;
        public long savedVersion;
        public boolean vegetarian, unsafe;
        public String proposedTime="16:00";
        public LocalDate start;
        public Set<Integer> busy=new TreeSet<>();
        public Map<String,Day> days=new TreeMap<>();
        public int focus;
        public String workoutTime="";
        public int kg;
        public String summary;
    }
    record Version(UUID id,int revision){}
    private QaPreview.Memory load(UUID chat,QaSession session,boolean write){
        if(!session.actor().equals(session.subject())||!session.valid(db,write))throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        var rows=db.queryForList("select body from public.qa_preview where actor=? and chat=?"+(write?" for update":""),String.class,session.actor(),chat);
        if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return JSON.readValue(rows.getFirst(),QaPreview.Memory.class);
    }
    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Void> status(ResponseStatusException error){
        return org.springframework.http.ResponseEntity.status(error.getStatusCode()).build();
    }
    @GetMapping("/{chat}")
    Plan read(@PathVariable UUID chat,jakarta.servlet.http.HttpServletRequest request){
        var m=load(chat,(QaSession)request.getAttribute(QaSession.ATTRIBUTE),false);
        return m.generated==null?new Plan():JSON.readValue(m.generated,Plan.class);
    }
    @PostMapping("/{chat}/save")
    @org.springframework.transaction.annotation.Transactional
    public Plan save(@PathVariable UUID chat,jakarta.servlet.http.HttpServletRequest request,@RequestBody Version expected){
        var session=(QaSession)request.getAttribute(QaSession.ATTRIBUTE);
        var m=load(chat,session,true);
        if(m.generated==null)throw new ResponseStatusException(HttpStatus.CONFLICT);
        var p=JSON.readValue(m.generated,Plan.class);
        if(p.id==null||!p.id.equals(expected.id)||p.revision!=expected.revision||p.unsafe)
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        if(p.phase.equals("SAVED"))return p;
        if(!p.phase.equals("DRAFT_READY"))throw new ResponseStatusException(HttpStatus.CONFLICT);
        var saved=planner.saveTemplate(session.actor(),p.id,new SaveTemplate(p.name,p.savedVersion,p.days,
            "qa-"+p.id+"-"+p.revision,2,"DATED_RANGE",p.start,p.start.plusDays(p.length),p.timezone,
            Map.of("busyDays",p.busy,"nutritionStatus","UNVERIFIED","qaPreview",true)));
        p.savedVersion=saved.version();
        p.phase="SAVED";
        m.generated=JSON.writeValueAsString(p);
        String fingerprint=QaPreview.fingerprint(db,session.actor());
        var plans=QaTargets.read(db,session.actor(),session.actor(),chat);
        m.signature=UUID.nameUUIDFromBytes((session.actor().toString()+session.actor()+plans+fingerprint).getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        db.update("update public.qa_preview set version=version+1, body=? where chat=? and actor=?",JSON.writeValueAsString(m),chat,session.actor());
        if(!session.valid(db,false))throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        return p;
    }

    static int number(String s,String regex,int fallback){
        var m=Pattern.compile(regex).matcher(s);
        return m.find()?Integer.parseInt(m.group(1)):fallback;
    }
    static String time(String s){
        var m=Pattern.compile("\\b([01]?\\d|2[0-3])\\s*(?:h|gio|:)\\s*([0-5]\\d)?\\b").matcher(s);
        return m.find()?"%02d:%02d".formatted(Integer.parseInt(m.group(1)),m.group(2)==null?0:Integer.parseInt(m.group(2))):"";
    }
    static boolean consent(String s){
        return s.matches("(?:(?:vang|da|ok|u) )?(?:dong y|ok(?:e|ay)?|duoc(?: roi)?|dung roi|chot|tiep tuc|cu nhu vay|lam|tao(?: giao an)?|(?:xep|len) lich|trien khai)(?: (?:luon|di|nhe|nha|cho toi|giup minh))*");
    }

    String transition(Plan p,QaPreview.Memory memory,String s,AgentTimeContext tc,String fallback){
        s=s.replaceAll("[,!.?]+"," ").replaceAll("\\s+"," ").strip();
        if(s.matches("khong can nua|huy yeu cau|thoi bo di")&&p.id==null){
            p.phase="CANCELLED";return "Đã dừng yêu cầu.";
        }
        if(s.contains("whey"))return fallback;
        if(s.contains("toi khong muon")||s.contains("dung thay")||s.contains("khong sua"))return "Mình giữ nguyên.";
        if(s.contains("khong an hai san")||s.contains("khong an duoc hai san")||s.contains("khong dung thit bo")||s.contains("an chay")&&p.id!=null){
            if(p.id!=null)return "Mình chưa đổi món. Bạn chọn món cụ thể cần thay nhé.";
            p.vegetarian=true;
        }
        if(s.matches(".*(di ung|chan thuong|dau goi|dau lung|han che van dong|khong an.*(com|dau|trung|sua|ga)).*")){
            p.unsafe=true;
        }
        if(p.unsafe)return "Cần kiểm tra giới hạn an toàn trước khi tiếp tục. Mình chưa tạo hay lưu thay đổi.";
        if(s.startsWith("chua")||s.matches(".*(dung tao|dung ap dung|dung luu|khong luu|khong muon doi|khong ap dung|khong tao|dung doi|chua tao).*"))
            return "Mình giữ nguyên. Bạn muốn điều chỉnh gì?";
        if(p.id!=null){
            if(s.matches(".*(khong doi|khong xoa|khong them|khong thay|dung sua|dung xoa|dung them).*"))return "Mình giữ nguyên bản nháp.";
            if(consent(s)||s.contains("quay lai"))return "Giáo án hiện có vẫn được giữ nguyên.";
            var before=JSON.writeValueAsString(p);
            String answer=edit(p,s);
            if(p.revision==JSON.readValue(before,Plan.class).revision&&!before.equals(JSON.writeValueAsString(p)))
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            return answer;
        }
        if(p.phase.equals("AWAITING_CONFIRMATION")&&consent(s)){
            if(p.workoutTime.isEmpty())p.workoutTime=p.proposedTime;
            return generate(p);
        }
        if(p.phase.equals("IDLE")&&!s.matches(".*(tao |tang co|giam can|thuc don|len lich|lap lich).*"))return fallback;
        if(p.phase.equals("CANCELLED"))return "Bạn có thể bắt đầu yêu cầu mới trong cuộc trò chuyện mới.";
        p.phase="COLLECTING";
        p.timezone=tc.timezone();
        if(s.contains("tang co"))p.goal="tăng cơ";
        if(s.contains("giam can"))p.goal="giảm cân";
        if(s.contains("thuc don")&&!s.contains("giao an")&&!s.contains("lich tap"))p.domain="MEALS";
        if(s.contains("lich tap")&&!s.contains("thuc don")&&!s.contains("giao an")||s.contains("khong can thuc don"))p.domain="WORKOUT";
        if(s.contains("lich tap")&&s.contains("thuc don")&&!s.contains("khong can"))p.domain="BOTH";
        if(s.contains("an chay")||s.contains("don chay"))p.vegetarian=true;
        s=s.replace("chin ngay","9 ngay");
        int oldLength=p.length;
        p.length=number(s,"\\b(\\d{1,3}) ngay",number(s,"\\b(\\d{1,2}) tuan",0)*7);
        if(p.length==0)p.length=oldLength;
        if(p.length==0)p.length=number(String.join(" ",memory.fields.getOrDefault("days",List.of())),"(\\d{1,3})",0);
        if(s.contains("tuan sau"))p.start=tc.localToday().with(TemporalAdjusters.next(DayOfWeek.MONDAY));
        else if(s.contains("ngay mai"))p.start=tc.localToday().plusDays(1);
        else if(s.contains("hom nay")||s.contains("ngay toi"))p.start=tc.localToday();
        if(s.contains("o nha")||s.contains("tai nha"))p.location="nhà";
        if(s.contains("gym"))p.location="phòng gym";
        if(s.contains("khong co ta")||s.contains("khong dung cu")){p.equipment="không tạ";p.kg=0;}
        else if(s.contains("ta ")||s.endsWith(" ta")){
            p.kg=number(s,"(\\d{1,2})\\s*kg",0);
            p.equipment=(s.contains("doi ta")||s.contains("hai qua")?"đôi ":"")+"tạ"+(p.kg>0?" "+p.kg+" kg":"");
        }
        p.frequency=number(s,"\\b(\\d) buoi",p.frequency);
        p.minutes=number(s,"\\b(\\d{1,3})\\s*(?:phut|p)\\b",p.minutes);
        busy(p,s);
        if(!time(s).isBlank()&&!s.contains("bua"))p.workoutTime=time(s);
        else if(s.contains("buoi toi"))p.proposedTime="19:00";
        else if(s.contains("buoi sang"))p.proposedTime="08:00";
        if(p.length<1||p.length>90)return "Bạn cần giáo án trong bao nhiêu ngày (1–90)?";
        boolean workout=!p.domain.equals("MEALS");
        if(workout&&p.goal==null)return "Bạn muốn đạt mục tiêu gì?";
        if(p.start==null)return "Bạn muốn bắt đầu từ ngày nào?";
        if(workout){
            if(p.frequency<1||p.frequency>7-p.busy.size())return "Bạn sắp xếp được mấy buổi mỗi tuần, trừ các ngày bận?";
            if(p.location==null)return "Bạn tập tại nhà hay phòng gym?";
            if(p.equipment==null)return "Bạn có dụng cụ nào để tập?";
            if(p.minutes<10||p.minutes>180)return "Mỗi buổi bạn dành bao nhiêu phút (10–180)?";
        }
        p.phase="AWAITING_CONFIRMATION";
        p.name=(p.domain.equals("MEALS")?"Thực đơn":p.domain.equals("WORKOUT")?"Lịch tập":"Giáo án")+
            (p.goal==null?"":" "+p.goal)+(p.vegetarian?" chay":"")+" "+p.length+" ngày";
        p.summary=p.name+" · "+p.start+(workout?" · "+p.frequency+" buổi/tuần · "+p.minutes+" phút · "+p.location+" · "+p.equipment+
            (p.workoutTime.isEmpty()?" · Đề xuất "+p.proposedTime:" · "+p.workoutTime)+
            (p.busy.isEmpty()?"":" · Nghỉ "+p.busy.stream().map(i->i==7?"CN":"T"+(i+1)).toList()):"");
        return p.summary+"\nMình tạo giáo án nhé?";
    }
    void busy(Plan p,String s){
        if(!s.matches(".*(ban | ban$|khong tap|nghi thu).*"))return;
        if(s.contains("chu nhat"))p.busy.add(7);
        String[] names={"hai","ba","tu","nam","sau","bay"};
        for(int i=0;i<6;i++)if(s.matches(".*thu ("+names[i]+"|"+(i+2)+")\\b.*"))p.busy.add(i+1);
    }

    record Move(UUID id,String name,String code){}
    String generate(Plan p){
        boolean train=!p.domain.equals("MEALS");
        var moves=db.query("select id,name,code from fitness.exercises where code like 'QA43_%' and admin_status='ACTIVE' and deleted_at is null order by code",
            (rs,i)->new Move(rs.getObject(1,UUID.class),rs.getString(2),rs.getString(3)))
            .stream().filter(x->!x.code.endsWith("_DB")||p.kg>0).toList();
        if(train&&(moves.size()<3||p.frequency>7-p.busy.size()))return "Chưa đủ bài tập hoặc ngày trống. Bạn điều chỉnh lại nhé.";
        var out=new TreeMap<String,Day>();
        int total=0,week=0;
        for(int i=0;i<p.length;i++){
            if(i%7==0)week=0;
            LocalDate d=p.start.plusDays(i);
            String key=d.toString();
            Day old=p.days.get(key);
            Day day=old!=null?old:p.domain.equals("WORKOUT")?new Day("","",List.of(),List.of()):menu(p,i);
            boolean active=train&&week<p.frequency&&!p.busy.contains(d.getDayOfWeek().getValue());
            List<Exercise> list=new ArrayList<>();
            String start="";
            if(active){
                week++;total++;
                start=day.workoutTime().isEmpty()?p.workoutTime:day.workoutTime();
                String session=UUID.randomUUID().toString();
                int count=Math.min(Math.min(6,moves.size()),Math.max(1,p.minutes/8));
                for(int j=0;j<count;j++){
                    var e=moves.get((total+j-1)%moves.size());
                    if(!start.isBlank()&&LocalTime.parse(start).toSecondOfDay()/60+p.minutes>1440)
                        throw new ResponseStatusException(HttpStatus.CONFLICT);
                    String time=start.isBlank()?"":LocalTime.parse(start).plusMinutes((long)j*p.minutes/count).toString();
                    list.add(new Exercise(e.id.toString(),e.name,"3","reps","10",e.code.endsWith("_DB")?String.valueOf(p.kg):"",time,
                        "CATALOG",UUID.randomUUID().toString(),j,null,null,"kg",null,60,null,null,session));
                }
            }
            out.put(key,new Day(active?"Buổi "+total+" · "+p.minutes+" phút":"",start,list,day.meals(),day.nutritionDay()));
        }
        if(train&&total==0)return "Không có ngày trống trong khoảng này. Bạn đổi ngày bắt đầu nhé.";
        MonthlyPlannerService.validateDatedDays(out,p.start,p.start.plusDays(p.length),false);
        p.days=out;
        if(p.id==null)p.id=UUID.randomUUID();
        p.phase="DRAFT_READY";p.revision++;
        return "Đã tạo bản nháp"+(train?" · "+total+" buổi":"")+(p.domain.equals("WORKOUT")?"":" · "+p.length+" ngày ăn");
    }

    static Map<String,Object> dish(String name,int grams){
        return Map.of("itemId",UUID.randomUUID().toString(),"foodNameQuery",name,"foodName",name,"quantity",grams,
            "basis","GRAM","resolutionStatus","CUSTOM_REFERENCE","allergenVerificationStatus","UNVERIFIED");
    }
    static Day menu(Plan p,int i){
        var meals=new ArrayList<Map<String,Object>>();
        for(int j=0;j<3;j++){
            var row=new HashMap<String,Object>();
            row.put("mealId",UUID.randomUUID().toString());
            row.put("mealSlot",List.of("BREAKFAST","LUNCH","DINNER").get(j));
            row.put("title",List.of("Bữa sáng","Bữa trưa","Bữa tối").get(j));
            row.put("suggestedTime",List.of("07:00","12:00","18:30").get(j));
            row.put("timeStatus","SUGGESTED");
            row.put("totalsComplete",false);
            row.put("items",j==0?List.of(dish("Yến mạch",50),dish(p.vegetarian?"Chuối":"Sữa chua",100)):
                List.of(dish("Cơm",150),dish(p.vegetarian||j==2?"Đậu phụ":"Thịt gà",120),dish((i+j)%2==0?"Bí đỏ":"Rau cải",100)));
            meals.add(row);
        }
        return meals(new Day("","",List.of(),List.of()),meals,p.start.plusDays(i));
    }
    static Day meals(Day day,List<Map<String,Object>> rows,LocalDate date){
        var flat=new ArrayList<Meal>();
        for(var row:rows){
            var items=(List<Map<String,Object>>)row.get("items");
            String food=String.join(", ",items.stream().map(d->d.get("foodName")+" "+d.get("quantity")+" g").toList());
            flat.add(new Meal((String)row.get("title"),food,(String)row.getOrDefault("time",""),"",
                (String)row.get("mealId"),flat.size(),(String)row.get("suggestedTime")));
        }
        return new Day(day.title(),day.workoutTime(),day.exercises(),flat,Map.of("date",date.toString(),"meals",rows,"totalsComplete",false,"validationStatus","UNVERIFIED"));
    }

    String edit(Plan p,String s){
        String t=time(s);
        if(s.contains("chi doi buoi dau")&&t.isBlank())return "Bạn muốn đổi buổi đầu sang mấy giờ?";
        if(s.contains("tuan thu")||s.contains("cong tac"))return "Bạn chọn ngày cụ thể cần đổi trong lịch nhé.";
        if(s.matches(".*(tao |lap ).*(giao an|lich tap|thuc don).*"))return "Bạn mở cuộc trò chuyện mới để tạo thêm giáo án nhé.";
        int frequency=number(s,"\\b(\\d) buoi",0);
        int minutes=number(s,"(\\d+)\\s*phut",0);
        if(!t.isBlank()&&!s.contains("bua")&&s.matches(".*thu (hai|ba|tu|nam|sau|bay).*")&&!s.contains("buoi thu"))return "Bạn muốn đổi buổi số mấy trong giáo án?";
        if(s.contains("them")&&s.matches(".*(thuc don|bua an).*")&&p.domain.equals("WORKOUT")){
            p.domain="BOTH";
            p.name=p.name.replace("Lịch tập","Giáo án");
            p.days.replaceAll((k,d)->{
                Day menu=menu(p,(int)java.time.temporal.ChronoUnit.DAYS.between(p.start,LocalDate.parse(k)));
                return new Day(d.title(),d.workoutTime(),d.exercises(),menu.meals(),menu.nutritionDay());
            });
        }else if(!p.domain.equals("MEALS")&&(frequency>0||minutes>0||s.contains("ban thu")||s.endsWith(" ban"))){
            int before=p.busy.size();
            busy(p,s);
            if(frequency==0&&minutes==0&&before==p.busy.size())return "Bạn muốn nghỉ thứ mấy?";
            if(frequency>7-p.busy.size()||frequency==0&&p.frequency>7-p.busy.size())return "Không đủ ngày trống. Bạn giảm số buổi nhé.";
            if(frequency!=0)p.frequency=frequency;
            if(minutes!=0&&minutes>=10&&minutes<=180)p.minutes=minutes;
            return generate(p);
        }else if(s.contains("bua")||s.contains("mon")||s.contains("thit ga")){
            int n=number(s,"ngay (?:thu )?(\\d+)",s.contains("ngay thu ba")?3:s.contains("ngay dau")?1:-p.focus);
            if(n<1||n>p.length)return "Bạn muốn chỉnh ngày thứ mấy?";
            LocalDate date=p.start.plusDays(n-1);
            Day day=p.days.get(date.toString());
            if(day.nutritionDay()==null)return "Bạn muốn thêm thực đơn vào giáo án này?";
            var rows=(List<Map<String,Object>>)day.nutritionDay().get("meals");
            int slot=s.contains("trua")||s.contains("thit ga")?1:s.contains("toi")&&s.contains("bua toi")?2:s.contains("sang")||s.contains("sua chua")?0:-1;
            if(slot<0)return "Bạn muốn chỉnh bữa nào?";
            var row=rows.get(slot);
            var items=new ArrayList<>((List<Map<String,Object>>)row.get("items"));
            if(!t.isBlank()){row.put("time",t);row.put("timeStatus","EDITED");}
            else if(s.contains("them")&&s.contains("trung")&&!p.vegetarian)items.add(dish("Trứng",50));
            else if(s.contains("xoa")&&s.contains("sua chua")&&items.removeIf(x->"Sữa chua".equals(x.get("foodName")))){}
            else if(s.contains("thay")&&s.contains("thit ga")&&s.contains("dau phu")&&items.stream().anyMatch(x->"Thịt gà".equals(x.get("foodName"))))
                items.replaceAll(x->"Thịt gà".equals(x.get("foodName"))?dish("Đậu phụ",number(s,"(\\d+)\\s*g",120)):x);
            else return "Bạn nói rõ món và thay đổi mong muốn nhé.";
            row.put("items",items);
            p.focus=-n;
            p.days.put(date.toString(),meals(day,rows,date));
        }else if(!t.isBlank()){
            int n=number(s,"buoi (?:thu )?(\\d+)",s.contains("buoi dau")?1:s.contains("buoi thu hai")?2:s.startsWith("a ")?p.focus:0);
            var keys=p.days.keySet().stream().filter(k->!p.days.get(k).exercises().isEmpty()).sorted().toList();
            if(n<1||n>keys.size())return "Bạn muốn chỉnh buổi số mấy?";
            if(LocalTime.parse(t).toSecondOfDay()/60+p.minutes>1440)return "Buổi tập sẽ qua nửa đêm. Bạn chọn giờ sớm hơn nhé.";
            String k=keys.get(n-1);
            Day d=p.days.get(k);
            var ex=new ArrayList<Exercise>();
            for(var e:d.exercises()){
                String at=LocalTime.parse(t).plusMinutes((long)ex.size()*p.minutes/d.exercises().size()).toString();
                ex.add(new Exercise(e.id(),e.name(),e.sets(),e.kind(),e.count(),e.load(),at,e.source(),e.itemId(),e.order(),null,null,e.loadUnit(),null,e.restSeconds(),e.notes(),null,e.sessionId()));
            }
            p.focus=n;
            p.days.put(k,new Day(d.title(),t,ex,d.meals(),d.nutritionDay()));
        }else return "Bạn muốn chỉnh buổi tập hoặc bữa ăn nào?";
        MonthlyPlannerService.validateDatedDays(p.days,p.start,p.start.plusDays(p.length),false);
        p.phase="DRAFT_READY";p.revision++;
        return "Đã chỉnh bản nháp. Bạn xem lại nhé.";
    }
}
