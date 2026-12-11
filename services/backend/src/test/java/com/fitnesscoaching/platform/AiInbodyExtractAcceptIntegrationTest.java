package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiAgentConversationService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandService;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionValidatorService;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportErasure;
import com.fitnesscoaching.platform.modules.measurement.InbodyReportService;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.MOCK)
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "ai.service.mode=simulated",
        "ai.workflow.inbody-extract-enabled=true",
        "ai.workflow.inbody-confirm-enabled=true",
        "account.erasure.worker-enabled=false",
        "account.erasure.request-enabled=true",
        "app.scheduling.enabled=false"
})
class AiInbodyExtractAcceptIntegrationTest {

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("wf18_inbody_accept_it")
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
    @Autowired private ObjectMapper objectMapper;
    @Autowired private AiAgentConversationService conversationService;
    @Autowired private AiWorkflowDraftService draftService;
    @Autowired private AiWorkflowCommandService commandService;
    @Autowired private InbodyExtractionValidatorService validator;
    @Autowired private InbodyReportCommandPort inbodyReportPort;
    @Autowired private InbodyReportService inbodyReportService;
    @Autowired private InbodyReportErasure inbodyReportErasure;
    @Autowired private PlatformTransactionManager transactionManager;

    private UUID seedUser(String role) {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', 'WF18 User', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, "wf18-" + id + "@fit.local");
        jdbcTemplate.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        if ("STUDENT".equals(role)) {
            jdbcTemplate.update("INSERT INTO fitness.student_profiles (user_id, created_at, updated_at) VALUES (?, clock_timestamp(), clock_timestamp())", id);
            jdbcTemplate.update("""
                    INSERT INTO fitness.coaching_periods (id, student_id, mode, started_at, created_by)
                    VALUES (?, ?, 'SELF_DIRECTED', clock_timestamp() - interval '1 day', ?)
                    """, UUID.randomUUID(), id, id);
        } else {
            jdbcTemplate.update("INSERT INTO fitness.trainer_profiles (user_id, verification_status, created_at, updated_at) VALUES (?, 'VERIFIED', clock_timestamp(), clock_timestamp())", id);
        }
        jdbcTemplate.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = ?
                """, id, id, role);
        return id;
    }

    private UUID seedInbodyMedia(UUID ownerId) {
        UUID mediaId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO fitness.media_files
                  (id, owner_user_id, storage_provider, bucket_name, object_key, content_type, size_bytes, media_purpose, visibility, scan_status)
                VALUES (?, ?, 'LOCAL', 'test-bucket', ?, 'image/jpeg', 2048, ?, 'PRIVATE', 'CLEAN')
                """, mediaId, ownerId, "ai-inbody-images/" + ownerId + "/" + mediaId + ".jpg",
                ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE);
        return mediaId;
    }

    private Map<String, Object> buildValidatedInbodyPayload(UUID ownerId, UUID convId, UUID mediaId, String measuredAt, String weightKg, Map<String, String> userEdits, Set<String> userCleared) {
        var input = new InbodyExtractionContract.ExtractionInput(
                InbodyExtractionContract.ExtractionStatus.SUCCEEDED,
                measuredAt,
                Map.of(
                        "measuredAt", new InbodyExtractionContract.ObservedFieldInput(measuredAt, "", "EXTRACTED"),
                        "weightKg", new InbodyExtractionContract.ObservedFieldInput(weightKg, "kg", "EXTRACTED"),
                        "bodyFatPercent", new InbodyExtractionContract.ObservedFieldInput("16.8", "%", "EXTRACTED")
                ),
                List.of(),
                List.of(),
                List.of()
        );
        var prov = new InbodyExtractionContract.ServerProvenance(
                mediaId, "d".repeat(64), ownerId, ownerId, convId, UUID.randomUUID(),
                "openai", "gpt-4.1-mini", "inbody-vision-extract-v1", "inbody_extract_v1",
                Instant.parse("2026-12-08T10:00:00Z")
        );
        var norm = validator.normalizeAndValidate(input, prov);
        var payload = validator.buildAndValidateDraftPayload(
                norm, InbodyExtractionContract.InbodySaveMode.INBODY_NEW_VERSION, null, userEdits, userCleared, false);
        return objectMapper.convertValue(payload, new TypeReference<Map<String, Object>>() {});
    }

    @Test
    void editedDraftDoesNotChangeOfficialReportUntilOwnerConfirmsAndReplayPreservesCorrection() {
        UUID student = seedUser("STUDENT");
        UUID mediaId = seedInbodyMedia(student);
        var conv = conversationService.createConversation(student, "STUDENT", null, "InBody UAT correction");
        var payload = buildValidatedInbodyPayload(student, conv.conversationId(), mediaId,
                "2026-12-06T09:15", "72.4", Map.of(), Set.of());
        var draft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "uat-correction-draft", null, null, null, null,
                Map.of("inbodyReportVersion", 0L), payload, "Ready", List.of(), null, List.of(),
                Map.of("mediaIds", List.of(mediaId.toString())), null));
        var edited = commandService.patchDraft(student, draft.draftId(),
                new com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest(
                        1, "uat-correction-patch", "EDIT_INBODY_FIELDS",
                        Map.of("userEditedFields", Map.of("weightKg", "71.8"))));
        assertThat(edited.revision()).isEqualTo(2);
        assertThat(inbodyReportPort.latestReport(student).version()).isZero();
        var request = new WorkflowDecisionRequest(2, "uat-correction-accept", DecisionAction.ACCEPT,
                "INBODY_NEW_VERSION", null);
        var saved = commandService.decideDraft(student, draft.draftId(), request);
        assertThat(saved.status()).isEqualTo(WorkflowDraftStatus.INBODY_SAVED);
        assertThat(inbodyReportPort.latestReport(student).fields()).containsEntry("weightKg", "71.8");
        var replay = commandService.decideDraft(student, draft.draftId(), request);
        assertThat(replay.domainResult()).containsEntry("reportId", saved.domainResult().get("reportId"));
        assertThat(((Number) replay.domainResult().get("version")).longValue()).isEqualTo(1L);
        assertThat(inbodyReportPort.latestReport(student).fields()).containsEntry("weightKg", "71.8");
        assertThat(inbodyReportPort.latestReport(student).version()).isEqualTo(1L);
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.measurements", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.daily_nutrition_targets", Integer.class)).isZero();
    }

    @Test
    void acceptSavesImmutableVersionedReportWithProvenanceHandlesConflictsConcurrencyAndErasureWithoutTouchingMeasurements() throws Exception {
        UUID student = seedUser("STUDENT");
        UUID otherStudent = seedUser("STUDENT");
        UUID trainer = seedUser("TRAINER");
        UUID mediaId = seedInbodyMedia(student);

        var conv = conversationService.createConversation(student, "STUDENT", null, "WF-18 InBody");
        Map<String, Object> payload1 = buildValidatedInbodyPayload(
                student, conv.conversationId(), mediaId, "2026-12-06T09:15", "72.4",
                Map.of("weightKg", "72.0"), Set.of("bodyFatPercent"));

        WorkflowDraftView draft1 = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "wf18-draft-1", null, null, null, null,
                Map.of("inbodyReportVersion", 0L),
                payload1, "Ready", List.of(), null, List.of(),
                Map.of("mediaIds", List.of(mediaId.toString())), null));

        // 1. Cross-account and Trainer cannot ACCEPT
        assertThatThrownBy(() -> commandService.decideDraft(
                otherStudent, draft1.draftId(),
                new WorkflowDecisionRequest(1, "wf18-other", DecisionAction.ACCEPT, null, null)))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> commandService.decideDraft(
                trainer, draft1.draftId(),
                new WorkflowDecisionRequest(1, "wf18-trainer", DecisionAction.ACCEPT, null, null)))
                .isInstanceOf(AiWorkflowException.class);

        // 2. Valid ACCEPT saves v1 report + provenance_json + INBODY_SAVED, 0 measurement writes
        WorkflowCommandResponse ok = commandService.decideDraft(
                student, draft1.draftId(),
                new WorkflowDecisionRequest(1, "wf18-accept-1", DecisionAction.ACCEPT, "INBODY_NEW_VERSION", null));
        assertThat(ok.status()).isEqualTo(WorkflowDraftStatus.INBODY_SAVED);
        assertThat(ok.domainResult()).containsEntry("version", 1L);
        UUID reportV1Id = UUID.fromString(String.valueOf(ok.domainResult().get("reportId")));

        var latest1 = inbodyReportPort.latestReport(student);
        assertThat(latest1.id()).isEqualTo(reportV1Id);
        assertThat(latest1.version()).isEqualTo(1L);
        assertThat(latest1.fields()).containsEntry("weightKg", "72").doesNotContainKey("bodyFatPercent");
        assertThat(latest1.provenance()).containsEntry("draftId", draft1.draftId().toString());
        assertThat(latest1.provenance()).containsEntry("mediaId", mediaId.toString());

        // Zero writes to unrelated domain tables
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.measurements", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.monthly_planner_templates", Integer.class)).isZero();
        assertThat(jdbcTemplate.queryForObject("SELECT count(*) FROM fitness.workout_session_logs", Integer.class)).isZero();

        // 3. Idempotent retry with same commandKey returns v1 without creating v2
        WorkflowCommandResponse replay = commandService.decideDraft(
                student, draft1.draftId(),
                new WorkflowDecisionRequest(1, "wf18-accept-1", DecisionAction.ACCEPT, "INBODY_NEW_VERSION", null));
        assertThat(replay.domainResult()).containsEntry("reportId", reportV1Id.toString());
        assertThat(inbodyReportPort.latestReport(student).version()).isEqualTo(1L);

        // 4. Stale inbodyReportVersion (0 instead of 1) -> 409 WF_SOURCE_VERSION_CONFLICT
        WorkflowDraftView staleDraft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "wf18-draft-stale", null, null, null, null,
                Map.of("inbodyReportVersion", 0L),
                payload1, "Stale", List.of(), null, List.of(),
                Map.of("mediaIds", List.of(mediaId.toString())), null));
        assertThatThrownBy(() -> commandService.decideDraft(
                student, staleDraft.draftId(),
                new WorkflowDecisionRequest(1, "wf18-accept-stale", DecisionAction.ACCEPT, "INBODY_NEW_VERSION", null)))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("thay đổi");
        assertThat(inbodyReportPort.latestReport(student).version()).isEqualTo(1L);

        // 5. Concurrent ACCEPT on fresh draft -> exactly one writer creates v2
        WorkflowDraftView concDraft = draftService.createDraft(student, new CreateWorkflowDraftCommand(
                conv.conversationId(), WorkflowType.INBODY_EXTRACT, WorkflowDraftStatus.DRAFT_READY,
                "wf18-draft-conc", null, null, null, null,
                Map.of("inbodyReportVersion", 1L),
                payload1, "Conc", List.of(), null, List.of(),
                Map.of("mediaIds", List.of(mediaId.toString())), null));
        CountDownLatch gate = new CountDownLatch(1);
        AtomicInteger successes = new AtomicInteger();
        AtomicInteger conflicts = new AtomicInteger();
        var pool = Executors.newFixedThreadPool(2);
        try {
            Future<?> f1 = pool.submit(() -> {
                gate.await();
                try {
                    commandService.decideDraft(student, concDraft.draftId(),
                            new WorkflowDecisionRequest(1, "wf18-conc-1", DecisionAction.ACCEPT, "INBODY_NEW_VERSION", null));
                    successes.incrementAndGet();
                } catch (AiWorkflowException ex) {
                    conflicts.incrementAndGet();
                }
                return null;
            });
            Future<?> f2 = pool.submit(() -> {
                gate.await();
                try {
                    commandService.decideDraft(student, concDraft.draftId(),
                            new WorkflowDecisionRequest(1, "wf18-conc-2", DecisionAction.ACCEPT, "INBODY_NEW_VERSION", null));
                    successes.incrementAndGet();
                } catch (AiWorkflowException ex) {
                    conflicts.incrementAndGet();
                }
                return null;
            });
            gate.countDown();
            f1.get();
            f2.get();
        } finally {
            pool.shutdownNow();
        }
        assertThat(successes.get()).isEqualTo(1);
        assertThat(conflicts.get()).isEqualTo(1);
        assertThat(inbodyReportPort.latestReport(student).version()).isEqualTo(2L);

        // 6. Account erasure clears fields, history AND provenance_json
        new TransactionTemplate(transactionManager).execute(status -> {
            inbodyReportErasure.minimizeReports(student);
            return null;
        });
        Integer nonNullProvenance = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.inbody_reports WHERE owner_id = ? AND provenance_json IS NOT NULL",
                Integer.class, student);
        assertThat(nonNullProvenance).isZero();
        assertThat(inbodyReportService).isNotNull();
    }
}
