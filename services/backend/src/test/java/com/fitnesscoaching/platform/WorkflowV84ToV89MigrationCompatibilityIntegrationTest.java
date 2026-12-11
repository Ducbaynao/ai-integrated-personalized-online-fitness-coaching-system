package com.fitnesscoaching.platform;

import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * WF-28 Migration & Backward Compatibility verification:
 * 1. Clean bootstrap V1 -> V89.
 * 2. Upgrade from V83 (immediately before WF-M1..WF-M5 V84..V89) preserving legacy planner templates and InBody rows.
 * 3. Verifies V84..V89 workflow tables and constraints (including NUTRITION_MEAL_PLAN & DATED_RANGE) work after upgrade.
 */
class WorkflowV84ToV89MigrationCompatibilityIntegrationTest {

    @Test
    void cleanBootstrapAppliesAllWorkflowMigrationsThroughV89() {
        try (var postgres = new PostgreSQLContainer<>(
                DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
                .withDatabaseName("wf28_clean_bootstrap")
                .withUsername("fitness_app")
                .withPassword("testpass123")) {
            postgres.start();
            var source = new DriverManagerDataSource(
                    postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

            Flyway.configure()
                    .dataSource(source)
                    .schemas("fitness")
                    .defaultSchema("fitness")
                    .locations("classpath:db/migration")
                    .load()
                    .migrate();

            var jdbc = new JdbcTemplate(source);
            for (String ver : new String[]{"84", "85", "86", "87", "88", "89", "90", "91"}) {
                assertThat(jdbc.queryForObject(
                        "SELECT count(*) FROM fitness.flyway_schema_history WHERE version = ? AND success",
                        Integer.class, ver)).isEqualTo(1);
            }
        }
    }

    @Test
    void upgradeFromV83PreservesLegacyPlannerAndInbodyRowsAndEnablesWorkflowConstraints() {
        try (var postgres = new PostgreSQLContainer<>(
                DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
                .withDatabaseName("wf28_upgrade_v83_to_v89")
                .withUsername("fitness_app")
                .withPassword("testpass123")) {
            postgres.start();
            var source = new DriverManagerDataSource(
                    postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());

            // 1. Migrate only up to V83 (immediately prior to WF extension V84..V89)
            Flyway.configure()
                    .dataSource(source)
                    .schemas("fitness")
                    .defaultSchema("fitness")
                    .locations("classpath:db/migration")
                    .target(MigrationVersion.fromVersion("83"))
                    .load()
                    .migrate();

            var jdbc = new JdbcTemplate(source);
            UUID legacyUserId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                    VALUES (?, ?, 'hash', 'Legacy V83 User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                    """, legacyUserId, "legacy-" + legacyUserId + "@fit.local");

            UUID legacyTemplateId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.monthly_planner_templates
                        (id, owner_id, name, version, days, updated_at)
                    VALUES (?, ?, 'Legacy 30-day Plan', 1, CAST('{"1":{"exercises":[]}}' AS jsonb), now())
                    """, legacyTemplateId, legacyUserId);

            UUID legacyInbodyId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.inbody_reports
                        (id, owner_id, version, fields, history, saved_at)
                    VALUES (?, ?, 1, CAST('{"weightKg":"70.5"}' AS jsonb), CAST('[]' AS jsonb), now())
                    """, legacyInbodyId, legacyUserId);

            UUID convId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.ai_conversations (id, owner_user_id, actor_role, subject_id, title, status, created_at, updated_at)
                    VALUES (?, ?, 'STUDENT', ?, 'Legacy Conv', 'ACTIVE', now(), now())
                    """, convId, legacyUserId, legacyUserId);

            // 2. Upgrade from V83 to latest (V89)
            Flyway.configure()
                    .dataSource(source)
                    .schemas("fitness")
                    .defaultSchema("fitness")
                    .locations("classpath:db/migration")
                    .load()
                    .migrate();

            // 3. Legacy planner template must remain LEGACY_30_DAY (never forced into DATED_RANGE)
            var tplRow = jdbc.queryForMap("""
                    SELECT template_kind, schema_version, start_date, end_exclusive, timezone
                    FROM fitness.monthly_planner_templates
                    WHERE id = ?
                    """, legacyTemplateId);
            assertThat(tplRow.get("template_kind")).isEqualTo("LEGACY_30_DAY");
            assertThat(tplRow.get("schema_version")).isEqualTo(1);
            assertThat(tplRow.get("start_date")).isNull();
            assertThat(tplRow.get("end_exclusive")).isNull();
            assertThat(tplRow.get("timezone")).isNull();

            // Legacy InBody report preserved with null provenance_json
            assertThat(jdbc.queryForObject(
                    "SELECT provenance_json FROM fitness.inbody_reports WHERE id = ?",
                    String.class, legacyInbodyId)).isNull();

            // 4. New V84..V89 workflow tables & constraints work after upgrade
            UUID draftId = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.ai_workflow_drafts
                        (id, workflow_type, conversation_id, actor_id, actor_role, subject_id, coaching_mode,
                         current_revision, status, creation_operation_key, created_at, updated_at)
                    VALUES (?, 'NUTRITION_MEAL_PLAN', ?, ?, 'STUDENT', ?, 'SELF_DIRECTED',
                            1, 'NEEDS_INPUT', 'wf28-upgrade-op-1', now(), now())
                    """, draftId, convId, legacyUserId, legacyUserId);

            jdbc.update("""
                    INSERT INTO fitness.ai_workflow_draft_revisions
                        (draft_id, revision, operation_key, request_fingerprint, payload_json, created_by_actor_id, created_at)
                    VALUES (?, 1, 'wf28-upgrade-op-1', 'fp-1', CAST('{"days":{}}' AS jsonb), ?, now())
                    """, draftId, legacyUserId);

            jdbc.update("""
                    INSERT INTO fitness.ai_workflow_command_receipts
                        (actor_id, command_key, draft_id, operation_type, expected_revision, request_fingerprint, status, created_at, updated_at)
                    VALUES (?, 'wf28-cmd-1', ?, 'PATCH', 1, 'fp-cmd-1', 'COMPLETED', now(), now())
                    """, legacyUserId, draftId);

            // Invalid workflow_type must still be rejected by V89 CHECK constraint
            assertThatThrownBy(() -> jdbc.update("""
                    INSERT INTO fitness.ai_workflow_drafts
                        (id, workflow_type, conversation_id, actor_id, actor_role, subject_id, coaching_mode,
                         current_revision, status, creation_operation_key, created_at, updated_at)
                    VALUES (?, 'UNKNOWN_TYPE', ?, ?, 'STUDENT', ?, 'SELF_DIRECTED',
                            1, 'NEEDS_INPUT', 'wf28-bad-op', now(), now())
                    """, UUID.randomUUID(), convId, legacyUserId, legacyUserId))
                    .isInstanceOf(Exception.class);
        }
    }
}
