SET search_path TO fitness, public;

-- Import receipts belong to Exercise content. Legacy UUIDs are never inferred by name.
ALTER TABLE exercise_variations ADD CONSTRAINT uq_exercise_variation_parent UNIQUE (id, exercise_id);
CREATE TABLE exercise_catalog_sources (
    source_key varchar(120) PRIMARY KEY,
    collection_code varchar(60) NOT NULL,
    exercise_id uuid NOT NULL UNIQUE REFERENCES exercises(id) ON DELETE RESTRICT,
    variation_id uuid NOT NULL UNIQUE REFERENCES exercise_variations(id) ON DELETE RESTRICT,
    dataset_version varchar(60) NOT NULL,
    payload_sha256 varchar(64) NOT NULL,
    applied_version bigint NOT NULL,
    applied_fingerprint varchar(64) NOT NULL,
    imported_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (variation_id, exercise_id) REFERENCES exercise_variations(id, exercise_id) ON DELETE RESTRICT,
    CHECK (payload_sha256 ~ '^[0-9a-f]{64}$' AND applied_fingerprint ~ '^[0-9a-f]{64}$'),
    CHECK (applied_version >= 0)
);
CREATE INDEX ix_exercise_catalog_sources_collection ON exercise_catalog_sources(collection_code, exercise_id);
