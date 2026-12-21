-- Supersede a schedule entry without rewriting its execution or deleting history.
SET search_path TO fitness, public;
ALTER TABLE planned_workouts ADD COLUMN planner_replaced_at timestamptz;
ALTER TABLE planned_workouts ADD CONSTRAINT planner_replacement_requires_closed_or_started
    CHECK (planner_replaced_at IS NULL OR status <> 'SCHEDULED' OR execution_started_at IS NOT NULL);

-- Keep the V29 seal. A one-way calendar marker is the only permitted terminal change.
CREATE OR REPLACE FUNCTION guard_planned_workout_occurrence() RETURNS trigger
LANGUAGE plpgsql SET search_path = fitness, public AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Planned workout occurrences cannot be hard-deleted';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
        RAISE EXCEPTION 'Planned workout version must increment exactly once';
    END IF;
    IF NEW.planner_replaced_at IS DISTINCT FROM OLD.planner_replaced_at THEN
        IF OLD.planner_replaced_at IS NOT NULL OR
           (to_jsonb(NEW) - ARRAY['version','planner_replaced_at','updated_at']) IS DISTINCT FROM
           (to_jsonb(OLD) - ARRAY['version','planner_replaced_at','updated_at']) THEN
            RAISE EXCEPTION 'Replacing a calendar entry cannot change workout data';
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.student_id IS DISTINCT FROM OLD.student_id
       OR NEW.workout_plan_session_id IS DISTINCT FROM OLD.workout_plan_session_id
       OR NEW.coaching_period_id IS DISTINCT FROM OLD.coaching_period_id
       OR NEW.original_planned_start_at IS DISTINCT FROM OLD.original_planned_start_at
       OR NEW.rescheduled_from_id IS DISTINCT FROM OLD.rescheduled_from_id
       OR NEW.created_by IS DISTINCT FROM OLD.created_by
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Planned workout source identity is immutable';
    END IF;
    IF OLD.execution_started_at IS NOT NULL
       AND NEW.execution_started_at IS DISTINCT FROM OLD.execution_started_at THEN
        RAISE EXCEPTION 'Planned workout execution seal is immutable';
    END IF;
    IF OLD.execution_started_at IS NULL AND NEW.execution_started_at IS NOT NULL
       AND (OLD.status <> 'SCHEDULED' OR NEW.status <> 'SCHEDULED') THEN
        RAISE EXCEPTION 'Only a scheduled workout can be sealed for execution';
    END IF;
    IF OLD.execution_started_at IS NOT NULL THEN
        IF NEW.planned_start_at IS DISTINCT FROM OLD.planned_start_at
           OR NEW.planned_end_at IS DISTINCT FROM OLD.planned_end_at THEN
            RAISE EXCEPTION 'Started planned workout schedule is immutable';
        END IF;
        IF NEW.status IS DISTINCT FROM OLD.status
           AND NOT (OLD.status = 'SCHEDULED' AND NEW.status IN ('COMPLETED', 'ATTEMPTED')) THEN
            RAISE EXCEPTION 'Invalid started planned workout transition';
        END IF;
    END IF;
    IF OLD.status IN ('COMPLETED', 'ATTEMPTED', 'MISSED', 'SKIPPED', 'RESCHEDULED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Terminal planned workout is immutable';
    END IF;
    RETURN NEW;
END;
$$;

DROP INDEX fitness.uq_workout_schedule_new_source_instant;
CREATE UNIQUE INDEX uq_workout_schedule_new_source_instant
    ON planned_workouts(student_id, workout_plan_session_id, planned_start_at)
    WHERE planner_replaced_at IS NULL AND (schedule_batch_id IS NOT NULL);
ALTER TABLE planned_workouts DROP CONSTRAINT ex_workout_schedule_new_occupied_range;
ALTER TABLE planned_workouts ADD CONSTRAINT ex_workout_schedule_new_occupied_range
    EXCLUDE USING gist (student_id WITH =, tstzrange(planned_start_at, planned_end_at, '[)') WITH &&)
    WHERE (planner_replaced_at IS NULL AND status = 'SCHEDULED' AND (schedule_batch_id IS NOT NULL));

DROP INDEX fitness.uq_workout_schedule_materialized_source_instant_v33;
CREATE UNIQUE INDEX uq_workout_schedule_materialized_source_instant_v33
    ON planned_workouts(student_id, workout_plan_session_id, planned_start_at)
    WHERE planner_replaced_at IS NULL AND (schedule_batch_id IS NOT NULL OR schedule_change_id IS NOT NULL) AND status <> 'RESCHEDULED';
ALTER TABLE planned_workouts DROP CONSTRAINT ex_workout_schedule_materialized_occupied_v33;
ALTER TABLE planned_workouts ADD CONSTRAINT ex_workout_schedule_materialized_occupied_v33
    EXCLUDE USING gist (student_id WITH =, tstzrange(planned_start_at, planned_end_at, '[)') WITH &&)
    WHERE (planner_replaced_at IS NULL AND status = 'SCHEDULED' AND (schedule_batch_id IS NOT NULL OR schedule_change_id IS NOT NULL));

DROP INDEX fitness.uq_workout_schedule_materialized_source_instant_v46;
CREATE UNIQUE INDEX uq_workout_schedule_materialized_source_instant_v46
    ON planned_workouts(student_id, workout_plan_session_id, planned_start_at)
    WHERE planner_replaced_at IS NULL AND (schedule_batch_id IS NOT NULL OR schedule_change_id IS NOT NULL OR series_period_id IS NOT NULL) AND status <> 'RESCHEDULED';
ALTER TABLE planned_workouts DROP CONSTRAINT ex_workout_schedule_materialized_occupied_v46;
ALTER TABLE planned_workouts ADD CONSTRAINT ex_workout_schedule_materialized_occupied_v46
    EXCLUDE USING gist (student_id WITH =, tstzrange(planned_start_at, planned_end_at, '[)') WITH &&)
    WHERE (planner_replaced_at IS NULL AND status = 'SCHEDULED' AND (schedule_batch_id IS NOT NULL OR schedule_change_id IS NOT NULL OR series_period_id IS NOT NULL));
