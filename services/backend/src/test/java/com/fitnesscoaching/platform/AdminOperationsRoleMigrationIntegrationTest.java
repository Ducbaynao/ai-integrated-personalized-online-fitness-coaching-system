package com.fitnesscoaching.platform;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.UUID;
import static org.assertj.core.api.Assertions.assertThat;

class AdminOperationsRoleMigrationIntegrationTest {
    @Test
    void stagedUpgradeReconcilesOperationsPermissionWithoutAssigningExistingAccounts() {
        try (var db = new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18")
                .asCompatibleSubstituteFor("postgres")).withDatabaseName("admin_role_staged")) {
            db.start();
            var source = new DriverManagerDataSource(db.getJdbcUrl(), db.getUsername(), db.getPassword());
            migrate(source, "15");
            var jdbc = new JdbcTemplate(source);
            UUID existingAdmin = UUID.randomUUID();
            // Default ADMIN reference data is introduced at V17, after this legacy fixture.
            jdbc.update("INSERT INTO fitness.roles(code,name) VALUES('ADMIN','Existing legacy administrator')");
            jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES(?,?,'fixture-hash','Existing Admin','ACTIVE')", existingAdmin, existingAdmin + "@example.test");
            assertThat(jdbc.update("INSERT INTO fitness.user_roles(user_id,role_id) SELECT ?,id FROM fitness.roles WHERE code='ADMIN'", existingAdmin)).isEqualTo(1);
            // Staged upgrades retain one permission link without relying on a changing checksum.
            migrate(source, "16");
            migrate(source, "16");
            Flyway.configure().dataSource(source).schemas("fitness").defaultSchema("fitness")
                    .target("16").load().validate();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.role_permissions rp JOIN fitness.roles r ON r.id=rp.role_id JOIN fitness.permissions p ON p.id=rp.permission_id WHERE r.code='OPERATIONS_ADMIN' AND p.code='SYSTEM_CONFIG_MANAGE'", Integer.class)).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.user_roles ur JOIN fitness.roles r ON r.id=ur.role_id WHERE r.code='OPERATIONS_ADMIN'", Integer.class)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.user_roles WHERE user_id=?", Integer.class, existingAdmin)).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT version FROM fitness.flyway_schema_history WHERE success AND version IS NOT NULL ORDER BY installed_rank DESC LIMIT 1", String.class)).isEqualTo("16");
        }
    }

    private void migrate(DriverManagerDataSource source, String target) {
        Flyway.configure().dataSource(source).schemas("fitness").defaultSchema("fitness").target(target).load().migrate();
    }
}
