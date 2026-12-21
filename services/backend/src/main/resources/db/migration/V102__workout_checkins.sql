SET search_path TO fitness, public;

-- Append a new revision for every change, including undo. Never update an execution log.
CREATE TABLE workout_checkins (
    student_id uuid NOT NULL REFERENCES student_profiles(user_id),
    local_day date NOT NULL,
    session_key uuid NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    command_id uuid NOT NULL,
    result text NOT NULL CHECK (result IN ('DONE','SKIPPED','UNCONFIRMED')),
    scheduled_at timestamptz NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(student_id,local_day,session_key,revision),
    UNIQUE(student_id,command_id)
);
CREATE INDEX workout_checkins_latest ON workout_checkins(student_id,local_day,session_key,revision DESC);
