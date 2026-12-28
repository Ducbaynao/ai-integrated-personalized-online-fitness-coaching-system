-- Preserve V102 as an audit trail. Only the current state of each session counts.
CREATE TABLE fitness.daily_workout_checkins (
    student_id uuid NOT NULL REFERENCES fitness.student_profiles(user_id),
    local_day date NOT NULL,
    revision bigint NOT NULL CHECK (revision > 0),
    command_id uuid NOT NULL,
    result text NOT NULL CHECK (result IN ('DONE','UNCONFIRMED')),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (student_id,local_day,revision),
    UNIQUE (student_id,command_id)
);

WITH latest AS (
    SELECT DISTINCT ON (student_id,local_day,session_key) *
    FROM fitness.workout_checkins
    ORDER BY student_id,local_day,session_key,revision DESC
)
INSERT INTO fitness.daily_workout_checkins(student_id,local_day,revision,command_id,result,recorded_at)
SELECT student_id,local_day,1,gen_random_uuid(),'DONE',min(recorded_at)
FROM latest WHERE result='DONE' GROUP BY student_id,local_day;
