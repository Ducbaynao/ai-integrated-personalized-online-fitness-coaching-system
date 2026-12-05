SET search_path TO fitness, public;
ALTER TABLE conversations DROP CONSTRAINT conversations_conversation_type_check;
ALTER TABLE conversations ADD CONSTRAINT conversations_conversation_type_check CHECK(conversation_type IN ('DIRECT_COACHING','SUPPORT','GROUP','DIRECT_SOCIAL'));
CREATE TABLE social_connections (
 id uuid PRIMARY KEY, user_low uuid NOT NULL REFERENCES users(id), user_high uuid NOT NULL REFERENCES users(id),
 requested_by uuid NOT NULL REFERENCES users(id), status varchar(20) NOT NULL CHECK(status IN ('PENDING','ACCEPTED','REJECTED','CANCELLED','BLOCKED')),
 blocked_by uuid REFERENCES users(id), version bigint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_low,user_high),CHECK(user_low<user_high),CHECK(requested_by IN (user_low,user_high)),
 CHECK((status='BLOCKED' AND blocked_by IN (user_low,user_high)) OR (status<>'BLOCKED' AND blocked_by IS NULL))
);
CREATE TABLE social_qr_codes(user_id uuid PRIMARY KEY REFERENCES users(id),public_code varchar(64) NOT NULL UNIQUE,created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE social_chat_threads (
 conversation_id uuid PRIMARY KEY REFERENCES conversations(id),kind varchar(10) NOT NULL CHECK(kind IN ('DIRECT','GROUP')),
 owner_id uuid NOT NULL REFERENCES users(id),pair_id uuid UNIQUE REFERENCES social_connections(id),
 CHECK((kind='DIRECT' AND pair_id IS NOT NULL) OR (kind='GROUP' AND pair_id IS NULL))
);
CREATE TABLE social_chat_commands (
 actor_id uuid NOT NULL REFERENCES users(id),command_key varchar(120) NOT NULL,request_json jsonb NOT NULL,response_json jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(actor_id,command_key)
);
CREATE INDEX social_connections_incoming ON social_connections(user_high,status);
CREATE INDEX social_connections_outgoing ON social_connections(user_low,status);
CREATE INDEX social_members_inbox ON conversation_members(user_id,conversation_id) WHERE left_at IS NULL;
