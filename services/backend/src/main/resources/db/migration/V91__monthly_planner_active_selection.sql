SET search_path TO fitness, public;

-- Single source of truth for a student's currently active applied planner template.
-- Preserves immutable selection history and enforces at most one ACTIVE selection per student.
CREATE TABLE monthly_planner_selections (
    id uuid PRIMARY KEY,
    student_id uuid NOT NULL REFERENCES student_profiles(user_id),
    template_id uuid NOT NULL REFERENCES monthly_planner_templates(id),
    template_version bigint NOT NULL CHECK (template_version > 0),
    template_kind varchar(24) NOT NULL CHECK (template_kind IN ('LEGACY_30_DAY', 'DATED_RANGE')),
    applied_start_date date NOT NULL,
    applied_end_exclusive date NOT NULL,
    applied_timezone varchar(64) NOT NULL,
    snapshot_days jsonb NOT NULL CHECK (jsonb_typeof(snapshot_days) = 'object'),
    status varchar(24) NOT NULL CHECK (status IN ('ACTIVE', 'SUPERSEDED')),
    selection_version bigint NOT NULL CHECK (selection_version > 0),
    actor_id uuid NOT NULL REFERENCES users(id),
    command_key varchar(120) NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now(),
    superseded_at timestamptz,
    superseded_by_selection_id uuid REFERENCES monthly_planner_selections(id) ON DELETE SET NULL,
    CONSTRAINT chk_monthly_planner_selections_range CHECK (applied_end_exclusive > applied_start_date),
    CONSTRAINT chk_monthly_planner_selections_superseded
        CHECK (
            (status = 'ACTIVE' AND superseded_at IS NULL AND superseded_by_selection_id IS NULL)
            OR (status = 'SUPERSEDED' AND superseded_at IS NOT NULL)
        ),
    UNIQUE (student_id, selection_version)
);

CREATE UNIQUE INDEX uq_monthly_planner_selections_one_active_per_student
    ON monthly_planner_selections (student_id)
    WHERE status = 'ACTIVE';

CREATE INDEX idx_monthly_planner_selections_student_applied
    ON monthly_planner_selections (student_id, applied_at DESC, selection_version DESC);

ALTER TABLE monthly_planner_revisions
    ADD COLUMN source_template_version bigint,
    ADD COLUMN selection_id uuid REFERENCES monthly_planner_selections(id),
    ADD COLUMN replaced_days jsonb;

ALTER TABLE monthly_planner_revisions
    ADD CONSTRAINT chk_monthly_planner_revisions_replaced_days
        CHECK (replaced_days IS NULL OR jsonb_typeof(replaced_days) = 'array');
