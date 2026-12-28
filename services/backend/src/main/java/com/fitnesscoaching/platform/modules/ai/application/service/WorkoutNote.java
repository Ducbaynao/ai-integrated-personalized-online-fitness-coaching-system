package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.Locale;
import java.util.regex.Pattern;

/** Extract only known equipment names. Quoted text never becomes a tool instruction. */
final class WorkoutNote {
    private static final Pattern REQUEST = Pattern.compile(
            "(?isuU)(?:tóm tắt|liệt kê|trích xuất|cho (?:tôi|mình) biết)[^:]{0,160}\\bdụng cụ(?: cần mang)?\\s*:\\s*[“\"]([^”\"]+)[”\"]\\s*[.!]?");
    private static final Pattern ITEMS = Pattern.compile(
            "(?U)\\b(dây kháng lực|tạ đơn|thảm yoga|thảm tập|dây nhảy|bóng tập|chai nước|khăn tập|giày tập|con lăn)\\b");

    static String equipment(String message) {
        var match = REQUEST.matcher(message);
        if (!match.matches()) return null;
        String note = match.group(1).toLowerCase(Locale.ROOT);
        var names = java.util.Arrays.stream(note.split("[.!?;\\n]"))
                .map(String::strip)
                .filter(line -> line.matches("(?:nhớ |cần |hãy )?(?:mang|chuẩn bị|đem)\\b.*"))
                .filter(line -> !line.matches(".*\\b(?:không|đừng|bỏ qua)\\b.*"))
                .flatMap(line -> ITEMS.matcher(line).results().map(m -> m.group(1)))
                .distinct().toList();
        return names.isEmpty() ? null : "Dụng cụ được nhắc đến gồm " + String.join(", ", names) + ".";
    }
}
