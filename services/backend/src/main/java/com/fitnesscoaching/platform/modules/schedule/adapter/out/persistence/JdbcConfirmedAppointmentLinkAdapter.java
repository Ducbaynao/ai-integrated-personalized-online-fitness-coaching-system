package com.fitnesscoaching.platform.modules.schedule.adapter.out.persistence;

import com.fitnesscoaching.platform.modules.schedule.application.port.in.ConfirmedAppointmentLinkPort;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerCoachingEligibilityQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

@Component
public class JdbcConfirmedAppointmentLinkAdapter implements ConfirmedAppointmentLinkPort {
    private final JdbcTemplate jdbc;
    private final TrainerCoachingEligibilityQuery trainers;

    public JdbcConfirmedAppointmentLinkAdapter(JdbcTemplate jdbc, TrainerCoachingEligibilityQuery trainers) {
        this.jdbc = jdbc;
        this.trainers = trainers;
    }

    // The trainer proposed this interval and the student has just accepted it.
    // Use the same calendar locks as the historical booking writer.
    @Override public boolean reserveSupervision(UUID student, UUID trainer, UUID period, UUID occurrence,
            Instant start, Instant end, String zone, java.time.LocalDateTime localStart,
            java.time.LocalDateTime localEnd, String startOffset, String endOffset) {
        if (trainer == null || period == null) return false;
        for (String key : java.util.List.of("S:" + student, "T:" + trainer))
            jdbc.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?::text,46))", Object.class, key);
        return jdbc.update("""
                INSERT INTO fitness.appointments
                (id,student_id,trainer_id,coaching_period_id,planned_workout_id,start_at,end_at,display_timezone,
                 local_start,local_end,start_utc_offset,end_utc_offset,guarded_v2,status,created_by)
                SELECT ?,?,?,?,?,?,?,?,?,?,?,?,true,'CONFIRMED',?
                WHERE NOT EXISTS (SELECT 1 FROM fitness.appointments
                    WHERE status IN ('SCHEDULED','CONFIRMED') AND (student_id=? OR trainer_id=?)
                    AND start_at < ? AND end_at > ?)
                ON CONFLICT DO NOTHING
                """, UUID.randomUUID(), student, trainer, period, occurrence, Timestamp.from(start),
                Timestamp.from(end), zone, localStart, localEnd, startOffset, endOffset, trainer,
                student, trainer, Timestamp.from(end), Timestamp.from(start)) == 1;
    }

    @Override public boolean lockQualifying(UUID appointmentId, UUID studentId, UUID periodId,
                                            Instant start, Instant end) {
        if (appointmentId == null || studentId == null || periodId == null || start == null || end == null
                || !end.isAfter(start)) return false;
        return !jdbc.query("""
                SELECT a.trainer_id FROM fitness.appointments a
                JOIN fitness.coaching_periods cp ON cp.id=a.coaching_period_id
                WHERE a.id=? AND a.student_id=? AND a.coaching_period_id=?
                  AND a.guarded_v2 AND a.status='CONFIRMED' AND a.planned_workout_id IS NULL
                  AND cp.mode='HUMAN_COACH' AND cp.student_id=a.student_id
                  AND cp.trainer_id=a.trainer_id AND cp.started_at<=clock_timestamp()
                  AND (cp.ended_at IS NULL OR cp.ended_at>clock_timestamp())
                  AND a.start_at<=? AND a.end_at>=?
                FOR UPDATE OF a
                """, (rs, row) -> rs.getObject(1, UUID.class), appointmentId, studentId,
                periodId, Timestamp.from(start), Timestamp.from(end))
                .stream().filter(trainers::canCoach).toList().isEmpty();
    }

    @Override public boolean link(UUID appointmentId, UUID occurrenceId) {
        return jdbc.update("""
                UPDATE fitness.appointments SET planned_workout_id=?,updated_at=clock_timestamp(),version=version+1
                WHERE id=? AND status='CONFIRMED' AND planned_workout_id IS NULL AND guarded_v2
                """, occurrenceId, appointmentId) == 1;
    }

    @Override public Long observeProposalCandidate(UUID appointmentId, UUID studentId, UUID trainerId,
                                                    UUID periodId, Instant start, Instant end) {
        if (appointmentId == null || studentId == null || trainerId == null || periodId == null
                || start == null || end == null || !end.isAfter(start) || !trainers.canCoach(trainerId))
            return null;
        return jdbc.query("""
                SELECT a.version FROM fitness.appointments a
                JOIN fitness.coaching_periods cp ON cp.id=a.coaching_period_id
                WHERE a.id=? AND a.student_id=? AND a.trainer_id=? AND a.coaching_period_id=?
                  AND a.guarded_v2 AND a.status='CONFIRMED' AND a.planned_workout_id IS NULL
                  AND cp.mode='HUMAN_COACH' AND cp.student_id=a.student_id
                  AND cp.trainer_id=a.trainer_id AND cp.started_at<=clock_timestamp()
                  AND (cp.ended_at IS NULL OR cp.ended_at>clock_timestamp())
                  AND a.start_at<=? AND a.end_at>=?
                FOR UPDATE OF a
                """, (rs, row) -> rs.getLong(1), appointmentId, studentId, trainerId, periodId,
                Timestamp.from(start), Timestamp.from(end)).stream().findFirst().orElse(null);
    }

    @Override public boolean lockQualifyingProposal(UUID appointmentId, long observedVersion,
                                                    UUID studentId, UUID trainerId, UUID periodId,
                                                    Instant start, Instant end) {
        Long current = observeProposalCandidate(appointmentId, studentId, trainerId, periodId, start, end);
        return current != null && current == observedVersion;
    }
}
