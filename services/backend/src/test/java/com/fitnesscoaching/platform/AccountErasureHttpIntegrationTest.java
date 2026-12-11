package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureWorker;
import com.fitnesscoaching.platform.modules.user.application.service.AccountErasureService;
import com.fitnesscoaching.platform.modules.chat.ChatObjectStorage;
import com.fitnesscoaching.platform.modules.chat.ChatFailure;
import com.fitnesscoaching.platform.modules.auth.domain.TokenHasher;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {"account.erasure.worker-enabled=false", "account.erasure.request-enabled=true",
        "app.scheduling.enabled=false"})
class AccountErasureHttpIntegrationTest {
    static final PostgreSQLContainer<?> pg = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("b08_erasure_http_disposable").withUsername("fitness_app").withPassword("testpass123");
    static { pg.start(); }
    @DynamicPropertySource static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", pg::getJdbcUrl);
        registry.add("spring.datasource.username", pg::getUsername);
        registry.add("spring.datasource.password", pg::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired AccountErasureWorker worker;
    @Autowired AccountErasureService erasure;
    @Autowired AiRunRepository aiRuns;
    @Autowired @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping requestMappings;
    @MockitoBean ChatObjectStorage storage;

    @BeforeEach void isolateDueWorkFromEarlierTestRequests() {
        // The disposable database is shared by methods in this class. A request
        // intentionally left pending by one test must not be claimed by the next.
        jdbc.update("""
                UPDATE fitness.account_erasure_requests
                SET next_attempt_at=clock_timestamp()+interval '1 day'
                WHERE status IN ('REQUESTED','PROCESSING','RETRYABLE','HELD')
                """);
    }

    @Test void disabledAccountRevokesMfaAndStepUpAndFencedCleanupMinimizesOnlyItsProfiles() throws Exception {
        UUID requester = UUID.randomUUID(), counterpart = UUID.randomUUID();
        UUID requesterFactor = UUID.randomUUID(), counterpartFactor = UUID.randomUUID();
        for (UUID user : new UUID[]{requester, counterpart}) {
            jdbc.update("INSERT INTO fitness.users(id,email,password_hash,display_name,status) VALUES (?,?,'hash','Profile','ACTIVE')",
                    user, user + "@example.com");
            jdbc.update("INSERT INTO fitness.student_profiles(user_id,date_of_birth,training_experience_level) VALUES (?,'1990-01-01','BEGINNER')", user);
            jdbc.update("INSERT INTO fitness.trainer_profiles(user_id,public_slug,bio,years_experience,is_accepting_students) VALUES (?,?, 'Private bio',5,true)",
                    user, "profile-" + user);
        }
        for (UUID[] pair : new UUID[][]{{requesterFactor, requester}, {counterpartFactor, counterpart}}) {
            jdbc.update("INSERT INTO fitness.mfa_factors(id,user_id,factor_type,label,status) VALUES (?,?,'TOTP','Private label','ACTIVE')",
                    pair[0], pair[1]);
            jdbc.update("""
                    INSERT INTO fitness.step_up_authentications(user_id,mfa_factor_id,action_code,status,expires_at,ip_address,user_agent)
                    VALUES (?,?,'ACCOUNT_ACTION','VERIFIED',clock_timestamp()+interval '1 hour','127.0.0.1','Private agent')
                    """, pair[1], pair[0]);
        }
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(requester.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.mfa_factors WHERE id=?", String.class, requesterFactor))
                .isEqualTo("REVOKED");
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.step_up_authentications WHERE user_id=?", String.class, requester))
                .isEqualTo("EXPIRED");
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.mfa_factors WHERE id=?", String.class, counterpartFactor))
                .isEqualTo("ACTIVE");
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?", String.class, request))
                .isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("SELECT label FROM fitness.mfa_factors WHERE id=?", String.class, requesterFactor)).isNull();
        assertThat(jdbc.queryForObject("SELECT ip_address::text FROM fitness.step_up_authentications WHERE user_id=?", String.class, requester)).isNull();
        assertThat(jdbc.queryForObject("SELECT date_of_birth FROM fitness.student_profiles WHERE user_id=?", java.sql.Date.class, requester)).isNull();
        assertThat(jdbc.queryForObject("SELECT public_slug FROM fitness.trainer_profiles WHERE user_id=?", String.class, requester)).isNull();
        assertThat(jdbc.queryForObject("SELECT date_of_birth FROM fitness.student_profiles WHERE user_id=?", java.sql.Date.class, counterpart)).isNotNull();
        assertThat(jdbc.queryForObject("SELECT public_slug FROM fitness.trainer_profiles WHERE user_id=?", String.class, counterpart)).isNotNull();
    }

    @Test void fencedOwnerPortsMinimizeOnlyProvenAuthorAndConnectionFields() throws Exception {
        UUID requester = UUID.randomUUID(), other = UUID.randomUUID();
        for (UUID user : new UUID[]{requester, other}) {
            jdbc.update("""
                    INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                    VALUES (?,?,'hash','Owner port test','ACTIVE')
                    """, user, user + "@example.com");
            jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", user);
        }
        jdbc.update("UPDATE fitness.student_profiles SET date_of_birth='1991-01-01' WHERE user_id IN (?,?)",
                requester, other);
        UUID heldFactor = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.mfa_factors(id,user_id,factor_type,label) VALUES (?,?,'TOTP','Held label')",
                heldFactor, requester);
        UUID ownerPlan = UUID.randomUUID(), otherPlan = UUID.randomUUID();
        UUID ownerVersion = UUID.randomUUID(), otherVersion = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownerPlan, requester, ownerVersion},
                {otherPlan, other, otherVersion}}) {
            jdbc.update("""
                    INSERT INTO fitness.workout_plans
                      (id,student_id,name,source,status,created_by,decision_owner_type,decision_owner_id)
                    VALUES (?,?,'Plan','STUDENT','DRAFT',?,'STUDENT',?)
                    """, values[0], values[1], values[1], values[1]);
            jdbc.update("""
                    INSERT INTO fitness.workout_plan_versions
                      (id,workout_plan_id,version_number,change_reason,change_summary,created_by)
                    VALUES (?,?,1,'USER_REASON','private summary',?)
                    """, values[2], values[0], values[1]);
        }
        UUID lockedPlan = UUID.randomUUID(), lockedVersion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_plans
                  (id,student_id,name,source,status,created_by,decision_owner_type,decision_owner_id)
                VALUES (?,?,'Locked plan','STUDENT','DRAFT',?,'STUDENT',?)
                """, lockedPlan, requester, requester, requester);
        jdbc.update("""
                INSERT INTO fitness.workout_plan_versions
                  (id,workout_plan_id,version_number,change_reason,change_summary,created_by,
                   locked_at,lock_reason)
                VALUES (?,?,1,'USER_REASON','locked private summary',?,clock_timestamp(),'APPROVED')
                """, lockedVersion, lockedPlan, requester);
        UUID ownerMeal = UUID.randomUUID(), otherMeal = UUID.randomUUID();
        UUID ownAnalysis = UUID.randomUUID(), otherAnalysis = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownAnalysis, requester}, {otherAnalysis, other}}) {
            jdbc.update("""
                    INSERT INTO fitness.food_analysis_requests(id,student_id,input_type,input_text)
                    VALUES (?,?,'TEXT','private food description')
                    """, values[0], values[1]);
        }
        jdbc.update("""
                INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,title,notes,created_by)
                VALUES (?,?,'BREAKFAST',clock_timestamp(),'my food','my note',?)
                """, ownerMeal, requester, requester);
        jdbc.update("""
                INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,title,notes,created_by)
                VALUES (?,?,'BREAKFAST',clock_timestamp(),'other food','other note',?)
                """, otherMeal, other, other);
        UUID ownPrivateFood = UUID.randomUUID(), otherPrivateFood = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownPrivateFood, requester}, {otherPrivateFood, other}}) {
            jdbc.update("""
                    INSERT INTO fitness.student_private_foods
                      (id,student_id,name,serving_label,energy_kcal_per_serving,protein_g_per_serving)
                    VALUES (?,?,'private recipe','my serving',350,20)
                    """, values[0], values[1]);
        }
        UUID ownNutritionGoal = UUID.randomUUID(), otherNutritionGoal = UUID.randomUUID();
        UUID ownNutritionVersion = UUID.randomUUID(), otherNutritionVersion = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownNutritionGoal, requester, ownNutritionVersion},
                {otherNutritionGoal, other, otherNutritionVersion}}) {
            jdbc.update("""
                    INSERT INTO fitness.nutrition_goals(id,student_id,title,created_by)
                    VALUES (?,?,'Goal',?)
                    """, values[0], values[1], values[1]);
            jdbc.update("""
                    INSERT INTO fitness.nutrition_goal_versions
                      (id,nutrition_goal_id,version_number,effective_from,change_summary,created_by)
                    VALUES (?,?,1,CURRENT_DATE,'private nutrition summary',?)
                    """, values[2], values[0], values[1]);
        }
        UUID lockedNutritionGoal = UUID.randomUUID(), lockedNutritionVersion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.nutrition_goals(id,student_id,title,created_by)
                VALUES (?,?,'Locked goal',?)
                """, lockedNutritionGoal, requester, requester);
        jdbc.update("""
                INSERT INTO fitness.nutrition_goal_versions
                  (id,nutrition_goal_id,version_number,effective_from,change_summary,created_by,
                   locked_at,lock_reason)
                VALUES (?,?,1,CURRENT_DATE,'locked nutrition summary',?,clock_timestamp(),'APPROVED')
                """, lockedNutritionVersion, lockedNutritionGoal, requester);
        String metricCode = "ERASE_WEIGHT_" + requester.toString().substring(0, 8);
        String unitCode = "ERASE_KG_" + requester.toString().substring(0, 8);
        String sourceCode = "ERASE_MANUAL_" + requester.toString().substring(0, 8);
        jdbc.update("""
                INSERT INTO fitness.measurement_units(code,symbol,dimension)
                VALUES (?,'kg','MASS')
                """, unitCode);
        jdbc.update("""
                INSERT INTO fitness.metric_definitions(code,display_name,collection_type,default_unit_id)
                VALUES (?,'Erasure weight','DIRECT',
                    (SELECT id FROM fitness.measurement_units WHERE code=?))
                """, metricCode, unitCode);
        jdbc.update("""
                INSERT INTO fitness.measurement_sources(code,name,source_kind)
                VALUES (?,'Erasure manual','MANUAL')
                """, sourceCode);
        UUID ownMeasurement = UUID.randomUUID(), otherMeasurement = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownMeasurement, requester}, {otherMeasurement, other}}) {
            jdbc.update("""
                    INSERT INTO fitness.measurements
                      (id,student_id,metric_definition_id,numeric_value,unit_id,measured_at,
                       source_id,notes,external_record_id)
                    VALUES (?, ?, (SELECT id FROM fitness.metric_definitions WHERE code=?),
                       75, (SELECT id FROM fitness.measurement_units WHERE code=?),
                       clock_timestamp(),(SELECT id FROM fitness.measurement_sources WHERE code=?),
                       'sensitive note','source-person')
                    """, values[0], values[1], metricCode, unitCode, sourceCode);
        }
        UUID ownBatch = UUID.randomUUID(), otherBatch = UUID.randomUUID();
        UUID ownPhoto = UUID.randomUUID(), otherPhoto = UUID.randomUUID();
        UUID ownMedia = UUID.randomUUID(), otherMedia = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownBatch, requester, ownPhoto, ownMedia},
                {otherBatch, other, otherPhoto, otherMedia}}) {
            jdbc.update("""
                    INSERT INTO fitness.measurement_batches
                      (id,student_id,measured_at,source_id,device_identifier,notes)
                    VALUES (?,?,clock_timestamp(),
                      (SELECT id FROM fitness.measurement_sources WHERE code=?),
                      'private-device','unattributed batch note')
                    """, values[0], values[1], sourceCode);
            jdbc.update("""
                    INSERT INTO fitness.media_files
                      (id,owner_user_id,storage_provider,bucket_name,object_key,
                       content_type,size_bytes,media_purpose)
                    VALUES (?,?,'S3','disposable',?,'image/png',1,'PROGRESS_PHOTO')
                    """, values[3], values[1], "progress/" + values[3]);
            jdbc.update("""
                    INSERT INTO fitness.progress_photos
                      (id,student_id,media_id,taken_at,weight_at_time,weight_unit_id,notes)
                    VALUES (?,?,?,clock_timestamp(),75,
                      (SELECT id FROM fitness.measurement_units WHERE code=?),
                      'unattributed photo note')
                    """, values[2], values[1], values[3], unitCode);
        }
        jdbc.update("""
                INSERT INTO fitness.integration_providers(code,name,provider_type)
                VALUES (?,'Owner port fixture','WEARABLE')
                """, "ERASURE_" + requester.toString().substring(0, 12));
        Integer provider = jdbc.queryForObject("SELECT id FROM fitness.integration_providers WHERE code=?",
                Integer.class, "ERASURE_" + requester.toString().substring(0, 12));
        UUID ownerConnection = UUID.randomUUID(), otherConnection = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownerConnection, requester}, {otherConnection, other}}) {
            jdbc.update("""
                    INSERT INTO fitness.integration_connections
                      (id,user_id,provider_id,external_account_id,encrypted_credentials_ref,granted_scopes)
                    VALUES (?,?,?,'external','secret-ref',ARRAY['read']::text[])
                    """, values[0], values[1], provider);
        }
        UUID ownRaw = UUID.randomUUID(), otherRaw = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownRaw, ownerConnection}, {otherRaw, otherConnection}}) {
            UUID batch = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.ingestion_batches(id,connection_id,source_id)
                    VALUES (?,?,(SELECT id FROM fitness.measurement_sources WHERE code=?))
                    """, batch, values[1], sourceCode);
            jdbc.update("""
                    INSERT INTO fitness.raw_ingestion_records
                      (id,batch_id,external_record_id,payload,payload_hash,error_message)
                    VALUES (?,?,'private-record','{"weight":75}'::jsonb,?,'private error')
                    """, values[0], batch, values[0].toString());
        }
        UUID ownAiRun = UUID.randomUUID(), otherAiRun = UUID.randomUUID();
        for (UUID[] values : new UUID[][]{{ownAiRun, requester}, {otherAiRun, other}}) {
            jdbc.update("""
                    INSERT INTO fitness.ai_runs(id,requested_by,student_id,request_type,input_payload)
                    VALUES (?,?,?,'F01_GENERAL_KNOWLEDGE','{"private":"subject text"}'::jsonb)
                    """, values[0], values[1], values[1]);
        }

        String body = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(requester.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(body).get("id").asText());
        var visibleAiRuns = aiRuns.findRuns(0, 100, null, "F01_GENERAL_KNOWLEDGE");
        assertThat(visibleAiRuns).extracting(com.fitnesscoaching.platform.modules.ai.domain.AiRun::id)
                .contains(otherAiRun).doesNotContain(ownAiRun);
        // A stale/non-owner lease cannot invoke any owner port.
        assertThat(erasure.minimizeCurrentScope(request, requester, UUID.randomUUID())).isNull();
        UUID expiredLease = UUID.randomUUID();
        jdbc.update("""
                UPDATE fitness.account_erasure_requests
                SET lease_token=?,lease_expires_at=clock_timestamp()-interval '1 second'
                WHERE id=?
                """, expiredLease, request);
        assertThat(erasure.minimizeCurrentScope(request, requester, expiredLease)).isNull();
        assertThat(jdbc.queryForObject("SELECT label FROM fitness.mfa_factors WHERE id=?", String.class, heldFactor))
                .isEqualTo("Held label");
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.workout_plan_versions WHERE id=?",
                String.class, ownerVersion)).isEqualTo("private summary");
        jdbc.update("""
                INSERT INTO fitness.account_erasure_holds(request_id,case_id,legal_basis,scope,
                    approved_by,next_review_at)
                VALUES (?,'owner-port-hold','test evidence','ALL',?,clock_timestamp()+interval '29 days')
                """, request, requester);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("HELD");
        assertThat(jdbc.queryForObject("SELECT date_of_birth FROM fitness.student_profiles WHERE user_id=?",
                java.sql.Date.class, requester)).isNotNull();
        assertThat(jdbc.queryForObject("SELECT label FROM fitness.mfa_factors WHERE id=?", String.class, heldFactor))
                .isEqualTo("Held label");
        assertThat(jdbc.queryForObject("SELECT title FROM fitness.meals WHERE id=?",
                String.class, ownerMeal)).isEqualTo("my food");
        assertThat(jdbc.queryForObject("SELECT input_text FROM fitness.food_analysis_requests WHERE id=?",
                String.class, ownAnalysis)).isEqualTo("private food description");
        assertThat(jdbc.queryForObject("SELECT payload::text FROM fitness.raw_ingestion_records WHERE id=?",
                String.class, ownRaw)).contains("weight");
        assertThat(jdbc.queryForObject("SELECT weight_at_time FROM fitness.progress_photos WHERE id=?",
                java.math.BigDecimal.class, ownPhoto)).isEqualByComparingTo("75");
        assertThat(jdbc.queryForObject("SELECT device_identifier FROM fitness.measurement_batches WHERE id=?",
                String.class, ownBatch)).isEqualTo("private-device");
        jdbc.update("""
                UPDATE fitness.account_erasure_holds SET released_at=clock_timestamp(),released_by=?
                WHERE request_id=? AND case_id='owner-port-hold'
                """, requester, request);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("SELECT date_of_birth FROM fitness.student_profiles WHERE user_id=?",
                java.sql.Date.class, requester)).isNull();
        assertThat(jdbc.queryForObject("SELECT date_of_birth FROM fitness.student_profiles WHERE user_id=?",
                java.sql.Date.class, other)).isNotNull();
        assertThat(jdbc.queryForObject("SELECT label FROM fitness.mfa_factors WHERE id=?", String.class, heldFactor))
                .isNull();
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.workout_plan_versions WHERE id=?",
                String.class, ownerVersion)).isNull();
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.workout_plan_versions WHERE id=?",
                String.class, otherVersion)).isEqualTo("private summary");
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.workout_plan_versions WHERE id=?",
                String.class, lockedVersion)).isEqualTo("locked private summary");
        assertThat(jdbc.queryForObject("SELECT title FROM fitness.meals WHERE id=?",
                String.class, ownerMeal)).isNull();
        assertThat(jdbc.queryForObject("SELECT input_text FROM fitness.food_analysis_requests WHERE id=?",
                String.class, ownAnalysis)).isEqualTo("ERASED");
        assertThat(jdbc.queryForObject("SELECT input_text FROM fitness.food_analysis_requests WHERE id=?",
                String.class, otherAnalysis)).isEqualTo("private food description");
        assertThat(jdbc.queryForObject("SELECT payload::text FROM fitness.raw_ingestion_records WHERE id=?",
                String.class, ownRaw)).isEqualTo("{}");
        assertThat(jdbc.queryForObject("SELECT external_record_id FROM fitness.raw_ingestion_records WHERE id=?",
                String.class, ownRaw)).isNull();
        assertThat(jdbc.queryForObject("SELECT payload::text FROM fitness.raw_ingestion_records WHERE id=?",
                String.class, otherRaw)).contains("weight");
        assertThat(jdbc.queryForObject("SELECT title FROM fitness.meals WHERE id=?",
                String.class, otherMeal)).isEqualTo("other food");
        assertThat(jdbc.queryForObject("SELECT name FROM fitness.student_private_foods WHERE id=?",
                String.class, ownPrivateFood)).isEqualTo("ERASED");
        assertThat(jdbc.queryForObject("SELECT serving_label FROM fitness.student_private_foods WHERE id=?",
                String.class, ownPrivateFood)).isEqualTo("ERASED");
        assertThat(jdbc.queryForObject("SELECT energy_kcal_per_serving FROM fitness.student_private_foods WHERE id=?",
                java.math.BigDecimal.class, ownPrivateFood)).isNull();
        assertThat(jdbc.queryForObject("SELECT protein_g_per_serving FROM fitness.student_private_foods WHERE id=?",
                java.math.BigDecimal.class, ownPrivateFood)).isNull();
        assertThat(jdbc.queryForObject("SELECT archived_at FROM fitness.student_private_foods WHERE id=?",
                java.sql.Timestamp.class, ownPrivateFood)).isNotNull();
        assertThat(jdbc.queryForObject("SELECT name FROM fitness.student_private_foods WHERE id=?",
                String.class, otherPrivateFood)).isEqualTo("private recipe");
        assertThat(jdbc.queryForObject("SELECT energy_kcal_per_serving FROM fitness.student_private_foods WHERE id=?",
                java.math.BigDecimal.class, otherPrivateFood)).isEqualByComparingTo("350");
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.nutrition_goal_versions WHERE id=?",
                String.class, ownNutritionVersion)).isNull();
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.nutrition_goal_versions WHERE id=?",
                String.class, otherNutritionVersion)).isEqualTo("private nutrition summary");
        assertThat(jdbc.queryForObject("SELECT change_summary FROM fitness.nutrition_goal_versions WHERE id=?",
                String.class, lockedNutritionVersion)).isEqualTo("locked nutrition summary");
        assertThat(jdbc.queryForObject("SELECT numeric_value FROM fitness.measurements WHERE id=?",
                java.math.BigDecimal.class, ownMeasurement)).isNull();
        assertThat(jdbc.queryForObject("SELECT erasure_request_id FROM fitness.measurements WHERE id=?",
                UUID.class, ownMeasurement)).isEqualTo(request);
        assertThat(jdbc.queryForObject("SELECT notes FROM fitness.measurements WHERE id=?",
                String.class, ownMeasurement)).isNull();
        assertThat(jdbc.queryForObject("SELECT numeric_value FROM fitness.measurements WHERE id=?",
                java.math.BigDecimal.class, otherMeasurement)).isEqualByComparingTo("75");
        assertThat(jdbc.queryForObject("SELECT weight_at_time FROM fitness.progress_photos WHERE id=?",
                java.math.BigDecimal.class, ownPhoto)).isNull();
        assertThat(jdbc.queryForObject("SELECT weight_unit_id FROM fitness.progress_photos WHERE id=?",
                Short.class, ownPhoto)).isNull();
        assertThat(jdbc.queryForObject("SELECT device_identifier FROM fitness.measurement_batches WHERE id=?",
                String.class, ownBatch)).isNull();
        assertThat(jdbc.queryForObject("SELECT weight_at_time FROM fitness.progress_photos WHERE id=?",
                java.math.BigDecimal.class, otherPhoto)).isEqualByComparingTo("75");
        assertThat(jdbc.queryForObject("SELECT device_identifier FROM fitness.measurement_batches WHERE id=?",
                String.class, otherBatch)).isEqualTo("private-device");
        assertThat(jdbc.queryForObject("SELECT notes FROM fitness.progress_photos WHERE id=?",
                String.class, ownPhoto)).isEqualTo("unattributed photo note");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?",
                Integer.class, request, ownMedia)).isZero();
        assertThat(jdbc.queryForObject("SELECT encrypted_credentials_ref FROM fitness.integration_connections WHERE id=?",
                String.class, ownerConnection)).isNull();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.integration_connections WHERE id=?",
                String.class, ownerConnection)).isEqualTo("REVOKED");
        assertThat(jdbc.queryForObject("SELECT encrypted_credentials_ref FROM fitness.integration_connections WHERE id=?",
                String.class, otherConnection)).isEqualTo("secret-ref");
        assertThat(jdbc.queryForObject("SELECT active_cleaned_at FROM fitness.account_erasure_requests WHERE id=?",
                java.sql.Timestamp.class, request)).isNull();
        assertThat(erasure.minimizeCurrentScope(request, requester, UUID.randomUUID())).isNull();
    }

    @Test void noExistingAdminHasHoldMutationRouteOrPermission() {
        assertThat(requestMappings.getHandlerMethods().keySet().stream()
                .flatMap(mapping -> mapping.getPatternValues().stream())
                .filter(path -> path.contains("account-erasure") && path.contains("hold")))
                .isEmpty();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.permissions
                WHERE code LIKE 'ACCOUNT_ERASURE%HOLD%'
                """, Integer.class)).isZero();
    }

    @Test void requestCutsOffAccountAndRawPushAndStatusIsCapabilityScoped() throws Exception {
        UUID user = UUID.randomUUID(), device = UUID.randomUUID(), command = UUID.randomUUID();
        String statusKey = newStatusKey();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Student','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.push_devices(user_id,device_key,expo_token)
                VALUES (?,?,'ExpoPushToken[erasure-test]')
                """, user, device);
        String refresh = "erasure-refresh-" + UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.refresh_tokens(user_id,token_hash,issued_at,expires_at)
                VALUES (?,?,clock_timestamp(),clock_timestamp()+interval '1 day')
                """, user, TokenHasher.sha256Hex(refresh));
        jdbc.update("""
                INSERT INTO fitness.audit_logs(actor_user_id,action,target_type,target_id,before_data)
                VALUES (?,'PROFILE_EDIT','USER',?,?::jsonb)
                """, user, user, "{\"email\":\"" + user + "@example.com\"}");
        jdbc.update("""
                INSERT INTO fitness.security_events(user_id,event_type,details)
                VALUES (?,'LOGIN_SUCCESS',?::jsonb)
                """, user, "{\"subject\":\"" + user + "\"}");
        Long auditId = jdbc.queryForObject("""
                SELECT id FROM fitness.audit_logs WHERE actor_user_id=? AND target_id=?
                ORDER BY id DESC LIMIT 1
                """, Long.class, user, user);
        String priorAuditHash = jdbc.queryForObject("""
                SELECT encode(fitness.digest(to_jsonb(a)::text,'sha256'),'hex')
                FROM fitness.audit_logs a WHERE id=?
                """, String.class, auditId);
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + command + "\",\"statusKey\":\"" + statusKey + "\"}"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("REQUESTED"))
                .andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.users WHERE id=?", String.class, user))
                .isEqualTo("DISABLED");
        assertThat(jdbc.queryForObject("SELECT expo_token FROM fitness.push_devices WHERE user_id=?",
                String.class, user)).startsWith("revoked:");
        assertThat(jdbc.queryForObject("""
                SELECT revoke_reason FROM fitness.refresh_tokens WHERE user_id=?
                """, String.class, user)).isEqualTo("ACCOUNT_ERASURE");
        mvc.perform(post("/api/v1/auth/token-refreshes").contentType("application/json")
                        .content("{\"refreshToken\":\"" + refresh + "\"}"))
                .andExpect(status().isUnauthorized());
        byte[] wrongBytes = new byte[32];
        java.util.Arrays.fill(wrongBytes, (byte) 1);
        mvc.perform(get("/api/v1/account-erasure-requests/{id}", request)
                        .header("X-Erasure-Status-Key", Base64.getUrlEncoder().withoutPadding().encodeToString(wrongBytes)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/account-erasure-requests/{id}", request)
                        .header("X-Erasure-Status-Key", statusKey))
                .andExpect(status().isOk()).andExpect(jsonPath("$.backupState").value("BACKUP_UNVERIFIED"));
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("SELECT email::text FROM fitness.users WHERE id=?",
                String.class, user)).startsWith("erased-");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.audit_logs WHERE actor_user_id=? OR target_id=?",
                Integer.class, user, user)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.security_events WHERE user_id=?",
                Integer.class, user)).isZero();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_audit_redactions WHERE request_id=?
                """, Integer.class, request)).isGreaterThanOrEqualTo(3);
        assertThat(jdbc.queryForObject("""
                SELECT prior_sha256 FROM fitness.account_erasure_audit_redactions
                WHERE request_id=? AND source_table='audit_logs' AND source_id=?
                """, String.class, request, auditId.toString()).trim()).isEqualTo(priorAuditHash);
        assertThat(jdbc.queryForObject("SELECT before_data FROM fitness.audit_logs WHERE id=?",
                String.class, auditId)).isNull();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.security_events
                WHERE user_id IS NULL AND event_type='LOGIN_SUCCESS' AND details<>'{}'::jsonb
                """, Integer.class)).isZero();
        assertThatThrownBy(() -> jdbc.update("""
                UPDATE fitness.audit_logs SET metadata='{}'::jsonb WHERE action='PROFILE_EDIT' AND target_type='USER'
                """)).isInstanceOf(org.springframework.dao.DataAccessException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.account_erasure_events WHERE request_id=?",
                Integer.class, request)).isGreaterThanOrEqualTo(2);
    }

    @Test void erasurePreservesAnInFlightPushOutcomeUntilItCanBeMinimized() throws Exception {
        UUID user = UUID.randomUUID(), notification = UUID.randomUUID();
        UUID claim = UUID.randomUUID(), command = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Student','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.notifications(id,recipient_user_id,event_type,title,body)
                VALUES (?,?,'CHAT_MESSAGE','Bạn có tin nhắn mới','Bạn có tin nhắn mới')
                """, notification, user);
        UUID device = jdbc.queryForObject("""
                INSERT INTO fitness.push_devices(user_id,device_key,expo_token)
                VALUES (?,?,'ExpoPushToken[erasure-inflight]') RETURNING id
                """, UUID.class, user, UUID.randomUUID());
        UUID attempt = jdbc.queryForObject("""
                INSERT INTO fitness.push_delivery_attempts
                    (notification_id,device_id,category,status,claim_token,lease_expires_at,
                     send_attempt_count,attempted_at)
                VALUES (?,?,'CHAT','SENDING',?,clock_timestamp()+interval '5 minutes',1,clock_timestamp())
                RETURNING id
                """, UUID.class, notification, device, claim);

        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + command + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.push_delivery_attempts WHERE id=?",
                String.class, attempt)).isEqualTo("SENDING");
        assertThat(jdbc.queryForObject("SELECT expo_token FROM fitness.push_devices WHERE id=?",
                String.class, device)).startsWith("revoked:");
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("RETRYABLE");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.account_erasure_push_diagnostics WHERE request_id=?",
                Integer.class, request)).isZero();

        // The already-started provider call can still record its ticket. It is
        // not evidence of device delivery, and the worker may then minimize it.
        jdbc.update("""
                UPDATE fitness.push_delivery_attempts
                SET status='TICKET_ACCEPTED',expo_ticket_id='ticket-before-erasure',
                    claim_token=NULL,lease_expires_at=NULL
                WHERE id=? AND claim_token=?
                """, attempt, claim);
        UUID receiptClaim = UUID.randomUUID();
        jdbc.update("""
                UPDATE fitness.push_delivery_attempts
                SET status='CHECKING_RECEIPT',claim_token=?,
                    lease_expires_at=clock_timestamp()+interval '5 minutes'
                WHERE id=? AND status='TICKET_ACCEPTED'
                """, receiptClaim, attempt);
        jdbc.update("""
                UPDATE fitness.account_erasure_requests
                SET next_attempt_at=clock_timestamp()-interval '1 second'
                WHERE id=?
                """, request);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("RETRYABLE");
        jdbc.update("""
                UPDATE fitness.push_delivery_attempts
                SET status='PROVIDER_ACCEPTED',provider_accepted_at=clock_timestamp(),
                    claim_token=NULL,lease_expires_at=NULL
                WHERE id=? AND claim_token=?
                """, attempt, receiptClaim);
        jdbc.update("""
                UPDATE fitness.account_erasure_requests
                SET next_attempt_at=clock_timestamp()-interval '1 second'
                WHERE id=?
                """, request);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("""
                SELECT final_status FROM fitness.account_erasure_push_diagnostics
                WHERE source_attempt_id=?
                """, String.class, attempt)).isEqualTo("PROVIDER_ACCEPTED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.push_delivery_attempts WHERE id=?",
                Integer.class, attempt)).isZero();
    }

    @Test void legacyChatProvidersAreConcealedAndRetainedForObjectReview() throws Exception {
        UUID user = UUID.randomUUID(), conversation = UUID.randomUUID(), message = UUID.randomUUID();
        UUID unsupported = UUID.randomUUID(), unknownBucket = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Legacy Sender','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.conversations(id,conversation_type,created_by)
                VALUES (?,'SUPPORT',?)
                """, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type)
                VALUES (?,?,?,'IMAGE')
                """, message, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'LEGACY_STORE','legacy-bucket','legacy/known','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, unsupported, user);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'LEGACY_STORE',NULL,'legacy/unknown','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, unknownBucket, user);
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)",
                message, unsupported);
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)",
                message, unknownBucket);

        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(response).get("id").asText());
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, unsupported)).isEqualTo("STORAGE_REVIEW_REQUIRED");
        assertThat(jdbc.queryForObject("""
                SELECT last_error_code FROM fitness.account_erasure_objects
                WHERE request_id=? AND media_id=?
                """, String.class, request, unsupported)).isEqualTo("STORAGE_PROVIDER_UNSUPPORTED");
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, unknownBucket)).isEqualTo("OWNER_REVIEW_REQUIRED");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.media_files WHERE id IN (?,?) AND deleted_at IS NOT NULL
                """, Integer.class, unsupported, unknownBucket)).isEqualTo(2);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_requests WHERE id=?
                """, String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("""
                SELECT last_error_code FROM fitness.account_erasure_requests WHERE id=?
                """, String.class, request)).isEqualTo("STORAGE_PROVIDER_UNSUPPORTED");
        assertThat(jdbc.queryForObject("SELECT sender_id FROM fitness.messages WHERE id=?",
                UUID.class, message)).isEqualTo(user);
        assertThat(jdbc.queryForObject("SELECT display_name FROM fitness.users WHERE id=?",
                String.class, user)).isEqualTo("Legacy Sender");
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.never())
                .deleteAndVerify(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());
    }

    @Test void chatMediaAlsoLinkedToProgressPhotoCannotBeVerifiedAsChatOwned() throws Exception {
        UUID user = UUID.randomUUID(), conversation = UUID.randomUUID();
        UUID message = UUID.randomUUID(), media = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Shared media Student','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", user);
        jdbc.update("""
                INSERT INTO fitness.conversations(id,conversation_type,created_by)
                VALUES (?,'SUPPORT',?)
                """, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type)
                VALUES (?,?,?,'IMAGE')
                """, message, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3','disposable','shared/progress','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, media, user);
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)", message, media);
        jdbc.update("""
                INSERT INTO fitness.progress_photos(student_id,media_id,taken_at)
                VALUES (?,?,clock_timestamp())
                """, user, media);
        String body = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(body).get("id").asText());
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, media)).isEqualTo("OWNER_REVIEW_REQUIRED");
        assertThat(jdbc.queryForObject("SELECT deleted_at FROM fitness.media_files WHERE id=?",
                java.sql.Timestamp.class, media)).isNotNull();
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.never())
                .deleteAndVerify(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());
    }

    @Test void chatOnlyMediaWithKnownForeignKeysRemainsClaimable() throws Exception {
        UUID user = UUID.randomUUID(), conversation = UUID.randomUUID();
        UUID message = UUID.randomUUID(), media = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Chat only Student','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("INSERT INTO fitness.conversations(id,conversation_type,created_by) VALUES (?,'SUPPORT',?)",
                conversation, user);
        jdbc.update("""
                INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type)
                VALUES (?,?,?,'IMAGE')
                """, message, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3','disposable','chat/only','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, media, user);
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)", message, media);
        List<String> actualFkTables = jdbc.queryForList("""
                SELECT c.relname
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE con.contype='f'
                  AND con.confrelid='fitness.media_files'::regclass
                  AND n.nspname='fitness'
                ORDER BY c.relname
                """, String.class);
        assertThat(actualFkTables).containsExactlyInAnyOrder(
                "account_erasure_objects",
                "ai_conversation_contexts",
                "ai_conversation_turns",
                "exercise_media",
                "food_analysis_requests",
                "message_attachments",
                "pose_analysis_sessions",
                "pose_keypoint_artifacts",
                "progress_photos",
                "trainer_certificates",
                "trainer_identity_upload_sessions",
                "trainer_verification_documents",
                "user_report_attachments",
                "users"
        );
        String body = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(responseId(body)).get("id").asText());
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, media)).isEqualTo("PENDING");
    }

    private static String responseId(String body) {
        return body;
    }

    @Test void objectFailureRemainsRetryableAndTwoWorkersCannotClaimSameRequest() throws Exception {
        UUID user = UUID.randomUUID(), media = UUID.randomUUID(), command = UUID.randomUUID();
        String statusKey = newStatusKey();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Student','ACTIVE')
                """, user, user + "@example.com");
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + command + "\",\"statusKey\":\"" + statusKey + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                   content_type,size_bytes,media_purpose,visibility,scan_status,deleted_at)
                VALUES (?,?,'S3','disposable','erasure/test','image/png',1,'CHAT_ATTACHMENT','PRIVATE','CLEAN',clock_timestamp())
                """, media, user);
        jdbc.update("""
                INSERT INTO fitness.account_erasure_objects(request_id,media_id,bucket_name,object_key)
                VALUES (?,?,'disposable','erasure/test')
                """, request, media);
        doThrow(new IllegalStateException("disposable S3 unavailable"))
                .doNothing().when(storage).deleteAndVerify("disposable", "erasure/test");
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("RETRYABLE");
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_objects WHERE request_id=?",
                String.class, request)).isEqualTo("RETRYABLE");
        jdbc.update("UPDATE fitness.account_erasure_requests SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE id=?", request);
        jdbc.update("UPDATE fitness.account_erasure_objects SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE request_id=?", request);
        CountDownLatch inS3 = new CountDownLatch(1), releaseS3 = new CountDownLatch(1);
        doAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            inS3.countDown();
            assertThat(releaseS3.await(10, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(storage).deleteAndVerify("disposable", "erasure/test");
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var winner = pool.submit(worker::processOne);
            assertThat(inS3.await(10, TimeUnit.SECONDS)).isTrue();
            assertThat(worker.processOne()).isFalse();
            releaseS3.countDown();
            assertThat(winner.get(10, TimeUnit.SECONDS)).isTrue();
        }
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_objects WHERE request_id=?",
                String.class, request)).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
    }

    @Test void unverifiedStorageTopologyNeverMarksObjectVerifiedOrAccountCleaned() throws Exception {
        UUID user = UUID.randomUUID(), media = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Student','ACTIVE')
                """, user, user + "@example.com");
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(response).get("id").asText());
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status,deleted_at)
                VALUES (?,?,'S3','disposable','erasure/topology','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN',clock_timestamp())
                """, media, user);
        jdbc.update("""
                INSERT INTO fitness.account_erasure_objects(request_id,media_id,bucket_name,object_key)
                VALUES (?,?,'disposable','erasure/topology')
                """, request, media);
        doThrow(new ChatFailure("CHAT_ATTACHMENT_ERASURE_TOPOLOGY_UNVERIFIED", 503))
                .when(storage).deleteAndVerify("disposable", "erasure/topology");

        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=?
                """, String.class, request)).isEqualTo("STORAGE_REVIEW_REQUIRED");
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_requests WHERE id=?
                """, String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("""
                SELECT active_cleaned_at FROM fitness.account_erasure_requests WHERE id=?
                """, java.sql.Timestamp.class, request)).isNull();
    }

    @Test void existingHoldDefersAllCleanupAndReleaseCanResumeWithoutChangingAccountCutoff() throws Exception {
        UUID user = UUID.randomUUID();
        String statusKey = newStatusKey();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Held Student','ACTIVE')
                """, user, user + "@example.com");
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + statusKey + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        UUID hold = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.account_erasure_holds(id,request_id,case_id,legal_basis,scope,
                    approved_by,next_review_at)
                VALUES (?,?,'test-case','test evidence','ALL',?,clock_timestamp()+interval '29 days')
                """, hold, request, user);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("HELD");
        assertThat(jdbc.queryForObject("SELECT display_name FROM fitness.users WHERE id=?",
                String.class, user)).isEqualTo("Held Student");
        mvc.perform(get("/api/v1/account-erasure-requests/{id}", request)
                        .header("X-Erasure-Status-Key", statusKey))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("HELD"));
        // Test-only DB release: there is intentionally no product endpoint or ADMIN permission yet.
        jdbc.update("""
                UPDATE fitness.account_erasure_holds SET released_at=clock_timestamp(),released_by=? WHERE id=?
                """, user, hold);
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
    }

    @Test void holdCommittedDuringLastObjectDeleteStopsFinalMinimization() throws Exception {
        UUID user = UUID.randomUUID(), media = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Held Student','ACTIVE')
                """, user, user + "@example.com");
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(response).get("id").asText());
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status,deleted_at)
                VALUES (?,?,'S3','disposable','erasure/hold-race','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN',clock_timestamp())
                """, media, user);
        jdbc.update("""
                INSERT INTO fitness.account_erasure_objects(request_id,media_id,bucket_name,object_key)
                VALUES (?,?,'disposable','erasure/hold-race')
                """, request, media);
        // This is the request's only object: after S3 returns there is no next
        // object to claim, so the worker must check the hold before minimization.
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_objects WHERE request_id=?
                """, Integer.class, request)).isEqualTo(1);
        CountDownLatch inS3 = new CountDownLatch(1), releaseS3 = new CountDownLatch(1);
        doAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            inS3.countDown();
            assertThat(releaseS3.await(10, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(storage).deleteAndVerify("disposable", "erasure/hold-race");
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var running = pool.submit(worker::processOne);
            assertThat(inS3.await(10, TimeUnit.SECONDS)).isTrue();
            jdbc.update("""
                    INSERT INTO fitness.account_erasure_holds(request_id,case_id,legal_basis,scope,
                        approved_by,next_review_at)
                    VALUES (?,'test-mid-call','test evidence','ALL',?,clock_timestamp()+interval '29 days')
                    """, request, user);
            assertThat(jdbc.queryForObject("""
                    SELECT count(*) FROM fitness.account_erasure_holds
                    WHERE request_id=? AND released_at IS NULL
                    """, Integer.class, request)).isEqualTo(1);
            assertThat(jdbc.queryForObject("""
                    SELECT status FROM fitness.account_erasure_objects WHERE request_id=?
                    """, String.class, request)).isEqualTo("CLAIMED");
            releaseS3.countDown();
            assertThat(running.get(10, TimeUnit.SECONDS)).isTrue();
        }
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_requests WHERE id=?
                """, String.class, request)).isEqualTo("HELD");
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=?
                """, String.class, request)).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("""
                SELECT display_name FROM fitness.users WHERE id=?
                """, String.class, user)).isEqualTo("Held Student");
        assertThat(jdbc.queryForObject("""
                SELECT active_cleaned_at FROM fitness.account_erasure_requests WHERE id=?
                """, java.sql.Timestamp.class, request)).isNull();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_events
                WHERE request_id=? AND event_type='ACCOUNT_CHAT_NOTIFICATION_MINIMIZED'
                """, Integer.class, request)).isZero();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_events
                WHERE request_id=? AND event_type='OBJECT_VERIFIED'
                """, Integer.class, request)).isEqualTo(1);
    }

    @Test void expiredWorkerAndObjectClaimsRecoverWithoutTreatingTheObjectAsDeleted() throws Exception {
        UUID user = UUID.randomUUID(), media = UUID.randomUUID();
        String statusKey = newStatusKey();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Student','ACTIVE')
                """, user, user + "@example.com");
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + statusKey + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                   content_type,size_bytes,media_purpose,visibility,scan_status,deleted_at)
                VALUES (?,?,'S3','disposable','erasure/crashed','image/png',1,'CHAT_ATTACHMENT','PRIVATE','CLEAN',clock_timestamp())
                """, media, user);
        jdbc.update("""
                INSERT INTO fitness.account_erasure_objects(request_id,media_id,bucket_name,object_key,
                    status,claim_token,lease_expires_at,attempt_count)
                VALUES (?,?,'disposable','erasure/crashed','CLAIMED',?,clock_timestamp()-interval '1 second',1)
                """, request, media, UUID.randomUUID());
        jdbc.update("""
                UPDATE fitness.account_erasure_requests SET status='PROCESSING',lease_token=?,
                    lease_expires_at=clock_timestamp()-interval '1 second',attempt_count=1 WHERE id=?
                """, UUID.randomUUID(), request);

        assertThat(worker.processOne()).isTrue();
        org.mockito.Mockito.verify(storage).deleteAndVerify("disposable", "erasure/crashed");
        assertThat(jdbc.queryForObject("""
                SELECT attempt_count FROM fitness.account_erasure_objects WHERE request_id=?
                """, Integer.class, request)).isEqualTo(2);
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=?
                """, String.class, request)).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_requests WHERE id=?
                """, String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
    }

    @Test void workerLosingRequestLeaseDuringS3CannotClaimNextObject() throws Exception {
        UUID user = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Lease Student','ACTIVE')
                """, user, user + "@example.com");
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper()
                .readTree(response).get("id").asText());
        UUID first = UUID.fromString("00000000-0000-0000-0000-000000000001");
        UUID second = UUID.fromString("00000000-0000-0000-0000-000000000002");
        for (UUID media : new UUID[]{first, second}) {
            String key = "erasure/lease/" + media;
            jdbc.update("""
                    INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                        content_type,size_bytes,media_purpose,visibility,scan_status,deleted_at)
                    VALUES (?,?,'S3','disposable',?,'image/png',1,
                        'CHAT_ATTACHMENT','PRIVATE','CLEAN',clock_timestamp())
                    """, media, user, key);
            jdbc.update("""
                    INSERT INTO fitness.account_erasure_objects(id,request_id,media_id,bucket_name,object_key)
                    VALUES (?,?,?,'disposable',?)
                    """, media, request, media, key);
        }
        CountDownLatch inS3 = new CountDownLatch(1), releaseS3 = new CountDownLatch(1);
        doAnswer(invocation -> {
            assertThat(TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            inS3.countDown();
            assertThat(releaseS3.await(10, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(storage).deleteAndVerify("disposable", "erasure/lease/" + first);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var running = pool.submit(worker::processOne);
            assertThat(inS3.await(10, TimeUnit.SECONDS)).isTrue();
            jdbc.update("""
                    UPDATE fitness.account_erasure_requests
                    SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE id=?
                    """, request);
            releaseS3.countDown();
            assertThat(running.get(10, TimeUnit.SECONDS)).isTrue();
        }
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.never())
                .deleteAndVerify("disposable", "erasure/lease/" + second);
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_objects WHERE id=?",
                String.class, first)).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_objects WHERE id=?",
                String.class, second)).isEqualTo("PENDING");
        assertThat(jdbc.queryForObject("SELECT active_cleaned_at FROM fitness.account_erasure_requests WHERE id=?",
                java.sql.Timestamp.class, request)).isNull();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_events
                WHERE request_id=? AND event_type='OBJECT_VERIFIED'
                """, Integer.class, request)).isEqualTo(1);
        // A fresh request lease may resume the remaining object; the first
        // worker did not silently lose it or mark the request complete.
        assertThat(worker.processOne()).isTrue();
        org.mockito.Mockito.verify(storage).deleteAndVerify("disposable", "erasure/lease/" + second);
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_objects WHERE id=?",
                String.class, second)).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
    }

    @Test void trainerIdentityUploadSessionOnlyMediaIsBlockedFromReadAndRetainedWithoutChatDeletion() throws Exception {
        UUID trainer = UUID.randomUUID(), otherTrainer = UUID.randomUUID();
        UUID trainerMedia = UUID.randomUUID(), otherMedia = UUID.randomUUID();
        for (UUID t : new UUID[]{trainer, otherTrainer}) {
            jdbc.update("""
                    INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                    VALUES (?,?,'hash','Identity Trainer','ACTIVE')
                    """, t, t + "@example.com");
            jdbc.update("""
                    INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at)
                    SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code='TRAINER'
                    """, t, t);
            jdbc.update("""
                    INSERT INTO fitness.trainer_profiles(user_id,public_slug,bio,years_experience,is_accepting_students)
                    VALUES (?,?,'Sensitive bio',4,true)
                    """, t, "trainer-" + t);
        }
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    original_filename,content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3','verification-docs','verification-docs/front.jpg','front.jpg','image/jpeg',1024,
                    'VERIFICATION_DOCUMENT','PRIVATE','CLEAN')
                """, trainerMedia, trainer);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    original_filename,content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3','verification-docs','verification-docs/other-front.jpg','other.jpg','image/jpeg',1024,
                    'VERIFICATION_DOCUMENT','PRIVATE','CLEAN')
                """, otherMedia, otherTrainer);
        jdbc.update("""
                INSERT INTO fitness.trainer_identity_upload_sessions
                  (media_id,trainer_id,document_type,collection_session_id,image_width,image_height)
                VALUES (?,?,'ID_CARD_FRONT','sess-erasure',640,480),
                       (?,?,'ID_CARD_FRONT','sess-other',640,480)
                """, trainerMedia, trainer, otherMedia, otherTrainer);

        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(trainer.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());

        // Not queued into Chat's S3 erasure worklist
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, Integer.class, request, trainerMedia)).isZero();

        // Owner read is immediately blocked while pending even before worker runs
        mvc.perform(get("/api/v1/trainer-applications/documents/" + trainerMedia + "/download")
                        .with(jwt().jwt(j -> j.subject(trainer.toString()).claim("roles", List.of("TRAINER")))))
                .andExpect(status().isForbidden());

        assertThat(worker.processOne()).isTrue();
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.never())
                .deleteAndVerify(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());

        // Trainer profile minimized; identity upload session & other trainer's media/profile untouched
        assertThat(jdbc.queryForObject("SELECT public_slug FROM fitness.trainer_profiles WHERE user_id=?",
                String.class, trainer)).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.trainer_identity_upload_sessions WHERE media_id=?",
                Integer.class, trainerMedia)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT public_slug FROM fitness.trainer_profiles WHERE user_id=?",
                String.class, otherTrainer)).isEqualTo("trainer-" + otherTrainer);
        assertThat(jdbc.queryForObject("SELECT deleted_at FROM fitness.media_files WHERE id=?",
                java.sql.Timestamp.class, otherMedia)).isNull();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.trainer_identity_upload_sessions WHERE media_id=?",
                Integer.class, otherMedia)).isEqualTo(1);
    }

    @Test void chatMediaAlsoLinkedToTrainerIdentityUploadSessionRequiresOwnerReviewAndSkipsMinimization() throws Exception {
        UUID user = UUID.randomUUID(), conversation = UUID.randomUUID();
        UUID message = UUID.randomUUID(), media = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Shared Identity Chat User','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("INSERT INTO fitness.conversations(id,conversation_type,created_by) VALUES (?,'SUPPORT',?)",
                conversation, user);
        jdbc.update("INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type) VALUES (?,?,?,'IMAGE')",
                message, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3','disposable','shared/identity-and-chat','image/jpeg',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, media, user);
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)", message, media);
        jdbc.update("""
                INSERT INTO fitness.trainer_identity_upload_sessions
                  (media_id,trainer_id,document_type,collection_session_id,image_width,image_height)
                VALUES (?,?,'ID_CARD_FRONT','sess-cross',640,480)
                """, media, user);

        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());

        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, media)).isEqualTo("OWNER_REVIEW_REQUIRED");
        assertThat(jdbc.queryForObject("SELECT deleted_at FROM fitness.media_files WHERE id=?",
                java.sql.Timestamp.class, media)).isNotNull();

        assertThat(worker.processOne()).isTrue();
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.never())
                .deleteAndVerify(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("SELECT last_error_code FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("LEGACY_MEDIA_OWNER_UNVERIFIED");
        // Provenance and identity remain intact until owner review completes
        assertThat(jdbc.queryForObject("SELECT sender_id FROM fitness.messages WHERE id=?", UUID.class, message))
                .isEqualTo(user);
        assertThat(jdbc.queryForObject("SELECT display_name FROM fitness.users WHERE id=?", String.class, user))
                .isEqualTo("Shared Identity Chat User");
    }

    @Test void unknownForeignKeyToMediaFilesFailsClosedWithoutS3Deletion() throws Exception {
        UUID user = UUID.randomUUID(), conversation = UUID.randomUUID();
        UUID message = UUID.randomUUID(), media = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Unknown FK User','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("INSERT INTO fitness.conversations(id,conversation_type,created_by) VALUES (?,'SUPPORT',?)",
                conversation, user);
        jdbc.update("INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type) VALUES (?,?,?,'IMAGE')",
                message, conversation, user);
        jdbc.update("""
                INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                    content_type,size_bytes,media_purpose,visibility,scan_status)
                VALUES (?,?,'S3','disposable','unknown-fk/chat','image/png',1,
                    'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                """, media, user);
        jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)", message, media);

        jdbc.execute("CREATE TABLE fitness.b08_unclassified_media_ref (media_id uuid PRIMARY KEY REFERENCES fitness.media_files(id))");
        try {
            String response = mvc.perform(post("/api/v1/account-erasure-requests")
                            .with(jwt().jwt(j -> j.subject(user.toString())))
                            .contentType("application/json")
                            .content("{\"commandKey\":\"" + UUID.randomUUID()
                                    + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                    .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
            UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());

            assertThat(jdbc.queryForObject("""
                    SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                    """, String.class, request, media)).isEqualTo("OWNER_REVIEW_REQUIRED");
            assertThat(worker.processOne()).isTrue();
            org.mockito.Mockito.verify(storage, org.mockito.Mockito.never())
                    .deleteAndVerify(org.mockito.ArgumentMatchers.anyString(), org.mockito.ArgumentMatchers.anyString());
            assertThat(jdbc.queryForObject("SELECT last_error_code FROM fitness.account_erasure_requests WHERE id=?",
                    String.class, request)).isEqualTo("LEGACY_MEDIA_OWNER_UNVERIFIED");
            assertThat(jdbc.queryForObject("SELECT sender_id FROM fitness.messages WHERE id=?", UUID.class, message))
                    .isEqualTo(user);
        } finally {
            jdbc.execute("DROP TABLE IF EXISTS fitness.b08_unclassified_media_ref");
        }
    }

    @Test void retryAfterSecondObjectFailureDoesNotReDeleteVerifiedFirstObjectAndFinalizesOnlyAfterAllVerified() throws Exception {
        UUID user = UUID.randomUUID(), conversation = UUID.randomUUID(), message = UUID.randomUUID();
        UUID media1 = UUID.fromString("00000000-0000-0000-0000-000000000011");
        UUID media2 = UUID.fromString("00000000-0000-0000-0000-000000000022");
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status)
                VALUES (?,?,'hash','Retry Two Objects','ACTIVE')
                """, user, user + "@example.com");
        jdbc.update("INSERT INTO fitness.conversations(id,conversation_type,created_by) VALUES (?,'SUPPORT',?)",
                conversation, user);
        jdbc.update("INSERT INTO fitness.messages(id,conversation_id,sender_id,message_type) VALUES (?,?,?,'IMAGE')",
                message, conversation, user);
        for (UUID media : new UUID[]{media1, media2}) {
            jdbc.update("""
                    INSERT INTO fitness.media_files(id,owner_user_id,storage_provider,bucket_name,object_key,
                        content_type,size_bytes,media_purpose,visibility,scan_status)
                    VALUES (?,?,'S3','disposable',?,'image/png',1,'CHAT_ATTACHMENT','PRIVATE','CLEAN')
                    """, media, user, "erasure/multi/" + media);
            jdbc.update("INSERT INTO fitness.message_attachments(message_id,media_id) VALUES (?,?)", message, media);
        }
        String response = mvc.perform(post("/api/v1/account-erasure-requests")
                        .with(jwt().jwt(j -> j.subject(user.toString())))
                        .contentType("application/json")
                        .content("{\"commandKey\":\"" + UUID.randomUUID()
                                + "\",\"statusKey\":\"" + newStatusKey() + "\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        UUID request = UUID.fromString(new tools.jackson.databind.ObjectMapper().readTree(response).get("id").asText());

        List<UUID> orderedMedia = jdbc.queryForList("""
                SELECT media_id FROM fitness.account_erasure_objects WHERE request_id=? ORDER BY id
                """, UUID.class, request);
        UUID firstMedia = orderedMedia.get(0);
        UUID secondMedia = orderedMedia.get(1);

        doThrow(new IllegalStateException("transient S3 error"))
                .doNothing()
                .when(storage).deleteAndVerify("disposable", "erasure/multi/" + secondMedia);

        // First run: firstMedia verifies once, secondMedia fails transiently -> request must stay RETRYABLE without redacting sender
        assertThat(worker.processOne()).isTrue();
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, firstMedia)).isEqualTo("VERIFIED");
        assertThat(jdbc.queryForObject("""
                SELECT status FROM fitness.account_erasure_objects WHERE request_id=? AND media_id=?
                """, String.class, request, secondMedia)).isEqualTo("RETRYABLE");
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("RETRYABLE");
        assertThat(jdbc.queryForObject("SELECT sender_id FROM fitness.messages WHERE id=?", UUID.class, message))
                .isEqualTo(user);

        // Make request & secondMedia due for retry
        jdbc.update("UPDATE fitness.account_erasure_requests SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE id=?", request);
        jdbc.update("UPDATE fitness.account_erasure_objects SET next_attempt_at=clock_timestamp()-interval '1 second' WHERE request_id=? AND media_id=?",
                request, secondMedia);

        // Second run: firstMedia must NOT be deleted again; secondMedia verifies; minimizeCurrentScope completes
        assertThat(worker.processOne()).isTrue();
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(1))
                .deleteAndVerify("disposable", "erasure/multi/" + firstMedia);
        org.mockito.Mockito.verify(storage, org.mockito.Mockito.times(2))
                .deleteAndVerify("disposable", "erasure/multi/" + secondMedia);
        assertThat(jdbc.queryForObject("SELECT status FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isEqualTo("DOMAIN_REVIEW_PENDING");
        assertThat(jdbc.queryForObject("SELECT last_error_code FROM fitness.account_erasure_requests WHERE id=?",
                String.class, request)).isNull();
        assertThat(jdbc.queryForObject("SELECT sender_id FROM fitness.messages WHERE id=?", UUID.class, message))
                .isNull();
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM fitness.account_erasure_events
                WHERE request_id=? AND event_type='ACCOUNT_CHAT_NOTIFICATION_MINIMIZED'
                """, Integer.class, request)).isEqualTo(1);
    }

    private static String newStatusKey() {
        byte[] value = new byte[32];
        new java.security.SecureRandom().nextBytes(value);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }
}
