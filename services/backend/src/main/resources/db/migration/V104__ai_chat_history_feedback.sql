-- Hiding a conversation must not remove the underlying clinical/workout history,
-- audit records, existing plans or run/turn idempotency receipts.
ALTER TABLE fitness.ai_conversations
    ADD COLUMN pinned boolean NOT NULL DEFAULT false,
    ADD COLUMN deleted_at timestamptz;

ALTER TABLE fitness.ai_conversation_turns
    ADD COLUMN feedback_rating varchar(4) CHECK (feedback_rating IN ('UP', 'DOWN')),
    ADD COLUMN feedback_reason varchar(500),
    ADD CONSTRAINT ai_turn_feedback_valid CHECK (
        (feedback_rating IS NULL AND feedback_reason IS NULL)
        OR (feedback_rating IS NOT NULL AND status = 'SUCCEEDED')
    );
