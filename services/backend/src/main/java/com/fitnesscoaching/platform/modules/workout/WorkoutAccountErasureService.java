package com.fitnesscoaching.platform.modules.workout;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
public class WorkoutAccountErasureService implements WorkoutAccountErasure {
    private final JdbcTemplate jdbc;

    public WorkoutAccountErasureService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void minimizeAuthoredVersionSummaries(UUID userId) {
        jdbc.update("DELETE FROM fitness.daily_workout_checkins WHERE student_id=?", userId);
        jdbc.update("DELETE FROM fitness.workout_checkins WHERE student_id=?", userId);
        jdbc.update("DELETE FROM fitness.monthly_planner_receipts WHERE actor_id=?", userId);
        jdbc.update("DELETE FROM fitness.monthly_planner_months WHERE student_id=?", userId);
        jdbc.update("DELETE FROM fitness.monthly_planner_revisions WHERE student_id=?", userId);
        jdbc.update("UPDATE fitness.monthly_planner_selections SET superseded_by_selection_id=NULL WHERE student_id=?", userId);
        jdbc.update("DELETE FROM fitness.monthly_planner_selections WHERE student_id=?", userId);
        jdbc.update("DELETE FROM fitness.monthly_planner_templates WHERE owner_id=?", userId);
        // V16 protects locked version content. Do not bypass historical immutability;
        // locked authored summaries remain unresolved for owner redaction review.
        jdbc.update("""
                UPDATE fitness.workout_plan_versions SET change_summary=NULL
                WHERE created_by=? AND locked_at IS NULL AND change_summary IS NOT NULL
                """, userId);
    }
}
