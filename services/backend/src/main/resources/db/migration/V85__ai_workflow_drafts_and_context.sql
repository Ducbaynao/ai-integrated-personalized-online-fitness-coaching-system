SET search_path TO fitness, public;

-- WF-07: Persistent workflow drafts, immutable revisions, and structured conversation context.
-- Strictly separated from ai_runs and domain tables (monthly_planner_templates / inbody_reports).
CREATE TABLE ai_workflow_drafts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    actor_role varchar(32) NOT NULL CHECK (actor_role IN ('STUDENT', 'TRAINER', 'ADMIN')),
    subject_id uuid REFERENCES users(id) ON DELETE SET NULL,
    coaching_period_id uuid REFERENCES coaching_periods(id) ON DELETE SET NULL,
    coaching_mode varchar(32) CHECK (coaching_mode IN ('SELF_DIRECTED', 'HUMAN_COACH')),
    workflow_type varchar(48) NOT NULL CHECK (workflow_type IN ('EXERCISE_IDENTIFY', 'PLAN_DAY_PATCH', 'PLAN_RANGE_CREATE', 'INBODY_EXTRACT')),
    status varchar(32) NOT NULL CHECK (status IN ('NEEDS_INPUT', 'DRAFT_READY', 'SAVED_TO_LIBRARY', 'INBODY_SAVED', 'REJECTED', 'CANCELLED', 'FAILED')),
    current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision > 0),
    creation_operation_key varchar(120),
    source_turn_id uuid REFERENCES ai_conversation_turns(id) ON DELETE SET NULL,
    source_ai_run_id uuid REFERENCES ai_runs(id) ON DELETE SET NULL,
    expires_at timestamptz,
    erased_at timestamptz,
    erasure_request_id uuid REFERENCES account_erasure_requests(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT chk_ai_workflow_drafts_erasure_tombstone CHECK (
        (erased_at IS NULL AND erasure_request_id IS NULL)
        OR (erased_at IS NOT NULL AND erasure_request_id IS NOT NULL AND creation_operation_key IS NULL AND expires_at IS NULL)
    )
);

CREATE INDEX idx_ai_workflow_drafts_conv_updated
    ON ai_workflow_drafts (conversation_id, updated_at DESC)
    WHERE erased_at IS NULL;

CREATE INDEX idx_ai_workflow_drafts_actor_status
    ON ai_workflow_drafts (actor_id, status, updated_at DESC)
    WHERE erased_at IS NULL;

CREATE INDEX idx_ai_workflow_drafts_subject
    ON ai_workflow_drafts (subject_id)
    WHERE subject_id IS NOT NULL;

CREATE UNIQUE INDEX uq_ai_workflow_drafts_conv_creation_op
    ON ai_workflow_drafts (conversation_id, creation_operation_key)
    WHERE creation_operation_key IS NOT NULL;

CREATE TABLE ai_workflow_draft_revisions (
    draft_id uuid NOT NULL REFERENCES ai_workflow_drafts(id) ON DELETE CASCADE,
    revision integer NOT NULL CHECK (revision > 0),
    ai_run_id uuid REFERENCES ai_runs(id) ON DELETE SET NULL,
    operation_key varchar(120),
    request_fingerprint varchar(64),
    time_context_json jsonb,
    resolved_period_json jsonb,
    source_versions_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(source_versions_json) = 'object'),
    payload_json jsonb NOT NULL CHECK (jsonb_typeof(payload_json) = 'object'),
    explanation text,
    missing_data_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(missing_data_json) = 'array'),
    clarification_json jsonb,
    warnings_json jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(warnings_json) = 'array'),
    references_json jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(references_json) = 'object'),
    created_by_actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (draft_id, revision)
);

CREATE UNIQUE INDEX uq_ai_workflow_draft_revisions_op
    ON ai_workflow_draft_revisions (draft_id, operation_key)
    WHERE operation_key IS NOT NULL;

CREATE FUNCTION ai_workflow_draft_revision_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'ai_workflow_draft_revisions rows are immutable';
END $$;

CREATE TRIGGER trg_ai_workflow_draft_revisions_no_update
    BEFORE UPDATE ON ai_workflow_draft_revisions
    FOR EACH ROW EXECUTE FUNCTION ai_workflow_draft_revision_immutable();

CREATE FUNCTION ai_workflow_draft_tombstone_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.erased_at IS NOT NULL THEN
        RAISE EXCEPTION 'Erased workflow draft tombstones cannot be modified or restored';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER trg_ai_workflow_drafts_tombstone_guard
    BEFORE UPDATE ON ai_workflow_drafts
    FOR EACH ROW EXECUTE FUNCTION ai_workflow_draft_tombstone_guard();

-- Structured multi-turn context (e.g., recognized exercise references for "bai nay"); never embeds image bytes/base64.
CREATE TABLE ai_conversation_contexts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    turn_id uuid REFERENCES ai_conversation_turns(id) ON DELETE SET NULL,
    actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subject_id uuid REFERENCES users(id) ON DELETE SET NULL,
    coaching_period_id uuid REFERENCES coaching_periods(id) ON DELETE SET NULL,
    context_type varchar(48) NOT NULL CHECK (context_type IN ('EXERCISE_RECOGNITION', 'INBODY_EXTRACTION', 'PLAN_SOURCE')),
    media_id uuid REFERENCES media_files(id) ON DELETE SET NULL,
    media_sha256 varchar(64),
    source_model_version varchar(120),
    source_prompt_version varchar(120),
    source_schema_version varchar(64),
    context_json jsonb NOT NULL CHECK (jsonb_typeof(context_json) = 'object'),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_ai_conversation_contexts_conv_created
    ON ai_conversation_contexts (conversation_id, created_at DESC);

CREATE INDEX idx_ai_conversation_contexts_media
    ON ai_conversation_contexts (media_id)
    WHERE media_id IS NOT NULL;

CREATE INDEX idx_ai_conversation_contexts_actor_subject
    ON ai_conversation_contexts (actor_id, subject_id, created_at DESC);

ALTER TABLE ai_conversation_turns
    ADD COLUMN IF NOT EXISTS workflow_draft_id uuid REFERENCES ai_workflow_drafts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_ai_conversation_turns_workflow_draft
    ON ai_conversation_turns (workflow_draft_id)
    WHERE workflow_draft_id IS NOT NULL;
