-- Reference codes from database/seed/dev_seed.sql. Preserve custom labels and inactive rows.
INSERT INTO fitness.nutrition_goal_types(code, name)
SELECT ref.code, ref.name
FROM (VALUES
('SUPPORT_MUSCLE_GAIN', 'Support Muscle Gain'),
('CALORIC_DEFICIT', 'Caloric Deficit'),
('CALORIC_SURPLUS', 'Caloric Surplus'),
('MAINTENANCE', 'Maintenance'),
('PERFORMANCE_SUPPORT', 'Performance Support'),
('GENERAL_HEALTH', 'General Health')
) AS ref(code, name)
WHERE NOT EXISTS (
    SELECT 1 FROM fitness.nutrition_goal_types existing WHERE existing.code = ref.code
)
ON CONFLICT (code) DO NOTHING;
