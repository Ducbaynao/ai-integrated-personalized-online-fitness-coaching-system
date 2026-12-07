SET search_path TO fitness, public;

CREATE TABLE monthly_planner_templates (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users(id),
    name varchar(160) NOT NULL,
    version bigint NOT NULL CHECK (version > 0),
    days jsonb NOT NULL CHECK (jsonb_typeof(days) = 'object'),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX monthly_planner_templates_owner_idx ON monthly_planner_templates(owner_id, updated_at DESC);

-- Every change is an immutable snapshot; applying a template never deletes history or actual logs.
CREATE TABLE monthly_planner_revisions (
    id uuid PRIMARY KEY,
    student_id uuid NOT NULL REFERENCES student_profiles(user_id),
    month date NOT NULL CHECK (EXTRACT(DAY FROM month) = 1),
    version bigint NOT NULL CHECK (version > 0),
    days jsonb NOT NULL CHECK (jsonb_typeof(days) = 'object'),
    source_template_id uuid REFERENCES monthly_planner_templates(id),
    replaces_month boolean NOT NULL DEFAULT false,
    actor_id uuid NOT NULL REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(student_id, month, version)
);
CREATE TABLE monthly_planner_months (
    student_id uuid NOT NULL REFERENCES student_profiles(user_id),
    month date NOT NULL,
    revision_id uuid NOT NULL REFERENCES monthly_planner_revisions(id),
    PRIMARY KEY(student_id, month)
);
CREATE INDEX monthly_planner_revision_template_idx ON monthly_planner_revisions(source_template_id) WHERE source_template_id IS NOT NULL;
CREATE TABLE monthly_planner_receipts (
    actor_id uuid NOT NULL REFERENCES users(id),
    command_key varchar(120) NOT NULL,
    payload_hash varchar(64) NOT NULL,
    response jsonb NOT NULL,
    PRIMARY KEY(actor_id, command_key)
);
