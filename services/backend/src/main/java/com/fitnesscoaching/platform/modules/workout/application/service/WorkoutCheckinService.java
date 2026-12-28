package com.fitnesscoaching.platform.modules.workout.application.service;

import com.fitnesscoaching.platform.modules.workout.application.port.in.PlannerActivityQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Day;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.Exercise;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

@Service
// Coach authorization acquires FOR SHARE locks. PostgreSQL requires a writable transaction.
@Transactional
public class WorkoutCheckinService implements PlannerActivityQuery {
    @Override
    public List<PlannerActivityQuery.ActivityDay> days(UUID actor, UUID student, LocalDate from, int count) {
        if (count < 1 || count > 90) throw new IllegalArgumentException("Invalid planner window");
        var days = new ArrayList<PlannerActivityQuery.ActivityDay>();
        for (int offset = 0; offset < count; offset += 42) {
            for (var day : list(actor, student, from.plusDays(offset), Math.min(42, count - offset))) {
                days.add(new PlannerActivityQuery.ActivityDay(day.day(), day.result() == Result.DONE,
                        day.sessions().stream().map(s -> new PlannerActivityQuery.Session(
                                s.start(), s.name(), s.source(), s.exerciseCount())).toList()));
            }
        }
        return List.copyOf(days);
    }

    @Override
    public List<LocalDate> confirmedDates(UUID actor, UUID student, LocalDate from, int count, ZoneId zone) {
        if (actor.equals(student)) return PlannerActivityQuery.super.confirmedDates(actor,student,from,count,zone);
        if (count < 1 || count > 90) throw new IllegalArgumentException("Invalid history window");
        // History alone grants no access to the student's planner or session names.
        var window = access.historyWindow(actor, student)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Chưa có quyền xem lịch sử tập."));
        return latest(jdbc, student, from, from.plusDays(count)).entrySet().stream()
                .filter(e -> e.getValue().result() == Result.DONE && e.getValue().recordedAt() != null)
                .filter(e -> !e.getValue().recordedAt().isBefore(window.from())
                        && !e.getKey().atStartOfDay(zone).toInstant().isBefore(window.from()))
                .filter(e -> window.until() == null || (e.getValue().recordedAt().isBefore(window.until())
                        && !e.getKey().plusDays(1).atStartOfDay(zone).toInstant().isAfter(window.until())))
                .map(Map.Entry::getKey).sorted().toList();
    }

    public enum Result { DONE, UNCONFIRMED }
    public record Change(LocalDate day, Long revision, Result result, UUID commandId) {}
    public record Mark(long revision, Result result, Instant recordedAt) {}
    public record Session(UUID sessionKey, LocalDate day, String time, Instant start, Instant end, String name,
                          int exerciseCount, UUID occurrenceId, String source) {}
    public record TrainingDay(LocalDate day, List<Session> sessions, long revision, Result result,
                              Instant recordedAt, boolean editable, LocalDate today, String timezone) {}

    private final MonthlyPlannerService planner;
    private final WorkoutScheduleCalendarReadPort calendar;
    private final JdbcTemplate jdbc;
    private final Clock clock;
    private final WorkoutExecutionAccessPolicy access;

    public WorkoutCheckinService(MonthlyPlannerService planner, WorkoutScheduleCalendarReadPort calendar,
                                 JdbcTemplate jdbc, Clock clock, WorkoutExecutionAccessPolicy access) {
        this.access = access;
        this.planner = planner;
        this.calendar = calendar;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    static UUID key(LocalDate date, String group) {
        return UUID.nameUUIDFromBytes((date + "/" + group).getBytes(StandardCharsets.UTF_8));
    }

    static Map<String,List<Exercise>> groups(Day day) {
        Map<String,List<Exercise>> groups = new LinkedHashMap<>();
        if (day == null) return groups;
        for (Exercise ex : day.exercises()) {
            String id = ex.sessionId() != null && !ex.sessionId().isBlank() ? "session:" + ex.sessionId()
                    : ex.itemId() != null && !ex.itemId().isBlank() ? "item:" + ex.itemId()
                    : "legacy:" + ex.time();
            groups.computeIfAbsent(id, ignored -> new ArrayList<>()).add(ex);
        }
        return groups;
    }

    static Map<LocalDate,Mark> latest(JdbcTemplate jdbc, UUID student, LocalDate from, LocalDate until) {
        var current = new HashMap<LocalDate,Mark>();
        jdbc.query("""
                SELECT DISTINCT ON (local_day) local_day, revision, result, recorded_at
                FROM fitness.daily_workout_checkins WHERE student_id=? AND local_day>=? AND local_day<?
                ORDER BY local_day, revision DESC
                """, rs -> {
            current.put(rs.getObject(1,LocalDate.class), new Mark(rs.getLong(2), Result.valueOf(rs.getString(3)),
                    rs.getTimestamp(4).toInstant()));
        }, student, from, until);
        return current;
    }

    public List<TrainingDay> list(UUID actor, UUID student, LocalDate from, int days) {
        if (days < 1 || days > 42 || from == null || from.getYear() < 1900 || from.getYear() > 2100)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Khoảng lịch không hợp lệ.");
        ZoneId zone = planner.checkinZone(actor, student);
        LocalDate until = from.plusDays(days);
        boolean owner = actor.equals(student);
        var history = owner ? null : access.historyWindow(actor,student)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN, "Chưa có quyền xem lịch sử tập."));
        var marks = latest(jdbc, student, from, until);
        var result = new ArrayList<Session>();
        var ids = new HashSet<String>();
        Instant now = clock.instant();
        for (int page=0; ; page++) {
            var window = calendar.findStudentWindow(student, from.atStartOfDay(zone).toInstant(),
                    until.atStartOfDay(zone).toInstant(), page, 100);
            for (var row : window.items()) {
                if (!student.equals(row.studentId()) || Set.of("CANCELLED","RESCHEDULED").contains(row.status())) continue;
                var local = row.plannedStartAt().atZone(zone);
                var day = local.toLocalDate();
                var id = row.occurrenceId();
                ids.add(day + "/session:" + id);
                boolean allowed = "SELF_ALLOWED".equals(row.supervisionRequirement()) && row.executionStartedAt()==null
                        && ("SCHEDULED".equals(row.status()) || "MISSED".equals(row.status()));
                result.add(new Session(id, day, local.toLocalTime().toString().substring(0,5), row.plannedStartAt(),
                        row.plannedEndAt(), row.sessionSummary()==null ? "Buổi tập" : row.sessionSummary().name(),
                        0, id, allowed ? "SCHEDULE" : "EXECUTION"));
            }
            if (window.items().isEmpty() || (page+1)*100L >= window.totalItems()) break;
        }
        Map<YearMonth,MonthlyPlannerService.Month> months = new HashMap<>();
        for (LocalDate day : from.datesUntil(until).toList()) {
            var month = months.computeIfAbsent(YearMonth.from(day), ym -> planner.replacementMonth(student, ym));
            var plan = month.days().get(String.valueOf(day.getDayOfMonth()));
            for (var group : groups(plan).entrySet()) {
                if (ids.contains(day + "/" + group.getKey())) continue;
                var first = group.getValue().getFirst();
                var sessions = plan.sessionsFor(group.getValue());
                String time = !sessions.isEmpty() ? sessions.getFirst().start()
                        : first.time().isBlank() ? plan.workoutTime() : first.time();
                if (time == null || !time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) continue;
                LocalDateTime local = day.atTime(LocalTime.parse(time));
                if (zone.getRules().getValidOffsets(local).size()!=1) continue;
                Instant start = local.atZone(zone).toInstant();
                int minutes = plan.minutes(first);
                var id = key(day, group.getKey());
                String name = !plan.title().isBlank() && owner ? plan.title() : first.name();
                result.add(new Session(id, day, time, start, minutes > 0 ? start.plusSeconds(minutes*60L) : null,
                        name, group.getValue().size(), null, "PERSONAL"));
            }
        }
        if (history != null) result.removeIf(session -> session.start().isBefore(history.from())
                || history.until()!=null && !session.start().isBefore(history.until()));
        result.sort(Comparator.comparing(Session::start).thenComparing(Session::sessionKey));
        var today = now.atZone(zone).toLocalDate();
        var byDate = new TreeMap<LocalDate,List<Session>>();
        for (var session : result) byDate.computeIfAbsent(session.day(), ignored -> new ArrayList<>()).add(session);
        var daysOut = new ArrayList<TrainingDay>();
        byDate.forEach((day, sessions) -> {
            var mark = marks.getOrDefault(day, new Mark(0,Result.UNCONFIRMED,null));
            if (history != null && mark.recordedAt()!=null && (mark.recordedAt().isBefore(history.from())
                    || history.until()!=null && !mark.recordedAt().isBefore(history.until()))) return;
            boolean editable = owner && day.equals(today) && canChangeDay(student, day, now);
            daysOut.add(new TrainingDay(day, sessions, mark.revision(), mark.result(),
                    mark.result()==Result.DONE ? mark.recordedAt() : null, editable, today, zone.getId()));
        });
        return daysOut;
    }

    // Keep the first check-in's closing instant even if the account changes time zone.
    // Going back across midnight must not reopen a settled day or duplicate a training day.
    private boolean canChangeDay(UUID student, LocalDate day, Instant now) {
        var at = java.sql.Timestamp.from(now);
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT NOT EXISTS (SELECT 1 FROM fitness.experience_awards
                                    WHERE student_id=? AND local_day>=?)
                   AND NOT EXISTS (SELECT 1 FROM fitness.daily_workout_checkins
                                    WHERE student_id=? AND local_day>=? AND
                                      (local_day>? OR closes_at<=?))
                   AND NOT EXISTS (SELECT 1 FROM fitness.daily_workout_checkins
                                    WHERE student_id=? AND local_day BETWEEN ? AND ?
                                      AND closes_at>?)
                """, Boolean.class, student, day, student, day, day, at,
                student, day.minusDays(2), day.minusDays(1), at));
    }

    public Mark change(UUID actor, Change change) {
        if (change == null || change.result()==null || change.commandId()==null || change.day()==null ||
                change.revision()==null)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Thiếu thông tin ngày tập.");
        planner.checkinZone(actor, actor);
        ZoneId zone = planner.lockForReplacement(actor);
        var replay = jdbc.query("""
                SELECT local_day,revision,result,recorded_at FROM fitness.daily_workout_checkins
                WHERE student_id=? AND command_id=?
                """, (rs,i) -> {
            if (!change.day().equals(rs.getObject(1,LocalDate.class))
                    || change.revision()+1!=rs.getLong(2) || !change.result().name().equals(rs.getString(3))) throw stale();
            return new Mark(rs.getLong(2), change.result(), rs.getTimestamp(4).toInstant());
        }, actor, change.commandId());
        if (!replay.isEmpty()) return replay.getFirst();
        var day = list(actor, actor, change.day(), 1).stream().findFirst().orElseThrow(WorkoutCheckinService::stale);
        if (!day.editable() || day.revision()!=change.revision() || day.result()==change.result()) throw stale();
        Instant now = clock.instant();
        if (!change.day().equals(now.atZone(zone).toLocalDate()) || !canChangeDay(actor, change.day(), now)) throw stale();
        Instant closesAt = change.day().plusDays(1).atStartOfDay(zone).toInstant();
        return jdbc.queryForObject("""
                INSERT INTO fitness.daily_workout_checkins(student_id,local_day,revision,command_id,result,recorded_at,closes_at)
                VALUES(?,?,?,?,?,?,COALESCE((SELECT closes_at FROM fitness.daily_workout_checkins
                                              WHERE student_id=? AND local_day=? AND revision=?),?))
                RETURNING recorded_at
                """, (rs,i) -> new Mark(day.revision()+1, change.result(), rs.getTimestamp(1).toInstant()),
                actor, change.day(), change.revision()+1, change.commandId(), change.result().name(),
                java.sql.Timestamp.from(now), actor, change.day(), change.revision(), java.sql.Timestamp.from(closesAt));
    }

    private static ResponseStatusException stale() {
        return new ResponseStatusException(HttpStatus.CONFLICT, "Ngày tập đã thay đổi hoặc chưa thể xác nhận. Hãy tải lại lịch.");
    }
}
