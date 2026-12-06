CREATE TABLE IF NOT EXISTS fitness.trainer_identity_upload_sessions (
    media_id UUID PRIMARY KEY REFERENCES fitness.media_files(id) ON DELETE CASCADE,
    trainer_id UUID NOT NULL,
    document_type VARCHAR(32) NOT NULL,
    collection_session_id VARCHAR(64) NOT NULL,
    image_width INTEGER NOT NULL,
    image_height INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trainer_identity_upload_sessions_lookup
    ON fitness.trainer_identity_upload_sessions (trainer_id, collection_session_id);
