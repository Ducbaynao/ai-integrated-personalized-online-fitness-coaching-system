package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.Map;
import java.util.regex.Pattern;

/** Only group two independently scoped edits. Never execute a prefix of an unclear request. */
record PlanEditBatch(String meal, String workout, String day) {
    private static final Pattern JOIN = Pattern.compile(
            "\\s*(?:,|;|\\s+và|\\s+rồi|\\s+đồng thời|\\s+tiện thể|\\s+xong|\\s+sau đó)\\s+(?:và |rồi |đồng thời |tiện thể |xong |sau đó )?(?=(?:đổi|dời|chuyển|sửa|thay|giảm|thêm|bỏ|xóa) )");
    private static final Pattern DAY = Pattern.compile("\\bngày (?:thứ )?([1-9][0-9]?|hai|ba|tư|năm|sáu|bảy)\\b");

    static boolean multiple(String text) {
        return JOIN.matcher(text).find();
    }

    static String resolveDay(String text, Map<?,?> previous) {
        return previous.get("day") instanceof String day ? text.replace("ngày đó","ngày "+day)
                .replace("cùng ngày","ngày "+day).replace("hôm đó","ngày "+day).replace("hôm ấy","ngày "+day) : text;
    }

    static String dayOf(String text) {
        var m = DAY.matcher(text);
        if (!m.find()) return null;
        String day = m.group(1);
        return m.find() ? null : day;
    }

    static PlanEditBatch parse(String text, Map<?,?> previous) {
        String[] parts = JOIN.split(text);
        if (parts.length != 2) return null;
        String first = resolveDay(parts[0],previous);
        String day = dayOf(first);
        String second = resolveDay(parts[1],day == null ? previous : Map.of("day",day));
        if (first.matches(".*hôm (?:đó|ấy).*") || second.matches(".*hôm (?:đó|ấy).*") || first.contains("ngày đó") || second.contains("ngày đó") ||
                first.contains("cùng ngày") || second.contains("cùng ngày")) return null;
        boolean mealFirst = first.matches(".*\\b(?:bữa|món) .*");
        String meal = mealFirst ? first : second;
        String workout = mealFirst ? second : first;
        if (!meal.matches(".*\\b(?:bữa|món) .*") || workout.matches(".*\\b(?:bữa|món) .*")
                || !ScopedPlanEdit.requested(workout) || !ScopedPlanEdit.requested(meal)) return null;
        return new PlanEditBatch(meal, workout, day != null && day.equals(dayOf(second)) ? day : null);
    }
}
