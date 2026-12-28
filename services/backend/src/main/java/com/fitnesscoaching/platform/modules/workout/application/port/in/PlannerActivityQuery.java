package com.fitnesscoaching.platform.modules.workout.application.port.in;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Same authorized day-level check-ins and deduplicated calendar as the mobile home screen. */
public interface PlannerActivityQuery {
    record Session(Instant start, String name, String source, int exerciseCount) {}
    record ActivityDay(LocalDate date, boolean confirmed, List<Session> sessions) {}
    List<ActivityDay> days(UUID actor, UUID student, LocalDate from, int count);

    default List<LocalDate> confirmedDates(UUID actor, UUID student, LocalDate from, int count, java.time.ZoneId zone) {
        return days(actor, student, from, count).stream().filter(ActivityDay::confirmed).map(ActivityDay::date).toList();
    }
}
