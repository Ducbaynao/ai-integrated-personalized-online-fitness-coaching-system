ALTER TABLE fitness.trainer_applications
    ADD COLUMN IF NOT EXISTS full_name VARCHAR(80),
    ADD COLUMN IF NOT EXISTS date_of_birth DATE,
    ADD COLUMN IF NOT EXISTS gender VARCHAR(32),
    ADD COLUMN IF NOT EXISTS contact_email VARCHAR(160),
    ADD COLUMN IF NOT EXISTS contact_phone VARCHAR(32),
    ADD COLUMN IF NOT EXISTS years_experience NUMERIC(4, 2),
    ADD COLUMN IF NOT EXISTS specialties VARCHAR(300),
    ADD COLUMN IF NOT EXISTS bio VARCHAR(2000),
    ADD COLUMN IF NOT EXISTS achievements VARCHAR(2000),
    ADD COLUMN IF NOT EXISTS certificate_title VARCHAR(300),
    ADD COLUMN IF NOT EXISTS submission_key VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS uq_trainer_applications_trainer_submission_key
    ON fitness.trainer_applications (trainer_id, submission_key)
    WHERE submission_key IS NOT NULL;
