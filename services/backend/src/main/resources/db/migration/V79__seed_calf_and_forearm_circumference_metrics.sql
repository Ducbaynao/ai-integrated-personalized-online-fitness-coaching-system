-- Forward Migration V79: Seed CALF_CIRCUMFERENCE and FOREARM_CIRCUMFERENCE in fitness.metric_definitions (idempotent).
SET search_path TO fitness, public;

INSERT INTO metric_definitions(code, display_name, value_type, collection_type, default_unit_id, valid_min, valid_max, stale_after_days)
SELECT x.code, x.name, 'NUMERIC'::measurement_value_type, 'DIRECT'::metric_collection_type, u.id, x.min_value, x.max_value, x.stale_days
FROM (VALUES
  ('CALF_CIRCUMFERENCE', 'Calf Circumference', 'CM', 10::numeric, 150::numeric, 30),
  ('FOREARM_CIRCUMFERENCE', 'Forearm Circumference', 'CM', 10::numeric, 120::numeric, 30)
) AS x(code, name, unit_code, min_value, max_value, stale_days)
JOIN measurement_units u ON u.code = x.unit_code
ON CONFLICT (code) DO NOTHING;
