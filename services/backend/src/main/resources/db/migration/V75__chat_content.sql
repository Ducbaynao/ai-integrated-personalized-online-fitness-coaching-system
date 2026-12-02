SET search_path TO fitness, public;

ALTER TABLE messages ADD COLUMN content_kind text
    CHECK (content_kind IN ('PHOTO','VOICE','PLAN','METRICS'));
ALTER TABLE messages ADD COLUMN content_revoked_at timestamptz;

CREATE TABLE chat_message_contents (
    message_id uuid PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
    snapshot jsonb,
    duration_ms integer CHECK (duration_ms BETWEEN 1 AND 120000)
);

-- A durable reservation lets the worker reconcile interrupted private uploads.
CREATE TABLE chat_upload_cleanup (
    object_key text PRIMARY KEY,
    queued_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_upload_cleanup_age ON chat_upload_cleanup(queued_at);
