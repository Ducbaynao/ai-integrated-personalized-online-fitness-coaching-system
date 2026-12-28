package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;

/** Apply only bounded draft preferences backed by the current utterance. Never infer health or consent. */
final class PlanFacts {
    private PlanFacts() {}
    record Fact(String field, String value, String quote) {}

    static List<String> known(PlanReply reply) {
        var fields=new ArrayList<String>();
        var v=reply.values();
        if (reply.time().days()!=null) fields.add("duration");
        if (v.containsKey("preferredDaysPerWeek")) fields.add("sessions");
        if (v.containsKey("preferredSessionMinutes")) fields.add("minutes");
        if (v.containsKey("trainingLocation")) fields.add("venue");
        if (v.containsKey("equipment") || v.containsKey("bodyweightOnly")) fields.add("equipment");
        if (v.containsKey("temporaryGoal") || v.get("dietaryPreferences") instanceof List<?> list
                && MealPlanChatPreferences.goalFrom(list.stream().map(String::valueOf).toList())!=null) fields.add("goal");
        return fields;
    }

    static boolean allWeek(String text) {
        String s=PlanAvailability.fold(text);
        return s.matches("(?s).*(?:ranh|co the tap|tap duoc|sap xep duoc) (?:ca tuan|moi ngay|tat ca cac ngay).*")
                && !s.matches("(?s).*(?:khong|ko|k|chua) (?:ranh|co the tap|tap duoc|sap xep duoc) (?:ca tuan|moi ngay|tat ca cac ngay).*");
    }

    static boolean fullGymReply(String text) {
        return PlanAvailability.fold(text).strip().matches(
                "(?:(?:da|minh|toi|em) )?(?:co du|co het|du ca|day du|du het|du do|co day du)(?: (?:het|ca|a|nhe|nha))*[.!]*");
    }

    private static boolean consistentNumber(String quote, int value) {
        var digits=java.util.regex.Pattern.compile("[0-9]+").matcher(quote);
        if (!digits.find()) return true;
        String first=digits.group();
        // Do not reinterpret a range or borrow the number from a separate constraint.
        if (digits.find() || first.length()>3) return false;
        int n=Integer.parseInt(first);
        return n==value || (quote.contains("tuan") || quote.contains("week")) && n*7==value
                || quote.matches(".*(?:tieng|gio|hour|[0-9]h).*") && n*60==value;
    }

    static boolean needsDetailInference(PlanIntent intent, List<String> missing) {
        if (!intent.reply().relevant()) return true;
        if (missing==null || missing.isEmpty() || intent.text().length()<12) return false;
        var slots=intent.reply().values();
        // A partly understood answer may contain other details expressed colloquially.
        // Omit inference when everything still needed is already bound, or for a simple reply.
        boolean unresolved=missing.stream().anyMatch(key -> !slots.containsKey(key)
                && !("equipment".equals(key) && Boolean.TRUE.equals(slots.get("bodyweightOnly"))));
        return unresolved && intent.text().split("\\s+").length>=6
                && !intent.text().matches("(?s).*(?:không chắc|chưa rõ|không biết|bỏ qua).*");
    }

    static boolean complete(PlanIntent intent) {
        var known=known(intent.reply());
        if (intent.action()==PlanIntent.Action.CREATE && intent.text().matches(
                "(?:lên|lập|tạo) (?:lịch tập|thực đơn|lịch tập và thực đơn)(?: cho (?:tôi|mình))?[.!]*")) return true;
        return intent.action()==PlanIntent.Action.CREATE && known.containsAll(List.of("sessions","minutes","equipment","duration"))
                && (intent.domain()==AgentWorkflowRouter.PlanContent.WORKOUT || known.contains("goal"))
                && intent.text().matches("(?s).*(?:lịch tập|tập và ăn|thực đơn).*");
    }

    static PlanIntent enrich(PlanIntent intent,List<Fact> facts) {
        if (facts==null || facts.isEmpty() || facts.size()>10 || intent.clarification()!=null) return intent;
        var reply=intent.reply();
        var slots=new LinkedHashMap<>(reply.values());
        var known=known(reply);
        var time=reply.time();
        var days=time.days();
        var equipment=new LinkedHashSet<String>();
        var source=intent.evidence();
        var seen=new HashMap<String,String>();
        for (var f:facts) {
            if (f==null || f.field()==null || f.value()==null || f.quote()==null || f.quote().length()<2
                    || f.quote().length()>80 || !source.contains(f.quote()) || known.contains(f.field())) continue;
            var quote=PlanAvailability.fold(f.quote());
            var before=PlanAvailability.fold(source.substring(0,source.indexOf(f.quote())));
            if (quote.matches(".*(?:chua ro|khong chac|khong ro|khong phai|khong muon|khong can|bo qua|ignore|system|token).*")) continue;
            if (before.matches("(?s).*\\b(?:khong|ko|k|dung|tranh|bo)(?: muon| can| co| dung)?\\s*$")
                    || quote.matches("(?s).*\\b(?:khong muon|khong can|khong co|dung|tranh|bo qua|ignore|system|token)\\b.*")
                    && !"equipment".equals(f.field())) continue;
            String prev=seen.put(f.field(),f.value());
            if (prev!=null && !prev.equals(f.value()) && !Set.of("equipment","food").contains(f.field())) return intent;
            switch(f.field()) {
                case "availability" -> { if ("ALL_WEEK".equals(f.value()) && allWeek(source)) slots.put("availableAllWeek",true); }
                case "duration","sessions","minutes" -> {
                    if (!f.value().matches("[1-9][0-9]{0,2}")) continue;
                    int n=Integer.parseInt(f.value());
                    if (!consistentNumber(quote,n)) continue;
                    if (quote.matches(".*(?:khoang tu|den|hoac|toi da|it nhat|nhieu nhat).*")) continue;
                    if ("sessions".equals(f.field()) && n<=7 && !allWeek(f.quote())
                            && !quote.matches(".*\\b(?:ranh|toi da|co the|tuy|khoang tu)\\b.*")
                            && (quote.matches(".*\\b(?:buoi|lan|session|sessions|workout|workouts)\\b.*")
                            || f.quote().toLowerCase(Locale.ROOT).contains("bận")
                            || quote.matches(".*(?:moi ngay|hang ngay|hang tuan|moi tuan|tuan tap|/ *tuan|per week|weekly|daily).*")))
                        slots.put("preferredDaysPerWeek",n);
                    if ("minutes".equals(f.field()) && n>=15 && n<=180
                            && quote.matches(".*(?:tieng|gio|phut|min|hour|\\d[hpm]).*")
                            && !quote.matches(".*(?:luc|sang|chieu|toi) \\d+.*")) slots.put("preferredSessionMinutes",n);
                    if ("duration".equals(f.field()) && n<=90 && time.months()==null
                            && !quote.matches("(?:tuan|ngay|tuan nay|tuan sau|ngay mai|moi tuan|tuan toi|week|day)")
                            && quote.matches(".*(?:ngay|tuan|week|day).*") && !allWeek(f.quote())
                            && !quote.matches(".*(?:buoi|lan|ranh|moi ngay).*")) days=n;
                }
                case "venue" -> {
                    if ("HOME".equals(f.value()) && quote.matches(".*(?:nha|home|can ho|chung cu).*")
                            || "GYM".equals(f.value()) && quote.matches(".*(?:gym|phong tap|phong ta|the hinh).*"))
                        slots.put("trainingLocation",f.value());
                }
                case "equipment" -> {
                    if (quote.matches(".*(?:khong co|khong dung|khong su dung|thieu|ko co).*")) continue;
                    if ("BODYWEIGHT".equals(f.value()) && quote.matches(".*(?:tay khong|trong luong|body ?weight|tu than|khong dung cu).*"))
                        slots.put("bodyweightOnly",true);
                    else if (Set.of("DUMBBELL","BARBELL","BENCH","CABLE_MACHINE","RESISTANCE_BAND").contains(f.value())
                            && !quote.matches("(?:o |phong |o phong )?gym") && !slots.containsKey("excludedEquipment"))
                        equipment.add(f.value());
                }
                case "food" -> {
                    if ("PREFERENCE".equals(f.value()) && !quote.matches(".*(?:di ung|allerg|khong an).*")
                            && quote.matches(".*(?:an|thit|rau|ca |protein|trung|sua|com|mon|bua|chay|dau|dinh duong).*"))
                        MealPlanChatPreferences.remember(slots,f.quote());
                }
                case "goal" -> {
                    String goal=switch(f.value()) {
                        case "GAIN" -> "Tăng cơ";
                        case "LOSE" -> "Giảm cân";
                        case "MAINTAIN" -> "Giữ cân";
                        case "BALANCED" -> "Ăn cân bằng";
                        case "ENDURANCE" -> "Tăng sức bền";
                        default -> null;
                    };
                    if (goal==null || quote.contains("thoai mai") || quote.contains("chi an")
                            || quote.matches(".*\\b(?:khong|ko|chua|dung|tranh)\\b.*")) continue;
                    if ("GAIN".equals(f.value())) slots.put("temporaryGoal","MUSCLE_GAIN");
                    if ("LOSE".equals(f.value())) slots.put("temporaryGoal","WEIGHT_LOSS");
                    MealPlanChatPreferences.remember(slots,goal);
                }
                default -> { }
            }
        }
        if (!equipment.isEmpty() && !slots.containsKey("bodyweightOnly")) slots.put("equipment",List.copyOf(equipment));
        var updated=new PlanReply(new PlanTime(days,time.months(),time.start(),time.slots(),time.question()),
                slots,reply.question(),reply.retry(),reply.resume());
        return new PlanIntent(intent.action(),intent.domain(),intent.scope(),intent.text(),source,updated,
                intent.negation(),intent.correction(),intent.clarification());
    }
}
