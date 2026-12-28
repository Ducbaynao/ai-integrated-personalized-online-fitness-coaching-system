package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;

/** A question is derived from the current revision, not from the last assistant message. */
final class PlanQuestions {
    private PlanQuestions() {}

    static String latest(String priorQuestion, java.time.Instant priorTurn, String draftPrompt, java.time.Instant revision) {
        return revision != null && revision.isAfter(priorTurn) ? draftPrompt.toLowerCase(Locale.ROOT) : priorQuestion;
    }

    static String meal(String reason) {
        return "WF_UNKNOWN_ALLERGIES".equals(reason)
                ? "Mình đã giữ lịch tập và mục tiêu ăn uống. Bạn có dị ứng thực phẩm nào không?"
                : "Lịch tập đã sẵn sàng. Bạn muốn thực đơn hỗ trợ tăng cơ, giảm mỡ, giữ cân hay ăn cân bằng?";
    }

    static String reminder(Map<String,Object> payload,String reason) {
        if ("WF_UNKNOWN_ALLERGIES".equals(reason))
            return "Phần ăn đang chờ thông tin dị ứng. Bạn có thể trả lời “không” hoặc ghi rõ thực phẩm cần tránh vì dị ứng.";
        String note="";
        if (payload.get("preferences") instanceof Map<?,?> prefs
                && prefs.get("dietaryPreferences") instanceof List<?> notes) {
            for (Object item:notes) if (item instanceof String s && s.matches("chỉ ăn [\\p{L} ]{2,36}"))
                note=" và yêu cầu "+s;
        }
        return "Mình vẫn giữ phần thực đơn"+note+". Bạn muốn ưu tiên mục tiêu nào, chẳng hạn tăng cơ hay giữ cân?";
    }

    static String next(Map<String,Object> payload,List<String> missing,Map<String,Object> clarification,String fallback) {
        if (clarification!=null && clarification.containsKey("graphAction")
                && clarification.get("message") instanceof String message && !message.isBlank()) return message;
        if (clarification!=null && "PROVIDE_DIETARY_PREFERENCES".equals(clarification.get("clarificationType"))) {
            String code=String.valueOf(clarification.get("reasonCode"));
            if (Set.of("WF_UNKNOWN_ALLERGIES","WF_MISSING_NUTRITION_TARGET").contains(code)) return meal(code);
        }
        if (missing==null || missing.isEmpty() || !Set.of("preferredDaysPerWeek","preferredSessionMinutes","equipment").containsAll(missing))
            return fallback;
        var p=payload.get("preferences") instanceof Map<?,?> prefs ? prefs : Map.of();
        boolean gym="GYM".equals(p.get("trainingLocation"));
        boolean both=Boolean.TRUE.equals(payload.get("combinedRequested"));
        List<String> message=new ArrayList<>();
        if (both && missing.size()>1) message.add("Mình sẽ lên cả lịch tập và thực đơn.");
        if (missing.contains("preferredDaysPerWeek")) message.add(Boolean.TRUE.equals(p.get("availableAllWeek"))
                ? "Bạn rảnh cả tuần. Bạn muốn tập mấy buổi trong 7 ngày?"
                : "Bạn muốn tập mấy buổi mỗi tuần (1–7 buổi)?");
        if (missing.contains("preferredSessionMinutes")) message.add("Mỗi buổi bạn có khoảng bao nhiêu phút (15–180 phút)?");
        if (missing.contains("equipment")) message.add(gym
                ? "Ở phòng gym bạn có những dụng cụ nào trong số tạ đơn, tạ đòn, ghế và máy cáp?"
                : "HOME".equals(p.get("trainingLocation")) ? "Bạn có dụng cụ nào ở nhà hay tập tay không?"
                : "Bạn có dụng cụ tập nào hay tập tay không?");
        if (missing.size()==3) {
            var extra=new ArrayList<String>();
            if (!p.containsKey("noLimitations") && !p.containsKey("limitations")) extra.add("tình trạng chấn thương");
            if (both) {
                if (!p.containsKey("temporaryGoal") && !(p.get("dietaryPreferences") instanceof List<?> list
                        && MealPlanChatPreferences.goalFrom(list.stream().map(String::valueOf).toList())!=null))
                    extra.add("mục tiêu ăn uống");
                if (!Boolean.TRUE.equals(p.get("noAllergiesReported")) && !(p.get("allergies") instanceof List<?> items && !items.isEmpty()))
                    extra.add("dị ứng thực phẩm");
            }
            if (!extra.isEmpty()) message.add("Bạn có thể nói luôn về "+String.join(", ",extra)+".");
        }
        return String.join(" ",message);
    }
}
