package com.fitnesscoaching.platform.modules.coaching.adapter.out.persistence;

import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

@Component
public class JdbcCurrentCoachingContextQuery implements CurrentCoachingContextQuery {
    private final JdbcTemplate jdbc;
    public JdbcCurrentCoachingContextQuery(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @Override
    public Optional<CurrentCoachingContext> findEffectiveContext(UUID studentId, boolean lock) {
        String lockClause = lock ? " FOR SHARE" : "";
        List<CurrentCoachingContext> rows = jdbc.query("""
                SELECT id, mode::text, coaching_relationship_id, trainer_id, started_at, ended_at
                FROM fitness.coaching_periods
                WHERE student_id = ? AND started_at <= clock_timestamp()
                  AND (ended_at IS NULL OR ended_at > clock_timestamp())
                ORDER BY started_at DESC LIMIT 1
                """ + lockClause, (rs, row) -> new CurrentCoachingContext(
                rs.getObject("id", UUID.class), Mode.valueOf(rs.getString("mode")),
                rs.getObject("coaching_relationship_id", UUID.class), rs.getObject("trainer_id", UUID.class),
                rs.getTimestamp("started_at").toInstant(),
                Optional.ofNullable(rs.getTimestamp("ended_at")).map(Timestamp::toInstant).orElse(null)), studentId);
        return rows.stream().findFirst();
    }

    @Override
    public Map<UUID, CurrentCoachingContext> findEffectiveContexts(Collection<UUID> studentIds) {
        if (studentIds == null || studentIds.isEmpty()) {
            return Map.of();
        }
        UUID[] array = studentIds.stream().filter(Objects::nonNull).distinct().toArray(UUID[]::new);
        if (array.length == 0) {
            return Map.of();
        }
        Map<UUID, CurrentCoachingContext> result = new LinkedHashMap<>();
        jdbc.query("""
                SELECT DISTINCT ON (student_id)
                       student_id, id, mode::text AS mode, coaching_relationship_id, trainer_id, started_at, ended_at
                FROM fitness.coaching_periods
                WHERE student_id = ANY(?)
                  AND started_at <= clock_timestamp()
                  AND (ended_at IS NULL OR ended_at > clock_timestamp())
                ORDER BY student_id, started_at DESC
                """, rs -> {
            UUID studentId = rs.getObject("student_id", UUID.class);
            result.put(studentId, new CurrentCoachingContext(
                    rs.getObject("id", UUID.class),
                    Mode.valueOf(rs.getString("mode")),
                    rs.getObject("coaching_relationship_id", UUID.class),
                    rs.getObject("trainer_id", UUID.class),
                    rs.getTimestamp("started_at").toInstant(),
                    Optional.ofNullable(rs.getTimestamp("ended_at")).map(Timestamp::toInstant).orElse(null)
            ));
        }, (Object) array);
        return result;
    }

    @Override
    public List<UUID> findCurrentHumanCoachPeriodIdsForTrainer(UUID trainerId) {
        if (trainerId == null) {
            return List.of();
        }
        return jdbc.query("""
                SELECT id FROM (
                    SELECT DISTINCT ON (student_id) id, mode::text AS mode, trainer_id
                    FROM fitness.coaching_periods
                    WHERE student_id IN (
                        SELECT DISTINCT student_id
                        FROM fitness.coaching_periods
                        WHERE trainer_id = ?
                          AND mode = 'HUMAN_COACH'
                          AND started_at <= clock_timestamp()
                          AND (ended_at IS NULL OR ended_at > clock_timestamp())
                    )
                      AND started_at <= clock_timestamp()
                      AND (ended_at IS NULL OR ended_at > clock_timestamp())
                    ORDER BY student_id, started_at DESC
                ) effective
                WHERE effective.mode = 'HUMAN_COACH' AND effective.trainer_id = ?
                """, (rs, rowNum) -> rs.getObject("id", UUID.class), trainerId, trainerId);
    }
}
