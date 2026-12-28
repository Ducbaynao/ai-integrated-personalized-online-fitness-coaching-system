package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.regex.Pattern;

/** Only deterministic proposal slots. Never accepts authority or catalog identifiers. */
record PlanReply(PlanTime time, Map<String,Object> values, String question, boolean retry, boolean resume) {
    private static final Pattern WEIGHTS=Pattern.compile("(?U)"+PlanTime.NUMBER+" (?:quả |chiếc |cặp |đôi )?tạ(?: đơn)?\\b(?! đòn)");
    private static final Pattern EACH=Pattern.compile("(?U)\\bmỗi (?:quả|chiếc|tạ)(?: nặng)? *(\\d{1,3}(?:[.,]\\d{1,2})?) *kg\\b");
    private static final Map<String,String> EQUIPMENT=Map.of(
            "tạ đơn","DUMBBELL","dumbbell","DUMBBELL","tạ đòn","BARBELL","barbell","BARBELL",
            "dây kháng lực","RESISTANCE_BAND","resistance band","RESISTANCE_BAND",
            "máy cáp","CABLE_MACHINE","ghế tập","BENCH","máy tập","MACHINE","machine","MACHINE");
    static final Set<String> CHAT_FIELDS=Set.of("temporaryGoal","trainingLocation","dumbbellQuantity","weightPerDumbbellKg",
            "excludedEquipment","preferredTime","preferredWeekdays","unavailableWeekdays","allergies",
            "noAllergiesReported","foodRestrictions","dietaryPreferences","availableAllWeek");
    static PlanReply parse(String raw, AgentTimeContext clock, AgentDateResolver resolver) {
        String s=raw.toLowerCase(Locale.ROOT).replaceAll("\\s+"," ").trim().replaceFirst("[.!]+$","");
        var time=PlanTime.parse(s,clock,resolver);
        var values=new LinkedHashMap<>(time.slots());
        String ask=time.question();
        if (PlanFacts.allWeek(s)) values.put("availableAllWeek",true);
        if (s.matches(".*(?:muốn tập mỗi ngày|tập đủ cả tuần|tập liên tục cả tuần|tập hằng ngày).*")
                && !s.matches(".*(?:không|đừng|chưa) (?:muốn |thể |cần )?tập (?:mỗi ngày|đủ cả tuần|liên tục cả tuần|hằng ngày).*")
                && !values.containsKey("preferredDaysPerWeek")) values.put("preferredDaysPerWeek",7);
        MealPlanChatPreferences.capture(values,s);
        String goal=MealPlanChatPreferences.goal(s);
        if ("Giảm cân".equals(goal)) values.put("temporaryGoal","WEIGHT_LOSS");
        else if ("Tăng cơ".equals(goal)) values.put("temporaryGoal","MUSCLE_GAIN");
        if (s.matches(".*(?:ở nhà|tại nhà|nhà tôi).*")) values.put("trainingLocation","HOME");
        else if (s.contains("phòng gym")) values.put("trainingLocation","GYM");
        List<String> positive=new ArrayList<>(), negative=new ArrayList<>();
        var weight=WEIGHTS.matcher(s);
        if (weight.find() && !s.substring(0,weight.start()).matches(".*không (?:có|dùng) $")) {
            int count=PlanTime.number(weight.group(1)) * (weight.group().matches(".* (cặp|đôi) .*") ? 2 : 1);
            if (count>0 && count<=100) {
                positive.add("DUMBBELL");
                values.put("dumbbellQuantity",count);
                var each=EACH.matcher(s);
                if (!s.contains("tổng") && each.find()) {
                    var kg=new java.math.BigDecimal(each.group(1).replace(',','.'));
                    if (kg.signum()>0 && !each.find()) values.put("weightPerDumbbellKg",kg);
                }
            }
        }
        // Bind negation to the equipment it precedes, never to a different fact in the turn.
        for (String clause : raw.toLowerCase(Locale.ROOT).split("(?U)\\b(?:nhưng|và)\\b|[.!?,;\\r\\n]+")) {
            String segment=clause.replaceAll("\\s+"," ").strip();
            EQUIPMENT.forEach((word,code)->{
                int at=segment.indexOf(word);
                if (at>=0) {
                    String before=segment.substring(0,at);
                    var list=before.matches(".*(?:không có|không dùng|thiếu) (?:[0-9]+ (?:quả |chiếc |cặp |đôi )?)?$")
                            ? negative : positive;
                    if (!list.contains(code)) list.add(code);
                }
            });
            if (segment.matches(".*(?:không dùng|không có|có) tạ(?! đơn| đòn)(?: .*|$)")) {
                var list=segment.matches(".*không (?:dùng|có) tạ.*")?negative:positive;
                if (!list.contains("DUMBBELL")) list.add("DUMBBELL");
            }
        }
        if (s.matches(".*(?:gym (?:đầy đủ|đủ đồ|full)|đủ dụng cụ ở gym|đủ thiết bị ở gym).*")
                && !s.matches(".*(?:không đủ|không có|thiếu|chỉ có).*") && positive.isEmpty())
            positive.addAll(List.of("DUMBBELL","BARBELL","BENCH","CABLE_MACHINE"));
        if (!Collections.disjoint(negative,positive)) ask="Bạn có thể xác nhận lại dụng cụ đang có không?";
        if (!negative.isEmpty()) values.put("excludedEquipment",negative);
        if (!positive.isEmpty()) values.put("equipment",positive);
        if (s.matches(".*(?:không có (?:dụng cụ|thiết bị)|tay không|bodyweight|trọng lượng cơ thể).*"))
            values.put("bodyweightOnly",true);
        // At home without weights, offer a plan requiring no equipment unless another
        // available item is named. A later positive equipment reply replaces this choice.
        if ("HOME".equals(values.get("trainingLocation")) && positive.isEmpty()
                && negative.contains("DUMBBELL")) values.put("bodyweightOnly", true);
        if (!positive.isEmpty() && Boolean.TRUE.equals(values.get("bodyweightOnly")))
            ask="Bạn muốn tập với dụng cụ hay chỉ dùng trọng lượng cơ thể?";
        if (s.matches(".*(?:không (?:có )?hạn chế|không (?:bị |có )?chấn thương).*") && !s.contains("không chắc")) values.put("noLimitations",true);
        if (s.contains("đau đầu gối") && !s.contains("không đau")) {
            values.put("limitations",List.of(s.contains("squat")?"Đau đầu gối khi squat":"Đau đầu gối"));
        }
        if (s.contains("không ăn được")) ask="Bạn bị dị ứng hay chỉ muốn tránh món này?";
        else if (s.matches(".*(?:dị ứng|không ăn |không thích |kiêng ).*")) {
            var food=MealPlanChatPreferences.merge(s.replace("không thích ","không ăn "),Map.of());
            for (String key:List.of("allergies","foodRestrictions","noAllergiesReported")) {
                Object value=food.get(key);
                if (value instanceof List<?> list && !list.isEmpty() || Boolean.TRUE.equals(value)) values.put(key,value);
            }
        }
        return new PlanReply(time,values,ask,s.contains("thử lại"),
                s.matches("(?:quay lại|tiếp tục|làm tiếp)(?: .*)?"));
    }

    boolean relevant() {
        return retry || resume || question!=null || time.start()!=null || time.days()!=null || !values.isEmpty();
    }

    static Map<String,Object> merge(Map<String,Object> previous, Map<String,Object> patch) {
        var merged=new LinkedHashMap<>(previous);
        if (patch.containsKey("dumbbellQuantity")) merged.remove("weightPerDumbbellKg");
        merged.putAll(patch);
        if (patch.get("dietaryPreferences") instanceof List<?> incoming) {
            // A corrected goal (e.g. maintain weight) may not have a legacy workout enum.
            if (!patch.containsKey("temporaryGoal") && incoming.stream().anyMatch(item ->
                    item instanceof String text && text.equalsIgnoreCase(MealPlanChatPreferences.goal(text))))
                merged.remove("temporaryGoal");
            merged.remove("dietaryPreferences");
            if (previous.containsKey("dietaryPreferences")) merged.put("dietaryPreferences",previous.get("dietaryPreferences"));
            for (Object item:incoming) if (item instanceof String text) MealPlanChatPreferences.remember(merged,text);
        }
        PlanSchedule.merge(previous,patch,merged);
        for (String key:List.of("equipment","excludedEquipment","limitations","allergies","foodRestrictions")) {
            if (patch.get(key) instanceof List<?> incoming) {
                var union=new LinkedHashSet<Object>();
                if (previous.get(key) instanceof List<?> old) union.addAll(old);
                union.addAll(incoming);
                merged.put(key,List.copyOf(union));
            }
        }
        if (patch.get("equipment") instanceof List<?> added && !added.isEmpty()) {
            merged.put("bodyweightOnly",false);
            if (merged.get("excludedEquipment") instanceof List<?> excluded)
                merged.put("excludedEquipment",excluded.stream().filter(x->!added.contains(x)).toList());
        }
        if (Boolean.TRUE.equals(patch.get("bodyweightOnly"))) {
            merged.put("equipment",List.of());
            merged.put("allowBodyweight",true);
        }
        if (merged.get("equipment") instanceof List<?> equipment) {
            if (merged.get("excludedEquipment") instanceof List<?> excluded)
                merged.put("equipment",equipment.stream().filter(x->!excluded.contains(x)).toList());
            if (!((List<?>)merged.get("equipment")).contains("DUMBBELL")) {
                merged.remove("weightPerDumbbellKg");
                merged.remove("dumbbellQuantity");
            }
        }
        if (merged.get("limitations") instanceof List<?> l && !l.isEmpty()) merged.remove("noLimitations");
        if (merged.get("allergies") instanceof List<?> l && !l.isEmpty()) merged.remove("noAllergiesReported");
        return merged;
    }
}
