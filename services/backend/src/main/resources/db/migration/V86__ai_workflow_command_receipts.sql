SET search_path TO fitness, public;

-- WF-08: Persistent command receipts for idempotent PATCH/clarify/decision execution,
-- cross-draft commandKey conflict protection, and minimal in-flight operation tracking.
CREATE TABLE ai_workflow_command_receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    command_key varchar(120) NOT NULL,
    draft_id uuid NOT NULL REFERENCES ai_workflow_drafts(id) ON DELETE CASCADE,
    operation_type varchar(32) NOT NULL CHECK (operation_type IN ('PATCH', 'CLARIFY', 'ACCEPT', 'REJECT', 'CANCEL')),
    expected_revision integer NOT NULL CHECK (expected_revision > 0),
    request_fingerprint varchar(64) NOT NULL,
    status varchar(24) NOT NULL CHECK (status IN ('IN_FLIGHT', 'COMPLETED', 'FAILED')),
    resulting_revision integer,
    resulting_status varchar(32),
    ai_run_id uuid REFERENCES ai_runs(id) ON DELETE SET NULL,
    response_json jsonb CHECK (response_json IS NULL OR jsonb_typeof(response_json) = 'object'),
    error_code varchar(64),
    error_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_ai_workflow_command_receipts_actor_cmd UNIQUE (actor_id, command_key)
);

CREATE INDEX idx_ai_workflow_command_receipts_draft
    ON ai_workflow_command_receipts (draft_id, created_at DESC);

CREATE INDEX idx_ai_workflow_command_receipts_in_flight
    ON ai_workflow_command_receipts (status, updated_at)
    WHERE status = 'IN_FLIGHT';
