ALTER TABLE fitness.workout_schedule_proposals
    ADD COLUMN start_date date,
    ADD COLUMN end_exclusive date,
    ADD CONSTRAINT workout_schedule_proposal_range_ck CHECK (
        (start_date IS NULL AND end_exclusive IS NULL) OR
        (start_date IS NOT NULL AND end_exclusive IS NOT NULL AND start_date < end_exclusive)
    );
