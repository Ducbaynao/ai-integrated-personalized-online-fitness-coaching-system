-- A replacement can inherit its predecessor's start. Keep uniqueness for
-- every other state and retain the independent SCHEDULED range exclusion.
CREATE UNIQUE INDEX uq_workout_schedule_source_instant_v95
    ON fitness.planned_workouts(student_id, workout_plan_session_id, planned_start_at)
    WHERE (schedule_batch_id IS NOT NULL OR schedule_change_id IS NOT NULL)
      AND status <> 'RESCHEDULED';
DROP INDEX fitness.uq_workout_schedule_materialized_source_instant_v33;
ALTER INDEX fitness.uq_workout_schedule_source_instant_v95
    RENAME TO uq_workout_schedule_materialized_source_instant_v33;

CREATE UNIQUE INDEX uq_workout_schedule_source_instant_v95
    ON fitness.planned_workouts(student_id, workout_plan_session_id, planned_start_at)
    WHERE (schedule_batch_id IS NOT NULL OR schedule_change_id IS NOT NULL OR series_period_id IS NOT NULL)
      AND status <> 'RESCHEDULED';
DROP INDEX fitness.uq_workout_schedule_materialized_source_instant_v46;
ALTER INDEX fitness.uq_workout_schedule_source_instant_v95
    RENAME TO uq_workout_schedule_materialized_source_instant_v46;
