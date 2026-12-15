-- Unknown legacy blocks must never grant friendship on unblock.
ALTER TABLE fitness.social_connections
    ADD COLUMN blocked_as_friends boolean NOT NULL DEFAULT false,
    ADD CONSTRAINT social_block_requires_blocker
        CHECK (NOT blocked_as_friends OR (status = 'BLOCKED' AND blocked_by IS NOT NULL));
