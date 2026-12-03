-- ${flyway:timestamp}
-- Reconcile after staged upgrades too: SYSTEM_CONFIG_MANAGE is introduced in V16.
-- Additive reference-data bootstrap; safe to repeat; do not broaden existing ADMIN accounts.
SET search_path TO fitness, public;
INSERT INTO roles (code, name, description)
VALUES ('OPERATIONS_ADMIN', 'Operations Administrator', 'Scoped operational metadata and governed AI configuration')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'OPERATIONS_ADMIN' AND p.code = 'SYSTEM_CONFIG_MANAGE'
ON CONFLICT (role_id, permission_id) DO NOTHING;
