CREATE TABLE fitness.ai_exercise_previews (
    conversation_id uuid PRIMARY KEY REFERENCES fitness.ai_conversations(id) ON DELETE CASCADE,
    actor_id uuid NOT NULL, draft_id uuid NOT NULL, revision integer NOT NULL,
    receipt uuid NOT NULL, items text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE INDEX ai_exercise_expiry ON fitness.ai_exercise_previews(expires_at);
