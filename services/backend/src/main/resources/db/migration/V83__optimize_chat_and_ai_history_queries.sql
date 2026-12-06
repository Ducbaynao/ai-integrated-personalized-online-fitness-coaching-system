SET search_path TO fitness, public;

-- AI conversations: keyset pagination ordered by (updated_at DESC, id DESC) per owner.
CREATE INDEX IF NOT EXISTS idx_ai_conversations_owner_updated_id
    ON ai_conversations (owner_user_id, updated_at DESC, id DESC);
DROP INDEX IF EXISTS idx_ai_conversations_owner_updated;

-- AI conversation turns: partial descending index for bounded SUCCEEDED context window reads.
CREATE INDEX IF NOT EXISTS idx_ai_conversation_turns_conv_succeeded_desc
    ON ai_conversation_turns (conversation_id, turn_index DESC)
    WHERE status = 'SUCCEEDED';

-- Coaching conversations: keyset pagination ordered by (updated_at DESC, id DESC) per party.
CREATE INDEX IF NOT EXISTS ix_conversations_coaching_student_updated
    ON conversations (student_id, updated_at DESC, id DESC)
    WHERE coaching_period_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS ix_conversations_coaching_trainer_updated
    ON conversations (trainer_id, updated_at DESC, id DESC)
    WHERE coaching_period_id IS NOT NULL;

-- Active messages (Social chat & LATERAL last-message lookup): keyset on (sent_at DESC, id DESC).
CREATE INDEX IF NOT EXISTS ix_messages_active_page
    ON messages (conversation_id, sent_at DESC, id DESC)
    WHERE deleted_at IS NULL;
DROP INDEX IF EXISTS idx_messages_conversation_time;

-- Per-user unread message receipts for batch inbox unread counters.
CREATE INDEX IF NOT EXISTS ix_message_read_receipts_user_unread
    ON message_read_receipts (user_id, message_id)
    WHERE read_at IS NULL;

-- Effective HUMAN_COACH periods by trainer for SQL pre-filtering of visible coaching chats.
CREATE INDEX IF NOT EXISTS ix_coaching_periods_trainer_started
    ON coaching_periods (trainer_id, started_at DESC)
    WHERE mode = 'HUMAN_COACH';
