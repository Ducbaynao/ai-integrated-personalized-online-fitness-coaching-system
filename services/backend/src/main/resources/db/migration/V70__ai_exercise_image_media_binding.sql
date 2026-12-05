-- IMG-07: Bind at most one uploaded exercise image media_id to an AI conversation turn.
ALTER TABLE fitness.ai_conversation_turns
    ADD COLUMN attached_media_id uuid REFERENCES fitness.media_files(id) ON DELETE SET NULL;

CREATE INDEX idx_ai_conversation_turns_run_media
    ON fitness.ai_conversation_turns (ai_run_id, attached_media_id)
    WHERE attached_media_id IS NOT NULL;
