package com.fitnesscoaching.platform.modules.workout.adapter.out.persistence;

import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort;
import com.fitnesscoaching.platform.modules.schedule.application.port.in.LinkedWorkoutAppointmentQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

@Repository
public class JdbcWorkoutScheduleCalendarReadAdapter implements WorkoutScheduleCalendarReadPort {
    private final JdbcTemplate jdbc;
    private final LinkedWorkoutAppointmentQuery links;
    public JdbcWorkoutScheduleCalendarReadAdapter(JdbcTemplate jdbc, LinkedWorkoutAppointmentQuery links) {
        this.jdbc = jdbc;
        this.links = links;
    }

    @Override
    public java.util.List<Existing> replacementWindow(UUID student, Instant from, Instant until) {
        // Include intervals starting before the range, and global unknown ends (batch guard).
        // A reschedule may carry its source only on an ancestor.
        var rows = jdbc.query("""
                WITH RECURSIVE locked AS (
                    SELECT pw.* FROM fitness.planned_workouts pw
                    WHERE pw.student_id=? AND pw.planner_replaced_at IS NULL AND pw.status::text NOT IN ('CANCELLED','RESCHEDULED')
                      AND ((pw.planned_start_at<? AND (pw.planned_start_at>=? OR pw.planned_end_at>?))
                        OR (pw.status='SCHEDULED' AND pw.planned_end_at IS NULL))
                    ORDER BY pw.id FOR UPDATE
                ), lineage AS (
                    SELECT id AS root, id,rescheduled_from_id,schedule_batch_id,created_by FROM locked
                    UNION
                    SELECT l.root,p.id,p.rescheduled_from_id,p.schedule_batch_id,p.created_by
                    FROM fitness.planned_workouts p JOIN lineage l ON p.id=l.rescheduled_from_id
                    WHERE p.student_id=?
                ), origin AS (
                    SELECT root, bool_or(b.confirmation_source='TRAINER_PROPOSAL' AND b.confirmed_by=b.student_id) AS delivered,
                           bool_and(l.created_by=? AND (l.schedule_batch_id IS NULL OR
                           (b.confirmation_source='STUDENT_DIRECT' AND b.confirmed_by=? AND b.student_id=?))) AS own
                    FROM lineage l LEFT JOIN fitness.workout_schedule_batches b ON b.id=l.schedule_batch_id GROUP BY root
                )
                SELECT pw.id,pw.version,s.id,s.name,pw.planned_start_at,pw.planned_end_at,pw.status::text,
                       (p.student_id=pw.student_id AND ((o.own AND p.decision_owner_type='STUDENT'
                         AND p.decision_owner_id=pw.student_id AND p.created_by=pw.student_id)
                         OR (o.delivered AND v.change_reason='TRAINER_TEMPLATE_SNAPSHOT'))
                         AND pw.supervision_requirement='SELF_ALLOWED' AND s.supervision_requirement='SELF_ALLOWED'),
                       (pw.execution_started_at IS NOT NULL OR EXISTS (
                          SELECT 1 FROM fitness.workout_session_logs x WHERE x.planned_workout_id=pw.id))
                FROM locked pw JOIN origin o ON o.root=pw.id
                LEFT JOIN fitness.workout_plan_sessions s ON s.id=pw.workout_plan_session_id
                LEFT JOIN fitness.workout_plan_versions v ON v.id=s.workout_plan_version_id
                LEFT JOIN fitness.workout_plans p ON p.id=v.workout_plan_id
                ORDER BY pw.id
                """, (rs, n) -> new Existing(rs.getObject(1, UUID.class), rs.getLong(2), rs.getObject(3, UUID.class),
                rs.getString(4), rs.getTimestamp(5).toInstant(), rs.getTimestamp(6) == null ? null : rs.getTimestamp(6).toInstant(),
                rs.getString(7), rs.getBoolean(8), rs.getBoolean(9), false, ""),
                student, Timestamp.from(until), Timestamp.from(from), Timestamp.from(from), student, student, student, student);
        return rows.stream().map(row -> {
            boolean linked = links.hasAnyLinkedForMutation(row.id());
            return new Existing(row.id(), row.version(), row.sessionId(), row.name(), row.start(), row.end(),
                    row.status(), row.personal(), row.sealed(), linked,
                    linked ? links.findActiveLinks(row.id()).toString() : "");
        }).toList();
    }

    @Override public java.util.List<UUID> previousProgramOccurrences(UUID student, UUID activeSelection) {
        return programOccurrences(student, activeSelection, false);
    }

    @Override public java.util.List<UUID> selectedProgramOccurrences(UUID student, UUID activeSelection) {
        return programOccurrences(student, activeSelection, true);
    }

    private java.util.List<UUID> programOccurrences(UUID student, UUID activeSelection, boolean selected) {
        // Identify deliveries by their proposal, never by a shared name, date or plan id.
        return jdbc.query("""
                WITH RECURSIVE delivered(id) AS (
                    SELECT w.id FROM fitness.planned_workouts w
                    JOIN fitness.workout_schedule_batches b ON b.id=w.schedule_batch_id AND b.student_id=w.student_id
                    JOIN fitness.received_workout_programs p ON p.proposal_id=b.source_proposal_id
                    JOIN fitness.monthly_planner_templates t ON t.id=p.template_id AND t.owner_id=w.student_id
                    JOIN fitness.monthly_planner_selections a ON a.student_id=w.student_id AND a.id=? AND a.status='ACTIVE'
                    WHERE w.student_id=? AND b.confirmation_source='TRAINER_PROPOSAL'
                      AND ? = (a.template_id IS NOT DISTINCT FROM p.template_id AND b.id IS NOT DISTINCT FROM p.last_batch_id)
                    UNION
                    SELECT child.id FROM fitness.planned_workouts child
                    JOIN delivered d ON d.id=child.rescheduled_from_id WHERE child.student_id=?
                )
                SELECT w.id FROM fitness.planned_workouts w JOIN delivered d ON d.id=w.id
                WHERE w.planner_replaced_at IS NULL AND w.status NOT IN ('CANCELLED','RESCHEDULED')
                ORDER BY w.id FOR UPDATE OF w
                """, (rs,n) -> rs.getObject(1,UUID.class), activeSelection,student,selected,student);
    }

    @Override public boolean isAppointmentLinked(UUID occurrenceId) {
        return links.hasAnyLinkedForMutation(occurrenceId);
    }

    @Override public Page findStudentWindow(UUID studentId, Instant from, Instant until, int page, int size) {
        long total = jdbc.queryForObject("""
                SELECT count(*) FROM fitness.planned_workouts
                WHERE student_id=? AND planner_replaced_at IS NULL AND planned_start_at>=? AND planned_start_at<?
                """, Long.class, studentId, Timestamp.from(from), Timestamp.from(until));
        var rows = jdbc.query("""
                SELECT pw.id,pw.version,pw.student_id,pw.status::text,pw.planned_start_at,
                       pw.original_planned_start_at,pw.rescheduled_from_id,
                       (SELECT child.id FROM fitness.planned_workouts child
                        WHERE child.rescheduled_from_id=pw.id) AS replacement_occurrence_id,
                       pw.planned_end_at,pw.schedule_timezone,
                       pw.schedule_local_start,pw.schedule_local_end,pw.schedule_start_utc_offset,
                       pw.schedule_end_utc_offset,pw.execution_started_at,pw.supervision_requirement::text,
                       (pw.supervision_override_by IS NOT NULL AND pw.supervision_override_reason IS NOT NULL)
                           AS has_valid_supervision_override,
                       s.id AS session_id,s.week_number,s.day_number,s.sequence_number,s.name AS session_name,
                       s.session_focus,s.estimated_duration_minutes,s.supervision_requirement::text AS session_supervision,
                       v.id AS version_id,v.version_number,p.id AS plan_id,p.name AS plan_name
                FROM fitness.planned_workouts pw
                LEFT JOIN fitness.workout_plan_sessions s ON s.id=pw.workout_plan_session_id
                LEFT JOIN fitness.workout_plan_versions v ON v.id=s.workout_plan_version_id
                LEFT JOIN fitness.workout_plans p ON p.id=v.workout_plan_id
                WHERE pw.student_id=? AND pw.planner_replaced_at IS NULL AND pw.planned_start_at>=? AND pw.planned_start_at<?
                ORDER BY pw.planned_start_at ASC,pw.id ASC LIMIT ? OFFSET ?
                """, (rs, n) -> map(rs), studentId, Timestamp.from(from), Timestamp.from(until),
                size, (long) page * size);
        return new Page(rows, total);
    }

    @Override public boolean hasInProgressExecution(UUID studentId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM fitness.workout_session_logs
                WHERE student_id=? AND status='IN_PROGRESS')
                """, Boolean.class, studentId));
    }

    @Override public Row findOccurrence(UUID id) {
        return jdbc.query("""
                SELECT pw.id,pw.version,pw.student_id,pw.status::text,pw.planned_start_at,
                       pw.original_planned_start_at,pw.rescheduled_from_id,
                       (SELECT child.id FROM fitness.planned_workouts child
                        WHERE child.rescheduled_from_id=pw.id) AS replacement_occurrence_id,
                       pw.planned_end_at,pw.schedule_timezone,pw.schedule_local_start,pw.schedule_local_end,
                       pw.schedule_start_utc_offset,pw.schedule_end_utc_offset,pw.execution_started_at,
                       pw.supervision_requirement::text,
                       (pw.supervision_override_by IS NOT NULL AND pw.supervision_override_reason IS NOT NULL)
                           AS has_valid_supervision_override,
                       s.id AS session_id,s.week_number,s.day_number,s.sequence_number,s.name AS session_name,
                       s.session_focus,s.estimated_duration_minutes,s.supervision_requirement::text AS session_supervision,
                       v.id AS version_id,v.version_number,p.id AS plan_id,p.name AS plan_name
                FROM fitness.planned_workouts pw
                LEFT JOIN fitness.workout_plan_sessions s ON s.id=pw.workout_plan_session_id
                LEFT JOIN fitness.workout_plan_versions v ON v.id=s.workout_plan_version_id
                LEFT JOIN fitness.workout_plans p ON p.id=v.workout_plan_id
                WHERE pw.id=?
                """, (rs, n) -> map(rs), id).stream().findFirst().orElse(null);
    }

    private static Row map(ResultSet rs) throws SQLException {
        UUID sessionId = rs.getObject("session_id", UUID.class);
        UUID planId = rs.getObject("plan_id", UUID.class);
        SessionSummary session = sessionId == null ? null : new SessionSummary(sessionId,
                rs.getInt("week_number"), rs.getInt("day_number"), rs.getInt("sequence_number"),
                rs.getString("session_name"), rs.getString("session_focus"),
                (Integer) rs.getObject("estimated_duration_minutes"), rs.getString("session_supervision"));
        PlanSummary plan = planId == null ? null : new PlanSummary(planId,
                rs.getObject("version_id", UUID.class), rs.getInt("version_number"), rs.getString("plan_name"));
        return new Row(rs.getObject("id", UUID.class), rs.getLong("version"),
                rs.getObject("student_id", UUID.class), rs.getString("status"),
                instant(rs, "planned_start_at"), instant(rs, "original_planned_start_at"),
                rs.getObject("rescheduled_from_id", UUID.class),
                rs.getObject("replacement_occurrence_id", UUID.class), instant(rs, "planned_end_at"),
                rs.getString("schedule_timezone"),
                rs.getString("schedule_local_start"), rs.getString("schedule_local_end"),
                rs.getString("schedule_start_utc_offset"), rs.getString("schedule_end_utc_offset"),
                plan, session, instant(rs, "execution_started_at"),
                rs.getString("supervision_requirement"), rs.getBoolean("has_valid_supervision_override"));
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        Timestamp value = rs.getTimestamp(column);
        return value == null ? null : value.toInstant();
    }
}
