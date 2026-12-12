package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.regex.Pattern;

/** Only deterministic proposal slots. Never accepts authority or catalog identifiers. */
record PlanReply(PlanTime time, Map<String,Object> values, String question, boolean retry, boolean resume) {
    private static final Pattern WEIGHTS=Pattern.compile(PlanTime.NUMBER+" (?:quả |chiếc )?tạ(?: đơn)? *(\\d{1,3}(?:[.,]\\d{1,2})?) *kg\\b");
    private static final Map<String,String> EQUIPMENT=Map.of(
            "tạ đơn","DUMBBELL","dumbbell","DUMBBELL","tạ đòn","BARBELL","barbell","BARBELL",
            "dây kháng lực","RESISTANCE_BAND","resistance band","RESISTANCE_BAND",
            "máy cáp","CABLE_MACHINE","ghế tập","BENCH","máy tập","MACHINE","machine","MACHINE");
    static final Set<String> CHAT_FIELDS=Set.of("temporaryGoal","trainingLocation","dumbbellQuantity","weightPerDumbbellKg",
            "excludedEquipment","preferredTime","preferredWeekdays","unavailableWeekdays","allergies",
            "noAllergiesReported","foodRestrictions","dietaryPreferences");
    static PlanReply parse(String raw, AgentTimeContext clock, AgentDateResolver resolver) {
        String s=raw.toLowerCase(Locale.ROOT).replaceAll("\\s+"," ").trim().replaceFirst("[.!]+$","");
        var time=PlanTime.parse(s,clock,resolver);
        var values=new LinkedHashMap<>(time.slots());
        String ask=time.question();
        if (s.contains("giảm cân")) values.put("temporaryGoal","WEIGHT_LOSS");
        else if (s.contains("tăng cơ")) values.put("temporaryGoal","MUSCLE_GAIN");
        if (s.matches(".*(?:ở nhà|tại nhà|nhà tôi).*")) values.put("trainingLocation","HOME");
        else if (s.contains("phòng gym")) values.put("trainingLocation","GYM");
        List<String> positive=new ArrayList<>(), negative=new ArrayList<>();
        var weight=WEIGHTS.matcher(s);
        if (weight.find() && PlanTime.number(weight.group(1))>0 && PlanTime.number(weight.group(1))<=100
                && Double.parseDouble(weight.group(2).replace(',','.'))>0 && !s.substring(0,weight.start()).matches(".*không (?:có|dùng) $")) {
            positive.add("DUMBBELL");
            values.put("dumbbellQuantity",PlanTime.number(weight.group(1)));
            values.put("weightPerDumbbellKg",new java.math.BigDecimal(weight.group(2).replace(',','.')));
        }
        for (String clause : s.split("nhưng|[,;]|\\bvà\\b")) {
            EQUIPMENT.forEach((word,code)->{
                if (clause.contains(word)) {
                    var list=clause.matches(".*(?:không có|không dùng|thiếu) .*")?negative:positive;
                    if (!list.contains(code)) list.add(code);
                }
            });
        }
        if (s.matches(".*(?:không dùng|không có|có) tạ(?! đơn| đòn)(?:[ ,;].*|$)")) {
            var list=s.matches(".*không (?:dùng|có) tạ.*")?negative:positive;
            if (!list.contains("DUMBBELL")) list.add("DUMBBELL");
        }
        if (!Collections.disjoint(negative,positive)) ask="Bạn có thể xác nhận lại dụng cụ đang có không?";
        if (!negative.isEmpty()) values.put("excludedEquipment",negative);
        if (!positive.isEmpty()) values.put("equipment",positive);
        if (s.matches(".*(?:không có (?:dụng cụ|thiết bị)|tay không|bodyweight|trọng lượng cơ thể).*"))
            values.put("bodyweightOnly",true);
        if (!positive.isEmpty() && Boolean.TRUE.equals(values.get("bodyweightOnly")))
            ask="Bạn muốn tập với dụng cụ hay chỉ dùng trọng lượng cơ thể?";
        if (s.matches(".*(?:không (?:có )?hạn chế|không chấn thương).*")) values.put("noLimitations",true);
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
        merged.putAll(patch);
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
