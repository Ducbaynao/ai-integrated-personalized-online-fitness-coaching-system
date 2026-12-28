package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AgentDateResolverTest {

    private final AgentDateResolver resolver = new AgentDateResolver();

    @Test
    void leavesRollingWindowsToTheirRespectiveReadTools() {
        var tc = ctx("2026-12-07T16:30:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");
        for (String suffix : java.util.List.of("qua", "vừa qua", "vừa rồi", "trở lại đây")) {
            var result = resolver.resolve("Xem tiến độ 14 ngày " + suffix + " và lịch 7 ngày tới", tc);
            assertEquals(AgentResolvedPeriod.Status.NO_DATE_EXPRESSION, result.status());
        }
    }

    private static AgentTimeContext ctx(String instantIso, String tz, LocalDate localToday, String weekStartsOn) {
        Instant t = Instant.parse(instantIso);
        return new AgentTimeContext(t, tz, localToday, weekStartsOn, t);
    }

    @Test
    void resolvesTodayTomorrowDayAfterFromFixedLocalToday() {
        AgentTimeContext tc = ctx("2026-12-07T16:30:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        var today = resolver.resolve("Tập hôm nay", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, today.status());
        assertEquals(LocalDate.of(2026, 12, 7), today.startDate());
        assertEquals(LocalDate.of(2026, 12, 8), today.endExclusive());
        assertEquals(1, today.totalDays());

        var tomorrow = resolver.resolve("Thêm bài này vào ngày mai", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, tomorrow.status());
        assertEquals(LocalDate.of(2026, 12, 8), tomorrow.startDate());
        assertEquals(LocalDate.of(2026, 12, 9), tomorrow.endExclusive());

        var dayAfter = resolver.resolve("Lịch ngày kia", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, dayAfter.status());
        assertEquals(LocalDate.of(2026, 12, 9), dayAfter.startDate());
        assertEquals(LocalDate.of(2026, 12, 10), dayAfter.endExclusive());
    }

    @Test
    void twoTimezonesAtSameInstantResolveDifferentTomorrowDates() {
        AgentTimeContext hcm = ctx("2026-12-07T18:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY");
        AgentTimeContext nyc = ctx("2026-12-07T18:00:00Z", "America/New_York", LocalDate.of(2026, 12, 7), "MONDAY");

        assertEquals(LocalDate.of(2026, 12, 9), resolver.resolve("ngày mai", hcm).startDate());
        assertEquals(LocalDate.of(2026, 12, 8), resolver.resolve("ngày mai", nyc).startDate());
    }

    @Test
    void resolvesNextWeekWeekdayAccordingToWeekStartsOn() {
        AgentTimeContext monStart = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");
        var nextFri = resolver.resolve("thứ Sáu tuần sau", monStart);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, nextFri.status());
        assertEquals(LocalDate.of(2026, 12, 18), nextFri.startDate());
        assertEquals(LocalDate.of(2026, 12, 19), nextFri.endExclusive());

        // Saturday 2026-12-12: when week starts on SUNDAY, "Chủ Nhật tuần sau" is 2026-12-13
        AgentTimeContext sunStart = ctx("2026-12-12T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 12), "SUNDAY");
        var nextSun = resolver.resolve("Chủ Nhật tuần sau", sunStart);
        assertEquals(LocalDate.of(2026, 12, 13), nextSun.startDate());
    }

    @Test
    void resolvesTenDaysAcrossMonthAndYearAndDstCalendarDays() {
        AgentTimeContext tc = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        var tenDays = resolver.resolve("Giáo án 10 ngày từ 07/12/2026", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, tenDays.status());
        assertEquals(LocalDate.of(2026, 12, 7), tenDays.startDate());
        assertEquals(LocalDate.of(2026, 12, 16), tenDays.inclusiveEndDate());
        assertEquals(LocalDate.of(2026, 12, 17), tenDays.endExclusive());
        assertEquals(10, tenDays.totalDays());

        var crossYear = resolver.resolve("10 ngày từ ngày 25/12/2026", tc);
        assertEquals(LocalDate.of(2026, 12, 25), crossYear.startDate());
        assertEquals(LocalDate.of(2027, 1, 3), crossYear.inclusiveEndDate());
        assertEquals(LocalDate.of(2027, 1, 4), crossYear.endExclusive());
        assertEquals(10, crossYear.totalDays());

        // DST spring forward in America/New_York on 2026-03-08 (23-hour day) must still use calendar days
        AgentTimeContext nycDst = ctx("2026-03-07T12:00:00Z", "America/New_York", LocalDate.of(2026, 3, 7), "MONDAY");
        var dstRange = resolver.resolve("3 ngày từ 07/03/2026", nycDst);
        assertEquals(LocalDate.of(2026, 3, 7), dstRange.startDate());
        assertEquals(LocalDate.of(2026, 3, 10), dstRange.endExclusive());
        assertEquals(3, dstRange.totalDays());
    }

    @Test
    void handlesLeapFebDay31PastDatesAndInvalidDates() {
        AgentTimeContext tc = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        assertEquals(LocalDate.of(2028, 2, 29), resolver.resolve("29/02/2028", tc).startDate());
        assertEquals(AgentResolvedPeriod.Status.INVALID, resolver.resolve("29/02/2027", tc).status());
        assertEquals(AgentResolvedPeriod.Status.INVALID, resolver.resolve("31/02/2026", tc).status());
        assertEquals(LocalDate.of(2027, 1, 31), resolver.resolve("2027-01-31", tc).startDate());

        var past = resolver.resolve("01/12/2026", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, past.status());
        assertTrue(past.containsPastDates());

        assertEquals(AgentResolvedPeriod.Status.INVALID, resolver.resolve("0 ngày từ hôm nay", tc).status());
        assertEquals(AgentResolvedPeriod.Status.INVALID, resolver.resolve("-3 ngày từ 07/12/2026", tc).status());
    }

    @Test
    void openDecisionsMissingYearMissingAnchorAndConflictsReturnNeedsClarification() {
        AgentTimeContext tc = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        var oneMonth = resolver.resolve("Lập giáo án 1 tháng", tc);
        assertEquals(AgentResolvedPeriod.Status.NEEDS_CLARIFICATION, oneMonth.status());
        assertEquals("WF_O01_OPEN", oneMonth.clarificationReason());
        assertEquals(2, oneMonth.clarificationOptions().size());
        assertEquals(LocalDate.of(2026, 12, 1), oneMonth.clarificationOptions().get(0).startDate());
        assertTrue(oneMonth.clarificationOptions().get(0).containsPastDates());
        assertEquals(LocalDate.of(2027, 1, 1), oneMonth.clarificationOptions().get(1).startDate());

        assertEquals("WF_O03_OPEN", resolver.resolve("Tập nửa tháng", tc).clarificationReason());
        assertEquals("WF_O04_OPEN", resolver.resolve("1 tháng từ 31/01/2027", tc).clarificationReason());
        assertEquals("MISSING_YEAR", resolver.resolve("Ngày 10/12", tc).clarificationReason());
        assertEquals("CONFLICTING_DATE_EXPRESSIONS", resolver.resolve("Ngày mai hoặc 15/12/2026", tc).clarificationReason());
        assertEquals("MISSING_TIME_CONTEXT", resolver.resolve("ngày mai", null).clarificationReason());
    }

    @Test
    void doesNotMisparsesWorkoutNumbersAsDates() {
        AgentTimeContext tc = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        var workout = resolver.resolve("Squat 3 hiệp, 10 lần, 20kg", tc);
        assertEquals(AgentResolvedPeriod.Status.NO_DATE_EXPRESSION, workout.status());
        assertNull(workout.startDate());
        assertFalse(workout.containsPastDates());
    }

    @Test
    void resolvesCompoundNDaysFromRelativeAnchorsAndRejectsPartialDrop() {
        AgentTimeContext tc = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        var tenFromTomorrow = resolver.resolve("Lên giáo án 10 ngày từ ngày mai", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, tenFromTomorrow.status());
        assertEquals(LocalDate.of(2026, 12, 8), tenFromTomorrow.startDate());
        assertEquals(LocalDate.of(2026, 12, 17), tenFromTomorrow.inclusiveEndDate());
        assertEquals(LocalDate.of(2026, 12, 18), tenFromTomorrow.endExclusive());
        assertEquals(10, tenFromTomorrow.totalDays());

        var threeFromDayAfter = resolver.resolve("3 ngày kể từ ngày kia", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, threeFromDayAfter.status());
        assertEquals(LocalDate.of(2026, 12, 9), threeFromDayAfter.startDate());
        assertEquals(LocalDate.of(2026, 12, 11), threeFromDayAfter.inclusiveEndDate());
        assertEquals(LocalDate.of(2026, 12, 12), threeFromDayAfter.endExclusive());
        assertEquals(3, threeFromDayAfter.totalDays());

        var tenFromExplicit = resolver.resolve("10 ngày kể từ ngày 07/12/2026", tc);
        assertEquals(AgentResolvedPeriod.Status.RESOLVED, tenFromExplicit.status());
        assertEquals(10, tenFromExplicit.totalDays());

        // A weekday anchor must not replace the duration. Conflicting anchors still require clarification.
        var twoWeeksFromTomorrow = resolver.resolve("Lên giáo án 2 tuần từ ngày mai", tc);
        assertEquals(14, twoWeeksFromTomorrow.totalDays());
        assertEquals(LocalDate.of(2026,12,8),twoWeeksFromTomorrow.startDate());

        var tenDaysFromWeekday = resolver.resolve("10 ngày từ thứ Sáu tuần sau", tc);
        assertEquals(10,tenDaysFromWeekday.totalDays());
        assertEquals(LocalDate.of(2026,12,18),tenDaysFromWeekday.startDate());
        assertEquals(AgentResolvedPeriod.Status.NEEDS_CLARIFICATION,
                resolver.resolve("2 tuần từ ngày mai hoặc 15/12/2026",tc).status());
    }

    @Test
    void detectsNaturalDayPatchPhrasesAndDistinguishesKnowledgeQuestions() {
        AgentTimeContext tc = ctx("2026-12-07T10:00:00Z", "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY");

        assertTrue(resolver.isSchedulingIntent("Tôi muốn tập bài này trong ngày mai."));
        assertEquals(LocalDate.of(2026, 12, 8), resolver.resolve("Tôi muốn tập bài này trong ngày mai.", tc).startDate());

        assertTrue(resolver.isSchedulingIntent("Mai tôi tập bài này."));
        assertEquals(LocalDate.of(2026, 12, 8), resolver.resolve("Mai tôi tập bài này.", tc).startDate());

        assertTrue(resolver.isSchedulingIntent("Cho bài vừa rồi vào giáo án ngày mai."));
        assertEquals(LocalDate.of(2026, 12, 8), resolver.resolve("Cho bài vừa rồi vào giáo án ngày mai.", tc).startDate());

        assertTrue(resolver.isSchedulingIntent("Tôi muốn tập lat pulldown vào thứ sáu."));
        assertEquals(LocalDate.of(2026, 12, 11), resolver.resolve("Tôi muốn tập lat pulldown vào thứ sáu.", tc).startDate());

        assertFalse(resolver.isSchedulingIntent("Bài này tập ngày mai có phù hợp không?"));
    }
}
