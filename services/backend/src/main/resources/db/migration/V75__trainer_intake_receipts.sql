SET search_path TO fitness, public;
CREATE TABLE trainer_intake_commands (
 owner_id uuid NOT NULL REFERENCES users(id), command_key varchar(120) NOT NULL,
 application_id uuid NOT NULL REFERENCES trainer_applications(id),
 request_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,command_key)
);
CREATE INDEX trainer_intake_current ON trainer_intake_commands(owner_id,application_id);
