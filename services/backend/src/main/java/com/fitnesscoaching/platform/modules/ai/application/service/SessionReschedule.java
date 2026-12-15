package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.regex.Pattern;

/** Extract one target, a move instruction and a clock value in any order.
 * Leave day moves, relative references and edits to multiple objects to their own handlers. */
record SessionReschedule(String target, String clock) {
    private static final Pattern MOVE = Pattern.compile("(?U)\\b(?:chuyển|dời|đổi|sửa|lùi|chỉnh)\\b");
    private static final Pattern KEEP = Pattern.compile(
            "(?:giữ nguyên (?:các |những )?buổi (?:khác|còn lại)|(?:các |những )?buổi (?:khác|còn lại) giữ nguyên)");
    private static final Pattern MODIFIER = Pattern.compile(
            "(?U)\\b(?:tôi|mình|em|anh|bạn|muốn|chỉ|giúp|giùm|nhờ|với|nhé|nha|ạ|vui lòng|"
            + "bận(?: rồi)?|giờ tập|giờ|sang|đến|thành|lúc|vào)\\b");

    static SessionReschedule parse(String text) {
        if (text.length() > 400 || text.contains("?")) return null;
        String rest = text.strip().replaceAll("\\s+", " ");
        var target = ScopedPlanEdit.SESSION.matcher(rest);
        if (!target.find()) return null;
        String session = target.group();
        if (target.find()) return null;
        rest = target.replaceFirst(" ");
        var clock = PlanTime.TIME.matcher(rest);
        if (!clock.find()) return null;
        String value = clock.group();
        int hours = Integer.parseInt(clock.group(1));
        int minutes = clock.group(2) == null ? 0 : Integer.parseInt(clock.group(2));
        if (rest.substring(0, clock.start()).stripTrailing().matches(".*bận(?: lúc| vào)?")
                || hours > 23 || minutes > 59 || clock.find() || value.strip().endsWith(":")) return null;
        rest = clock.replaceFirst(" ");
        var action = MOVE.matcher(rest);
        if (!action.find() || action.find()) return null;
        rest = action.replaceFirst(" ");
        rest = KEEP.matcher(rest).replaceFirst(" ");
        rest = MODIFIER.matcher(rest).replaceAll(" ").replaceAll("[\\s,.!]+", "");
        return rest.isEmpty() ? new SessionReschedule(session, value) : null;
    }
}
