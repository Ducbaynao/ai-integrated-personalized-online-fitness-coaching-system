SET search_path TO fitness, public;

-- WF-27b: Allow MEAL_PLAN_SAVED terminal draft status and create independent nutrition_meal_plans reference table.
ALTER TABLE ai_workflow_drafts
    DROP CONSTRAINT IF EXISTS ai_workflow_drafts_status_check;

ALTER TABLE ai_workflow_drafts
    ADD CONSTRAINT ai_workflow_drafts_status_check
        CHECK (status IN (
            'NEEDS_INPUT',
            'DRAFT_READY',
            'SAVED_TO_LIBRARY',
            'INBODY_SAVED',
            'MEAL_PLAN_SAVED',
            'REJECTED',
            'CANCELLED',
            'FAILED'
        ));

CREATE TABLE IF NOT EXISTS nutrition_meal_plans (
    id uuid PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    confirmed_by_actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title varchar(160) NOT NULL,
    start_date date NOT NULL,
    end_exclusive date NOT NULL,
    timezone varchar(64) NOT NULL,
    totals_complete boolean NOT NULL,
    validation_status varchar(32) NOT NULL CHECK (validation_status IN ('VALIDATED', 'UNVERIFIED')),
    fully_validated boolean NOT NULL,
    unverified_checks_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(unverified_checks_json) = 'array'),
    findings_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(findings_json) = 'array'),
    target_references_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(target_references_json) = 'object'),
    provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(provenance_json) = 'object'),
    days_json jsonb NOT NULL CHECK (jsonb_typeof(days_json) = 'object'),
    source_draft_id uuid NOT NULL REFERENCES ai_workflow_drafts(id) ON DELETE RESTRICT,
    source_draft_revision integer NOT NULL CHECK (source_draft_revision > 0),
    command_key varchar(120) NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_nutrition_meal_plans_range CHECK (end_exclusive > start_date),
    CONSTRAINT uq_nutrition_meal_plans_owner_command UNIQUE (owner_id, command_key)
);

CREATE INDEX IF NOT EXISTS idx_nutrition_meal_plans_owner_created
    ON nutrition_meal_plans (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nutrition_meal_plans_owner_range
    ON nutrition_meal_plans (owner_id, start_date, end_exclusive);
