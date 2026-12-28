package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalTime;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.regex.Pattern;

/** A single grounded exercise mutation, checked again against the authorized draft. */
final class ExerciseEdit {
    private static final Map<String,String> ALIASES = Map.of(
            "nhay day","Jump Rope", "skipping rope","Jump Rope", "jump rope","Jump Rope",
            "hit dat","Push Up","chong day","Push Up","squat khong ta","Air Squat",
            "van do","Plank","cho chim","Bird Dog");

    static String canonical(String name) {
        return ALIASES.getOrDefault(PlanAvailability.fold(name), name);
    }

    // Validate contradictions in the supplied evidence, never choose a date here.
    static void checkSessionEvidence(String message, LocalDate date) {
        String text = PlanAvailability.fold(message).replaceAll("\\s+", " ");
        check(!Pattern.compile("\\b(khong|chua|ko|dung them|huy|neu)\\b").matcher(text).find());
        check(!Pattern.compile("(?iuU)\\bđừng\\b").matcher(message).find());
        // Keep session and plan ordinals distinct from weekday references.
        String calendar = text.replaceAll("\\b(gio|\\d{1,2}h) ngay (?=thu )", "$1 ");
        var windows = PlanAvailability.parse(calendar).windows();
        if (!windows.isEmpty()) {
            check(windows.stream().anyMatch(w -> w.weekday() == date.getDayOfWeek()));
        }
    }

    private static void check(boolean ok) {
        if (!ok) throw PlanPatch.exerciseError();
    }

    static PlanPatch.Result apply(Map<String,Object> days, Map<String,Object> meals, PlanPatch.Op op,
            String message, Map<String,Object> prefs, Function<String,PlanRangeGenerationService.CandidateTarget> lookup) {
        return apply(days,meals,op,message,prefs,lookup,null,false);
    }

    static PlanPatch.Result apply(Map<String,Object> days, Map<String,Object> meals, PlanPatch.Op op,
            String message, Map<String,Object> prefs, Function<String,PlanRangeGenerationService.CandidateTarget> lookup,
            String soloTime, boolean confirmedImage) {
        String date=op.date().toString();
        check(days.containsKey(date) && op.exercise()!=null && op.exercise().matches("[\\p{L}][\\p{L} -]{1,59}"));
        String name=canonical(op.exercise());
        boolean separate="ADD_SESSION".equals(op.kind());
        boolean targeted=ExerciseTaskV33.v35() && "ADD_TO_SESSION".equals(op.kind());
        boolean adding=targeted || separate || "ADD_EXERCISE".equals(op.kind());
        boolean update="UPDATE_EXERCISE".equals(op.kind());
        boolean structured=Boolean.parseBoolean(System.getenv("AI_AGENT_V28_ENABLED"));
        if (structured) {
            if (separate && Boolean.parseBoolean(System.getenv("AI_AGENT_V361_ENABLED"))) {
                checkSessionEvidence(message, op.date());
            }
            check((separate || targeted)==(op.time()!=null) && (op.time()==null || PlanGenerationGuard.validTime(op.time())));
            check(op.sets()==null || (adding || update) && op.sets()>=1 && op.sets()<=5);
            check(!update || op.sets()!=null || op.amount()!=null);
            check(!"REMOVE_EXERCISE".equals(op.kind()) || op.amount()==null && op.sets()==null);
            check((op.amount()==null)==(op.unit()==null));
            if (op.amount()!=null) check(Set.of("REPS","DURATION").contains(op.unit())
                    && op.amount()>0 && op.amount()<=("REPS".equals(op.unit())?20:60));
        } else {
        String verb=adding ? "(?:them|bo sung)" : update ? "(?:sua|chinh)" : "(?:xoa|bo)";
        String text=PlanAvailability.fold(message).trim().replaceAll("\\s+"," ");
        String label=op.date().getDayOfWeek().getValue()==7 ? "chu nhat" : "thu "+(op.date().getDayOfWeek().getValue()+1);
        String numeric="0?"+op.date().getDayOfMonth()+"/0?"+op.date().getMonthValue()+"/"+op.date().getYear();
        check(separate==(op.time()!=null) && update==(op.sets()!=null) && (!update || op.sets()>=1 && op.sets()<=5));
        String time="";
        if (separate) {
            check(PlanGenerationGuard.validTime(op.time()));
            var t=LocalTime.parse(op.time());
            time="0?"+t.getHour()+"(?: gio|h|:)"+(t.getMinute()==0?"(?:00)?":op.time().substring(3))+" ";
        }
        check(text.matches("(?:hay |vui long )?"+verb+" (?:cho toi )?(?:bai (?:tap )?)?"
                +Pattern.quote(PlanAvailability.fold(op.exercise()))+" "+(update?"thanh "+op.sets()+" hiep ":"")
                +"(?:vao |luc )?(?:buoi tap )?"+time+"(?:ngay )?(?:"+label+"|"+numeric+")(?: nhe)?[.!]*"));
        }
        var day=new LinkedHashMap<>(PlanPatch.map(days.get(date)));
        boolean solo=soloTime!=null;
        check(day.get("exercises") instanceof List<?> && (solo || day.get("estimatedDurationMinutes") instanceof Number));
        var rows=new ArrayList<Map<String,Object>>();
        for (Object obj:(List<?>)day.get("exercises")) rows.add(new LinkedHashMap<>(PlanPatch.map(obj)));
        if (solo) check(adding && structured && rows.isEmpty() && PlanPatch.skipped(day)
                && PlanGenerationGuard.validTime(soloTime));
        else check(!rows.isEmpty() && !Boolean.TRUE.equals(day.get("isRestDay")));
        var matches=rows.stream().filter(r->name.equalsIgnoreCase(canonical(String.valueOf(r.get("displayName"))))).toList();
        Map<String,Object> first=solo?Map.of("sessionId","solo-"+date,"time",soloTime):rows.getFirst();
        var last=solo?first:rows.getLast();
        var main=first.get("sessionId");
        check(main!=null && rows.stream().allMatch(r->PlanGenerationGuard.validTime(r.get("time"))));
        Object selected=main;
        if (targeted) {
            var starts=new LinkedHashMap<Object,Object>();
            for(var row:rows) starts.putIfAbsent(row.get("sessionId"),row.get("time"));
            var ids=starts.entrySet().stream().filter(e->op.time().equals(e.getValue())).toList();
            check(ids.size()==1);
            selected=ids.getFirst().getKey();
        }
        if (adding) {
            if (structured && rows.stream().mapToInt(r -> number(r,"sets")).sum()
                    + (op.sets()==null ? 1 : op.sets()) > 20) throw PlanPatch.setBudget();
            check(matches.isEmpty() && rows.size()<8 && (targeted || main.equals(last.get("sessionId"))));
            var row=new LinkedHashMap<String,Object>();
            var candidate=lookup.apply(name);
            if (candidate==null) {
                boolean pull=confirmedImage && "Pull Up".equals(name) && EntityMemoryV30.enabled();
                boolean custom=ExerciseTaskV33.v35() && confirmedImage && !pull && !"Jump Rope".equals(name)
                        && op.sets()!=null && op.sets()==1 && op.amount()==null;
                check((custom || pull || "Jump Rope".equals(name)) && Boolean.TRUE.equals(prefs.get("noLimitations"))
                        && (!(prefs.get("limitations") instanceof List<?> limits) || limits.isEmpty())
                        && !Boolean.TRUE.equals(prefs.get("bodyweightOnly")));
                row.put("source","CUSTOM");
                row.put("displayName",custom?name:pull?"Pull Up":"Nhảy dây");
                row.put("confirmationState","USER_CONFIRMED_CUSTOM");
                // Metadata describes the proposed variant, not the user's equipment inventory.
                if (custom) {
                    row.put("variationName",name);
                    row.put("notes","Bài tự chọn. Chưa xác minh dụng cụ và độ khó.");
                } else if (pull) {
                    row.put("variationName","Kéo xà đơn");
                    row.put("equipment",List.of("PULL_UP_BAR"));
                    row.put("difficulty","INTERMEDIATE");
                    row.put("notes","Bài tự chọn ngoài thư viện. Cần xà đơn chắc chắn. Dừng nếu đau.");
                } else {
                row.put("variationName","Nhảy dây cơ bản bằng hai chân");
                row.put("equipment",List.of("JUMP_ROPE"));
                row.put("difficulty","BEGINNER");
                row.put("notes","Bài tự chọn ngoài thư viện. Nhảy hai chân, một vòng dây mỗi lần. Cần dây nhảy và khoảng trống.");
                }
            } else {
                check(candidate.exerciseName().equalsIgnoreCase(name));
                row.put("source","CATALOG");
                row.put("displayName",candidate.exerciseName());
                row.put("variationName",candidate.variationName());
                row.put("catalogExerciseId",candidate.catalogExerciseId().toString());
                row.put("catalogVariationId",candidate.catalogVariationId().toString());
            }
            row.put("itemId",UUID.randomUUID().toString());
            row.put("sessionId",separate ? "extra-"+date+"-"+op.time() : main);
            row.put("sets",structured && op.sets()!=null ? op.sets() : 1);
            row.put("restSeconds",0);
            boolean timed=Set.of("jump rope","plank","wall sit","side plank").contains(name.toLowerCase(Locale.ROOT));
            row.put("kind",timed?"DURATION":"REPS");
            check(op.unit()==null || op.unit().equals(row.get("kind")));
            row.put("count",op.amount()!=null ? op.amount() : timed?30:8);
            if (solo) {
                if (meals.get(date) instanceof Map<?,?> menu && menu.get("meals") instanceof List<?> list)
                    for (Object meal:list) check(!soloTime.equals(PlanPatch.map(meal).get("time")));
                row.put("sessionId",main);
                row.put("time",soloTime);
                rows.add(row);
                day=new LinkedHashMap<>(Map.of("date",date,"isRestDay",false,"focus","Buổi tự chọn"));
            } else if (separate) {
                int start=LocalTime.parse(op.time()).toSecondOfDay();
                int end=LocalTime.parse(first.get("time").toString()).toSecondOfDay()
                        +60*((Number)day.get("estimatedDurationMinutes")).intValue();
                check(start>=end && start+seconds(row)<=86400);
                if (meals.get(date) instanceof Map<?,?> menu && menu.get("meals") instanceof List<?> list)
                    for (Object meal:list) check(!op.time().equals(PlanPatch.map(meal).get("time")));
                row.put("time",op.time());
                rows.add(row);
            } else if (targeted && !main.equals(selected)) {
                row.put("sessionId",selected);
                rows.add(row);
            } else if (targeted) {
                int end=0;
                while(end<rows.size() && main.equals(rows.get(end).get("sessionId"))) end++;
                if (String.valueOf(rows.get(end-1).get("notes")).startsWith("Sau bài cuối")) end--;
                check(end>0);
                rows.add(end,row);
            } else if (ExerciseTaskV33.v35() && !String.valueOf(last.get("notes")).startsWith("Sau bài cuối")) {
                rows.add(row);
            } else rows.add(rows.size()-1,row);
        } else {
            check(matches.size()==1 && (update || "REMOVE_EXERCISE".equals(op.kind())));
            var target=matches.getFirst();
            if (update) {
                check(op.unit()==null || op.unit().equals(target.get("kind")));
                check(op.sets()!=null && !op.sets().equals(target.get("sets"))
                        || op.amount()!=null && !op.amount().equals(target.get("count")));
                if (op.sets()!=null) target.put("sets",op.sets());
                if (op.amount()!=null) target.put("count",op.amount());
            } else {
                check(rows.size()>1 && !(target.get("notes") instanceof String note &&
                        (note.startsWith("Trước bài đầu") || note.startsWith("Sau bài cuối"))));
                rows.remove(target);
            }
        }
        int start=LocalTime.parse(first.get("time").toString()).toSecondOfDay();
        boolean phased=String.valueOf(first.get("notes")).startsWith("Trước bài đầu");
        int elapsed=phased?480:0, sets=0, index=0, extra=0;
        int extraStart=-1;
        Object extraId=null;
        for (var row:rows) {
            row.put("sequenceNumber",++index);
            sets+=number(row,"sets");
            if (!main.equals(row.get("sessionId"))) {
                check(index>1 && (ExerciseTaskV33.v35() || index==rows.size()));
                if (extraStart<0) {
                    extraStart=LocalTime.parse(row.get("time").toString()).toSecondOfDay();
                    extraId=row.get("sessionId");
                    check(extraStart>=start+elapsed+(phased?300:0));
                } else {
                    check(extraId.equals(row.get("sessionId")));
                    extra+=60;
                    check(extraStart+extra<86400);
                    row.put("time",LocalTime.ofSecondOfDay((extraStart+extra)/60*60).toString());
                }
                extra+=seconds(row);
                check(extraStart+extra<=86400);
                continue;
            }
            check(extraStart<0);
            if (index>1) {
                elapsed+=60;
                if (!separate) row.put("time",LocalTime.ofSecondOfDay((start+elapsed)/60*60%86400).toString());
            }
            elapsed+=seconds(row);
        }
        int total=elapsed+(phased?300:0)+extra;
        if (structured && sets>20) throw PlanPatch.setBudget();
        check(sets<=20 && start+total-extra<=86400 && prefs.get("preferredSessionMinutes") instanceof Number limit
                && total<=limit.intValue()*60L && (solo || (ExerciseTaskV33.v35() && ("solo-"+date).equals(main))
                        || total>=limit.intValue()*48L));
        if (ExerciseTaskV33.v35()) {
            check(rows.stream().allMatch(r->PlanGenerationGuard.validTime(r.get("time"))));
            if (solo) day.put("userSelectedShortSession",true);
        }
        day.put("estimatedDurationMinutes",(total+59)/60);
        day.put("exercises",rows);
        var output=new LinkedHashMap<>(days);
        output.put(date,day);
        return new PlanPatch.Result(output,meals,true,false,false,date,op.kind()+" "+name+" "+date);
    }

    // Resolve an exact start to a unique session inside the authorized draft revision.
    static PlanPatch.Result cancelSession(Map<String,Object> days,Map<String,Object> meals,PlanPatch.Op op) {
        String date=op.date().toString();
        var day=new LinkedHashMap<>(PlanPatch.map(days.get(date)));
        var groups=new LinkedHashMap<String,List<Map<String,Object>>>();
        for (var item:(List<?>)day.get("exercises")) {
            var row=new LinkedHashMap<>(PlanPatch.map(item));
            check(row.get("sessionId") instanceof String);
            groups.computeIfAbsent((String)row.get("sessionId"),k->new ArrayList<>()).add(row);
        }
        var matches=groups.entrySet().stream().filter(e->op.time().equals(e.getValue().getFirst().get("time"))).toList();
        check(matches.size()==1 && groups.size()<=2);
        groups.remove(matches.getFirst().getKey());
        var result=new LinkedHashMap<>(days);
        if (groups.isEmpty()) result.put(date,PlanPatch.workoutSkip(date));
        else {
            var keep=groups.values().iterator().next();
            boolean phased=String.valueOf(keep.getFirst().get("notes")).startsWith("Trước bài đầu");
            int duration=(phased?780:0)+60*(keep.size()-1);
            int seq=0;
            for (var row:keep) {
                row.put("sequenceNumber",++seq);
                duration+=seconds(row);
            }
            day.put("estimatedDurationMinutes",(duration+59)/60);
            day.put("exercises",keep);
            if (!phased) day.put("userSelectedShortSession",true);
            result.put(date,day);
        }
        return new PlanPatch.Result(result,meals,true,false,false,date,"hủy buổi "+op.time()+" "+date);
    }

    private static int number(Map<String,Object> row,String key) {
        check(row.get(key) instanceof Number);
        return ((Number)row.get(key)).intValue();
    }

    private static int seconds(Map<String,Object> row) {
        int sets=number(row,"sets");
        return sets*number(row,"count")*("REPS".equals(row.get("kind"))?3:1)+(sets-1)*number(row,"restSeconds");
    }
}
