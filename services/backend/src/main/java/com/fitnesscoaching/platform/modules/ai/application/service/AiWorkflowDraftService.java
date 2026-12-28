package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunLifecycleConflictException;
import com.fitnesscoaching.platform.common.exception.AiRunNotFoundException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CommitRevisionCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.RecordConversationContextCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.domain.AiRun;
import com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus;
import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutPlanViews.PlanDetail;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.domain.DecisionOwnerType;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanFailure;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Persistent WF-07 workflow draft, immutable revision, resume, and structured conversation context service.
 * Never calls an LLM or writes business domains (planner library, calendar, InBody, nutrition).
 */
@Service
public class AiWorkflowDraftService {
    @org.springframework.beans.factory.annotation.Autowired
    private PlannerWritePolicy plannerWrites;


    private static final int MAX_EMBEDDED_IMAGE_HINT_CHARS = 32_768;
    private static final Pattern SHA256_HEX_PATTERN = Pattern.compile("^[0-9a-fA-F]{64}$");

    private final JdbcTemplate jdbcTemplate;
    private final TransactionTemplate txTemplate;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final AiRunRepository aiRunRepository;
    private final ObjectProvider<AccountErasureFence> erasureFenceProvider;
    private final ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    private final ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    private final ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    private final ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    private final ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider;
    private final ObjectProvider<AuditService> auditServiceProvider;
    private final long draftTtlHours;

    @Autowired
    public AiWorkflowDraftService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiRunRepository aiRunRepository,
            ObjectProvider<AccountErasureFence> erasureFenceProvider,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider,
            ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider,
            ObjectProvider<AuditService> auditServiceProvider,
            @Value("${ai.workflow.draft-ttl-hours:0}") long draftTtlHours
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.txTemplate = new TransactionTemplate(transactionManager);
        this.objectMapper = objectMapper;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.aiRunRepository = aiRunRepository;
        this.erasureFenceProvider = erasureFenceProvider;
        this.currentUserQueryProvider = currentUserQueryProvider;
        this.coachingContextQueryProvider = coachingContextQueryProvider;
        this.coachingAuthorityQueryProvider = coachingAuthorityQueryProvider;
        this.exerciseImageMediaPortProvider = exerciseImageMediaPortProvider;
        this.workoutPlanQueryProvider = workoutPlanQueryProvider;
        this.auditServiceProvider = auditServiceProvider;
        this.draftTtlHours = Math.max(0L, draftTtlHours);
    }

    public AiWorkflowDraftService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiRunRepository aiRunRepository,
            ObjectProvider<AccountErasureFence> erasureFenceProvider,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider,
            ObjectProvider<AuditService> auditServiceProvider,
            long draftTtlHours
    ) {
        this(jdbcTemplate, transactionManager, objectMapper, clock, aiRunRepository,
                erasureFenceProvider, currentUserQueryProvider, coachingContextQueryProvider,
                coachingAuthorityQueryProvider, exerciseImageMediaPortProvider, null,
                auditServiceProvider, draftTtlHours);
    }

    record ConversationHeader(
            UUID id,
            UUID ownerUserId,
            String actorRole,
            UUID subjectId,
            UUID coachingPeriodId,
            String status
    ) {}

    record DraftHeader(
            UUID id,
            UUID conversationId,
            UUID actorId,
            String actorRole,
            UUID subjectId,
            UUID coachingPeriodId,
            String coachingMode,
            WorkflowType workflowType,
            WorkflowDraftStatus status,
            int currentRevision,
            String creationOperationKey,
            UUID sourceTurnId,
            UUID sourceAiRunId,
            Instant expiresAt,
            Instant erasedAt,
            Instant createdAt,
            Instant updatedAt
    ) {}

    record AuthorityResolution(String coachingMode, UUID coachingPeriodId) {}

    public WorkflowDraftView createDraft(UUID actorId, CreateWorkflowDraftCommand cmd) {
        if (actorId == null || cmd == null || cmd.conversationId() == null || cmd.workflowType() == null) {
            throw new AiRunValidationException("conversationId and workflowType are required.");
        }
        WorkflowDraftStatus initialStatus = cmd.initialStatus() != null ? cmd.initialStatus() : WorkflowDraftStatus.DRAFT_READY;
        if (initialStatus.isTerminal()) {
            throw new AiRunValidationException("Initial draft status cannot be terminal.");
        }
        String opKey = normalizeOpKey(cmd.creationOperationKey());
        Map<String, Object> safePayload = cmd.payload() != null ? cmd.payload() : Map.of();
        Map<String, Object> safeSourceVersions = cmd.sourceVersions() != null ? cmd.sourceVersions() : Map.of();
        Map<String, Object> safeRefs = cmd.references() != null ? cmd.references() : Map.of();
        Map<String, Object> safeClarification = cmd.clarification();
        List<String> safeMissing = cmd.missingData() != null ? cmd.missingData() : List.of();
        List<String> safeWarnings = cmd.warnings() != null ? cmd.warnings() : List.of();
        validateNoEmbeddedImageBytes(safePayload, "payload");
        validateNoEmbeddedImageBytes(safeSourceVersions, "sourceVersions");
        validateNoEmbeddedImageBytes(safeRefs, "references");
        if (safeClarification != null) {
            validateNoEmbeddedImageBytes(safeClarification, "clarification");
        }

        return txTemplate.execute(status -> {
            lockNotErased(actorId);
            ConversationHeader conv = lockAndVerifyConversation(actorId, cmd.conversationId(), true);
            if (conv.subjectId() != null && !actorId.equals(conv.subjectId())) {
                lockNotErased(conv.subjectId());
            }
            AuthorityResolution auth = resolveAndVerifyAuthority(
                    actorId, conv.actorRole(), conv.subjectId(), conv.coachingPeriodId(),
                    cmd.workflowType(), cmd.conversationId(), safePayload, safeSourceVersions, safeRefs
            );
            verifyTurnBelongsToConversation(cmd.sourceTurnId(), cmd.conversationId());

            Map<String, Object> fpInput = new LinkedHashMap<>();
            fpInput.put("actorId", actorId.toString());
            fpInput.put("workflowType", cmd.workflowType().name());
            fpInput.put("initialStatus", initialStatus.name());
            fpInput.put("resolvedPeriod", cmd.resolvedPeriod() != null ? cmd.resolvedPeriod().toBindingMap() : null);
            fpInput.put("sourceVersions", safeSourceVersions);
            fpInput.put("payload", safePayload);
            fpInput.put("explanation", cmd.explanation());
            fpInput.put("missingData", safeMissing);
            fpInput.put("clarification", safeClarification);
            fpInput.put("warnings", safeWarnings);
            fpInput.put("references", safeRefs);
            String fingerprint = computeFingerprint(fpInput);

            if (opKey != null) {
                Optional<DraftHeader> existing = findDraftByCreationOpKey(cmd.conversationId(), opKey);
                if (existing.isPresent()) {
                    DraftHeader d = existing.get();
                    if (d.erasedAt() != null) {
                        throw new AiRunAccessDeniedException("Workflow draft is no longer available.");
                    }
                    if (!d.actorId().equals(actorId)) {
                        throw new AiRunAccessDeniedException("Access denied to workflow draft.");
                    }
                    String existingFp = findRevisionFingerprint(d.id(), 1);
                    if (!Objects.equals(existingFp, fingerprint)) {
                        throw new AiRunLifecycleConflictException("creationOperationKey was already used with different content.");
                    }
                    return loadDraftView(d, 1);
                }
            }

            if (cmd.sourceAiRunId() != null) {
                verifyAiRunValidForMutation(cmd.sourceAiRunId(), actorId, conv.subjectId());
            }

            UUID draftId = UUID.randomUUID();
            Instant now = Instant.now(clock);
            Instant expiresAt = cmd.expiresAt() != null
                    ? cmd.expiresAt()
                    : (draftTtlHours > 0 ? now.plusSeconds(draftTtlHours * 3600L) : null);
            UUID boundCoachingPeriodId = conv.coachingPeriodId() != null
                    ? conv.coachingPeriodId()
                    : auth.coachingPeriodId();

            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_workflow_drafts (
                        id, conversation_id, actor_id, actor_role, subject_id, coaching_period_id,
                        coaching_mode, workflow_type, status, current_revision, creation_operation_key,
                        source_turn_id, source_ai_run_id, expires_at, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
                    """,
                    draftId, cmd.conversationId(), actorId, conv.actorRole(), conv.subjectId(), boundCoachingPeriodId,
                    auth.coachingMode(), cmd.workflowType().name(), initialStatus.name(), opKey,
                    cmd.sourceTurnId(), cmd.sourceAiRunId(),
                    expiresAt != null ? Timestamp.from(expiresAt) : null,
                    Timestamp.from(now), Timestamp.from(now));

            insertRevisionRow(
                    draftId, 1, cmd.sourceAiRunId(), opKey, fingerprint,
                    cmd.timeContext(), cmd.resolvedPeriod(), safeSourceVersions, safePayload,
                    cmd.explanation(), safeMissing, safeClarification, safeWarnings, safeRefs,
                    actorId, now
            );

            if (cmd.sourceTurnId() != null) {
                jdbcTemplate.update("""
                        UPDATE fitness.ai_conversation_turns
                        SET workflow_draft_id = ?
                        WHERE id = ? AND conversation_id = ?
                        """, draftId, cmd.sourceTurnId(), cmd.conversationId());
            }

            recordAudit(actorId, conv.actorRole(), "WF_DRAFT_CREATED", draftId, now);
            return loadDraftView(loadDraftHeaderById(draftId).orElseThrow(), 1);
        });
    }

    public WorkflowDraftView commitRevision(UUID actorId, CommitRevisionCommand cmd) {
        return commitRevision(actorId, cmd, false);
    }

    WorkflowDraftView commitCombinedRevision(UUID actorId, CommitRevisionCommand cmd) {
        return commitRevision(actorId, cmd, true);
    }

    WorkflowDraftView commitVerifiedEdit(UUID actorId, CommitRevisionCommand cmd) {
        return commitRevision(actorId,cmd,false,true);
    }

    private WorkflowDraftView commitRevision(UUID actorId, CommitRevisionCommand cmd, boolean combined) {
        return commitRevision(actorId,cmd,combined,false);
    }

    private WorkflowDraftView commitRevision(UUID actorId, CommitRevisionCommand cmd, boolean combined, boolean checkRun) {
        if (actorId == null || cmd == null || cmd.draftId() == null || cmd.expectedRevision() < 1 || cmd.nextStatus() == null) {
            throw new AiRunValidationException("draftId, expectedRevision >= 1, and nextStatus are required.");
        }
        String opKey = normalizeOpKey(cmd.operationKey());
        Map<String, Object> safePayload = cmd.payload() != null ? cmd.payload() : Map.of();
        Map<String, Object> safeSourceVersions = cmd.sourceVersions() != null ? cmd.sourceVersions() : Map.of();
        Map<String, Object> safeRefs = cmd.references() != null ? cmd.references() : Map.of();
        Map<String, Object> safeClarification = cmd.clarification();
        List<String> safeMissing = cmd.missingData() != null ? cmd.missingData() : List.of();
        List<String> safeWarnings = cmd.warnings() != null ? cmd.warnings() : List.of();
        validateNoEmbeddedImageBytes(safePayload, "payload");
        validateNoEmbeddedImageBytes(safeSourceVersions, "sourceVersions");
        validateNoEmbeddedImageBytes(safeRefs, "references");
        if (safeClarification != null) {
            validateNoEmbeddedImageBytes(safeClarification, "clarification");
        }

        return txTemplate.execute(status -> {
            lockNotErased(actorId);
            DraftHeader draft = lockDraftHeaderById(cmd.draftId())
                    .orElseThrow(() -> new AiRunNotFoundException("Workflow draft not found."));
            if (!draft.actorId().equals(actorId)) {
                throw new AiRunAccessDeniedException("Access denied to workflow draft.");
            }
            if (draft.erasedAt() != null) {
                throw new AiRunNotFoundException("Workflow draft not found.");
            }
            if (draft.subjectId() != null && !actorId.equals(draft.subjectId())) {
                lockNotErased(draft.subjectId());
            }
            ConversationHeader conv = lockAndVerifyConversation(actorId, draft.conversationId(), false);
            if (checkRun && jdbcTemplate.queryForList("""
                    SELECT t.id FROM fitness.ai_conversation_turns t JOIN fitness.ai_runs r ON r.id=t.ai_run_id
                    WHERE t.conversation_id=? AND t.ai_run_id=? AND t.status='PENDING'
                      AND r.requested_by=? AND r.status='RUNNING' FOR UPDATE OF t,r
                    """, UUID.class, draft.conversationId(),cmd.aiRunId(),actorId).size()!=1)
                throw new com.fitnesscoaching.platform.common.exception.AiWorkflowException(org.springframework.http.HttpStatus.CONFLICT,"WF_LATE_COMPLETION_DISCARDED",
                        "Lượt chỉnh sửa này đã hết hiệu lực.");
            resolveAndVerifyAuthority(
                    actorId, draft.actorRole(), draft.subjectId(), draft.coachingPeriodId(),
                    draft.workflowType(), draft.conversationId(), safePayload, safeSourceVersions, safeRefs
            );

            Map<String, Object> fpInput = new LinkedHashMap<>();
            fpInput.put("draftId", cmd.draftId().toString());
            fpInput.put("expectedRevision", cmd.expectedRevision());
            fpInput.put("nextStatus", cmd.nextStatus().name());
            fpInput.put("resolvedPeriod", cmd.resolvedPeriod() != null ? cmd.resolvedPeriod().toBindingMap() : null);
            fpInput.put("sourceVersions", safeSourceVersions);
            fpInput.put("payload", safePayload);
            fpInput.put("explanation", cmd.explanation());
            fpInput.put("missingData", safeMissing);
            fpInput.put("clarification", safeClarification);
            fpInput.put("warnings", safeWarnings);
            fpInput.put("references", safeRefs);
            String fingerprint = computeFingerprint(fpInput);

            if (opKey != null) {
                Optional<Integer> existingRev = findRevisionNumberByOpKey(cmd.draftId(), opKey);
                if (existingRev.isPresent()) {
                    String existingFp = findRevisionFingerprint(cmd.draftId(), existingRev.get());
                    if (!Objects.equals(existingFp, fingerprint)) {
                        throw new AiRunLifecycleConflictException("operationKey was already used with different revision content.");
                    }
                    return loadDraftView(draft, existingRev.get());
                }
            }

            plannerWrites.require(draft.workflowType());
            if (draft.workflowType()==WorkflowType.PLAN_RANGE_CREATE && cmd.nextStatus()==WorkflowDraftStatus.DRAFT_READY
                    && safePayload.get("days") instanceof Map<?,?> days &&
                    !PlanSchedule.valid(days,safePayload.get("preferences")))
                throw new AiRunLifecycleConflictException("Schedule violates confirmed day constraints.");
            if (combined) plannerWrites.require(WorkflowType.PLAN_RANGE_CREATE);
            if (draft.status().isTerminal()) {
                throw new AiRunLifecycleConflictException("Cannot mutate draft in terminal state: " + draft.status());
            }
            Instant now = Instant.now(clock);
            if (draft.expiresAt() != null && !now.isBefore(draft.expiresAt())) {
                throw new AiRunLifecycleConflictException("WORKFLOW_DRAFT_EXPIRED");
            }
            if (draft.currentRevision() != cmd.expectedRevision()) {
                throw new AiRunLifecycleConflictException("STALE_DRAFT_REVISION");
            }
            if (cmd.expectedBaseStatus() != null && draft.status() != cmd.expectedBaseStatus()) {
                throw new AiRunLifecycleConflictException("STALE_DRAFT_STATUS");
            }
            if (cmd.aiRunId() != null) {
                verifyAiRunValidForMutation(cmd.aiRunId(), actorId, draft.subjectId());
            }

            if (combined) {
                if ((draft.workflowType() != WorkflowType.NUTRITION_MEAL_PLAN && draft.workflowType() != WorkflowType.PLAN_RANGE_CREATE)
                        || !Boolean.TRUE.equals(safePayload.get("combinedRequested"))) {
                    throw new AiRunValidationException("Invalid combined plan transition");
                }
                resolveAndVerifyAuthority(actorId, draft.actorRole(), draft.subjectId(), draft.coachingPeriodId(),
                        WorkflowType.PLAN_RANGE_CREATE, draft.conversationId(), safePayload, safeSourceVersions, safeRefs);
                if (draft.workflowType() == WorkflowType.NUTRITION_MEAL_PLAN) {
                    jdbcTemplate.update("UPDATE fitness.ai_workflow_drafts SET workflow_type='PLAN_RANGE_CREATE' WHERE id=?", draft.id());
                }
            }
            int nextRevision = draft.currentRevision() + 1;

            insertRevisionRow(
                    draft.id(), nextRevision, cmd.aiRunId(), opKey, fingerprint,
                    cmd.timeContext(), cmd.resolvedPeriod(), safeSourceVersions, safePayload,
                    cmd.explanation(), safeMissing, safeClarification, safeWarnings, safeRefs,
                    actorId, now
            );

            int updated = jdbcTemplate.update("""
                    UPDATE fitness.ai_workflow_drafts
                    SET current_revision = ?, status = ?, updated_at = ?
                    WHERE id = ? AND current_revision = ? AND erased_at IS NULL
                    """, nextRevision, cmd.nextStatus().name(), Timestamp.from(now), draft.id(), cmd.expectedRevision());
            if (updated != 1) {
                throw new AiRunLifecycleConflictException("Concurrent draft modification detected.");
            }

            recordAudit(actorId, conv.actorRole(), "WF_DRAFT_REVISION_COMMITTED", draft.id(), now);
            return loadDraftView(loadDraftHeaderById(draft.id()).orElseThrow(), nextRevision);
        });
    }

    @Transactional
    public WorkflowDraftView getDraft(UUID actorId, UUID draftId, Integer requestedRevision) {
        if (actorId == null || draftId == null) {
            throw new AiRunValidationException("actorId and draftId are required.");
        }
        verifyActiveWithoutErasure(actorId);
        DraftHeader draft = loadDraftHeaderById(draftId)
                .orElseThrow(() -> new AiRunNotFoundException("Workflow draft not found."));
        if (!draft.actorId().equals(actorId)) {
            throw new AiRunAccessDeniedException("Access denied to workflow draft.");
        }
        if (draft.erasedAt() != null) {
            throw new AiRunNotFoundException("Workflow draft not found.");
        }
        verifyConversationReadAccess(actorId, draft.conversationId());

        int targetRevision = requestedRevision != null ? requestedRevision : draft.currentRevision();
        if (targetRevision < 1 || targetRevision > draft.currentRevision()) {
            throw new AiRunNotFoundException("Requested draft revision not found.");
        }
        WorkflowDraftView view = loadDraftView(draft, targetRevision);
        resolveAndVerifyAuthority(
                actorId, draft.actorRole(), draft.subjectId(), draft.coachingPeriodId(),
                draft.workflowType(), draft.conversationId(), view.payload(), view.sourceVersions(), view.references()
        );
        return view;
    }

    @Transactional
    public List<WorkflowDraftView> listDraftsForConversation(UUID actorId, UUID conversationId) {
        if (actorId == null || conversationId == null) {
            throw new AiRunValidationException("actorId and conversationId are required.");
        }
        verifyActiveWithoutErasure(actorId);
        ConversationHeader conv = verifyConversationReadAccess(actorId, conversationId);
        List<DraftHeader> headers = jdbcTemplate.query("""
                SELECT id, conversation_id, actor_id, actor_role, subject_id, coaching_period_id,
                       coaching_mode, workflow_type, status, current_revision, creation_operation_key,
                       source_turn_id, source_ai_run_id, expires_at, erased_at, created_at, updated_at
                FROM fitness.ai_workflow_drafts
                WHERE conversation_id = ? AND actor_id = ? AND erased_at IS NULL
                ORDER BY updated_at DESC, id DESC
                """, (rs, n) -> mapDraftHeader(rs), conv.id(), actorId);
        return headers.stream()
                .map(h -> {
                    WorkflowDraftView view = loadDraftView(h, h.currentRevision());
                    resolveAndVerifyAuthority(
                            actorId, h.actorRole(), h.subjectId(), h.coachingPeriodId(),
                            h.workflowType(), h.conversationId(), view.payload(), view.sourceVersions(), view.references()
                    );
                    return view;
                })
                .toList();
    }

    public ConversationContextView recordConversationContext(UUID actorId, RecordConversationContextCommand cmd) {
        if (actorId == null || cmd == null || cmd.conversationId() == null || cmd.contextType() == null) {
            throw new AiRunValidationException("conversationId and contextType are required.");
        }
        if (cmd.mediaSha256() != null && !cmd.mediaSha256().isBlank()
                && !SHA256_HEX_PATTERN.matcher(cmd.mediaSha256().trim()).matches()) {
            throw new AiRunValidationException("mediaSha256 must be a valid 64-character hex digest.");
        }
        String normalizedSha256 = cmd.mediaSha256() != null && !cmd.mediaSha256().isBlank()
                ? cmd.mediaSha256().trim().toLowerCase()
                : null;
        Map<String, Object> safeContext = cmd.context() != null ? cmd.context() : Map.of();
        validateNoEmbeddedImageBytes(safeContext, "context");
        WorkflowType mappedType = cmd.contextType()==ConversationContextType.PLAN_SOURCE
                && (PendingPlan.SCHEMA.equals(cmd.sourceSchemaVersion()) || PlanPreferenceMemory.SCHEMA.equals(cmd.sourceSchemaVersion())) ? WorkflowType.PLAN_RANGE_CREATE
                : mapContextWorkflowType(cmd.contextType());
        Map<String, Object> refs = cmd.mediaId() != null ? Map.of("mediaIds", List.of(cmd.mediaId().toString())) : Map.of();

        return txTemplate.execute(status -> {
            lockNotErased(actorId);
            ConversationHeader conv = lockAndVerifyConversation(actorId, cmd.conversationId(), true);
            if (conv.subjectId() != null && !actorId.equals(conv.subjectId())) {
                lockNotErased(conv.subjectId());
            }
            verifyTurnBelongsToConversation(cmd.turnId(), cmd.conversationId());
            AuthorityResolution auth = resolveAndVerifyAuthority(
                    actorId, conv.actorRole(), conv.subjectId(), conv.coachingPeriodId(),
                    mappedType, cmd.conversationId(), safeContext, Map.of(), refs
            );
            UUID boundPeriodId = conv.coachingPeriodId() != null ? conv.coachingPeriodId() : auth.coachingPeriodId();

            UUID contextId = UUID.randomUUID();
            Instant now = Instant.now(clock);
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_conversation_contexts (
                        id, conversation_id, turn_id, actor_id, subject_id, coaching_period_id,
                        context_type, media_id, media_sha256, source_model_version,
                        source_prompt_version, source_schema_version, context_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?)
                    """,
                    contextId, cmd.conversationId(), cmd.turnId(), actorId, conv.subjectId(), boundPeriodId,
                    cmd.contextType().name(), cmd.mediaId(), normalizedSha256, cmd.sourceModelVersion(),
                    cmd.sourcePromptVersion(), cmd.sourceSchemaVersion(), toJson(safeContext), Timestamp.from(now));

            return new ConversationContextView(
                    contextId, cmd.conversationId(), cmd.turnId(), actorId, conv.subjectId(), boundPeriodId,
                    cmd.contextType(), cmd.mediaId(), normalizedSha256, cmd.sourceModelVersion(),
                    cmd.sourcePromptVersion(), cmd.sourceSchemaVersion(), safeContext, now
            );
        });
    }

    @Transactional
    public List<ConversationContextView> listConversationContexts(UUID actorId, UUID conversationId) {
        if (actorId == null || conversationId == null) {
            throw new AiRunValidationException("actorId and conversationId are required.");
        }
        verifyActiveWithoutErasure(actorId);
        ConversationHeader conv = verifyConversationReadAccess(actorId, conversationId);
        List<ConversationContextView> rows = jdbcTemplate.query("""
                SELECT id, conversation_id, turn_id, actor_id, subject_id, coaching_period_id,
                       context_type, media_id, media_sha256, source_model_version,
                       source_prompt_version, source_schema_version, context_json::text AS context_text, created_at
                FROM fitness.ai_conversation_contexts
                WHERE conversation_id = ? AND actor_id = ?
                ORDER BY created_at DESC, id DESC
                """, (rs, n) -> mapContextRow(rs), conv.id(), actorId);
        for (ConversationContextView ctx : rows) {
            resolveAndVerifyAuthority(
                    actorId, conv.actorRole(), ctx.subjectId(), ctx.coachingPeriodId(),
                    ctx.contextType()==ConversationContextType.PLAN_SOURCE && (PendingPlan.SCHEMA.equals(ctx.sourceSchemaVersion()) || PlanPreferenceMemory.SCHEMA.equals(ctx.sourceSchemaVersion()))
                            ? WorkflowType.PLAN_RANGE_CREATE : mapContextWorkflowType(ctx.contextType()), conv.id(), ctx.context(), Map.of(),
                    ctx.mediaId() != null ? Map.of("mediaIds", List.of(ctx.mediaId().toString())) : Map.of()
            );
        }
        return rows;
    }

    private static WorkflowType mapContextWorkflowType(ConversationContextType type) {
        return switch (type) {
            case EXERCISE_RECOGNITION -> WorkflowType.EXERCISE_IDENTIFY;
            case INBODY_EXTRACTION -> WorkflowType.INBODY_EXTRACT;
            case PLAN_SOURCE -> WorkflowType.PLAN_DAY_PATCH;
        };
    }

    private void verifyActiveWithoutErasure(UUID actorId) {
        AccountErasureFence fence = erasureFenceProvider != null ? erasureFenceProvider.getIfAvailable() : null;
        if (fence != null && !fence.isActiveWithoutErasure(actorId)) {
            throw new AiRunAccessDeniedException("Account is unavailable or undergoing erasure.");
        }
    }

    void lockNotErased(UUID actorId) {
        AccountErasureFence fence = erasureFenceProvider != null ? erasureFenceProvider.getIfAvailable() : null;
        if (fence != null && !fence.lockActiveWithoutErasure(actorId)) {
            throw new AiRunAccessDeniedException("Account is unavailable or undergoing erasure.");
        }
    }

    ConversationHeader lockAndVerifyConversation(UUID actorId, UUID conversationId, boolean requireActive) {
        List<ConversationHeader> rows = jdbcTemplate.query("""
                SELECT id, owner_user_id, actor_role, subject_id, coaching_period_id, status
                FROM fitness.ai_conversations
                WHERE id = ? AND deleted_at IS NULL
                FOR UPDATE
                """, (rs, n) -> new ConversationHeader(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("owner_user_id"),
                rs.getString("actor_role"),
                (UUID) rs.getObject("subject_id"),
                (UUID) rs.getObject("coaching_period_id"),
                rs.getString("status")
        ), conversationId);
        return validateConversationHeader(actorId, rows, requireActive);
    }

    private ConversationHeader verifyConversationReadAccess(UUID actorId, UUID conversationId) {
        List<ConversationHeader> rows = jdbcTemplate.query("""
                SELECT id, owner_user_id, actor_role, subject_id, coaching_period_id, status
                FROM fitness.ai_conversations
                WHERE id = ? AND deleted_at IS NULL
                """, (rs, n) -> new ConversationHeader(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("owner_user_id"),
                rs.getString("actor_role"),
                (UUID) rs.getObject("subject_id"),
                (UUID) rs.getObject("coaching_period_id"),
                rs.getString("status")
        ), conversationId);
        return validateConversationHeader(actorId, rows, false);
    }

    private static ConversationHeader validateConversationHeader(
            UUID actorId, List<ConversationHeader> rows, boolean requireActive
    ) {
        if (rows.isEmpty()) {
            throw new AiRunNotFoundException("Conversation not found.");
        }
        ConversationHeader conv = rows.getFirst();
        if (!actorId.equals(conv.ownerUserId())) {
            throw new AiRunAccessDeniedException("Conversation does not belong to authenticated actor.");
        }
        if (requireActive && !"ACTIVE".equalsIgnoreCase(conv.status())) {
            throw new AiRunLifecycleConflictException("Conversation is archived.");
        }
        return conv;
    }

    // Older drafts may retain private source references even when the current
    // context builder no longer queries them. Combined plans nest meal sources.
    private static boolean hasPrivateBodySources(Map<?, ?> sources) {
        if (sources == null) return false;
        if (sources.get("measurementObservationIds") instanceof List<?> ids && !ids.isEmpty()) return true;
        for (String key : List.of("measurementWatermark", "inbodyReportId", "inbodyReportVersion",
                "inbodyMeasuredAt", "inbodyWatermark", "inbodyPriorReport")) {
            Object value = sources.get(key);
            if (value != null && !"NONE".equals(value)) return true;
        }
        return sources.get("nutritionSources") instanceof Map<?, ?> nested && hasPrivateBodySources(nested);
    }

    AuthorityResolution resolveAndVerifyAuthority(
            UUID actorId,
            String actorRole,
            UUID subjectId,
            UUID boundCoachingPeriodId,
            WorkflowType workflowType,
            UUID conversationId,
            Map<String, Object> payload,
            Map<String, Object> sourceVersions,
            Map<String, Object> references
    ) {
        if (!"STUDENT".equals(actorRole) && !"TRAINER".equals(actorRole)) {
            throw new AiRunAccessDeniedException("Unsupported actor role for workflow drafts.");
        }
        CurrentUserQuery userQuery = currentUserQueryProvider != null ? currentUserQueryProvider.getIfAvailable() : null;
        if (userQuery != null) {
            CurrentUserView user = userQuery.findCurrentUserById(actorId)
                    .orElseThrow(() -> new AiRunAccessDeniedException("Authenticated user not found."));
            if (user.status() != AccountStatus.ACTIVE) {
                throw new AiRunAccessDeniedException("Authenticated user account is not ACTIVE.");
            }
            if ("STUDENT".equals(actorRole)
                    && (user.capabilities() == null || !user.capabilities().hasStudentProfile()
                    || user.roles() == null || !user.roles().contains("STUDENT"))) {
                throw new AiRunAccessDeniedException("Active STUDENT capability is required.");
            }
            if ("TRAINER".equals(actorRole)
                    && (user.capabilities() == null || !user.capabilities().hasTrainerProfile()
                    || user.roles() == null || !user.roles().contains("TRAINER"))) {
                throw new AiRunAccessDeniedException("Active TRAINER capability is required.");
            }
        }

        String resolvedMode = null;
        UUID resolvedPeriodId = boundCoachingPeriodId;
        if (subjectId != null && !actorId.equals(subjectId)) {
            if (!"TRAINER".equals(actorRole)) {
                throw new AiRunAccessDeniedException("Cross-account workflow access requires TRAINER role.");
            }
            if (workflowType == WorkflowType.INBODY_EXTRACT || hasPrivateBodySources(sourceVersions)) {
                throw new AiRunAccessDeniedException("Body measurement sources are private to their owner.");
            }
            CoachingAuthorityQuery authorityQuery = coachingAuthorityQueryProvider != null
                    ? coachingAuthorityQueryProvider.getIfAvailable()
                    : null;
            if (authorityQuery == null) {
                throw new AiRunAccessDeniedException("Coaching authority verification unavailable.");
            }
            AuthorityDecision decision = authorityQuery.evaluateCurrent(
                    new AuthorityRequest(actorId, subjectId, DataScope.WORKOUT_PLAN, DataAccessLevel.VIEW));
            if (!decision.allowed()) {
                throw new AiRunAccessDeniedException("Coaching authority denied for target subject.");
            }
            CurrentCoachingContextQuery contextQuery = coachingContextQueryProvider != null
                    ? coachingContextQueryProvider.getIfAvailable()
                    : null;
            if (contextQuery != null) {
                var ctxOpt = contextQuery.findEffectiveContext(subjectId, false);
                if (ctxOpt.isEmpty() || !actorId.equals(ctxOpt.get().trainerId())) {
                    throw new AiRunAccessDeniedException("Coaching period is inactive or trainer is not assigned.");
                }
                if (boundCoachingPeriodId != null && !boundCoachingPeriodId.equals(ctxOpt.get().periodId())) {
                    throw new AiRunAccessDeniedException("Coaching period has changed or ended for this draft.");
                }
                resolvedPeriodId = ctxOpt.get().periodId();
                resolvedMode = ctxOpt.get().mode() != null ? ctxOpt.get().mode().name() : null;
            }
        } else if (subjectId != null) {
            CurrentCoachingContextQuery contextQuery = coachingContextQueryProvider != null
                    ? coachingContextQueryProvider.getIfAvailable()
                    : null;
            if (contextQuery != null) {
                var ctxOpt = contextQuery.findEffectiveContext(subjectId, false);
                resolvedMode = ctxOpt.map(c -> c.mode() != null ? c.mode().name() : null).orElse(null);
                if (resolvedPeriodId == null) {
                    resolvedPeriodId = ctxOpt.map(CurrentCoachingContextQuery.CurrentCoachingContext::periodId).orElse(null);
                }
            }
            // HUMAN_COACH student cannot use workflow drafts to mutate a Trainer-managed plan
            if ("HUMAN_COACH".equals(resolvedMode)
                    && (workflowType == WorkflowType.PLAN_DAY_PATCH || workflowType == WorkflowType.PLAN_RANGE_CREATE)) {
                verifyStudentDoesNotTargetTrainerManagedPlan(actorId, payload);
                verifyStudentDoesNotTargetTrainerManagedPlan(actorId, sourceVersions);
            }
        }

        verifyScopedReferences(actorId, subjectId, conversationId, workflowType, payload, references);
        return new AuthorityResolution(resolvedMode, resolvedPeriodId);
    }

    private void verifyStudentDoesNotTargetTrainerManagedPlan(UUID actorId, Map<String, Object> container) {
        if (container == null || container.isEmpty()) {
            return;
        }
        Object sourceOwner = container.get("sourcePlanOwnerId");
        if (sourceOwner != null && !actorId.toString().equals(String.valueOf(sourceOwner))) {
            throw new AiRunAccessDeniedException("HUMAN_COACH student cannot modify a Trainer-managed plan.");
        }
        if (Boolean.TRUE.equals(container.get("trainerManaged"))) {
            throw new AiRunAccessDeniedException("HUMAN_COACH student cannot modify a Trainer-managed plan.");
        }
        Object targetScope = container.get("targetScope");
        if (targetScope != null && String.valueOf(targetScope).toUpperCase().contains("TRAINER")) {
            throw new AiRunAccessDeniedException("HUMAN_COACH student cannot modify a Trainer-managed plan.");
        }
        Object rawPlanId = container.get("sourcePlanId") != null ? container.get("sourcePlanId") : container.get("planId");
        if (rawPlanId != null) {
            UUID planId;
            try {
                planId = UUID.fromString(String.valueOf(rawPlanId));
            } catch (IllegalArgumentException ex) {
                throw new AiRunValidationException("Invalid workout plan UUID in workflow draft.");
            }
            WorkoutPlanQueryUseCase planQuery = workoutPlanQueryProvider != null ? workoutPlanQueryProvider.getIfAvailable() : null;
            if (planQuery != null) {
                try {
                    PlanDetail detail = planQuery.detail(actorId, planId);
                    if (detail != null && detail.plan() != null
                            && (detail.plan().decisionOwnerType() != DecisionOwnerType.STUDENT
                            || !actorId.equals(detail.plan().decisionOwnerId()))) {
                        throw new AiRunAccessDeniedException("HUMAN_COACH student cannot modify a Trainer-managed plan.");
                    }
                } catch (WorkoutPlanFailure ex) {
                    throw new AiRunAccessDeniedException("HUMAN_COACH student cannot modify a Trainer-managed plan.");
                }
            }
        }
    }

    private void verifyTurnBelongsToConversation(UUID turnId, UUID conversationId) {
        if (turnId == null) {
            return;
        }
        Integer count = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM fitness.ai_conversation_turns WHERE id = ? AND conversation_id = ?",
                Integer.class, turnId, conversationId);
        if (count == null || count != 1) {
            throw new AiRunAccessDeniedException("Referenced conversation turn does not belong to this conversation.");
        }
    }

    private void verifyScopedReferences(
            UUID actorId,
            UUID subjectId,
            UUID conversationId,
            WorkflowType workflowType,
            Map<String, Object> payload,
            Map<String, Object> references
    ) {
        verifyMediaAccessIfPresent(actorId, subjectId, workflowType, payload, references);
        if (references == null || references.isEmpty()) {
            return;
        }
        Object refConvRaw = references.get("conversationId");
        if (refConvRaw != null) {
            UUID refConvId = parseUuidStrict(refConvRaw, "conversationId");
            if (!conversationId.equals(refConvId)) {
                throw new AiRunAccessDeniedException("Cross-conversation reference is not allowed.");
            }
        }
        if (references.get("turnIds") instanceof List<?> turnIds) {
            for (Object item : turnIds) {
                if (item != null) {
                    verifyTurnBelongsToConversation(parseUuidStrict(item, "turnId"), conversationId);
                }
            }
        }
        for (String key : List.of("contextIds", "recognitionIds")) {
            if (references.get(key) instanceof List<?> ctxIds) {
                for (Object item : ctxIds) {
                    if (item != null) {
                        verifyContextReferenceScope(parseUuidStrict(item, key), conversationId, actorId, subjectId);
                    }
                }
            }
        }
    }

    private void verifyContextReferenceScope(UUID contextId, UUID conversationId, UUID actorId, UUID subjectId) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList("""
                SELECT conversation_id, actor_id, subject_id
                FROM fitness.ai_conversation_contexts
                WHERE id = ?
                """, contextId);
        if (rows.isEmpty()) {
            throw new AiRunAccessDeniedException("Referenced conversation context is missing or inaccessible.");
        }
        Map<String, Object> row = rows.getFirst();
        if (!conversationId.equals(row.get("conversation_id"))
                || !actorId.equals(row.get("actor_id"))
                || !Objects.equals(subjectId, row.get("subject_id"))) {
            throw new AiRunAccessDeniedException("Cross-conversation or cross-account context reference is not allowed.");
        }
    }

    private static UUID parseUuidStrict(Object raw, String field) {
        try {
            return UUID.fromString(String.valueOf(raw));
        } catch (IllegalArgumentException ex) {
            throw new AiRunValidationException("Invalid " + field + " in workflow references.");
        }
    }

    private void verifyMediaAccessIfPresent(
            UUID actorId,
            UUID subjectId,
            WorkflowType workflowType,
            Map<String, Object> payload,
            Map<String, Object> references
    ) {
        List<UUID> mediaIds = new ArrayList<>();
        if (references != null && references.get("mediaIds") instanceof List<?> list) {
            for (Object item : list) {
                if (item != null) {
                    mediaIds.add(parseUuidStrict(item, "mediaId"));
                }
            }
        }
        if (payload != null && payload.get("sourceMediaId") != null) {
            mediaIds.add(parseUuidStrict(payload.get("sourceMediaId"), "sourceMediaId"));
        }
        if (mediaIds.isEmpty()) {
            return;
        }
        if (subjectId != null && !actorId.equals(subjectId)) {
            throw new AiRunAccessDeniedException("Cross-account media access is not allowed via workflow context.");
        }
        ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider != null
                ? exerciseImageMediaPortProvider.getIfAvailable()
                : null;
        if (mediaPort == null) {
            return;
        }
        for (UUID mediaId : mediaIds) {
            boolean allowed = workflowType == WorkflowType.INBODY_EXTRACT
                    ? mediaPort.isOwnedCleanMedia(mediaId, actorId)
                    : mediaPort.isOwnedCleanMediaWithPurpose(mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE);
            if (!allowed) {
                throw new AiRunAccessDeniedException("Referenced media is missing, unscanned, or no longer owned by actor.");
            }
        }
    }

    void verifyAiRunValidForMutation(UUID aiRunId, UUID actorId, UUID subjectId) {
        AiRun run = aiRunRepository.findById(aiRunId)
                .orElseThrow(() -> new AiRunLifecycleConflictException("Bound AiRun does not exist."));
        if (!actorId.equals(run.requestedBy())) {
            throw new AiRunAccessDeniedException("AiRun belongs to another actor.");
        }
        if (subjectId != null && run.studentId() != null && !subjectId.equals(run.studentId())) {
            throw new AiRunAccessDeniedException("AiRun subject does not match workflow draft subject.");
        }
        if (run.status() == AiRunStatus.CANCELLED
                || run.status() == AiRunStatus.FAILED
                || run.status() == AiRunStatus.REJECTED_BY_VALIDATOR) {
            throw new AiRunLifecycleConflictException("Cannot apply late or cancelled AiRun result to workflow draft.");
        }
    }

    private Optional<DraftHeader> findDraftByCreationOpKey(UUID conversationId, String opKey) {
        List<DraftHeader> rows = jdbcTemplate.query("""
                SELECT id, conversation_id, actor_id, actor_role, subject_id, coaching_period_id,
                       coaching_mode, workflow_type, status, current_revision, creation_operation_key,
                       source_turn_id, source_ai_run_id, expires_at, erased_at, created_at, updated_at
                FROM fitness.ai_workflow_drafts
                WHERE conversation_id = ? AND creation_operation_key = ?
                """, (rs, n) -> mapDraftHeader(rs), conversationId, opKey);
        return rows.stream().findFirst();
    }

    Optional<DraftHeader> loadDraftHeaderById(UUID draftId) {
        List<DraftHeader> rows = jdbcTemplate.query("""
                SELECT id, conversation_id, actor_id, actor_role, subject_id, coaching_period_id,
                       coaching_mode, workflow_type, status, current_revision, creation_operation_key,
                       source_turn_id, source_ai_run_id, expires_at, erased_at, created_at, updated_at
                FROM fitness.ai_workflow_drafts
                WHERE id = ?
                """, (rs, n) -> mapDraftHeader(rs), draftId);
        return rows.stream().findFirst();
    }

    Optional<DraftHeader> lockDraftHeaderById(UUID draftId) {
        List<DraftHeader> rows = jdbcTemplate.query("""
                SELECT id, conversation_id, actor_id, actor_role, subject_id, coaching_period_id,
                       coaching_mode, workflow_type, status, current_revision, creation_operation_key,
                       source_turn_id, source_ai_run_id, expires_at, erased_at, created_at, updated_at
                FROM fitness.ai_workflow_drafts
                WHERE id = ?
                FOR UPDATE
                """, (rs, n) -> mapDraftHeader(rs), draftId);
        return rows.stream().findFirst();
    }

    private Optional<Integer> findRevisionNumberByOpKey(UUID draftId, String opKey) {
        List<Integer> rows = jdbcTemplate.query(
                "SELECT revision FROM fitness.ai_workflow_draft_revisions WHERE draft_id = ? AND operation_key = ?",
                (rs, n) -> rs.getInt(1), draftId, opKey);
        return rows.stream().findFirst();
    }

    private String findRevisionFingerprint(UUID draftId, int revision) {
        List<String> rows = jdbcTemplate.query(
                "SELECT request_fingerprint FROM fitness.ai_workflow_draft_revisions WHERE draft_id = ? AND revision = ?",
                (rs, n) -> rs.getString(1), draftId, revision);
        return rows.isEmpty() ? null : rows.getFirst();
    }

    WorkflowDraftView loadDraftView(DraftHeader draft, int revision) {
        List<WorkflowDraftView> rows = jdbcTemplate.query("""
                SELECT revision, ai_run_id, time_context_json::text AS time_context_text,
                       resolved_period_json::text AS resolved_period_text,
                       source_versions_json::text AS source_versions_text,
                       payload_json::text AS payload_text, explanation,
                       missing_data_json::text AS missing_data_text,
                       clarification_json::text AS clarification_text,
                       warnings_json::text AS warnings_text,
                       references_json::text AS references_text
                FROM fitness.ai_workflow_draft_revisions
                WHERE draft_id = ? AND revision = ?
                """, (rs, n) -> new WorkflowDraftView(
                draft.id(),
                draft.workflowType(),
                draft.conversationId(),
                draft.actorId(),
                draft.actorRole(),
                draft.subjectId(),
                draft.coachingPeriodId(),
                draft.coachingMode(),
                rs.getInt("revision"),
                draft.currentRevision(),
                draft.status(),
                parseTimeContextStrict(rs.getString("time_context_text")),
                parseResolvedPeriodStrict(rs.getString("resolved_period_text")),
                parseMapStrict(rs.getString("source_versions_text"), "source_versions_json"),
                parseMapStrict(rs.getString("payload_text"), "payload_json"),
                rs.getString("explanation"),
                parseStringListStrict(rs.getString("missing_data_text"), "missing_data_json"),
                parseNullableMapStrict(rs.getString("clarification_text"), "clarification_json"),
                parseStringListStrict(rs.getString("warnings_text"), "warnings_json"),
                parseMapStrict(rs.getString("references_text"), "references_json"),
                draft.sourceTurnId(),
                (UUID) rs.getObject("ai_run_id"),
                draft.expiresAt(),
                draft.createdAt(),
                draft.updatedAt()
        ), draft.id(), revision);
        if (rows.isEmpty()) {
            throw new AiRunNotFoundException("Workflow draft revision not found.");
        }
        return rows.getFirst();
    }

    void insertRevisionRow(
            UUID draftId,
            int revision,
            UUID aiRunId,
            String operationKey,
            String fingerprint,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> sourceVersions,
            Map<String, Object> payload,
            String explanation,
            List<String> missingData,
            Map<String, Object> clarification,
            List<String> warnings,
            Map<String, Object> references,
            UUID actorId,
            Instant now
    ) {
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_workflow_draft_revisions (
                    draft_id, revision, ai_run_id, operation_key, request_fingerprint,
                    time_context_json, resolved_period_json, source_versions_json, payload_json,
                    explanation, missing_data_json, clarification_json, warnings_json, references_json,
                    created_by_actor_id, created_at
                ) VALUES (
                    ?, ?, ?, ?, ?,
                    CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb),
                    ?, CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb), CAST(? AS jsonb),
                    ?, ?
                )
                """,
                draftId, revision, aiRunId, operationKey, fingerprint,
                timeContext != null ? toJson(timeContext.toBindingMap()) : null,
                resolvedPeriod != null ? toJson(resolvedPeriod.toBindingMap()) : null,
                toJson(sourceVersions != null ? sourceVersions : Map.of()),
                toJson(payload != null ? payload : Map.of()),
                explanation,
                toJson(missingData != null ? missingData : List.of()),
                clarification != null ? toJson(clarification) : null,
                toJson(warnings != null ? warnings : List.of()),
                toJson(references != null ? references : Map.of()),
                actorId, Timestamp.from(now));
    }

    private DraftHeader mapDraftHeader(java.sql.ResultSet rs) throws java.sql.SQLException {
        Timestamp exp = rs.getTimestamp("expires_at");
        Timestamp erased = rs.getTimestamp("erased_at");
        return new DraftHeader(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("conversation_id"),
                (UUID) rs.getObject("actor_id"),
                rs.getString("actor_role"),
                (UUID) rs.getObject("subject_id"),
                (UUID) rs.getObject("coaching_period_id"),
                rs.getString("coaching_mode"),
                WorkflowType.valueOf(rs.getString("workflow_type")),
                WorkflowDraftStatus.valueOf(rs.getString("status")),
                rs.getInt("current_revision"),
                rs.getString("creation_operation_key"),
                (UUID) rs.getObject("source_turn_id"),
                (UUID) rs.getObject("source_ai_run_id"),
                exp != null ? exp.toInstant() : null,
                erased != null ? erased.toInstant() : null,
                rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant()
        );
    }

    private ConversationContextView mapContextRow(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ConversationContextView(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("conversation_id"),
                (UUID) rs.getObject("turn_id"),
                (UUID) rs.getObject("actor_id"),
                (UUID) rs.getObject("subject_id"),
                (UUID) rs.getObject("coaching_period_id"),
                ConversationContextType.valueOf(rs.getString("context_type")),
                (UUID) rs.getObject("media_id"),
                rs.getString("media_sha256"),
                rs.getString("source_model_version"),
                rs.getString("source_prompt_version"),
                rs.getString("source_schema_version"),
                parseMapStrict(rs.getString("context_text"), "context_json"),
                rs.getTimestamp("created_at").toInstant()
        );
    }

    private AgentTimeContext parseTimeContextStrict(String raw) {
        if (raw == null) {
            return null;
        }
        if (raw.isBlank()) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: time_context_json is blank.");
        }
        try {
            Map<String, Object> map = objectMapper.readValue(raw, new TypeReference<Map<String, Object>>() {});
            if (!(map.get("serverNow") instanceof String sNow)
                    || !(map.get("timezone") instanceof String tz)
                    || !(map.get("localToday") instanceof String lToday)
                    || !(map.get("weekStartsOn") instanceof String weekStart)
                    || !(map.get("frozenAt") instanceof String fAt)) {
                throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: time_context_json missing required fields.");
            }
            return new AgentTimeContext(
                    Instant.parse(sNow), tz, LocalDate.parse(lToday), weekStart, Instant.parse(fAt)
            );
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: time_context_json malformed.", ex);
        }
    }

    private AgentResolvedPeriod parseResolvedPeriodStrict(String raw) {
        if (raw == null) {
            return null;
        }
        if (raw.isBlank()) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: resolved_period_json is blank.");
        }
        try {
            Map<String, Object> map = objectMapper.readValue(raw, new TypeReference<Map<String, Object>>() {});
            if (!(map.get("status") instanceof String statusRaw)
                    || !(map.get("resolutionRule") instanceof String rule)) {
                throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: resolved_period_json missing required fields.");
            }
            AgentResolvedPeriod.Status st = AgentResolvedPeriod.Status.valueOf(statusRaw);
            LocalDate start = map.get("startDate") instanceof String s ? LocalDate.parse(s) : null;
            LocalDate endExcl = map.get("endExclusive") instanceof String e ? LocalDate.parse(e) : null;
            LocalDate inclEnd = map.get("inclusiveEndDate") instanceof String i ? LocalDate.parse(i) : null;
            Integer totalDays = map.get("totalDays") instanceof Number n ? n.intValue() : null;
            boolean past = Boolean.TRUE.equals(map.get("containsPastDates"));
            String rawExpr = map.get("rawExpression") instanceof String r ? r : null;
            String reason = map.get("clarificationReason") instanceof String cr ? cr : null;
            String question = map.get("clarificationQuestion") instanceof String cq ? cq : null;
            List<AgentResolvedPeriod.ClarificationOption> options = new ArrayList<>();
            if (map.get("clarificationOptions") instanceof List<?> rawOptions) {
                for (Object item : rawOptions) {
                    if (!(item instanceof Map<?, ?> optMap)) {
                        throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: invalid clarificationOption.");
                    }
                    String optId = optMap.get("optionId") instanceof String oid ? oid : null;
                    String optLabel = optMap.get("label") instanceof String lbl ? lbl : null;
                    LocalDate optStart = optMap.get("startDate") instanceof String os ? LocalDate.parse(os) : null;
                    LocalDate optEnd = optMap.get("endExclusive") instanceof String oe ? LocalDate.parse(oe) : null;
                    LocalDate optIncl = optMap.get("inclusiveEndDate") instanceof String oi ? LocalDate.parse(oi) : null;
                    int optDays = optMap.get("totalDays") instanceof Number od ? od.intValue() : 0;
                    boolean optPast = Boolean.TRUE.equals(optMap.get("containsPastDates"));
                    options.add(new AgentResolvedPeriod.ClarificationOption(
                            optId, optLabel, optStart, optEnd, optIncl, optDays, optPast));
                }
            }
            return new AgentResolvedPeriod(st, start, endExcl, inclEnd, totalDays, past, rawExpr, rule, reason, question, options);
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: resolved_period_json malformed.", ex);
        }
    }

    private Map<String, Object> parseMapStrict(String raw, String field) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: " + field + " is null or blank.");
        }
        try {
            Map<String, Object> map = objectMapper.readValue(raw, new TypeReference<Map<String, Object>>() {});
            if (map == null) {
                throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: " + field + " is null.");
            }
            return map;
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: " + field + " malformed.", ex);
        }
    }

    private Map<String, Object> parseNullableMapStrict(String raw, String field) {
        if (raw == null) {
            return null;
        }
        return parseMapStrict(raw, field);
    }

    private List<String> parseStringListStrict(String raw, String field) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: " + field + " is null or blank.");
        }
        try {
            List<String> list = objectMapper.readValue(raw, new TypeReference<List<String>>() {});
            return list != null ? list : List.of();
        } catch (Exception ex) {
            throw new IllegalStateException("CORRUPT_WORKFLOW_DRAFT_DATA: " + field + " malformed.", ex);
        }
    }

    static void validateNoEmbeddedImageBytes(Map<String, Object> map, String label) {
        for (Map.Entry<String, Object> entry : map.entrySet()) {
            Object val = entry.getValue();
            if (val instanceof byte[]) {
                throw new AiRunValidationException(
                        "Embedded image bytes or base64 blobs are not allowed in workflow " + label + ".");
            } else if (val instanceof String s) {
                if (s.startsWith("data:image/") || s.length() > MAX_EMBEDDED_IMAGE_HINT_CHARS) {
                    throw new AiRunValidationException(
                            "Embedded image bytes or base64 blobs are not allowed in workflow " + label + ".");
                }
            } else if (val instanceof Map<?, ?> nested) {
                @SuppressWarnings("unchecked")
                Map<String, Object> nestedMap = (Map<String, Object>) nested;
                validateNoEmbeddedImageBytes(nestedMap, label);
            } else if (val instanceof List<?> list) {
                for (Object item : list) {
                    if (item instanceof byte[]) {
                        throw new AiRunValidationException(
                                "Embedded image bytes or base64 blobs are not allowed in workflow " + label + ".");
                    } else if (item instanceof String s
                            && (s.startsWith("data:image/") || s.length() > MAX_EMBEDDED_IMAGE_HINT_CHARS)) {
                        throw new AiRunValidationException(
                                "Embedded image bytes or base64 blobs are not allowed in workflow " + label + ".");
                    } else if (item instanceof Map<?, ?> nestedItem) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> nestedMap = (Map<String, Object>) nestedItem;
                        validateNoEmbeddedImageBytes(nestedMap, label);
                    }
                }
            }
        }
    }

    private static String normalizeOpKey(String key) {
        if (key == null || key.isBlank()) {
            return null;
        }
        String trimmed = key.trim();
        if (trimmed.length() > 120) {
            throw new AiRunValidationException("operationKey exceeds 120 characters.");
        }
        return trimmed;
    }

    String toJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to serialize workflow JSON.", ex);
        }
    }

    String computeFingerprint(Object value) {
        try {
            byte[] bytes = toJson(value).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to compute workflow fingerprint.", ex);
        }
    }

    void recordAudit(UUID actorId, String actorRole, String action, UUID targetId, Instant now) {
        AuditService audit = auditServiceProvider != null ? auditServiceProvider.getIfAvailable() : null;
        if (audit != null) {
            audit.recordAudit(AuditRecord.builder()
                    .actorUserId(actorId)
                    .actorRole(actorRole)
                    .action(action)
                    .targetType("AI_WORKFLOW_DRAFT")
                    .targetId(targetId)
                    .occurredAt(now)
                    .build());
        }
    }
}
