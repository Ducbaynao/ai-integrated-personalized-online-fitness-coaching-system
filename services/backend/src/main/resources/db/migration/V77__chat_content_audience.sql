SET search_path TO fitness, public;

-- Historic prototypes without a recorded audience remain readable only by their sender.
CREATE TABLE chat_content_audience (
    message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (message_id,user_id)
);
