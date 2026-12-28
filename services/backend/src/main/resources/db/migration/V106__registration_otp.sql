ALTER TABLE fitness.one_time_tokens
    ADD COLUMN failed_attempts smallint NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5);

-- Previously issued links cannot be verified as numeric codes.
UPDATE fitness.one_time_tokens SET consumed_at = now()
WHERE purpose = 'EMAIL_VERIFICATION' AND consumed_at IS NULL;

CREATE INDEX ix_one_time_tokens_account_purpose_created
    ON fitness.one_time_tokens (user_id, purpose, created_at DESC);
