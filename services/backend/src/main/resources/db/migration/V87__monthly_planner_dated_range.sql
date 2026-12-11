SET search_path TO fitness, public;

-- WF-14 / WF-03: Minimal DATED_RANGE metadata & provenance on monthly_planner_templates
-- Preserves 100% compatibility with existing LEGACY_30_DAY ("1".."30") templates.
ALTER TABLE monthly_planner_templates
    ADD COLUMN schema_version integer NOT NULL DEFAULT 1,
    ADD COLUMN template_kind varchar(24) NOT NULL DEFAULT 'LEGACY_30_DAY',
    ADD COLUMN start_date date,
    ADD COLUMN end_exclusive date,
    ADD COLUMN timezone varchar(64),
    ADD COLUMN source_metadata jsonb;

ALTER TABLE monthly_planner_templates
    ADD CONSTRAINT chk_monthly_planner_templates_kind
        CHECK (template_kind IN ('LEGACY_30_DAY', 'DATED_RANGE')),
    ADD CONSTRAINT chk_monthly_planner_templates_schema_kind
        CHECK (
            (template_kind = 'LEGACY_30_DAY'
                AND schema_version = 1
                AND start_date IS NULL
                AND end_exclusive IS NULL
                AND timezone IS NULL)
            OR
            (template_kind = 'DATED_RANGE'
                AND schema_version = 2
                AND start_date IS NOT NULL
                AND end_exclusive IS NOT NULL
                AND start_date < end_exclusive
                AND timezone IS NOT NULL
                AND char_length(timezone) > 0)
        ),
    ADD CONSTRAINT chk_monthly_planner_templates_source_metadata
        CHECK (source_metadata IS NULL OR jsonb_typeof(source_metadata) = 'object');

CREATE INDEX idx_monthly_planner_templates_owner_kind
    ON monthly_planner_templates (owner_id, template_kind, updated_at DESC, id);
