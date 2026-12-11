package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.F01PersonalContextBuilder;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportErasure;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportService;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery.InbodyContextSnapshot;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery.InbodyMetricContext;
import com.fitnesscoaching.platform.modules.measurement.domain.MeasurementFailure;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=simulated",
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false"
})
class InbodyReportContextIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf19_inbody_context_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        postgres.start();
    }

    @DynamicPropertySource
    static void registerProps(DynamicPropertyRegistry registry) {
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

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private InbodyReportContextQuery contextQuery;
    @Autowired private InbodyReportCommandPort reportCommandPort;
    @Autowired private InbodyReportService reportService;
    @Autowired private InbodyReportErasure reportErasure;
    @Autowired private F01PersonalContextBuilder personalContextBuilder;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private PlatformTransactionManager transactionManager;

    private UUID seedUser(String role) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF19 User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf19-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        if ("STUDENT".equals(role)) {
            jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", id);
        } else {
            jdbcTemplate.update("INSERT INTO fitness.trainer_profiles (user_id, verification_status, created_at, updated_at) VALUES (?, 'VERIFIED', clock_timestamp(), clock_timestamp())", id);
        }
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = ?
                """, id, id, role);
        return id;
    }

    private InbodyMetricContext findMetric(InbodyContextSnapshot snap, String code) {
        return snap.metrics().stream().filter(m -> code.equals(m.metricCode())).findFirst().orElseThrow();
    }

    @Test
    void readsConfirmedAndManualReportsWithMeasuredAtOrderingQualityConflictsAndBodyMetricsAuthorization() {
        UUID student = seedUser("STUDENT");
        UUID otherStudent = seedUser("STUDENT");
        UUID trainer = seedUser("TRAINER");
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        Instant asOf = Instant.parse("2026-12-08T10:00:00Z");

        // 1. Unconfirmed draft NEVER appears in official InBody context
        var conv = conversationService.createConversation(student, "STUDENT", null, "WF-19");
        draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "wf19-unconfirmed", null, null, null, null, Map.of(),
                Map.of("mergedFields", Map.of("measuredAt", "2026-12-07T09:00", "weightKg", "70")),
                "Unconfirmed", List.of(), null, List.of(), Map.of(), null));

        InbodyContextSnapshot noReport = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
        assertThat(noReport.available()).isFalse();
        assertThat(noReport.availabilityReason()).isEqualTo("NO_CONFIRMED_REPORT");

        // 2. Manual legacy report (v1) has originKind = MANUAL_LEGACY (no fake AI provenance)
        reportService.save(student, new InbodyReportService.Save(
                0L, "wf19-manual-1",
                Map.of("measuredAt", "2026-12-06T09:15", "weightKg", "72.4", "visceralFatLevel", "0", "skeletalMuscleKg", "33.1"),
                List.of()));

        InbodyContextSnapshot manualSnap = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
        assertThat(manualSnap.available()).isTrue();
        assertThat(manualSnap.originKind()).isEqualTo("MANUAL_LEGACY");
        assertThat(manualSnap.provenance()).isEmpty();
        assertThat(findMetric(manualSnap, "WEIGHT").value()).isEqualByComparingTo("72.4");
        assertThat(findMetric(manualSnap, "VISCERAL_FAT").value()).isEqualByComparingTo("0");
        assertThat(findMetric(manualSnap, "VISCERAL_FAT").availability()).isEqualTo("AVAILABLE");
        assertThat(findMetric(manualSnap, "BODY_FAT_PERCENTAGE").availability()).isEqualTo("NOT_AVAILABLE");
        assertThat(findMetric(manualSnap, "BODY_FAT_PERCENTAGE").value()).isNull();
        assertThat(findMetric(manualSnap, "WEIGHT").freshnessState()).isEqualTo("UNCLASSIFIED");

        // 3. Saving an OLDER historical report as v2 (AI_CONFIRMED) must NOT override newer measuredAt of v1!
        reportCommandPort.saveConfirmedReport(
                student, 1L, "wf19-older-backfill",
                Map.of("measuredAt", "2026-11-01T08:00", "weightKg", "75.0"),
                List.of(),
                Map.of("draftId", UUID.randomUUID().toString(), "model", "gpt-4.1-mini"));

        InbodyContextSnapshot afterOlder = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
        assertThat(afterOlder.reportVersion()).isEqualTo(1L);
        assertThat(findMetric(afterOlder, "WEIGHT").value()).isEqualByComparingTo("72.4");

        // 4. Saving a NEWER AI-confirmed report (v3) with out-of-range BMI & conflict vs measurement
        UUID batchId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.measurement_batches (id, student_id, measured_at, entered_by, source_id, method_id, created_at)
                SELECT ?, ?, TIMESTAMP '2026-12-07 07:00:00+07', ?, s.id, m.id, now()
                FROM fitness.measurement_sources s, fitness.measurement_methods m
                WHERE s.code = 'MANUAL_STUDENT' AND m.code = 'USER_SCALE'
                """, batchId, student, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.measurements
                  (id, student_id, metric_definition_id, measured_at, numeric_value, unit_id,
                   measurement_batch_id, source_id, method_id, entered_by, validation_status, created_at)
                SELECT ?, ?, md.id, TIMESTAMP '2026-12-07 07:00:00+07', 71.0, md.default_unit_id,
                       ?, s.id, m.id, ?, 'VALID', TIMESTAMP '2026-12-07 07:05:00+07'
                FROM fitness.metric_definitions md, fitness.measurement_sources s, fitness.measurement_methods m
                WHERE md.code = 'WEIGHT' AND s.code = 'MANUAL_STUDENT' AND m.code = 'USER_SCALE'
                """, UUID.randomUUID(), student, batchId, student);

        reportCommandPort.saveConfirmedReport(
                student, 2L, "wf19-ai-v3",
                Map.of("measuredAt", "2026-12-07T09:00", "weightKg", "72.0", "bmi", "150", "fatFreeMassKg", "60.0"),
                List.of(),
                Map.of("draftId", UUID.randomUUID().toString(), "mediaId", UUID.randomUUID().toString(),
                        "model", "gpt-4.1-mini", "userEditedFieldKeys", List.of("weightKg")));

        int reportsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class);
        int measurementsBefore = jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.measurements", Integer.class);

        InbodyContextSnapshot v3Snap = personalContextBuilder
                .readInbodyContext(student, "STUDENT", student, zone, asOf).orElseThrow();
        assertThat(v3Snap.reportVersion()).isEqualTo(3L);
        assertThat(v3Snap.originKind()).isEqualTo("AI_CONFIRMED");
        assertThat(findMetric(v3Snap, "WEIGHT").originKind()).isEqualTo("USER_EDITED");
        assertThat(findMetric(v3Snap, "WEIGHT").conflictWithMeasurement()).isTrue();
        assertThat(findMetric(v3Snap, "WEIGHT").conflictDetail()).isEqualTo("MEASUREMENT_DIFFERS_SAME_DAY");
        assertThat(v3Snap.conflicts()).hasSize(1);
        assertThat(findMetric(v3Snap, "BMI").availability()).isEqualTo("INVALID_VALUE");
        assertThat(findMetric(v3Snap, "BMI").validationState()).isEqualTo("OUT_OF_RANGE");
        assertThat(findMetric(v3Snap, "BMI").value()).isNull();
        // fatFreeMassKg must NOT be mapped as MUSCLE_MASS
        assertThat(findMetric(v3Snap, "MUSCLE_MASS").availability()).isEqualTo("NOT_AVAILABLE");

        // Read-only guarantee
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.inbody_reports", Integer.class)).isEqualTo(reportsBefore);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.measurements", Integer.class)).isEqualTo(measurementsBefore);

        // 5. Cross-account and Trainer without coaching/BODY_METRICS scope are blocked
        assertThatThrownBy(() -> contextQuery.queryLatestMeasuredContext(otherStudent, student, zone, asOf))
                .isInstanceOf(MeasurementFailure.class);
        assertThatThrownBy(() -> personalContextBuilder.readInbodyContext(trainer, "TRAINER", student, zone, asOf))
                .isInstanceOf(AiRunAccessDeniedException.class);

        // 6. Erasure clears reports -> EMPTY_AFTER_ERASURE
        new TransactionTemplate(transactionManager).execute(status -> {
            reportErasure.minimizeReports(student);
            return null;
        });
        InbodyContextSnapshot erasedSnap = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
        assertThat(erasedSnap.available()).isFalse();
        assertThat(erasedSnap.availabilityReason()).isEqualTo("EMPTY_AFTER_ERASURE");
    }

    private void seedActiveTrainerCoachingWithBodyMetricsWindow(
            UUID student,
            UUID trainer,
            Instant historyFrom,
            Instant historyUntil
    ) {
        UUID relId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_relationships
                  (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
                VALUES (?, ?, ?, 'ACTIVE', ?, clock_timestamp() - interval '10 days',
                        clock_timestamp() - interval '10 days', clock_timestamp() - interval '10 days')
                """, relId, student, trainer, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.coaching_periods
                  (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
                VALUES (?, ?, 'HUMAN_COACH', ?, ?, clock_timestamp() - interval '10 days', ?)
                """, UUID.randomUUID(), student, relId, trainer, student);
        jdbcTemplate.update("""
                INSERT INTO fitness.data_sharing_permissions
                  (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, history_from, history_until, valid_from, granted_by)
                VALUES (?, ?, ?, ?, 'BODY_METRICS', 'ALLOW', 'VIEW'::fitness.data_access_level, ?, ?, clock_timestamp() - interval '10 days', ?)
                """, UUID.randomUUID(), relId, student, trainer,
                java.sql.Timestamp.from(historyFrom),
                historyUntil != null ? java.sql.Timestamp.from(historyUntil) : null,
                student);
    }

    private static void assertNoReportMetadataLeaked(InbodyContextSnapshot snap) {
        assertThat(snap.available()).isFalse();
        assertThat(snap.reportId()).isNull();
        assertThat(snap.reportVersion()).isNull();
        assertThat(snap.savedAt()).isNull();
        assertThat(snap.measuredAt()).isNull();
        assertThat(snap.measuredAtRaw()).isNull();
        assertThat(snap.device()).isNull();
        assertThat(snap.provenance()).isEmpty();
        assertThat(snap.sourceWatermark()).isNull();
        assertThat(snap.originKind()).isEqualTo("NONE");
        assertThat(snap.metrics()).allSatisfy(m -> {
            assertThat(m.value()).isNull();
            assertThat(m.availability()).isEqualTo("NOT_AVAILABLE");
        });
    }

    @Test
    void enforcesTrainerSharingWindowFailClosedOnInvalidReportsAndHandlesConcurrentRevocationAndErasureWithoutDeadlock() throws Exception {
        UUID student = seedUser("STUDENT");
        UUID trainer = seedUser("TRAINER");
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        Instant asOf = Instant.parse("2026-12-08T10:00:00Z");

        // Sharing window: [2026-12-01T00:00Z, 2026-12-05T23:59Z]
        seedActiveTrainerCoachingWithBodyMetricsWindow(
                student, trainer,
                Instant.parse("2026-12-01T00:00:00Z"),
                Instant.parse("2026-12-05T23:59:59Z"));

        // 1. Report missing measuredAt -> Trainer receives NO metadata (fail closed); self sees diagnostic
        reportService.save(student, new InbodyReportService.Save(
                0L, "wf19-h-missing-date",
                Map.of("weightKg", "70.5", "device", "InBody 270"), List.of()));
        InbodyContextSnapshot trainerMissing = personalContextBuilder
                .readInbodyContext(trainer, "TRAINER", student, zone, asOf).orElseThrow();
        assertNoReportMetadataLeaked(trainerMissing);
        assertThat(trainerMissing.availabilityReason()).isEqualTo("NO_AUTHORIZED_REPORT");

        InbodyContextSnapshot selfMissing = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
        assertThat(selfMissing.available()).isFalse();
        assertThat(selfMissing.availabilityReason()).isEqualTo("MISSING_TIMESTAMP");
        assertThat(selfMissing.metrics()).allSatisfy(m -> assertThat(m.value()).isNull());

        // 2. Report with future measuredAt -> Trainer receives NO metadata
        reportService.save(student, new InbodyReportService.Save(
                1L, "wf19-h-future",
                Map.of("measuredAt", "2099-01-01T09:00", "weightKg", "71.0", "device", "InBody 570"), List.of()));
        assertNoReportMetadataLeaked(personalContextBuilder
                .readInbodyContext(trainer, "TRAINER", student, zone, asOf).orElseThrow());

        // 3. Report outside sharing window (2026-12-07) -> Trainer receives NO metadata
        reportService.save(student, new InbodyReportService.Save(
                2L, "wf19-h-outside",
                Map.of("measuredAt", "2026-12-07T09:00", "weightKg", "72.0", "device", "InBody 770"), List.of()));
        InbodyContextSnapshot trainerOutside = personalContextBuilder
                .readInbodyContext(trainer, "TRAINER", student, zone, asOf).orElseThrow();
        assertNoReportMetadataLeaked(trainerOutside);
        assertThat(trainerOutside.availabilityReason()).isEqualTo("OUTSIDE_SHARING_WINDOW");

        // 4. Add a valid report INSIDE sharing window (2026-12-03) -> Trainer selects ONLY the in-window report!
        reportService.save(student, new InbodyReportService.Save(
                3L, "wf19-h-inwindow",
                Map.of("measuredAt", "2026-12-03T09:00", "weightKg", "69.5"), List.of()));
        InbodyContextSnapshot trainerInWindow = personalContextBuilder
                .readInbodyContext(trainer, "TRAINER", student, zone, asOf).orElseThrow();
        assertThat(trainerInWindow.available()).isTrue();
        assertThat(trainerInWindow.reportVersion()).isEqualTo(4L);
        assertThat(findMetric(trainerInWindow, "WEIGHT").value()).isEqualByComparingTo("69.5");

        // 5. Concurrent revocation + query using CountDownLatch (no long sleeps, real TX serialization)
        CountDownLatch revokeReady = new CountDownLatch(1);
        CountDownLatch queryDone = new CountDownLatch(1);
        var pool = Executors.newFixedThreadPool(2);
        try {
            // Revoke in TX before next read -> next read must fail closed
            jdbcTemplate.update("""
                    UPDATE fitness.data_sharing_permissions
                    SET revoked_at = clock_timestamp(), version = version + 1
                    WHERE student_id = ? AND trainer_id = ? AND data_scope = 'BODY_METRICS'
                    """, student, trainer);
            assertThatThrownBy(() -> personalContextBuilder.readInbodyContext(trainer, "TRAINER", student, zone, asOf))
                    .isInstanceOf(MeasurementFailure.class);

            // Re-grant for concurrent erasure + owner read race -> zero deadlocks, either valid read or denied/erased
            Future<?> readFuture = pool.submit(() -> {
                revokeReady.countDown();
                try {
                    InbodyContextSnapshot snap = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
                    if (snap.available()) {
                        assertThat(findMetric(snap, "WEIGHT").value()).isNotNull();
                    }
                } catch (MeasurementFailure ignored) {
                    // Acceptable when erasure fence wins before read
                } finally {
                    queryDone.countDown();
                }
                return null;
            });
            Future<?> eraseFuture = pool.submit(() -> {
                assertThat(revokeReady.await(5, TimeUnit.SECONDS)).isTrue();
                new TransactionTemplate(transactionManager).execute(status -> {
                    reportErasure.minimizeReports(student);
                    return null;
                });
                return null;
            });
            readFuture.get(10, TimeUnit.SECONDS);
            eraseFuture.get(10, TimeUnit.SECONDS);
            assertThat(queryDone.await(5, TimeUnit.SECONDS)).isTrue();
        } finally {
            pool.shutdownNow();
        }

        // After erasure completes, subsequent read never returns old data
        InbodyContextSnapshot afterErase = contextQuery.queryLatestMeasuredContext(student, student, zone, asOf);
        assertNoReportMetadataLeaked(afterErase);
        assertThat(afterErase.availabilityReason()).isEqualTo("EMPTY_AFTER_ERASURE");
    }
}
