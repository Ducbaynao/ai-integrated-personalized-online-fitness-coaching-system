-- Existing accepted schedules keep their original batch. New programs are received before scheduling.
ALTER TABLE fitness.workout_schedule_proposals
    ADD COLUMN received_template_id uuid UNIQUE,
    DROP CONSTRAINT workout_schedule_proposal_terminal_ck,
    ADD CHECK (received_template_id IS NULL OR (status='ACCEPTED' AND confirmed_batch_id IS NULL)),
    ADD CONSTRAINT workout_schedule_proposal_terminal_ck CHECK (
        (status = 'PENDING' AND decided_at IS NULL AND decided_by IS NULL
            AND withdrawn_at IS NULL AND withdrawn_by IS NULL AND confirmed_batch_id IS NULL)
        OR (status = 'ACCEPTED' AND decided_at IS NOT NULL AND decided_by = student_id
            AND withdrawn_at IS NULL AND withdrawn_by IS NULL AND (confirmed_batch_id IS NOT NULL OR received_template_id IS NOT NULL))
        OR (status = 'REJECTED' AND decided_at IS NOT NULL AND decided_by = student_id
            AND withdrawn_at IS NULL AND withdrawn_by IS NULL AND confirmed_batch_id IS NULL)
        OR (status = 'WITHDRAWN' AND decided_at IS NULL AND decided_by IS NULL
            AND withdrawn_at IS NOT NULL AND withdrawn_by = trainer_id AND confirmed_batch_id IS NULL)
    );

CREATE TABLE fitness.sealed_program_sessions (
    session_id uuid PRIMARY KEY REFERENCES fitness.workout_plan_sessions(id) ON DELETE CASCADE,
    exercises jsonb NOT NULL
);

CREATE TABLE fitness.received_workout_programs (
    template_id uuid PRIMARY KEY REFERENCES fitness.monthly_planner_templates(id) ON DELETE CASCADE,
    proposal_id uuid UNIQUE NOT NULL REFERENCES fitness.workout_schedule_proposals(id),
    source_request jsonb NOT NULL,
    last_batch_id uuid REFERENCES fitness.workout_schedule_batches(id)
);
