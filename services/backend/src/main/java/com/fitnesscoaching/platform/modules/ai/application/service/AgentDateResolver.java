package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod.ClarificationOption;
import org.springframework.stereotype.Component;

import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deterministic, pure code date/period resolver (WF-06).
 * Uses server-supplied {@link AgentTimeContext} and never invokes an LLM or host system clock.
 * Ambiguous expressions governed by OPEN decisions (WF-O01/O03/O04) return NEEDS_CLARIFICATION.
 */
@Component
public class AgentDateResolver {

    private record Span(int start, int end, AgentResolvedPeriod result) {}

    private static final Pattern N_DAYS_FROM_EXPLICIT_DMY = Pattern.compile(
            "(-?\\d+)\\s+ngày\\s+(?:kể\\s+)?từ\\s+(?:ngày\\s+)?(\\d{1,2})/(\\d{1,2})/(\\d{4})",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern N_DAYS_FROM_EXPLICIT_ISO = Pattern.compile(
            "(-?\\d+)\\s+ngày\\s+(?:kể\\s+)?từ\\s+(?:ngày\\s+)?(\\d{4})-(\\d{2})-(\\d{2})",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern N_DAYS_FROM_RELATIVE = Pattern.compile(
            "(-?\\d+)\\s+ngày\\s+(?:kể\\s+)?từ\\s+(hôm\\s+nay|ngày\\s+mai|ngày\\s+kia)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern N_MONTHS_FROM_EXPLICIT_DMY = Pattern.compile(
            "(-?\\d+)\\s+tháng\\s+(?:kể\\s+)?từ\\s+(?:ngày\\s+)?(\\d{1,2})/(\\d{1,2})/(\\d{4})",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern N_WEEKS_ANY = Pattern.compile(
            "(?<!\\d)(-?\\d+)\\s+tuần\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern SCHEDULING_INTENT_PATTERN = Pattern.compile(
            "(?:giáo\\s+án|lịch\\s+tập|lịch\\s+trình|kế\\s+hoạch\\s+tập|thực\\s+đơn"
                    + "|\\blịch\\s+(?:hôm\\s+nay|ngày\\s+(?:mai|kia|\\d)|tuần\\s+(?:này|sau|tới))"
                    + "|(?:lập|lên|xếp|đổi|dời|chuyển|sắp|tạo|sửa|cập\\s+nhật)\\s+(?:lịch|giáo\\s+án|kế\\s+hoạch)"
                    + "|(?:thêm|bổ\\s+sung|chèn|đưa|cho|xếp)(?:\\s+bài(?:\\s+tập)?(?:\\s+(?:này|vừa\\s+rồi|trước|đó))?)?\\s+(?:vào|cho|trong)\\s+(?:giáo\\s+án|lịch|hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|mai|ngày\\s+\\d|thứ\\s+|chủ\\s+nhật|cn)"
                    + "|(?:tôi|mình)?\\s*(?:muốn|định|sẽ|cần|tính)\\s+tập\\b"
                    + "|(?:^|[\\s,])(?:hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|sáng\\s+mai|chiều\\s+mai|tối\\s+mai|mai(?!\\s+mốt)|thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\\s+nhật|cn)\\s+(?:tôi|mình)\\s+(?:muốn\\s+|định\\s+|sẽ\\s+|cần\\s+)?tập\\b"
                    + "|(?:trong|vào)\\s+(?:hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|sáng\\s+mai|chiều\\s+mai|tối\\s+mai|mai(?!\\s+mốt)|ngày\\s+\\d|thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\\s+nhật|cn)\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern PURE_IMAGE_ID_PATTERN = Pattern.compile(
            "(?:bài\\s+này\\s+tên\\s+gì|đây\\s+là\\s+bài\\s+gì|bài\\s+tập\\s+gì|nhận\\s+diện)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern SCHEDULING_ACTION_VERB_PATTERN = Pattern.compile(
            "\\b(?:thêm|bổ\\s+sung|chèn|đưa|cho|lập|lên|tạo|xếp|đổi|dời|chuyển|sắp|sửa)\\b|(?:muốn|định|sẽ|cần|tính)\\s+tập\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern KNOWLEDGE_QUESTION_PATTERN = Pattern.compile(
            "(?:có\\s+(?:phù\\s+hợp|hợp(?:\\s+lý)?|nên|tốt|bị|sao|mất\\s+cơ|quá\\s+tải|ảnh\\s+hưởng|nguy\\s+hiểm|an\\s+toàn)"
                    + "|\\b(?:tại\\s+sao|vì\\s+sao|như\\s+thế\\s+nào|thế\\s+nào|bao\\s+nhiêu|tác\\s+dụng\\s+gì|lợi\\s+ích\\s+gì|khi\\s+nào\\s+nên)\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern HALF_MONTH = Pattern.compile(
            "\\bnửa\\s+tháng\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern STANDALONE_DURATION = Pattern.compile(
            "(?<!\\d)(-?\\d+)\\s+(ngày|tháng)(?!\\s+(?:kể\\s+)?từ\\b|\\s+(?:tới|qua|vừa\\s+qua|vừa\\s+rồi|trở\\s+lại\\s+đây|sắp\\s+tới)\\b)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern FULL_DATE_DMY = Pattern.compile(
            "(?<!\\d)(\\d{1,2})/(\\d{1,2})/(\\d{4})(?!\\d)");

    private static final Pattern FULL_DATE_ISO = Pattern.compile(
            "(?<!\\d)(\\d{4})-(\\d{2})-(\\d{2})(?!\\d)");

    private static final Pattern PARTIAL_DATE_DM = Pattern.compile(
            "(?<!\\d|/)(\\d{1,2})/(\\d{1,2})(?!/\\d|\\d)");

    private static final Pattern RELATIVE_WEEKDAY = Pattern.compile(
            "\\b(thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\\s+nhật|cn)\\s+(tuần\\s+(?:này|sau|tới))\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern BARE_WEEKDAY = Pattern.compile(
            "\\b(thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\\s+nhật|cn)\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    private static final Pattern RELATIVE_SINGLE_DAY = Pattern.compile(
            "\\b(hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|sáng\\s+mai|chiều\\s+mai|tối\\s+mai|mai(?!\\s+mốt))\\b",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    public boolean isSchedulingIntent(String message) {
        if (message == null || message.isBlank()) {
            return false;
        }
        if (PURE_IMAGE_ID_PATTERN.matcher(message).find()
                && !SCHEDULING_ACTION_VERB_PATTERN.matcher(message).find()) {
            return false;
        }
        if (KNOWLEDGE_QUESTION_PATTERN.matcher(message).find()
                && !SCHEDULING_ACTION_VERB_PATTERN.matcher(message).find()) {
            return false;
        }
        return SCHEDULING_INTENT_PATTERN.matcher(message).find();
    }

    public AgentResolvedPeriod resolve(String message, AgentTimeContext timeContext) {
        var calendar=resolveCalendar(message,timeContext);
        if (message==null || timeContext==null || calendar.status()==AgentResolvedPeriod.Status.INVALID
                || calendar.status()==AgentResolvedPeriod.Status.RESOLVED
                || message.toLowerCase(java.util.Locale.ROOT).contains("tháng") && calendar.clarificationReason()!=null
                && calendar.clarificationReason().startsWith("WF_O")) return calendar;
        var extracted=PlanTime.parse(message,timeContext,this);
        if (extracted.question()==null && (extracted.days()!=null || extracted.start()!=null))
            return extracted.resolve(timeContext,null);
        return calendar;
    }

    AgentResolvedPeriod resolveCalendar(String message, AgentTimeContext timeContext) {
        if (message == null || message.isBlank()) {
            return AgentResolvedPeriod.noDateExpression();
        }

        List<Span> spans = new ArrayList<>();

        // 1. Compound "N ngày từ ngày DD/MM/YYYY" / "N ngày từ YYYY-MM-DD"
        matchAndAdd(N_DAYS_FROM_EXPLICIT_DMY, message, spans, m -> {
            int n = parseIntSafe(m.group(1));
            LocalDate start = parseDateOrNull(parseIntSafe(m.group(4)), parseIntSafe(m.group(3)), parseIntSafe(m.group(2)));
            if (start == null) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DATE", "INVALID_DATE",
                        "Ngày \"" + m.group(2) + "/" + m.group(3) + "/" + m.group(4) + "\" không tồn tại trên lịch.");
            }
            if (n <= 0 || n > 90) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DURATION", "INVALID_DURATION",
                        "Hãy chọn từ 1 đến 90 ngày.");
            }
            return AgentResolvedPeriod.resolved(start, start.plusDays(n), timeContext, m.group(0), "N_DAYS_FROM_EXPLICIT_DATE");
        });

        matchAndAdd(N_DAYS_FROM_EXPLICIT_ISO, message, spans, m -> {
            int n = parseIntSafe(m.group(1));
            LocalDate start = parseDateOrNull(parseIntSafe(m.group(2)), parseIntSafe(m.group(3)), parseIntSafe(m.group(4)));
            if (start == null) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DATE", "INVALID_DATE",
                        "Ngày \"" + m.group(2) + "-" + m.group(3) + "-" + m.group(4) + "\" không tồn tại trên lịch.");
            }
            if (n <= 0 || n > 90) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DURATION", "INVALID_DURATION",
                        "Hãy chọn từ 1 đến 90 ngày.");
            }
            return AgentResolvedPeriod.resolved(start, start.plusDays(n), timeContext, m.group(0), "N_DAYS_FROM_EXPLICIT_DATE");
        });

        // 2. "N ngày [kể] từ hôm nay / ngày mai / ngày kia"
        matchAndAdd(N_DAYS_FROM_RELATIVE, message, spans, m -> {
            int n = parseIntSafe(m.group(1));
            if (n <= 0 || n > 90) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DURATION", "INVALID_DURATION",
                        "Hãy chọn từ 1 đến 90 ngày.");
            }
            if (timeContext == null) {
                return missingTimeContext(m.group(0));
            }
            String rel = m.group(2).toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
            LocalDate start;
            String rule;
            if ("hôm nay".equals(rel)) {
                start = timeContext.localToday();
                rule = "N_DAYS_FROM_TODAY";
            } else if ("ngày mai".equals(rel)) {
                start = timeContext.localToday().plusDays(1);
                rule = "N_DAYS_FROM_TOMORROW";
            } else {
                start = timeContext.localToday().plusDays(2);
                rule = "N_DAYS_FROM_DAY_AFTER_TOMORROW";
            }
            return AgentResolvedPeriod.resolved(start, start.plusDays(n), timeContext, m.group(0), rule);
        });

        // 3. "N tháng từ DD/MM/YYYY" (WF-O04 open when day 31 lacks matching day next month)
        matchAndAdd(N_MONTHS_FROM_EXPLICIT_DMY, message, spans, m -> {
            int months = parseIntSafe(m.group(1));
            LocalDate start = parseDateOrNull(parseIntSafe(m.group(4)), parseIntSafe(m.group(3)), parseIntSafe(m.group(2)));
            if (start == null) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DATE", "INVALID_DATE",
                        "Ngày không tồn tại trên lịch.");
            }
            if (months <= 0 || months > 90) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DURATION", "INVALID_DURATION",
                        "Số tháng nằm ngoài phạm vi hỗ trợ.");
            }
            YearMonth targetYm = YearMonth.from(start).plusMonths(months);
            if (start.getDayOfMonth() > targetYm.lengthOfMonth()) {
                LocalDate clampedEndIncl = targetYm.atEndOfMonth();
                LocalDate clampedEndExcl = clampedEndIncl.plusDays(1);
                return AgentResolvedPeriod.needsClarification(
                        m.group(0),
                        "AMBIGUOUS_MONTH_FROM_31_WF_O04",
                        "WF_O04_OPEN",
                        "Tháng " + targetYm + " không có ngày " + start.getDayOfMonth()
                                + ". Bạn muốn kết thúc hết ngày " + clampedEndIncl + " hay cố định 30 ngày?",
                        List.of(
                                new ClarificationOption(
                                        "END_OF_TARGET_MONTH",
                                        "Hết ngày cuối tháng (" + start + " đến " + clampedEndIncl + ")",
                                        start, clampedEndExcl, clampedEndIncl,
                                        (int) java.time.temporal.ChronoUnit.DAYS.between(start, clampedEndExcl),
                                        timeContext != null && start.isBefore(timeContext.localToday())
                                ),
                                new ClarificationOption(
                                        "FIXED_30_DAYS",
                                        "Cố định 30 ngày (" + start + " đến " + start.plusDays(29) + ")",
                                        start, start.plusDays(30), start.plusDays(29), 30,
                                        timeContext != null && start.isBefore(timeContext.localToday())
                                )
                        )
                );
            }
            LocalDate endExclusive = start.plusMonths(months);
            return AgentResolvedPeriod.resolved(start, endExclusive, timeContext, m.group(0), "N_MONTHS_FROM_EXPLICIT_DATE");
        });

        // 4. "nửa tháng" (WF-O03 OPEN)
        matchAndAdd(HALF_MONTH, message, spans, m -> AgentResolvedPeriod.needsClarification(
                m.group(0),
                "AMBIGUOUS_HALF_MONTH_WF_O03",
                "WF_O03_OPEN",
                "Bạn muốn \"nửa tháng\" là 15 ngày liên tiếp hay nửa đầu/nửa sau của tháng lịch?",
                List.of()
        ));

        // 5. Standalone "N ngày" / "N tháng" without start anchor (WF-O01 OPEN)
        matchAndAdd(STANDALONE_DURATION, message, spans, m -> {
            int n = parseIntSafe(m.group(1));
            String unit = m.group(2).toLowerCase(Locale.ROOT);
            if (n <= 0 || n > 90) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DURATION", "INVALID_DURATION",
                        "Thời lượng nằm ngoài phạm vi hỗ trợ.");
            }
            List<ClarificationOption> options = buildMonthStartOptions(n, unit, timeContext);
            return AgentResolvedPeriod.needsClarification(
                    m.group(0),
                    "AMBIGUOUS_MONTH_START_WF_O01",
                    "WF_O01_OPEN",
                    "Bạn muốn khoảng \"" + m.group(0) + "\" bắt đầu từ mùng 1 tháng nào hoặc từ ngày cụ thể nào?",
                    options
            );
        });

        // Reserve week spans here. PlanTime resolves them with the remaining anchors.
        matchAndAdd(N_WEEKS_ANY, message, spans, m -> {
            int n = parseIntSafe(m.group(1));
            if (n <= 0 || n > 90) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DURATION", "INVALID_DURATION",
                        "Số tuần phải lớn hơn 0.");
            }
            return AgentResolvedPeriod.needsClarification(
                    m.group(0),
                    "UNSUPPORTED_DURATION_UNIT_WEEK",
                    "UNSUPPORTED_COMPOUND_PERIOD",
                    "Vui lòng nêu rõ số ngày và ngày bắt đầu cụ thể (ví dụ: 7 ngày từ DD/MM/YYYY).",
                    List.of()
            );
        });

        // 6. Full explicit dates DD/MM/YYYY and YYYY-MM-DD
        matchAndAdd(FULL_DATE_DMY, message, spans, m -> {
            LocalDate date = parseDateOrNull(parseIntSafe(m.group(3)), parseIntSafe(m.group(2)), parseIntSafe(m.group(1)));
            if (date == null) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DATE", "INVALID_DATE",
                        "Ngày \"" + m.group(0) + "\" không tồn tại trên lịch.");
            }
            return AgentResolvedPeriod.resolved(date, date.plusDays(1), timeContext, m.group(0), "EXPLICIT_FULL_DATE");
        });

        matchAndAdd(FULL_DATE_ISO, message, spans, m -> {
            LocalDate date = parseDateOrNull(parseIntSafe(m.group(1)), parseIntSafe(m.group(2)), parseIntSafe(m.group(3)));
            if (date == null) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DATE", "INVALID_DATE",
                        "Ngày \"" + m.group(0) + "\" không tồn tại trên lịch.");
            }
            return AgentResolvedPeriod.resolved(date, date.plusDays(1), timeContext, m.group(0), "EXPLICIT_FULL_DATE");
        });

        // 7. Partial date missing year DD/MM
        matchAndAdd(PARTIAL_DATE_DM, message, spans, m -> {
            int day = parseIntSafe(m.group(1));
            int month = parseIntSafe(m.group(2));
            if (month < 1 || month > 12 || day < 1 || day > 31) {
                return AgentResolvedPeriod.invalid(m.group(0), "INVALID_DATE", "INVALID_DATE",
                        "Ngày \"" + m.group(0) + "\" không hợp lệ.");
            }
            return AgentResolvedPeriod.needsClarification(
                    m.group(0),
                    "MISSING_YEAR",
                    "MISSING_YEAR",
                    "Bạn muốn nói ngày " + m.group(0) + " của năm nào (ví dụ DD/MM/YYYY)?",
                    List.of()
            );
        });

        // 8. Relative weekday ("thứ Sáu tuần sau", ...)
        matchAndAdd(RELATIVE_WEEKDAY, message, spans, m -> {
            if (timeContext == null) {
                return missingTimeContext(m.group(0));
            }
            DayOfWeek targetDow = parseVietnameseDayOfWeek(m.group(1));
            String weekPart = m.group(2).toLowerCase(Locale.ROOT);
            DayOfWeek weekStart = DayOfWeek.valueOf(timeContext.weekStartsOn());
            LocalDate currentWeekStart = timeContext.localToday().with(TemporalAdjusters.previousOrSame(weekStart));
            boolean isNextWeek = weekPart.contains("sau") || weekPart.contains("tới");
            LocalDate targetWeekStart = isNextWeek ? currentWeekStart.plusWeeks(1) : currentWeekStart;
            int offset = (targetDow.getValue() - weekStart.getValue() + 7) % 7;
            LocalDate target = targetWeekStart.plusDays(offset);
            String rule = isNextWeek ? "WEEKDAY_NEXT_WEEK" : "WEEKDAY_THIS_WEEK";
            return AgentResolvedPeriod.resolved(target, target.plusDays(1), timeContext, m.group(0), rule);
        });

        // 8b. Bare weekday ("thứ Sáu", "chủ nhật") -> upcoming occurrence on/after localToday
        matchAndAdd(BARE_WEEKDAY, message, spans, m -> {
            if (timeContext == null) {
                return missingTimeContext(m.group(0));
            }
            DayOfWeek targetDow = parseVietnameseDayOfWeek(m.group(1));
            LocalDate target = timeContext.localToday().with(TemporalAdjusters.nextOrSame(targetDow));
            return AgentResolvedPeriod.resolved(target, target.plusDays(1), timeContext, m.group(0), "UPCOMING_WEEKDAY");
        });

        // 9. Relative single day ("hôm nay", "ngày mai", "mai", "ngày kia")
        matchAndAdd(RELATIVE_SINGLE_DAY, message, spans, m -> {
            if (timeContext == null) {
                return missingTimeContext(m.group(0));
            }
            String token = m.group(1).toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
            LocalDate target;
            String rule;
            if ("hôm nay".equals(token)) {
                target = timeContext.localToday();
                rule = "RELATIVE_TODAY";
            } else if ("ngày kia".equals(token)) {
                target = timeContext.localToday().plusDays(2);
                rule = "RELATIVE_DAY_AFTER_TOMORROW";
            } else {
                target = timeContext.localToday().plusDays(1);
                rule = "RELATIVE_TOMORROW";
            }
            return AgentResolvedPeriod.resolved(target, target.plusDays(1), timeContext, m.group(0), rule);
        });

        if (spans.isEmpty()) {
            return AgentResolvedPeriod.noDateExpression();
        }
        if (spans.size() == 1) {
            Span single = spans.get(0);
            if (single.result().status() == AgentResolvedPeriod.Status.RESOLVED
                    && hasUnconsumedDurationOrAnchor(message, single)) {
                return AgentResolvedPeriod.needsClarification(
                        message.trim(),
                        "UNSUPPORTED_COMPOUND_PERIOD",
                        "UNSUPPORTED_COMPOUND_PERIOD",
                        "Biểu thức thời gian \"" + single.result().rawExpression() + "\" chưa đủ rõ cho cả cụm. Vui lòng nêu rõ ngày bắt đầu và số ngày cụ thể.",
                        List.of()
                );
            }
            return single.result();
        }

        // Multiple expressions: any INVALID takes precedence; distinct non-identical dates/ambiguous -> conflict
        for (Span span : spans) {
            if (span.result().status() == AgentResolvedPeriod.Status.INVALID) {
                return span.result();
            }
        }
        AgentResolvedPeriod first = spans.get(0).result();
        boolean allIdenticalResolved = first.status() == AgentResolvedPeriod.Status.RESOLVED
                && spans.stream().allMatch(s ->
                s.result().status() == AgentResolvedPeriod.Status.RESOLVED
                        && s.result().startDate().equals(first.startDate())
                        && s.result().endExclusive().equals(first.endExclusive()));
        if (allIdenticalResolved) {
            return first;
        }
        String combinedRaw = spans.stream().map(s -> s.result().rawExpression()).reduce((a, b) -> a + ", " + b).orElse("");
        return AgentResolvedPeriod.needsClarification(
                combinedRaw,
                "CONFLICTING_DATE_EXPRESSIONS",
                "CONFLICTING_DATE_EXPRESSIONS",
                "Yêu cầu có nhiều mốc thời gian khác nhau (" + combinedRaw + "). Bạn muốn chọn mốc nào?",
                List.of()
        );
    }

    private static boolean hasUnconsumedDurationOrAnchor(String message, Span consumed) {
        String outside = (message.substring(0, consumed.start()) + " " + message.substring(consumed.end()))
                .toLowerCase(Locale.ROOT);
        return Pattern.compile("(?:-?\\d+\\s+(?:ngày|tuần|tháng)|\\bnửa\\s+tháng\\b|\\b(?:kể\\s+)?từ\\s+(?:ngày|hôm|thứ|chủ))")
                .matcher(outside)
                .find();
    }

    private interface MatchMapper {
        AgentResolvedPeriod map(Matcher matcher);
    }

    private static void matchAndAdd(Pattern pattern, String text, List<Span> spans, MatchMapper mapper) {
        Matcher m = pattern.matcher(text);
        while (m.find()) {
            int start = m.start();
            int end = m.end();
            boolean overlaps = spans.stream().anyMatch(s -> start < s.end() && end > s.start());
            if (!overlaps) {
                spans.add(new Span(start, end, mapper.map(m)));
            }
        }
    }

    private static AgentResolvedPeriod missingTimeContext(String rawExpression) {
        return AgentResolvedPeriod.needsClarification(
                rawExpression,
                "MISSING_TIME_CONTEXT",
                "MISSING_TIME_CONTEXT",
                "Không có ngữ cảnh thời gian máy chủ để xác định \"" + rawExpression + "\". Vui lòng nêu ngày cụ thể (DD/MM/YYYY).",
                List.of()
        );
    }

    private static List<ClarificationOption> buildMonthStartOptions(int n, String unit, AgentTimeContext timeContext) {
        if (timeContext == null) {
            return List.of();
        }
        YearMonth currentYm = YearMonth.from(timeContext.localToday());
        YearMonth nextYm = currentYm.plusMonths(1);
        LocalDate curStart = currentYm.atDay(1);
        LocalDate nextStart = nextYm.atDay(1);
        LocalDate curEndExcl = "tháng".equals(unit) ? curStart.plusMonths(n) : curStart.plusDays(n);
        LocalDate nextEndExcl = "tháng".equals(unit) ? nextStart.plusMonths(n) : nextStart.plusDays(n);
        boolean curPast = curStart.isBefore(timeContext.localToday());

        return List.of(
                new ClarificationOption(
                        "CURRENT_MONTH_DAY_1",
                        "Tháng hiện tại từ " + curStart + " đến " + curEndExcl.minusDays(1)
                                + (curPast ? " (gồm ngày đã qua)" : ""),
                        curStart, curEndExcl, curEndExcl.minusDays(1),
                        (int) java.time.temporal.ChronoUnit.DAYS.between(curStart, curEndExcl),
                        curPast
                ),
                new ClarificationOption(
                        "NEXT_MONTH_DAY_1",
                        "Tháng kế tiếp từ " + nextStart + " đến " + nextEndExcl.minusDays(1),
                        nextStart, nextEndExcl, nextEndExcl.minusDays(1),
                        (int) java.time.temporal.ChronoUnit.DAYS.between(nextStart, nextEndExcl),
                        false
                )
        );
    }

    private static DayOfWeek parseVietnameseDayOfWeek(String raw) {
        String norm = raw.toLowerCase(Locale.ROOT).replaceAll("\\s+", " ").trim();
        if (norm.contains("hai") || norm.endsWith("2")) return DayOfWeek.MONDAY;
        if (norm.contains("ba") || norm.endsWith("3")) return DayOfWeek.TUESDAY;
        if (norm.contains("tư") || norm.endsWith("4")) return DayOfWeek.WEDNESDAY;
        if (norm.contains("năm") || norm.endsWith("5")) return DayOfWeek.THURSDAY;
        if (norm.contains("sáu") || norm.endsWith("6")) return DayOfWeek.FRIDAY;
        if (norm.contains("bảy") || norm.endsWith("7")) return DayOfWeek.SATURDAY;
        return DayOfWeek.SUNDAY;
    }

    private static LocalDate parseDateOrNull(int year, int month, int day) {
        try {
            return LocalDate.of(year, month, day);
        } catch (DateTimeException ex) {
            return null;
        }
    }

    private static int parseIntSafe(String raw) {
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException ex) {
            return -1;
        }
    }
}
