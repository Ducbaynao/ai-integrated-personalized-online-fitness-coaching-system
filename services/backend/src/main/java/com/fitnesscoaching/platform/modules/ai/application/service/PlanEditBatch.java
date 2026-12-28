package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.Map;
import java.util.regex.Pattern;

/** Only group two independently scoped edits. Never execute a prefix of an unclear request. */
record PlanEditBatch(String meal, String workout, String day) {
    private static final Pattern JOIN = Pattern.compile(
            "\\s*(?:,|;|\\s+và|\\s+rồi|\\s+đồng thời|\\s+tiện thể|\\s+xong|\\s+sau đó)\\s+(?:và |rồi |đồng thời |tiện thể |xong |sau đó )?(?=(?:đổi|dời|chuyển|sửa|thay|giảm|thêm|bỏ|xóa) )");
    private static final Pattern DAY = Pattern.compile("\\bngày (?:thứ )?([1-9][0-9]?|hai|ba|tư|năm|sáu|bảy)\\b");

    private static final Pattern MEAL_CLOCK = Pattern.compile(
            "(?:(?:đổi|dời|chuyển|sửa) )?(bữa (?:sáng|trưa|tối|phụ)) "
            + "(ngày đầu(?: tiên)?|ngày (?:thứ )?[1-9][0-9]?|hôm đó|hôm ấy|ngày đó) "
            + "(?:để lúc|sang|thành|đổi sang|dời sang) ((?:[01]?[0-9]|2[0-3])(?:h(?:[0-5][0-9])?|:[0-5][0-9]))"
            + "(?: nhé| đi| nha| ạ)?[.!]*");

    /** V2 accepts conversational clock phrasing only when both clauses are independently scoped. */
    static String normalizeClocks(String text) {
        if (text.length() > 400) return text;
        var parts = text.split("(?:[,;] *| +)(?:tiện(?: thể)? |và |rồi )?(?=(?:đổi|dời|chuyển|sửa) bữa )", -1);
        if (parts.length > 2 || parts.length == 2 && SessionReschedule.parse(parts[0]) == null) return text;
        var meal = MEAL_CLOCK.matcher(parts[parts.length-1]);
        if (!meal.matches()) return text;
        String day = meal.group(2).startsWith("ngày đầu") ? "ngày 1" : meal.group(2);
        String prefix = parts.length == 2 ? parts[0] + ", " : "";
        return prefix + "đổi " + meal.group(1) + " " + day + " sang " + meal.group(3);
    }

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
