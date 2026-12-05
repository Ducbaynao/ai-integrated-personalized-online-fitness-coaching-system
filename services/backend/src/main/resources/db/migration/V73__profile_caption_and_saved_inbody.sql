SET search_path TO fitness, public;
CREATE TABLE user_profile_captions (
 user_id uuid PRIMARY KEY REFERENCES users(id), caption varchar(1000) NOT NULL DEFAULT '',
 version bigint NOT NULL DEFAULT 1 CHECK(version>0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE user_caption_commands (
 user_id uuid NOT NULL REFERENCES users(id), command_key varchar(120) NOT NULL,
 request_json jsonb NOT NULL, response_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(user_id,command_key)
);
-- A saved report is an owner-entered snapshot, not an inferred Measurement or a replacement for its history.
CREATE TABLE inbody_reports (
 id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id), version bigint NOT NULL CHECK(version>0),
 fields jsonb NOT NULL CHECK(jsonb_typeof(fields)='object'), history jsonb NOT NULL CHECK(jsonb_typeof(history)='array'),
 saved_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(owner_id,version)
);
CREATE INDEX inbody_reports_owner_latest ON inbody_reports(owner_id,version DESC);
CREATE TABLE inbody_report_commands (
 owner_id uuid NOT NULL REFERENCES users(id), command_key varchar(120) NOT NULL,
 request_json jsonb NOT NULL, response_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,command_key)
);
