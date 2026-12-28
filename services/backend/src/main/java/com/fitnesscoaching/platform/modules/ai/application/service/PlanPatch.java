package com.fitnesscoaching.platform.modules.ai.application.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.*;


/** Pure copy-on-write edits. No free-form JSON paths or identities supplied by the model. */
final class PlanPatch {
    static final String SKIP = "explicitOneOffSkip";
    record Op(String kind, LocalDate date, String time, String slot, String ingredient, Integer percent,
              @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String exercise,
              @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) Integer sets,
              @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) LocalDate destination,
              @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) Integer amount,
              @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL) String unit) {
        Op(String kind, LocalDate date, String time, String slot, String ingredient, Integer percent, String exercise, Integer sets, LocalDate destination) {
            this(kind,date,time,slot,ingredient,percent,exercise,sets,destination,null,null);
        }
        Op(String kind, LocalDate date, String time, String slot, String ingredient, Integer percent, String exercise, Integer sets) {
            this(kind,date,time,slot,ingredient,percent,exercise,sets,null);
        }
        boolean dayEdit() { return "MOVE_WORKOUT_DAY".equals(kind) || "SWAP_WORKOUT_DAY".equals(kind); }
        Op(String kind, LocalDate date, String time, String slot, String ingredient, Integer percent) {
            this(kind,date,time,slot,ingredient,percent,null,null);
        }
        boolean exerciseEdit() {
            return Set.of("ADD_SESSION","ADD_TO_SESSION","ADD_EXERCISE","REMOVE_EXERCISE","UPDATE_EXERCISE").contains(kind);
        }
    }
    record Swap(String kind, LocalDate date, String source, String replacement, String slot, Integer quantity, String basis) {}
    record Decision(String action, List<Op> operations, String question, Swap swap) {
        Decision(String action, List<Op> operations, String question) { this(action,operations,question,null); }
    }
    record Result(Map<String,Object> days, Map<String,Object> food, boolean trainingChanged,
                  boolean mealsChanged, boolean quantityChanged, String reference, String summary) {}
    // Only the legacy path consumes these localized exception messages.
    private enum Failure {
        DAY_OCCUPIED("Ngày đích đã có buổi tập. Bạn muốn hoán đổi hai ngày không?"),
        DAY_INVALID("Hãy chọn hai ngày khác nhau trong bản nháp, có buổi tập ở ngày nguồn."),
        SET_BUDGET("Tổng số hiệp sẽ vượt mức tối đa 20 hiệp trong ngày."),
        EXERCISE("Không thể xác minh bài tập, thời lượng hoặc giờ tập."),
        TARGET("Bạn muốn chỉnh lịch tập hay thực đơn nào?"),
        MISSING("Chưa có dữ liệu cho ngày này."),
        ITEM("Mình chưa xác định được đúng một bữa hoặc nguyên liệu. Bạn cho biết tên và bữa cụ thể nhé."),
        ACTION("Hãy nêu rõ thao tác và ngày muốn chỉnh."),
        PERIOD("Ngày bạn muốn sửa nằm ngoài khoảng của bản nháp. Bạn muốn chỉnh ngày nào?"),
        DETAILS("Mình chưa xác định được đầy đủ thông tin để chỉnh."),
        CONFLICT("Bạn đang yêu cầu hai thay đổi trùng hoặc mâu thuẫn. Bạn muốn giữ thay đổi nào?"),
        COMPONENT("Chưa có phần này trong bản nháp."),
        STALE("Ngày trong bản nháp không khớp. Hãy tải lại."),
        SESSION("Ngày này chưa có đúng một buổi tập có giờ rõ ràng."),
        MIDNIGHT("Buổi tập sẽ vượt qua nửa đêm. Bạn muốn chọn giờ nào?"),
        OVERRUN("Buổi tập sẽ vượt qua nửa đêm."),
        UNIT("Bạn cho biết lượng theo gam hoặc ml nhé."),
        QUANTITY("Khẩu phần sau khi chỉnh chưa hợp lệ."),
        RANGE("Không thể thay đổi khoảng lịch."),
        SWAP("Không thể xác định duy nhất nội dung cần thay."),
        VARIATION("Bài thay thế chưa có đúng một biến thể phù hợp với điều kiện tập."),
        COLLISION("Giờ này trùng với một bữa hoặc buổi tập. Bạn muốn chọn giờ nào khác?"),
        SCOPE("Có thay đổi ngoài phạm vi yêu cầu. Mình giữ nguyên bản nháp."),
        VALIDATION("Mình chưa xác minh được thay đổi. Bản nháp vẫn giữ nguyên.");

        final String legacy;
        Failure(String legacy) { this.legacy = legacy; }
    }

    static final class Invalid extends RuntimeException {
        private final Failure failure;
        Invalid(String reason) { super(reason); this.failure = Failure.VALIDATION; }
        private Invalid(Failure failure) { super(failure.legacy); this.failure = failure; }
        String code() { return "PATCH_ERR:" + failure.name(); }
    }

    static Invalid dayError(boolean occupied) { return new Invalid(occupied ? Failure.DAY_OCCUPIED : Failure.DAY_INVALID); }
    static Invalid setBudget() { return new Invalid(Failure.SET_BUDGET); }
    static Invalid exerciseError() { return new Invalid(Failure.EXERCISE); }

    private static void require(boolean valid, Failure failure) {
        if (!valid) throw new Invalid(failure);
    }

    // Compact typed details for V6. No ingredient names, IDs, or untrusted user text.
    // Call only after the complete change has passed domain checks.
    static String detail(Decision decision, boolean undo) {
        if (undo) return "PATCH_OK:UNDO";
        if (decision.swap() != null) {
            var swap = decision.swap();
            return "PATCH_OK:" + swap.kind() + "|" + swap.date()
                    + (swap.slot() == null ? "" : "|" + swap.slot());
        }
        var actions = new StringJoiner(";", "PATCH_OK:", "");
        for (var op : decision.operations()) {
            var fields = new StringJoiner("|").add(op.kind()).add(op.date().toString());
            if (op.destination()!=null) fields.add(op.destination().toString());
            if (op.slot() != null) fields.add(op.slot());
            if (op.time() != null) fields.add(op.time());
            if (op.percent() != null) fields.add(op.percent().toString());
            actions.add(fields.toString());
        }
        return actions.toString();
    }

    @SuppressWarnings("unchecked")
    static Map<String,Object> map(Object x) {
        if (!(x instanceof Map<?,?>)) throw new Invalid(Failure.TARGET);
        return (Map<String,Object>)x;
    }

    private static List<?> list(Object x) {
        if (!(x instanceof List<?> l)) throw new Invalid(Failure.MISSING);
        return l;
    }

    private static Map<String,Object> one(List<?> rows, String key, String name) {
        var matches=rows.stream().map(PlanPatch::map)
                .filter(row -> name!=null && name.equalsIgnoreCase(Objects.toString(row.get(key),""))).toList();
        require(matches.size()==1,Failure.ITEM);
        return matches.getFirst();
    }

    static Map<String,Object> workoutSkip(String date) {
        return Map.of("date",date, "isRestDay",true,"focus","Nghỉ theo yêu cầu","exercises",List.of(),SKIP,true);
    }

    static Map<String,Object> mealSkip(String date) {
        return Map.of("date",date, SKIP,true, "meals",List.of());
    }

    static boolean skipped(Object day) {
        return day instanceof Map<?,?> d && Boolean.TRUE.equals(d.get(SKIP));
    }

    static boolean hasSkips(Object days) {
        return days instanceof Map<?,?> rows && rows.values().stream().anyMatch(PlanPatch::skipped);
    }

    static Result apply(Map<String,Object> workouts, Map<String,Object> meals,
                        List<Op> operations, LocalDate start, LocalDate end) {
        require(operations!=null && !operations.isEmpty() && operations.size()<=8,Failure.ACTION);
        // Copy only the dates within scope. All untouched dates retain the original objects.
        var w=new LinkedHashMap<>(workouts);
        var m=new LinkedHashMap<>(meals);
        var keys=new HashSet<String>();
        var touched=new LinkedHashSet<String>();
        var messages=new ArrayList<String>();
        boolean portion=false;
        for (Op o : operations) {
            require(o!=null && o.kind()!=null && o.date()!=null && !o.date().isBefore(start) && o.date().isBefore(end),
                    Failure.PERIOD);
            String key=o.date().toString();
            String label=o.date().format(DateTimeFormatter.ofPattern("dd/MM"));
            boolean training=Set.of("SKIP_WORKOUT","MOVE_WORKOUT").contains(o.kind());
            boolean skip=Set.of("SKIP_WORKOUT","SKIP_MEALS").contains(o.kind());
            boolean move=Set.of("MOVE_WORKOUT","MOVE_MEAL").contains(o.kind());
            boolean scale="SCALE_PORTION".equals(o.kind());
            require((skip||move||scale) && (move ? PlanGenerationGuard.validTime(o.time()) : o.time()==null)
                    && (training||skip ? o.slot()==null : o.slot()!=null && Set.of("BREAKFAST","LUNCH","DINNER","SNACK").contains(o.slot()))
                    && (scale ? o.percent()!=null && o.percent()>=-99 && o.percent()<=99 && o.percent()!=0
                        && o.ingredient()!=null && !o.ingredient().isBlank() : o.ingredient()==null && o.percent()==null),
                    Failure.DETAILS);
            String scope=key+(training?"/W":"/M");
            require(keys.add(scope+"/"+o.kind()+"/"+o.slot()+"/"+o.ingredient()) &&
                    (!skip || !keys.contains(scope)) && !keys.contains(scope+"/skip"),
                    Failure.CONFLICT);
            keys.add(scope);
            if (skip) keys.add(scope+"/skip");
            var target=training?w:m;
            require(target.containsKey(key), Failure.COMPONENT);
            var old=map(target.get(key));
            var row=map(mutableCopy(old));
            require(key.equals(row.get("date")),Failure.STALE);
            touched.add(key);
            if (skip) {
                if (training && Boolean.TRUE.equals(old.get("isRestDay")) && list(old.get("exercises")).isEmpty()) continue;
                target.put(key,training?workoutSkip(key):mealSkip(key));
                messages.add((training?"nghỉ tập ":"bỏ thực đơn ")+label);
            } else if (training) {
                var items=list(row.get("exercises")).stream().map(PlanPatch::map).toList();
                require(!items.isEmpty() && items.stream().allMatch(e->PlanGenerationGuard.validTime(e.get("time")))
                        && items.stream().map(e->e.get("sessionId")).distinct().count()==1,
                        Failure.SESSION);
                int first=items.stream().mapToInt(e->minutes(e.get("time"))).min().orElseThrow();
                int delta=minutes(o.time())-first;
                require(row.get("estimatedDurationMinutes") instanceof Number n && minutes(o.time())+n.intValue()<=1440,
                        Failure.MIDNIGHT);
                if (delta==0) continue;
                for (var item:items) {
                    int next=minutes(item.get("time"))+delta;
                    require(next>=0 && next<1440,Failure.OVERRUN);
                    item.put("time",LocalTime.ofSecondOfDay(next*60L).toString());
                }
                target.put(key,row);
                messages.add("dời buổi tập "+label+" sang "+o.time());
            } else {
                var meal=one(list(row.get("meals")),"mealSlot",o.slot());
                String mealLabel=Map.of("BREAKFAST","sáng","LUNCH","trưa","DINNER","tối","SNACK","phụ").get(o.slot());
                if (move) {
                    if (o.time().equals(meal.get("time"))) continue;
                    meal.put("time",o.time());
                    meal.remove("suggestedTime");
                    meal.put("timeStatus","EDITED");
                    messages.add("dời bữa "+mealLabel+" "+label+" sang "+o.time());
                } else {
                    var item=one(list(meal.get("items")),"foodNameQuery",o.ingredient());
                    require(item.get("quantity") instanceof Number && ("GRAM".equals(item.get("basis"))||"MILLILITRE".equals(item.get("basis"))),
                            Failure.UNIT);
                    var q=new BigDecimal(item.get("quantity").toString()).multiply(BigDecimal.valueOf(100L+o.percent(),2))
                            .setScale(2,RoundingMode.HALF_UP);
                    require(q.signum()>0 && q.compareTo(BigDecimal.valueOf(10000))<=0,Failure.QUANTITY);
                    item.put("quantity",q);
                    item.remove("portionLabel");
                    item.remove("computedNutrients");
                    portion=true;
                    messages.add((o.percent()<0?"giảm ":"tăng ")+Math.abs(o.percent())+"% "+o.ingredient()+" bữa "+mealLabel+" "+label);
                }
                target.put(key,row);
            }
        }
        for (var op:operations) if (op.kind().startsWith("MOVE_"))
            checkTimes(w.get(op.date().toString()),m.get(op.date().toString()));
        require(w.keySet().equals(workouts.keySet()) && m.keySet().equals(meals.keySet()),Failure.RANGE);
        verifyDelta(operations,workouts,meals,w,m);
        return new Result(w,m,!w.equals(workouts),!m.equals(meals),portion,
                touched.size()==1?touched.getFirst():null,String.join(", ", messages));
    }

    // Keep decimal precision and numeric types when chaining two edits on one day.
    /** Accept names only. Resolve IDs and validate the complete draft in the domain service. */
    static Result replace(Map<String,Object> workouts, Map<String,Object> meals, Swap change,
                          java.util.function.Function<String,PlanRangeGenerationService.CandidateTarget> lookup) {
        Failure invalid=Failure.SWAP;
        require(change.date()!=null && validName(change.source()) && validName(change.replacement())
                && !change.source().equalsIgnoreCase(change.replacement()),invalid);
        var key=change.date().toString();
        boolean food="REPLACE_FOOD".equals(change.kind());
        require(food || "REPLACE_EXERCISE".equals(change.kind()),invalid);
        var target=new LinkedHashMap<>(food ? meals : workouts);
        var day=map(mutableCopy(target.get(key)));
        target.put(key,day);
        List<?> rows;
        if (food) {
            require(List.of("BREAKFAST","LUNCH","DINNER","SNACK").contains(Objects.toString(change.slot(),"")),invalid);
            rows=list(one(list(day.get("meals")),"mealSlot",change.slot()).get("items"));
        } else {
            require(change.slot()==null && change.quantity()==null && change.basis()==null,invalid);
            rows=list(day.get("exercises"));
        }
        String field=food?"foodNameQuery":"displayName";
        require(rows.stream().map(PlanPatch::map).noneMatch(row ->
                change.replacement().equalsIgnoreCase(Objects.toString(row.get(field),""))),invalid);
        var row=one(rows,field,change.source());
        if (food) {
            require((change.quantity()==null)==(change.basis()==null),invalid);
            row.keySet().retainAll(Set.of("itemId","sequenceNumber","quantity","basis"));
            if (change.quantity()!=null) {
                row.put("quantity",change.quantity());
                row.put("basis",change.basis());
            }
            require(row.get("quantity") instanceof Number n && n.doubleValue()>0 && n.doubleValue()<=9999
                    && ("GRAM".equals(row.get("basis")) || "MILLILITRE".equals(row.get("basis"))),invalid);
            row.put(field,change.replacement());
        } else {
            require("CATALOG".equals(row.get("source")),invalid);
            var candidate=lookup.apply(change.replacement());
            require(candidate!=null && candidate.exerciseName().equalsIgnoreCase(change.replacement())
                    && candidate.catalogExerciseId()!=null && candidate.catalogVariationId()!=null,
                    Failure.VARIATION);
            row.remove("notes");
            row.remove("load");
            row.put(field,candidate.exerciseName());
            row.put("variationName",candidate.variationName());
            row.put("catalogExerciseId",candidate.catalogExerciseId().toString());
            row.put("catalogVariationId",candidate.catalogVariationId().toString());
        }
        return new Result(food?workouts:target,food?target:meals,!food,food,food,key,
                "thay "+change.source()+" bằng "+change.replacement()+" ngày "+change.date().format(DateTimeFormatter.ofPattern("dd/MM")));
    }

    private static boolean validName(String value) {
        return value!=null && value.length()<=80 && value.matches("[\\p{L}]+(?:[- '][\\p{L}]+)*");
    }

    private static Object mutableCopy(Object value) {
        if (value instanceof Map<?,?>) {
            var copy=new LinkedHashMap<String,Object>();
            map(value).forEach((k,v)->copy.put(k,mutableCopy(v)));
            return copy;
        }
        if (value instanceof List<?> list) return list.stream().map(PlanPatch::mutableCopy).toList();
        return value;
    }

    private static int minutes(Object time) { return LocalTime.parse(time.toString()).toSecondOfDay()/60; }

    private static void checkTimes(Object w,Object m) {
        if (m==null || skipped(m)) return;
        int start=-1, end=-1;
        if (w!=null && map(w).get("estimatedDurationMinutes") instanceof Number duration) {
            start=list(map(w).get("exercises")).stream().map(PlanPatch::map).map(e->e.get("time"))
                    .filter(PlanGenerationGuard::validTime).mapToInt(PlanPatch::minutes).min().orElse(-1);
            if (start>=0) end=start+duration.intValue();
        }
        var times=new HashSet<Integer>();
        for (var meal:list(map(m).get("meals"))) {
            Object at=map(meal).get("time");
            if (!PlanGenerationGuard.validTime(at)) at=map(meal).get("suggestedTime");
            if (PlanGenerationGuard.validTime(at)) {
                int t=minutes(at);
                require(times.add(t) && (t<start || t>=end),Failure.COLLISION);
            }
        }
    }

    /** Verify the final, revalidated snapshot against the unmodified source. Never trust a
     * success status, item label or list length as proof that the rest of a day was preserved. */
    static void verifyDelta(List<Op> ops, Map<String,Object> oldW, Map<String,Object> oldM,
                            Map<String,Object> w, Map<String,Object> m) {
        Failure rejected=Failure.SCOPE;
        require(w.keySet().equals(oldW.keySet()) && m.keySet().equals(oldM.keySet()),rejected);
        if (ops.size()==1 && "CANCEL_SESSION".equals(ops.getFirst().kind())) {
            var expected=ExerciseEdit.cancelSession(oldW,oldM,ops.getFirst());
            require(expected.days().equals(w) && oldM.equals(m),rejected);
            return;
        }
        for (var key:w.keySet()) {
            var changes=ops.stream().filter(op -> op.date().toString().equals(key) && op.kind().endsWith("WORKOUT")).toList();
            if (changes.isEmpty()) require(Objects.equals(w.get(key),oldW.get(key)),rejected);
            else if ("MOVE_WORKOUT".equals(changes.getFirst().kind())) {
                var before=map(oldW.get(key));
                var after=map(w.get(key));
                var items=list(before.get("exercises"));
                var moved=list(after.get("exercises"));
                require(items.size()==moved.size() && !items.isEmpty(),rejected);
                int offset=minutes(changes.getFirst().time())-items.stream().mapToInt(i->minutes(map(i).get("time"))).min().orElseThrow();
                for (int i=0;i<items.size();i++) {
                    var original=map(items.get(i));
                    var current=map(moved.get(i));
                    require(minutes(current.get("time"))-minutes(original.get("time"))==offset &&
                            except(current,"time").equals(except(original,"time")),rejected);
                }
                require(except(before,"exercises").equals(except(after,"exercises")),rejected);
            }
        }
        for (var key:m.keySet()) {
            var changes=ops.stream().filter(op -> op.date().toString().equals(key) && !op.kind().endsWith("WORKOUT")).toList();
            if (changes.isEmpty()) {
                require(Objects.equals(oldM.get(key),m.get(key)),rejected);
                continue;
            }
            if (changes.stream().anyMatch(o->o.kind().equals("SKIP_MEALS"))) continue;
            var before=list(map(oldM.get(key)).get("meals"));
            var after=list(map(m.get(key)).get("meals"));
            require(before.size()==after.size(),rejected);
            for (int i=0;i<before.size();i++) {
                var expected=new LinkedHashMap<>(map(before.get(i)));
                for (var op:changes) {
                    if (!op.slot().equals(expected.get("mealSlot"))) continue;
                    if ("MOVE_MEAL".equals(op.kind())) {
                        if (op.time().equals(expected.get("time"))) continue;
                        expected.put("time",op.time());
                        expected.remove("suggestedTime");
                        expected.put("timeStatus","EDITED");
                    } else {
                        var items=list(expected.get("items")).stream().map(v->new LinkedHashMap<>(map(v))).toList();
                        var item=one(items,"foodNameQuery",op.ingredient());
                        var old=new BigDecimal(item.get("quantity").toString());
                        item.put("quantity",old.multiply(BigDecimal.valueOf(100L+op.percent())).movePointLeft(2)
                                .setScale(2,RoundingMode.HALF_UP));
                        item.remove("computedNutrients");
                        item.remove("portionLabel");
                        expected.put("items",items);
                    }
                }
                require(expected.equals(after.get(i)),rejected);
            }
        }
        verify(ops,w,m);
    }

    private static Map<String,Object> except(Map<String,Object> original,String field) {
        var copy=new LinkedHashMap<>(original);
        copy.remove(field);
        return copy;
    }

    static void verify(List<Op> ops, Map<String,Object> w,Map<String,Object> m) {
        for (var op:ops) {
            String d=op.date().toString();
            boolean ok=switch(op.kind()) {
                case "SKIP_WORKOUT" -> Boolean.TRUE.equals(map(w.get(d)).get("isRestDay"))
                        && list(map(w.get(d)).get("exercises")).isEmpty();
                case "SKIP_MEALS" -> mealSkip(d).equals(m.get(d));
                case "MOVE_WORKOUT" -> list(map(w.get(d)).get("exercises")).stream().map(PlanPatch::map)
                        .map(e->e.get("time").toString()).min(String::compareTo).orElse("").equals(op.time());
                case "MOVE_MEAL" -> op.time().equals(one(list(map(m.get(d)).get("meals")),"mealSlot",op.slot()).get("time"));
                case "SCALE_PORTION" -> one(list(one(list(map(m.get(d)).get("meals")),"mealSlot",op.slot()).get("items")),
                        "foodNameQuery",op.ingredient()).get("quantity") instanceof Number n && n.doubleValue()>0;
                default -> false;
            };
            require(ok,Failure.VALIDATION);
        }
    }
}
