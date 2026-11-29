SET search_path TO fitness, public;

ALTER TABLE workout_session_logs
    DROP CONSTRAINT workout_execution_snapshot_mode_ck,
    DROP CONSTRAINT workout_execution_frozen_source_ck,
    ADD CONSTRAINT workout_execution_snapshot_mode_ck
        CHECK (snapshot_mode IN ('FROZEN', 'LEGACY_REFERENCE_ONLY', 'UNPLANNED')),
    ADD CONSTRAINT workout_execution_frozen_source_ck CHECK (
        CASE snapshot_mode
            WHEN 'FROZEN' THEN
                planned_workout_id IS NOT NULL AND workout_plan_version_id IS NOT NULL
                AND workout_plan_session_id IS NOT NULL AND frozen_occurrence_version IS NOT NULL
                AND snapshot_frozen_at IS NOT NULL AND logged_by = student_id
            WHEN 'UNPLANNED' THEN
                planned_workout_id IS NULL AND workout_plan_version_id IS NULL
                AND workout_plan_session_id IS NULL AND frozen_occurrence_version IS NULL
                AND source_workout_plan_id IS NULL AND snapshot_contract_version = 0
                AND logged_by = student_id
            ELSE true
        END
    );

DO $$
DECLARE constraint_name text;
BEGIN
    SELECT c.conname INTO constraint_name
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'fitness'
      AND t.relname = 'workout_execution_command_receipts'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%command_name%';
    IF constraint_name IS NOT NULL THEN
        EXECUTE format('ALTER TABLE fitness.workout_execution_command_receipts DROP CONSTRAINT %I', constraint_name);
    END IF;
END;
$$;

ALTER TABLE workout_execution_command_receipts
    ALTER COLUMN planned_workout_id DROP NOT NULL,
    ALTER COLUMN resulting_planned_status DROP NOT NULL,
    ADD CONSTRAINT workout_execution_command_name_ck CHECK (
        command_name IN ('START', 'SKIP', 'COMPLETE', 'ABORT', 'LOG_UNPLANNED', 'QUICK_COMPLETE')
    ),
    ADD CONSTRAINT workout_execution_receipt_planned_ref_ck CHECK (
        (command_name = 'LOG_UNPLANNED' AND planned_workout_id IS NULL AND resulting_planned_status IS NULL)
        OR (command_name IN ('START', 'SKIP', 'QUICK_COMPLETE')
            AND planned_workout_id IS NOT NULL AND resulting_planned_status IS NOT NULL)
        OR (command_name IN ('COMPLETE', 'ABORT'))
    );
