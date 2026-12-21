package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.time.LocalTime;
import java.util.*;
import java.util.regex.Pattern;

/** Works only on a detached, revision-checked snapshot. Reject ambiguous targets before commit. */
final class ScopedPlanEdit {
    private ScopedPlanEdit() {}
    private static final Pattern DAY=Pattern.compile("ngày (?:thứ )?([1-9][0-9]?|hai|ba|tư|năm|sáu|bảy)\\b");
    static final Pattern SESSION=Pattern.compile("buổi (?:tập )?(đầu(?: tiên)?|thứ (?:[1-9][0-9]?|hai|ba|tư|năm|sáu|bảy))\\b");
    private static final Pattern MEAL=Pattern.compile("bữa (sáng|trưa|tối|phụ)");
    private static final Pattern WEEK=Pattern.compile("tuần thứ ([1-9]|hai|ba|tư)\\b");

    private static final String WEEKDAY = "(thứ hai|thứ ba|thứ tư|thứ năm|thứ sáu|thứ bảy|chủ nhật)";
    private static final Pattern SWAP = Pattern.compile("đổi lịch tập " + WEEKDAY + " và " + WEEKDAY + " cho nhau");
    private static final Pattern MOVE = Pattern.compile(WEEKDAY + "(?: tôi bận,)? chuyển buổi tập sang " + WEEKDAY);

    private static String uniqueDate(Set<String> dates, String weekday) {
        int index = List.of("thứ hai","thứ ba","thứ tư","thứ năm","thứ sáu","thứ bảy","chủ nhật").indexOf(weekday);
        var matches = dates.stream().filter(key -> LocalDate.parse(key).getDayOfWeek().ordinal() == index).toList();
        return matches.size() == 1 ? matches.getFirst() : null;
    }

    private static boolean relocate(Map<String,Object> days, Map<String,Object> menu, List<Session> sessions,
            String from, String to, boolean swap, Map<String,Object> reference) {
        if (from == null || to == null || from.equals(to)) return false;
        var source = sessions.stream().filter(s -> from.equals(s.date())).toList();
        var destination = sessions.stream().filter(s -> to.equals(s.date())).toList();
        if (source.size() != 1 || destination.size() != (swap ? 1 : 0)) return false;
        if (!swap && (!(days.get(to) instanceof Map<?,?> day) || !Boolean.TRUE.equals(day.get("isRestDay"))
                || !children(day,"exercises").isEmpty())) return false;
        for (var session : sessions) {
            if (!from.equals(session.date()) && !to.equals(session.date())) continue;
            if (!session.time().isEmpty() && !available(menu, from.equals(session.date()) ? to : from,
                    minute(session.time()), session.duration())) return false;
        }
        for (var key : List.of(from,to)) {
            if (!(days.get(key) instanceof Map<?,?>)) return false;
        }
        var left = new LinkedHashMap<String,Object>();
        var right = new LinkedHashMap<String,Object>();
        ((Map<?,?>)days.get(from)).forEach((k,v) -> left.put(k.toString(),v));
        ((Map<?,?>)days.get(to)).forEach((k,v) -> right.put(k.toString(),v));
        left.put("date",to);
        right.put("date",from);
        days.put(to,left);
        days.put(from,right);
        if (!swap) {
            reference.put("date",to);
            var id = source.getFirst().exercises().getFirst().get("sessionId");
            if (id != null) reference.put("session",id);
        }
        return true;
    }

    static boolean requested(String text) {
        if (SessionReschedule.parse(text) != null) return true;
        String clean = text.replaceFirst("[.!]+$", "");
        if (clean.startsWith("giảm thời gian ") || SWAP.matcher(clean).matches() || MOVE.matcher(clean).matches()) return true;
        return text.matches("(?:thôi )?(?:chuyển nó sang .+|đổi lại như cũ|hoàn tác thao tác vừa rồi|giữ lại món cũ đi|mỗi hiệp .*|(?:cho tôi )?nghỉ giữa hiệp .*|thay .+ bằng .+)[.!]?")
                || ScopedMealEdit.isItemEdit(text.replaceFirst("[.!]+$",""))
                || text.matches("^(?:chỉ )?(?:chuyển|dời|đổi|sửa|thay|bỏ|giảm|xóa|thêm) .*")
                && text.matches(".*(?:buổi|bữa |món |ngày thứ|ngày [0-9]|bài cuối|hiệp|tuần thứ).*")
                && !text.matches(".*[0-9]+ buổi (?:mỗi |một )?tuần.*") && !text.contains("thêm thực đơn") && !text.contains("thêm lịch tập")
                || text.matches("^ngày (?:thứ )?.*nghỉ.*");
    }

    static int number(String token) {
        return token.startsWith("đầu") ? 1 : token.equals("tư") ? 4 : PlanTime.number(token);
    }

    static boolean selected(String text, LocalDate start, String date) {
        var day=DAY.matcher(text);
        var week=WEEK.matcher(text);
        if (day.find()) return start.plusDays(number(day.group(1))-1L).toString().equals(date) && !day.find();
        if (week.find()) {
            var from=start.plusWeeks(number(week.group(1))-1L);
            return !week.find() && !LocalDate.parse(date).isBefore(from) && LocalDate.parse(date).isBefore(from.plusDays(7));
        }
        return !text.contains("ngày") && !text.contains("tuần");
    }

    private static boolean all(String text) {
        return text.contains("tất cả") || text.contains("mọi ") || WEEK.matcher(text).find();
    }

    private static List<?> children(Object row,String key) {
        return row instanceof Map<?,?> map && map.get(key) instanceof List<?> list ? list : List.of();
    }

    private static boolean available(Map<String,Object> menu,String date,int from,int duration) {
        if (from+duration>1440) return false;
        if (menu!=null && menu.get("days") instanceof Map<?,?> days)
            for (var item:children(days.get(date),"meals"))
                if (item instanceof Map<?,?> row && row.get("time") instanceof String at
                        && PlanGenerationGuard.validTime(at) && minute(at)>=from && minute(at)<from+duration) return false;
        return true;
    }

    private static int minute(String time) { return LocalTime.parse(time).toSecondOfDay()/60; }

    private record Session(String date,String time,List<Map<String,Object>> exercises,int duration) {}

    @SuppressWarnings("unchecked")
    private static List<Session> sessions(Map<String,Object> days) {
        List<Session> result=new ArrayList<>();
        for (String date:new TreeSet<>(days.keySet())) {
            var day=(Map<?,?>)days.get(date);
            if (Boolean.TRUE.equals(day.get("isRestDay"))) continue;
            var groups=new TreeMap<String,List<Map<String,Object>>>();
            for (var item:children(day,"exercises")) {
                var ex=(Map<String,Object>)item;
                String key=Objects.toString(ex.get("sessionId"),"");
                groups.computeIfAbsent(key,k->new ArrayList<>()).add(ex);
            }
            int duration=day.get("estimatedDurationMinutes") instanceof Number n ? n.intValue() : 1;
            for (var group:groups.entrySet()) {
                var items=group.getValue();
                var times=items.stream().map(e->Objects.toString(e.get("time"),"")).distinct().sorted().toList();
                // Without membership, even identical times need not be one session.
                if (group.getKey().isBlank() && (groups.size()>1 || items.size()>1)
                        || times.size()>1 && times.contains("")
                        || times.stream().anyMatch(t->!t.isEmpty() && !PlanGenerationGuard.validTime(t))) return null;
                String first=times.getFirst();
                int span=first.isEmpty()?0:minute(times.getLast())-minute(first);
                result.add(new Session(date,first,items,Math.max(duration,span+1)));
            }
        }
        result.sort(Comparator.comparing(Session::date).thenComparing(Session::time));
        return result;
    }

    static boolean workout(String text,LocalDate start,Map<String,Object> days,Map<String,Object> menu,String time) {
        return workout(text,start,days,menu,time,null,new HashMap<>(),Map.of());
    }

    @SuppressWarnings("unchecked")
    static boolean workout(String text,LocalDate start,Map<String,Object> days,Map<String,Object> menu,String time,
            java.util.function.Function<String,PlanRangeGenerationService.CandidateTarget> catalog,
            Map<String,Object> reference,Map<?,?> previous) {
        if (days==null) return false;
        var list=sessions(days);
        if (list==null) return false;
        var swap = SWAP.matcher(text);
        var moveDay = MOVE.matcher(text);
        if (swap.matches() || moveDay.matches()) {
            var selection = swap.matches() ? swap : moveDay;
            return relocate(days,menu,list,uniqueDate(days.keySet(),selection.group(1)),
                    uniqueDate(days.keySet(),selection.group(2)),swap.matches(),reference);
        }
        var duration = Pattern.compile("giảm thời gian (?:bài )?(.+?) xuống ([1-9][0-9]{0,3}) giây").matcher(text);
        if (duration.matches()) {
            var candidates = list.stream().filter(session -> session.exercises().stream().anyMatch(ex ->
                    duration.group(1).equalsIgnoreCase(Objects.toString(ex.get("displayName"),"")))).toList();
            if (candidates.size()!=1) return false;
            var session = candidates.getFirst();
            var matches = session.exercises().stream().filter(ex ->
                    duration.group(1).equalsIgnoreCase(Objects.toString(ex.get("displayName"),""))).toList();
            if (matches.size()!=1) return false;
            var exercise = matches.getFirst();
            int seconds = Integer.parseInt(duration.group(2));
            if (!"DURATION".equals(exercise.get("kind")) || !(exercise.get("count") instanceof Number before)
                    || seconds>=before.intValue() || seconds>3600 || exercise.get("itemId")==null) return false;
            exercise.put("count",seconds);
            reference.put("date",session.date());
            reference.put("exercise",exercise.get("itemId"));
            if (exercise.get("sessionId")!=null) reference.put("session",exercise.get("sessionId"));
            return true;
        }
        var reschedule = SessionReschedule.parse(text);
        var ordinal=SESSION.matcher(reschedule == null ? text : reschedule.target());
        List<Session> targets;
        boolean follow=text.matches(".*(?:chuyển nó|bài đó|bài này|bài cuối cùng|mỗi hiệp|nghỉ giữa hiệp).*");
        if (follow && previous.get("session")!=null && !SESSION.matcher(text).find()) {
            targets=list.stream().filter(s->s.date().equals(previous.get("date"))
                    && previous.get("session").equals(s.exercises().getFirst().get("sessionId"))).toList();
        } else if (ordinal.find()) {
            int index=number(ordinal.group(1).replace("thứ ",""))-1;
            if (index<0 || index>=list.size() || ordinal.find() || (text.contains("ngày") && !text.matches(".*sang ngày .*"))) return false;
            var chosen=list.get(index);
            if (list.stream().anyMatch(other->other!=chosen && chosen.date().equals(other.date())
                    && (chosen.time().isEmpty() || other.time().isEmpty() || chosen.time().equals(other.time())))) return false;
            targets=List.of(chosen);
        } else {
            targets=list.stream().filter(s->selected(text,start,s.date())).toList();
        }
        if (targets.isEmpty() || (!all(text) && targets.size()!=1)) return false;
        if (follow && previous.get("session")==null && !text.matches("giảm bài này từ .*")) return false;
        if (targets.size()==1) {
            var target=targets.getFirst();
            var first=target.exercises().getFirst();
            reference.put("date",target.date());
            if (first.get("sessionId")!=null) reference.put("session",first.get("sessionId"));
            var day=(Map<String,Object>)days.get(target.date());
            var exercises=(List<Map<String,Object>>)day.get("exercises");
            var move=DAY.matcher(text);
            if (text.contains("sang ngày mai")) return false;
            if (text.contains("sang ngày") && !text.matches("^(?:chuyển|dời) buổi .+ sang ngày (?:thứ )?(?:[1-9][0-9]?|hai|ba|tư|năm|sáu|bảy)(?: lúc .+)?$")) return false;
            if (text.matches("^(?:chuyển|dời) buổi .* sang ngày .*") && move.find()) {
                String dest=start.plusDays(number(move.group(1))-1L).toString();
                if (move.find() || !(days.get(dest) instanceof Map<?,?> rest)
                        || !Boolean.TRUE.equals(rest.get("isRestDay")) || !children(rest,"exercises").isEmpty()
                        || exercises.size()!=target.exercises().size()) return false;
                if (time==null && text.contains("lúc")) return false;
                String at=time!=null?time:target.time();
                if (!at.isEmpty() && !available(menu,dest,minute(at),target.duration())) return false;
                if (time!=null && !time.equals(target.time()) &&
                        !workout("đổi giờ tập ngày 1 sang "+time,LocalDate.parse(target.date()),
                                Map.of(target.date(),day),null,time)) return false;
                days.put(target.date(),Map.of("date",target.date(),"isRestDay",true,"exercises",List.of()));
                day.put("date",dest);
                days.put(dest,day);
                reference.put("date",dest);
                return true;
            }
            var add=Pattern.compile("thêm (?:bài )?(.+?) vào (?:cuối )?buổi .+").matcher(text);
            var replace=Pattern.compile("(?:thay|đổi) (?!(?:buổi|giờ) )(?:bài )?(.+?) (?:ở buổi .+?|(?:ở )?ngày (?:thứ )?[1-9][0-9]?) (?:bằng|thành|sang) (.+)").matcher(text);
            if (catalog!=null && (add.matches() || replace.matches())) {
                var candidate=catalog.apply(add.matches()?add.group(1):replace.group(2));
                if (candidate==null || exercises.stream().anyMatch(e->candidate.catalogExerciseId().toString().equals(e.get("catalogExerciseId")))) return false;
                Map<String,Object> exercise;
                if (add.matches()) {
                    if (exercises.size()!=target.exercises().size()) return false;
                    exercise=new LinkedHashMap<>();
                    exercise.put("itemId",UUID.randomUUID().toString());
                    exercise.put("sequenceNumber",exercises.size()+1);
                    if (first.get("sessionId")!=null) exercise.put("sessionId",first.get("sessionId"));
                    if (!target.time().isEmpty()) exercise.put("time",target.exercises().stream().map(e->e.get("time").toString()).max(String::compareTo).orElseThrow());
                    exercise.put("sets",1);
                    boolean plank=candidate.exerciseName().equalsIgnoreCase("Plank");
                    exercise.put("kind",plank?"DURATION":"REPS");
                    exercise.put("count",plank?30:10);
                    exercise.put("restSeconds",60);
                    exercises.add(exercise);
                } else {
                    var matches=target.exercises().stream().filter(e->replace.group(1).equalsIgnoreCase(String.valueOf(e.get("displayName")))
                            || replace.group(1).equals("đầu tiên") && Integer.valueOf(1).equals(e.get("sequenceNumber"))).toList();
                    if (matches.size()!=1 || !"CATALOG".equals(matches.getFirst().get("source"))) return false;
                    exercise=matches.getFirst();
                    exercise.remove("load");
                    exercise.remove("notes");
                }
                exercise.put("source","CATALOG");
                exercise.put("displayName",candidate.exerciseName());
                exercise.put("variationName",candidate.variationName());
                exercise.put("catalogExerciseId",candidate.catalogExerciseId().toString());
                exercise.put("catalogVariationId",candidate.catalogVariationId().toString());
                reference.put("exercise",exercise.get("itemId"));
                return true;
            }
            var remove=Pattern.compile("(?:xóa|bỏ) (?:bài )?(.+?) ở buổi .+").matcher(text);
            if (remove.matches() || text.equals("bỏ bài cuối cùng")) {
                if (target.exercises().size()<=1) return false;
                var matches=target.exercises().stream().filter(e->remove.matches()
                        ? remove.group(1).equalsIgnoreCase(String.valueOf(e.get("displayName")))
                        : Integer.valueOf(exercises.size()).equals(e.get("sequenceNumber")) && Objects.equals(previous.get("exercise"),e.get("itemId"))).toList();
                if (matches.size()!=1) return false;
                exercises.remove(matches.getFirst());
                for (int i=0;i<exercises.size();i++) exercises.get(i).put("sequenceNumber",i+1);
                return true;
            }
            var value=Pattern.compile("(?:giảm bài (?:đó|này) xuống |mỗi hiệp |(?:cho tôi )?nghỉ giữa hiệp )([1-9][0-9]{0,2}) (hiệp|lần|giây)").matcher(text);
            if (value.matches() && previous.get("exercise")!=null) {
                if (text.startsWith("mỗi hiệp") && !"lần".equals(value.group(2))
                        || text.startsWith("giảm bài") && !"hiệp".equals(value.group(2))
                        || text.contains("nghỉ giữa hiệp") && !"giây".equals(value.group(2))) return false;
                var matches=target.exercises().stream().filter(e->previous.get("exercise").equals(e.get("itemId"))).toList();
                if (matches.size()!=1) return false;
                var ex=matches.getFirst();
                String key=switch(value.group(2)){case "hiệp"->"sets";case "lần"->"count";default->"restSeconds";};
                if (key.equals("count") && !"REPS".equals(ex.get("kind"))) return false;
                int n=Integer.parseInt(value.group(1));
                if (Objects.equals(n,ex.get(key)) || key.equals("sets") && n>=((Number)ex.get(key)).intValue()) return false;
                ex.put(key,n);
                reference.put("exercise",ex.get("itemId"));
                return true;
            }
        }
        var sets=Pattern.compile("giảm (?:bài )?(.+?) từ ([1-9][0-9]?) hiệp xuống ([1-9][0-9]?) hiệp").matcher(text);
        if (sets.matches()) {
            int before=Integer.parseInt(sets.group(2)), after=Integer.parseInt(sets.group(3));
            if (after>=before || targets.size()!=1) return false;
            var matches=targets.getFirst().exercises().stream().filter(ex->
                    ("này".equals(sets.group(1)) || sets.group(1).equalsIgnoreCase(Objects.toString(ex.get("displayName"),"")))
                    && ex.get("itemId")!=null).toList();
            if (matches.size()!=1 || !Integer.valueOf(before).equals(matches.getFirst().get("sets"))) return false;
            matches.getFirst().put("sets",after);
            return true;
        }
        if (text.matches("^ngày (?:thứ )?(?:[0-9]+|hai|ba|tư|năm|sáu|bảy)(?: tôi bận,)? (?:cho tôi )?nghỉ")
                && targets.size()==1 && DAY.matcher(text).find()) {
            String date=targets.getFirst().date();
            days.put(date,Map.of("date",date,"isRestDay",true,"exercises",List.of()));
            return true;
        }
        if (time != null && SESSION.matcher(text).find() && reschedule == null) return false;
        if (time==null || !(reschedule != null || text.matches("(?:thôi )?chuyển nó sang .*") || text.matches("^(?:chỉ )?(?:chuyển|dời|đổi|sửa) (?:giờ )?(?:tất cả |mọi )?(?:buổi|giờ tập|tuần thứ).*"))) return false;
        int from=minute(time);
        for (var session:targets) {
            int end=from+session.duration();
            if (end>1440 || session.duration()<1) return false;
            for (var other:list) {
                if (session==other || !session.date().equals(other.date())) continue;
                if (targets.contains(other) || !PlanGenerationGuard.validTime(other.time())
                        || !PlanGenerationGuard.validTime(session.time())
                        || (minute(other.time())<end && minute(other.time())+other.duration()>from)) return false;
            }
            if (menu!=null && menu.get("days") instanceof Map<?,?> meals)
                for (var m:children(meals.get(session.date()),"meals"))
                    if (m instanceof Map<?,?> meal && meal.get("time") instanceof String at
                            && PlanGenerationGuard.validTime(at) && minute(at)>=from && minute(at)<end) return false;
        }
        if (targets.stream().allMatch(s->time.equals(s.time()))) return false;
        for (var session:targets) {
            for (var ex:session.exercises()) {
                int offset=session.time().isEmpty()?0:minute(ex.get("time").toString())-minute(session.time());
                ex.put("time",LocalTime.ofSecondOfDay((from+offset)*60L).toString());
            }
        }
        return true;
    }

    @SuppressWarnings("unchecked")
    static boolean addMeal(String text, LocalDate start, Map<?,?> days, Map<String,Object> workouts,
            String time, Map<String,Object> reference) {
        var match = Pattern.compile("thêm bữa (sáng|trưa|tối|phụ)(?: ngày (?:thứ )?(?:[1-9][0-9]?|hai|ba|tư|năm|sáu|bảy))? lúc [0-9:h ]+ gồm ([1-9][0-9]{0,3}) *g (.{1,80})").matcher(text);
        if (!match.matches() || time == null || !PlanGenerationGuard.validTime(time)) return false;
        var candidates = days.keySet().stream().map(Object::toString).filter(d -> selected(text,start,d)).toList();
        if (candidates.size()!=1) return false;
        var date = candidates.getFirst();
        String slot = switch(match.group(1)) {
            case "sáng" -> "BREAKFAST"; case "trưa" -> "LUNCH"; case "tối" -> "DINNER"; default -> "SNACK";
        };
        if (!(days.get(date) instanceof Map<?,?> row) || !(row.get("meals") instanceof List<?> meals)) return false;
        for (var meal : meals) if (!(meal instanceof Map<?,?> existing) || slot.equals(existing.get("mealSlot"))
                || time.equals(existing.get("time"))) return false;
        var training = workouts == null ? List.<Session>of() : sessions(workouts);
        if (training == null) return false;
        for (var session : training) if (date.equals(session.date()) && !session.time().isEmpty()
                && minute(time)>=minute(session.time()) && minute(time)<minute(session.time())+session.duration()) return false;
        String id = UUID.randomUUID().toString();
        String item = UUID.randomUUID().toString();
        ((List<Object>)meals).add(Map.of("mealId",id,"mealSlot",slot,"title","Bữa "+match.group(1),
                "time",time,"timeStatus","EDITED","items",List.of(Map.of("itemId",item,"sequenceNumber",1,
                        "basis","GRAM","quantity",Integer.parseInt(match.group(2)),"foodNameQuery",match.group(3)))));
        reference.put("date",date);
        reference.put("meal",id);
        reference.put("item",item);
        return true;
    }

    @SuppressWarnings("unchecked")
    static boolean mealTime(String text, LocalDate start, Map<?,?> days, Map<String,Object> workouts,String time) {
        var matcher=MEAL.matcher(text);
        if (!matcher.find() || time==null || !text.matches("^(?:chỉ )?(?:chuyển|dời|đổi|sửa) (?:giờ )?(?:tất cả |mọi )?bữa .*")) return false;
        String slot=switch(matcher.group(1)) {
            case "sáng" -> "BREAKFAST"; case "trưa" -> "LUNCH"; case "tối" -> "DINNER"; default -> "SNACK";
        };
        if (matcher.find()) return false;
        List<Map<String,Object>> targets=new ArrayList<>();
        var training=workouts==null ? List.<Session>of() : sessions(workouts);
        if (training==null) return false;
        for (var entry:days.entrySet()) {
            String date=entry.getKey().toString();
            if (!selected(text,start,date)) continue;
            Map<String,Object> found=null;
            for (var item:children(entry.getValue(),"meals")) {
                var meal=(Map<String,Object>)item;
                if (slot.equalsIgnoreCase(String.valueOf(meal.get("mealSlot")))) {
                    if (found!=null || meal.get("mealId")==null) return false;
                    found=meal;
                } else if (time.equals(meal.get("time"))) return false;
            }
            if (found==null) continue;
            for (var s:training) if (date.equals(s.date()) && PlanGenerationGuard.validTime(s.time())
                    && minute(time)>=minute(s.time()) && minute(time)<minute(s.time())+s.duration()) return false;
            targets.add(found);
        }
        if (targets.isEmpty() || (!all(text) && targets.size()!=1)
                || targets.stream().allMatch(m->time.equals(m.get("time")))) return false;
        targets.forEach(m->{ m.put("time",time); m.remove("suggestedTime"); m.put("timeStatus","EDITED"); });
        return true;
    }
}
