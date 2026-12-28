-- A check-in cannot close sooner by moving the profile to another timezone.
ALTER TABLE fitness.daily_workout_checkins ADD COLUMN closes_at timestamptz;

CREATE TABLE fitness.experience_awards (
    student_id uuid NOT NULL,
    local_day date NOT NULL,
    revision bigint NOT NULL,
    exp integer NOT NULL CHECK (exp = 10),
    awarded_at timestamptz NOT NULL,
    backfill boolean NOT NULL DEFAULT false,
    PRIMARY KEY (student_id, local_day),
    FOREIGN KEY (student_id, local_day, revision)
        REFERENCES fitness.daily_workout_checkins(student_id, local_day, revision) ON DELETE CASCADE
);

CREATE TABLE fitness.experience_rank_ups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id uuid NOT NULL,
    rank_code text NOT NULL CHECK (rank_code IN ('SILVER','GOLD','PLATINUM','DIAMOND','LEGEND')),
    local_day date NOT NULL,
    earned_at timestamptz NOT NULL,
    acknowledged_at timestamptz,
    UNIQUE (student_id, rank_code),
    FOREIGN KEY (student_id, local_day)
        REFERENCES fitness.experience_awards(student_id, local_day) ON DELETE CASCADE
);

-- Keep the rollover scan bounded to uncredited confirmations. The source is
-- append-only except for account erasure, which cascades through all three tables.
CREATE TABLE fitness.experience_pending_days (
    student_id uuid NOT NULL,
    local_day date NOT NULL,
    revision bigint NOT NULL,
    PRIMARY KEY (student_id, local_day),
    FOREIGN KEY (student_id, local_day, revision)
        REFERENCES fitness.daily_workout_checkins(student_id, local_day, revision) ON DELETE CASCADE
);

CREATE FUNCTION fitness.queue_experience_day() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT FROM fitness.daily_workout_checkins
               WHERE student_id = NEW.student_id AND local_day = NEW.local_day AND revision > NEW.revision)
       OR EXISTS (SELECT FROM fitness.experience_awards
                  WHERE student_id = NEW.student_id AND local_day = NEW.local_day) THEN
        RETURN NEW;
    END IF;

    IF NEW.result = 'DONE' THEN
        INSERT INTO fitness.experience_pending_days(student_id, local_day, revision)
        VALUES (NEW.student_id, NEW.local_day, NEW.revision)
        ON CONFLICT (student_id, local_day) DO UPDATE SET revision = excluded.revision;
    ELSE
        DELETE FROM fitness.experience_pending_days
        WHERE student_id = NEW.student_id AND local_day = NEW.local_day;
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER queue_experience_day AFTER INSERT ON fitness.daily_workout_checkins
FOR EACH ROW EXECUTE FUNCTION fitness.queue_experience_day();

INSERT INTO fitness.experience_pending_days(student_id, local_day, revision)
SELECT student_id, local_day, revision
FROM (
    SELECT DISTINCT ON (student_id, local_day) student_id, local_day, revision, result
    FROM fitness.daily_workout_checkins
    ORDER BY student_id, local_day, revision DESC
) latest
WHERE result = 'DONE';

-- One-time historical import. Leave open days queued. No celebration events
-- are created for ranks already attained at rollout.
WITH closed AS (
    DELETE FROM fitness.experience_pending_days p
    USING fitness.users u, pg_catalog.pg_timezone_names tz
    WHERE p.student_id = u.id AND u.timezone = tz.name
      AND p.local_day < (CURRENT_TIMESTAMP AT TIME ZONE tz.name)::date
    RETURNING p.student_id, p.local_day, p.revision
)
INSERT INTO fitness.experience_awards(student_id, local_day, revision, exp, awarded_at, backfill)
SELECT student_id, local_day, revision, 10, CURRENT_TIMESTAMP, true FROM closed;
