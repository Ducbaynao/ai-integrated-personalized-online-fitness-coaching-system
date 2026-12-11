SET search_path TO fitness, public;

-- WF-05: Persist frozen server-authoritative TimeContext snapshot per AI conversation turn.
-- Legacy turns remain NULL (never backfilled with current time as historical anchor).
ALTER TABLE ai_conversation_turns
    ADD COLUMN IF NOT EXISTS time_context_json jsonb;
