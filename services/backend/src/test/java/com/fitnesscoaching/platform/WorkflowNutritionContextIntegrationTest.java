package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowNutritionContextBuilder;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.AllergyStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK, properties = {
        "ai.agent.enabled=true",
        "ai.service.mode=simulated",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
@ActiveProfiles("test")
class WorkflowNutritionContextIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf25_nutrition_context_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void dbProps(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
        registry.add("spring.datasource.hikari.connection-init-sql", () -> "SET search_path TO fitness, public;");
    }

    @Autowired
    private WorkflowNutritionContextBuilder nutritionContextBuilder;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void buildsNutritionContextWithAuthorizationTargetHistoryAndErasureGuards() {
        UUID studentId = seedUser("STUDENT");
        UUID trainerAllowedId = seedUser("TRAINER");
        UUID trainerDeniedId = seedUser("TRAINER");

        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                  (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '10 days',
                        clock_timestamp() - interval '10 days', clock_timestamp() - interval '10 days')
                """, relId, studentId, trainerAllowedId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                  (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '10 days', ?)
                """, UUID.randomUUID(), studentId, relId, trainerAllowedId, studentId);

        // Grant trainerAllowedId ONLY NUTRITION_GOAL (no NUTRITION_LOGS)
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                  (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, history_from, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'NUTRITION_GOAL'::fitness.data_scope_code, 'ALLOW', 'VIEW'::fitness.data_access_level,
                        clock_timestamp() - interval '30 days', clock_timestamp() - interval '10 days', ?)
                """, UUID.randomUUID(), relId, studentId, trainerAllowedId, studentId);

        // Seed active nutrition goal, version, daily target, and 1 day of COMPLETE intake log
        UUID nGoalId = UUID.randomUUID();
        UUID nVerId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_types(code, name)
                VALUES ('GENERAL_HEALTH', 'General Health') ON CONFLICT(code) DO NOTHING
                """);
        Integer goalTypeId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrition_goal_types WHERE code = 'GENERAL_HEALTH'", Integer.class);
        Integer kcalNutrientId = jdbcTemplate.queryForObject(
                "SELECT id FROM fitness.nutrients WHERE code = 'B07_ENERGY_KCAL'", Integer.class);
        Integer kcalUnitId = jdbcTemplate.queryForObject(
                "SELECT default_unit_id FROM fitness.nutrients WHERE id = ?", Integer.class, kcalNutrientId);

        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goals (id, student_id, title, status, calendar_timezone, strategy_managed, created_by)
                VALUES (?, ?, 'Fat Loss Target', 'DRAFT'::fitness.lifecycle_status, 'Asia/Ho_Chi_Minh', true, ?)
                """, nGoalId, studentId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id, nutrition_goal_id, version_number, nutrition_goal_type_id, effective_from, calendar_timezone, created_by)
                VALUES (?, ?, 1, ?, CURRENT_DATE - 5, 'Asia/Ho_Chi_Minh', ?)
                """, nVerId, nGoalId, goalTypeId, studentId);
        jdbcTemplate.update("""
                INSERT INTO fitness.daily_nutrition_targets (nutrition_goal_version_id, nutrient_id, unit_id, day_type, target_amount)
                VALUES (?, ?, ?, 'DEFAULT', ?)
                """, nVerId, kcalNutrientId, kcalUnitId, new BigDecimal("2050"));
        jdbcTemplate.update("""
                UPDATE fitness.nutrition_goal_versions
                SET locked_at = clock_timestamp(), locked_by = ?, lock_reason = 'APPROVED'
                WHERE id = ?
                """, studentId, nVerId);
        jdbcTemplate.update("""
                UPDATE fitness.nutrition_goals SET status = 'ACTIVE'::fitness.lifecycle_status WHERE id = ?
                """, nGoalId);
        jdbcTemplate.update("""
                INSERT INTO fitness.daily_nutrition_log_status (student_id, log_date, completeness, updated_at)
                VALUES (?, CURRENT_DATE, 'COMPLETE', clock_timestamp())
                ON CONFLICT (student_id, log_date) DO UPDATE SET completeness = 'COMPLETE'
                """, studentId);

        Instant now = Instant.now();
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh",
                now.atZone(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).toLocalDate(), "MONDAY", now);

        // 1. Owner reads target + actual intake + explicit noAllergiesReported
        var ownerEnv = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, tc, null, true, Map.of("noAllergiesReported", true)
        ));
        assertThat(ownerEnv.readiness()).isEqualTo(ReadinessStatus.READY);
        assertThat(ownerEnv.scopeCapabilities().wfO02DecisionStatus()).isEqualTo("DECIDED_L2");
        assertThat(ownerEnv.scopeCapabilities().newTargetProposalEnabled()).isFalse();
        assertThat(ownerEnv.nutritionTarget().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(ownerEnv.nutritionTarget().nutritionGoalId()).isEqualTo(nGoalId);
        assertThat(ownerEnv.nutritionTarget().effectiveTargets()).hasSize(1);
        assertThat(ownerEnv.nutritionHistory().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(ownerEnv.nutritionHistory().completeDaysCount()).isEqualTo(1);
        assertThat(ownerEnv.dietaryProfile().allergyStatus()).isEqualTo(AllergyStatus.NONE_DECLARED_EXPLICITLY);
        assertThat(ownerEnv.sourceWatermarks()).containsKey("nutrition");

        // 2. Authorized Trainer with NUTRITION_GOAL (but without NUTRITION_LOGS) gets target, history=RESTRICTED
        var trainerOk = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                trainerAllowedId, "TRAINER", studentId, tc, null, true, Map.of()
        ));
        assertThat(trainerOk.nutritionTarget().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(trainerOk.nutritionHistory().availability()).isEqualTo(SectionAvailability.RESTRICTED);
        assertThat(trainerOk.bodyMetrics().availability()).isEqualTo(SectionAvailability.RESTRICTED);
        assertThat(trainerOk.bodyMetrics().usableMetrics()).isEmpty();
        assertThat(trainerOk.bodyMetrics().inbodyReportId()).isNull();
        assertThat(trainerOk.dietaryProfile().allergyStatus()).isEqualTo(AllergyStatus.UNKNOWN);

        // 3. Unrelated Trainer denied
        var trainerNo = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                trainerDeniedId, "TRAINER", studentId, tc, null, true, Map.of()
        ));
        assertThat(trainerNo.readiness()).isEqualTo(ReadinessStatus.RESTRICTED);
        assertThat(trainerNo.nutritionTarget().effectiveTargets()).isEmpty();

        // 4. Account deactivation blocks read immediately
        jdbcTemplate.update("UPDATE fitness.users SET status = 'DELETED' WHERE id = ?", studentId);
        var erased = nutritionContextBuilder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, tc, null, true, Map.of()
        ));
        assertThat(erased.readiness()).isEqualTo(ReadinessStatus.RESTRICTED);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.food_log_items", Integer.class)).isZero();
    }

    private UUID seedUser(String role) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF25 User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf25-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        if ("STUDENT".equals(role)) {
            jdbcTemplate.update("""
                    INSERT INTO fitness.student_profiles
                      (user_id, training_experience_level, training_experience_months, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
                    VALUES (?, 'INTERMEDIATE', 12.0, 4, 60, clock_timestamp(), clock_timestamp(), clock_timestamp())
                    """, id);
        } else {
            jdbcTemplate.update("""
                    INSERT INTO fitness.trainer_profiles (user_id, verification_status, created_at, updated_at)
                    VALUES (?, 'VERIFIED', clock_timestamp(), clock_timestamp())
                    """, id);
        }
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = ?
                """, id, id, role);
        return id;
    }
}
