-- One private owner projection per common User, shared by Student/Trainer.
CREATE TABLE fitness.user_social_links (
    user_id uuid PRIMARY KEY REFERENCES fitness.users(id),
    version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
    zalo_url varchar(512), facebook_url varchar(512), instagram_url varchar(512),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE fitness.user_social_link_commands (
    user_id uuid NOT NULL REFERENCES fitness.users(id),
    command_key varchar(120) NOT NULL,
    request_json jsonb NOT NULL,
    response_json jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, command_key)
);
