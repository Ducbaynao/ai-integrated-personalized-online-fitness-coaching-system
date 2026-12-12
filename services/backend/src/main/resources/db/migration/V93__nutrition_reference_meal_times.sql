SET search_path TO fitness, public;

-- Schedule edits only: history/receipt keeps time metadata, not duplicated food/health snapshots.
CREATE TABLE nutrition_reference_time_commands (
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    command_key varchar(120) NOT NULL,
    plan_id uuid NOT NULL REFERENCES nutrition_meal_plans(id) ON DELETE CASCADE,
    payload_hash varchar(64) NOT NULL,
    expected_version bigint NOT NULL CHECK (expected_version > 0),
    resulting_version bigint NOT NULL CHECK (resulting_version = expected_version + 1),
    before_times jsonb NOT NULL CHECK (jsonb_typeof(before_times) = 'array'),
    after_times jsonb NOT NULL CHECK (jsonb_typeof(after_times) = 'array'),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, command_key)
);
