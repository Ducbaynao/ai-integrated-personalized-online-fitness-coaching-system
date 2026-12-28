package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.workout.application.port.in.PlannerActivityQuery;
import com.fitnesscoaching.platform.common.concurrency.SubjectSourceLock;
import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunLifecycleConflictException;
import com.fitnesscoaching.platform.common.exception.AiRunNotFoundException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.CommandOperationType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.OperationCompletionOutcome;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.OperationCompletionResult;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ReceiptStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowCommandResponse;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowStepUsage;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService.AuthorityResolution;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService.ConversationHeader;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftService.DraftHeader;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.io.InputStream;
import java.sql.Timestamp;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.EnumMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;

/**
 * WF-08 deterministic workflow command engine: PATCH, clarify, decision (ACCEPT/REJECT/CANCEL),
 * command receipts, cross-draft commandKey conflict protection, and minimal in-flight operation guards.
 */
@Service
public class AiWorkflowCommandService {
    @org.springframework.beans.factory.annotation.Autowired
    private PlannerActivityQuery plannerActivity;

    @org.springframework.beans.factory.annotation.Autowired
    private InternalPilotAccess internalPilot = new InternalPilotAccess(false, "", null);

    @org.springframework.beans.factory.annotation.Autowired
    private PlannerWritePolicy plannerWrites;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlanGraph planGraph;

    @org.springframework.beans.factory.annotation.Value("${ai.agent.v4.enabled:false}")
    private boolean v4Enabled;

    @org.springframework.beans.factory.annotation.Value("${ai.agent.v6.enabled:false}")
    private boolean v6Enabled;

    public boolean rangeBatchTimeEnabled() {
        return v4Enabled;
    }


    private static final Pattern COMMAND_KEY_PATTERN = Pattern.compile("^[A-Za-z0-9:_-]{1,120}$");
    private static final Set<String> FORBIDDEN_PATCH_KEYS = Set.of(
            "actorId", "actor_id", "subjectId", "subject_id", "ownerId", "owner_id",
            "actorRole", "actor_role", "coachingMode", "coaching_mode",
            "coachingPeriodId", "coaching_period_id", "status", "revision",
            "currentRevision", "current_revision", "timeContext", "time_context",
            "erasedAt", "erased_at", "erasureRequestId", "erasure_request_id",
            "createdAt", "updatedAt", "references",
            "validationStatus", "validationLevel", "wf22ValidationPending",
            "validationReport", "validatedRevision", "resolvedPeriod",
            "sourceVersions", "accepted", "accept", "decision",
            "fullyValidated", "totalsComplete", "allergenVerificationStatus",
            "restrictionVerificationStatus", "genericUserConfirmationCannotVerify",
            "computedNutrients", "targetComparison", "aiKcalPer100g",
            "effectiveTargets", "nutritionGoalId", "nutritionGoalVersion", "nutritionTargetVersion",
            "totals", "computedGrams", "mealPlanValidationPending", "acceptHandlerStatus",
            "wfO02Scope", "calculationAuthority", "calculationRounding",
            "newTarget", "targetOverride", "kcalOverride", "findings", "unresolvedItems"
    );
    private static final Set<String> ALLOWED_PLAN_PATCH_KEYS = Set.of(
            "targetDayKey", "targetDateExpression", "targetDate", "items", "addedExercise", "exerciseUpdates",
            "rangeDayUpdates", "summary", "templateName"
    );
    private static final Set<String> ALLOWED_EXERCISE_ITEM_KEYS = Set.of(
            "source", "catalogExerciseId", "catalogVariationId", "displayName",
            "sets", "kind", "count", "load", "time", "notes", "orderIndex", "variantLabel"
    );
    private static final Set<String> ALLOWED_INBODY_PATCH_KEYS = Set.of(
            "saveMode", "userEditedFields", "userClearedFields", "historyRows", "sameDateSessionConfirmed"
    );
    private static final Set<String> ALLOWED_INBODY_HISTORY_KEYS = Set.of(
            "at", "weightKg", "smmKg", "pbf"
    );
    private static final Set<String> ALLOWED_CLARIFICATION_TYPES = Set.of(
            "SELECT_PERIOD", "SELECT_SOURCE_TEMPLATE", "SELECT_EXERCISE_MATCH",
            "PROVIDE_MISSING_TIME", "REFRESH_INBODY_SOURCE", "PROVIDE_INBODY_MEASURED_AT",
            "PROVIDE_RANGE_PREFERENCES", "REVALIDATE_PLAN_RANGE", "REVALIDATE_NUTRITION_MEAL_PLAN",
            "PROVIDE_DIETARY_PREFERENCES"
    );
    private static final Set<String> ALLOWED_NUTRITION_PATCH_KEYS = Set.of(
            "summary", "mealDayUpdates"
    );
    private static final Set<String> ALLOWED_MEAL_BASES = Set.of("GRAM", "SERVING", "MILLILITRE");
    private static final Set<String> ALLOWED_PREP_STATES = Set.of("RAW", "COOKED", "UNSPECIFIED");
    private static final Set<String> ALLOWED_RANGE_PREFERENCE_KEYS = Set.of(
            "preferredDaysPerWeek", "preferredSessionMinutes",
            "equipment", "bodyweightOnly", "allowBodyweight",
            "limitations", "noLimitations", "includeNutrition"
    );

    private final JdbcTemplate jdbcTemplate;
    private final TransactionTemplate txTemplate;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final AiWorkflowDraftService draftService;
    private final ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider;
    private final ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    private final ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider;
    private final ObjectProvider<InbodyExtractionValidatorService> inbodyValidatorProvider;
    @Autowired(required = false)
    private ObjectProvider<InbodyReportCommandPort> inbodyReportCommandPortProvider;
    @Autowired(required = false)
    private ObjectProvider<WorkflowRangeContextBuilder> rangeContextBuilderProvider;
    @Autowired(required = false)
    private ObjectProvider<PlanRangeGenerationService> planRangeGenerationServiceProvider;
    @Autowired(required = false)
    private ObjectProvider<PlanRangeDomainValidator> planRangeValidatorProvider;
    @Autowired(required = false)
    private ObjectProvider<com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase> exerciseCatalogProvider;
    @Autowired(required = false)
    private ObjectProvider<F02ContextBuilder> f02ContextBuilderProvider;
    @Autowired(required = false)
    private ObjectProvider<com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase> workoutPlanQueryProvider;
    @Autowired(required = false)
    private ObjectProvider<com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery> scheduleCalendarQueryProvider;
    @Autowired(required = false)
    private ObjectProvider<MeasurementProgressQuery> measurementProgressQueryProvider;
    @Autowired(required = false)
    private ObjectProvider<InbodyReportContextQuery> inbodyContextQueryProvider;
    @Autowired(required = false)
    private ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider;
    @Autowired(required = false)
    private ObjectProvider<WorkflowNutritionContextBuilder> nutritionContextBuilderProvider;
    @Autowired(required = false)
    private ObjectProvider<NutritionMealPlanService> nutritionMealPlanServiceProvider;
    volatile Runnable planRangeAcceptPostPhase2Hook;
    volatile Runnable planRangeAcceptPostVerifyHook;
    private final Map<WorkflowType, WorkflowAcceptHandler> acceptHandlers;
    private final Set<String> inbodySchemaKeys;

    @Autowired
    public AiWorkflowCommandService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiWorkflowDraftService draftService,
            ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider,
            ObjectProvider<WorkflowAcceptHandler> acceptHandlerProvider,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider,
            ObjectProvider<InbodyExtractionValidatorService> inbodyValidatorProvider
    ) {
        this(
                jdbcTemplate,
                transactionManager,
                objectMapper,
                clock,
                draftService,
                timeContextResolverProvider,
                acceptHandlerProvider != null ? acceptHandlerProvider.stream().toList() : List.of(),
                catalogMatcherProvider,
                planDayPatchServiceProvider,
                inbodyValidatorProvider
        );
    }

    public AiWorkflowCommandService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiWorkflowDraftService draftService,
            ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider,
            List<WorkflowAcceptHandler> handlers
    ) {
        this(jdbcTemplate, transactionManager, objectMapper, clock, draftService, timeContextResolverProvider, handlers, null, null, null);
    }

    public AiWorkflowCommandService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiWorkflowDraftService draftService,
            ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider,
            List<WorkflowAcceptHandler> handlers,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider
    ) {
        this(jdbcTemplate, transactionManager, objectMapper, clock, draftService, timeContextResolverProvider, handlers, catalogMatcherProvider, null, null);
    }

    public AiWorkflowCommandService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiWorkflowDraftService draftService,
            ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider,
            List<WorkflowAcceptHandler> handlers,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider
    ) {
        this(jdbcTemplate, transactionManager, objectMapper, clock, draftService, timeContextResolverProvider, handlers, catalogMatcherProvider, planDayPatchServiceProvider, null);
    }

    public AiWorkflowCommandService(
            JdbcTemplate jdbcTemplate,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper,
            Clock clock,
            AiWorkflowDraftService draftService,
            ObjectProvider<AgentTimeContextResolver> timeContextResolverProvider,
            List<WorkflowAcceptHandler> handlers,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider,
            ObjectProvider<InbodyExtractionValidatorService> inbodyValidatorProvider
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.txTemplate = new TransactionTemplate(transactionManager);
        this.objectMapper = objectMapper;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.draftService = draftService;
        this.timeContextResolverProvider = timeContextResolverProvider;
        this.catalogMatcherProvider = catalogMatcherProvider;
        this.planDayPatchServiceProvider = planDayPatchServiceProvider;
        this.inbodyValidatorProvider = inbodyValidatorProvider;
        Map<WorkflowType, WorkflowAcceptHandler> map = new EnumMap<>(WorkflowType.class);
        if (handlers != null) {
            for (WorkflowAcceptHandler handler : handlers) {
                if (handler != null && handler.supportedType() != null) {
                    map.put(handler.supportedType(), handler);
                }
            }
        }
        this.acceptHandlers = Collections.unmodifiableMap(map);
        this.inbodySchemaKeys = loadInbodySchemaKeys(objectMapper);
    }

    private record ReceiptRecord(
            UUID id,
            UUID draftId,
            CommandOperationType operationType,
            int expectedRevision,
            String requestFingerprint,
            ReceiptStatus status,
            UUID aiRunId,
            String responseText,
            String errorCode,
            String errorMessage
    ) {}

    public WorkflowCommandResponse patchDraft(UUID actorId, UUID draftId, PatchWorkflowDraftRequest request) {
        long startNanos = System.nanoTime();
        if (actorId == null || draftId == null || request == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "actorId, draftId, and request body are required.");
        }
        String commandKey = validateCommandKey(request.commandKey());
        int expectedRevision = validateExpectedRevision(request.expectedRevision());
        Map<String, Object> safeChanges = request.changes() != null ? request.changes() : Map.of();
        if (safeChanges.isEmpty()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "PATCH changes must not be empty.");
        }
        rejectForbiddenKeys(safeChanges, "changes");
        translateDraftExceptions(() -> {
            AiWorkflowDraftService.validateNoEmbeddedImageBytes(safeChanges, "changes");
            return null;
        });

        Map<String, Object> fpInput = new LinkedHashMap<>();
        fpInput.put("actorId", actorId.toString());
        fpInput.put("draftId", draftId.toString());
        fpInput.put("operationType", CommandOperationType.PATCH.name());
        fpInput.put("expectedRevision", expectedRevision);
        fpInput.put("patchType", request.patchType());
        fpInput.put("changes", safeChanges);
        String fingerprint = draftService.computeFingerprint(fpInput);

        return txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(
                    actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return replayed.get();
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            plannerWrites.require(draft.workflowType());
            boolean allowNeedsInputRangePatch = draft.workflowType() == WorkflowType.PLAN_RANGE_CREATE
                    && draft.status() == WorkflowDraftStatus.NEEDS_INPUT
                    && hasGeneratedPlanDays(currentView.payload());
            boolean allowNeedsInputNutritionPatch = draft.workflowType() == WorkflowType.NUTRITION_MEAL_PLAN
                    && draft.status() == WorkflowDraftStatus.NEEDS_INPUT
                    && hasGeneratedPlanDays(currentView.payload());
            if (draft.status() != WorkflowDraftStatus.DRAFT_READY
                    && !allowNeedsInputRangePatch
                    && !allowNeedsInputNutritionPatch) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "PATCH is only allowed when draft status is DRAFT_READY.");
            }

            Map<String, Object> nextPayload = new LinkedHashMap<>(currentView.payload());
            AgentTimeContext nextTimeContext = currentView.timeContext();
            AgentResolvedPeriod nextResolvedPeriod = currentView.resolvedPeriod();
            Map<String, Object> nextClarification = currentView.clarification();

            WorkflowDraftStatus nextStatus = WorkflowDraftStatus.DRAFT_READY;
            if (draft.workflowType() == WorkflowType.PLAN_DAY_PATCH) {
                verifySourceVersionsForAccept(currentView.sourceVersions());
                applyPlanPatch(actorId, draft, safeChanges, nextPayload);
                if (safeChanges.containsKey("targetDateExpression") || safeChanges.containsKey("targetDate")) {
                    nextTimeContext = resolveFreshTimeContext(actorId);
                    nextResolvedPeriod = resolvePatchedTargetDate(safeChanges, nextTimeContext, nextPayload);
                }
            } else if (draft.workflowType() == WorkflowType.PLAN_RANGE_CREATE) {
                verifySourceVersionsForAccept(currentView.sourceVersions());
                if (safeChanges.containsKey("rangeDayUpdates") || safeChanges.containsKey("summary") || safeChanges.containsKey("templateName")) {
                    applyPlanRangePatch(currentView.resolvedPeriod(), safeChanges, nextPayload);
                } else {
                    applyPlanPatch(actorId, draft, safeChanges, nextPayload);
                }
                // Any edit to a PLAN_RANGE_CREATE draft invalidates prior WF-22 validation
                nextPayload.put("validationLevel", "WF22_INVALIDATED_BY_EDIT");
                nextPayload.put("wf22ValidationPending", true);
                nextPayload.put("validationStatus", "INVALIDATED");
                nextPayload.remove("validationReport");
                nextPayload.remove("validatedRevision");
                nextPayload.remove("referenceReview");
                nextStatus = WorkflowDraftStatus.NEEDS_INPUT;
                nextClarification = Map.of(
                        "clarificationType", "REVALIDATE_PLAN_RANGE",
                        "validationLevel", "WF22_INVALIDATED_BY_EDIT",
                        "wf22ValidationPending", true,
                        "validationStatus", "INVALIDATED"
                );
            } else if (draft.workflowType() == WorkflowType.INBODY_EXTRACT) {
                nextStatus = applyInbodyPatch(safeChanges, currentView.sourceVersions(), nextPayload);
                if (nextStatus == WorkflowDraftStatus.DRAFT_READY) {
                    nextClarification = null;
                }
            } else if (draft.workflowType() == WorkflowType.NUTRITION_MEAL_PLAN) {
                applyNutritionMealPlanPatch(currentView.resolvedPeriod(), safeChanges, nextPayload);
                // Any edit to meal items/quantities/units invalidates prior calculations and validation
                nextPayload.put("totalsComplete", false);
                nextPayload.put("fullyValidated", false);
                nextPayload.put("validationStatus", "NOT_VALIDATED");
                nextPayload.put("mealPlanValidationPending", true);
                nextPayload.put("validationInvalidatedReason", "WF27_INVALIDATED_BY_EDIT");
                nextPayload.remove("validatedRevision");
                nextStatus = WorkflowDraftStatus.NEEDS_INPUT;
                nextClarification = Map.of(
                        "clarificationType", "REVALIDATE_NUTRITION_MEAL_PLAN",
                        "validationStatus", "NOT_VALIDATED",
                        "fullyValidated", false,
                        "totalsComplete", false,
                        "mealPlanValidationPending", true,
                        "message", "Thực đơn đã chỉnh sửa, cần tính lại dinh dưỡng từ Food DB và kiểm chứng lại."
                );
            } else {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "PATCH is not supported for workflow type " + draft.workflowType() + ".");
            }

            // Re-verify authority on the patched payload (e.g., prevent HUMAN_COACH student targeting trainer plan)
            verifyDraftAuthority(actorId, draft, nextPayload, currentView.sourceVersions(), currentView.references());

            int nextRevision = draft.currentRevision() + 1;
            final AgentTimeContext revTimeContext = nextTimeContext;
            final AgentResolvedPeriod revResolvedPeriod = nextResolvedPeriod;
            final WorkflowDraftStatus finalNextStatus = nextStatus;
            final List<String> revMissing = (draft.workflowType() == WorkflowType.INBODY_EXTRACT
                    && finalNextStatus == WorkflowDraftStatus.DRAFT_READY)
                    ? List.of()
                    : currentView.missingData();
            final Map<String, Object> revClarification = nextClarification;
            UUID chatRun = lockPendingChatRun(draft, commandKey);
            translateDraftExceptions(() -> {
                draftService.insertRevisionRow(
                        draft.id(), nextRevision, chatRun, commandKey, fingerprint,
                        revTimeContext, revResolvedPeriod, currentView.sourceVersions(), nextPayload,
                        currentView.explanation(), revMissing, revClarification,
                        currentView.warnings(), currentView.references(), actorId, now
                );
                return null;
            });

            updateDraftRevisionAndStatus(draft.id(), expectedRevision, nextRevision, finalNextStatus, now);

            WorkflowCommandResponse response = new WorkflowCommandResponse(
                    draft.id(),
                    draft.workflowType(),
                    nextRevision,
                    finalNextStatus,
                    CommandOperationType.PATCH,
                    "COMPLETED",
                    nextTimeContext,
                    nextResolvedPeriod,
                    currentView.sourceVersions(),
                    nextPayload,
                    currentView.explanation(),
                    revMissing,
                    revClarification,
                    currentView.warnings(),
                    currentView.references(),
                    null,
                    null,
                    "Draft patched.",
                    WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
            );
            insertCompletedReceipt(actorId, commandKey, draft.id(), CommandOperationType.PATCH,
                    expectedRevision, fingerprint, nextRevision, finalNextStatus, chatRun, response, now);
            draftService.recordAudit(actorId, draft.actorRole(), "WF_DRAFT_PATCHED", draft.id(), now);
            return response;
        });
    }

    public WorkflowCommandResponse clarifyDraft(UUID actorId, UUID draftId, ClarifyWorkflowDraftRequest request) {
        return clarifyDraft(actorId, draftId, request, null, null);
    }

    // Only server-parsed chat slots can enter this overload. Public form keys stay allowlisted.
    WorkflowCommandResponse clarifyDraft(UUID actorId, UUID draftId, ClarifyWorkflowDraftRequest request,
                                         AgentTimeContext turnClock, AgentResolvedPeriod period) {
        return clarifyDraft(actorId, draftId, request, turnClock, period, null);
    }

    WorkflowCommandResponse clarifyDraft(UUID actorId, UUID draftId, ClarifyWorkflowDraftRequest request,
                                         AgentTimeContext turnClock, AgentResolvedPeriod period,
                                         WorkflowRouterModels.WorkflowOperationBudget turnBudget) {
        long startNanos = System.nanoTime();
        if (actorId == null || draftId == null || request == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "actorId, draftId, and request body are required.");
        }
        String commandKey = validateCommandKey(request.commandKey());
        int expectedRevision = validateExpectedRevision(request.expectedRevision());
        String clarificationType = request.clarificationType() != null
                ? request.clarificationType().trim().toUpperCase()
                : "";
        if (!ALLOWED_CLARIFICATION_TYPES.contains(clarificationType)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Unsupported clarificationType: " + request.clarificationType());
        }
        Map<String, Object> safeSelection = request.selection() != null ? request.selection() : Map.of();
        if (safeSelection.isEmpty()
                && turnClock == null && !"REVALIDATE_PLAN_RANGE".equals(clarificationType)
                && !"REVALIDATE_NUTRITION_MEAL_PLAN".equals(clarificationType)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Clarification selection must not be empty.");
        }
        rejectForbiddenKeys(safeSelection, "selection");
        translateDraftExceptions(() -> {
            AiWorkflowDraftService.validateNoEmbeddedImageBytes(safeSelection, "selection");
            return null;
        });

        Map<String, Object> fpInput = new LinkedHashMap<>();
        fpInput.put("actorId", actorId.toString());
        fpInput.put("draftId", draftId.toString());
        fpInput.put("operationType", CommandOperationType.CLARIFY.name());
        fpInput.put("expectedRevision", expectedRevision);
        fpInput.put("clarificationType", clarificationType);
        fpInput.put("selection", safeSelection);
        if (period != null) fpInput.put("proposalPeriod",period.toBindingMap());
        String fingerprint = draftService.computeFingerprint(fpInput);

        // Resolve replay before a disabled flag or any new validation/generation work.
        var prior = txTemplate.execute(status -> {
            var header = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            var view = loadViewStrict(header, header.currentRevision());
            verifyDraftAuthority(actorId, header, view.payload(), view.sourceVersions(), view.references());
            var receipt = checkExistingReceipt(actorId, commandKey, fingerprint, startNanos);
            if (receipt.isEmpty()) plannerWrites.require(header.workflowType());
            return receipt;
        });
        if (prior != null && prior.isPresent()) return prior.get();

        final RangeAttempt attempt = "PROVIDE_RANGE_PREFERENCES".equals(clarificationType)
                ? validatedSelection(actorId,draftId,expectedRevision,safeSelection,turnClock,period)
                : new RangeAttempt(Map.of(),null,null);
        final Map<String,Object> validatedRangePrefs = attempt.rangeInput();
        final WorkflowRangeContextModels.WorkflowRangeContextEnvelope prebuiltRangeEnvelope =
                "PROVIDE_RANGE_PREFERENCES".equals(clarificationType)
                        ? prebuildRangeContextOutsideTx(actorId, draftId, validatedRangePrefs, false,attempt.time(),attempt.period())
                        : null;

        // Replay and authority were checked above. Ask the graph outside the revision write lock.
        final PlanGraph.Step step;
        final RangeRevision revision;
        if (planGraph != null && prebuiltRangeEnvelope != null
                && prebuiltRangeEnvelope.planDecisionAuthorized()
                && (prebuiltRangeEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY
                    || prebuiltRangeEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.NEEDS_INPUT)) {
            var view = translateDraftExceptions(() -> draftService.getDraft(actorId, draftId, null));
            if (view.revision() != expectedRevision)
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_REVISION_CONFLICT", "Bản nháp đã thay đổi.");
            var merged = mergeRangePreferences(view.payload(), validatedRangePrefs);
            revision = rangeRevision(view, prebuiltRangeEnvelope, validatedRangePrefs, merged);
            step = planGraph.workout(prebuiltRangeEnvelope, PlanGraph.cycle(view), commandKey, turnClock != null,
                    expectedRevision, Boolean.TRUE.equals(view.payload().get("combinedRequested")),
                    PlanRevision.withDiet(view.payload(), merged), revision.meals() != null);
        } else {
            step = null;
            revision = null;
        }

        if ("PROVIDE_RANGE_PREFERENCES".equals(clarificationType)
                && (step == null || !step.ask())
                && prebuiltRangeEnvelope != null
                && prebuiltRangeEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY) {
            PlanRangeGenerationService genService = planRangeGenerationServiceProvider != null
                    ? planRangeGenerationServiceProvider.getIfAvailable()
                    : null;
            if (genService != null && genService.isEnabled()) {
                return executePlanRangeClarifyAndGenerate(
                        actorId, draftId, commandKey, expectedRevision, fingerprint,
                        validatedRangePrefs, prebuiltRangeEnvelope, genService, startNanos, turnBudget, step, revision);
            }
        }
        if ("REVALIDATE_PLAN_RANGE".equals(clarificationType)) {
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope revalEnvelope =
                    prebuildRangeContextOutsideTx(actorId, draftId, Map.of(), true,null,null);
            return executePlanRangeRevalidation(
                    actorId, draftId, commandKey, expectedRevision, fingerprint, revalEnvelope, safeSelection, startNanos);
        }
        if ("REVALIDATE_NUTRITION_MEAL_PLAN".equals(clarificationType)
                || "PROVIDE_DIETARY_PREFERENCES".equals(clarificationType)) {
            return executeNutritionMealPlanClarifyOrRevalidate(
                    actorId, draftId, commandKey, expectedRevision, fingerprint,
                    clarificationType, safeSelection, startNanos, turnClock != null);
        }

        return txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(
                    actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return replayed.get();
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            if (draft.status() != WorkflowDraftStatus.NEEDS_INPUT && draft.status() != WorkflowDraftStatus.DRAFT_READY) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "Clarify is not allowed in status " + draft.status() + ".");
            }

            AgentResolvedPeriod nextResolvedPeriod = currentView.resolvedPeriod();
            Map<String, Object> nextPayload = new LinkedHashMap<>(currentView.payload());
            Map<String, Object> nextSourceVersions = new LinkedHashMap<>(currentView.sourceVersions());
            List<String> nextMissing = new ArrayList<>(currentView.missingData());
            Map<String, Object> nextClarification = currentView.clarification() != null
                    ? new LinkedHashMap<>(currentView.clarification())
                    : new LinkedHashMap<>();

            String operationStatus = "COMPLETED";
            String message = "Clarification applied.";

            switch (clarificationType) {
                case "REFRESH_INBODY_SOURCE" -> {
                    if (draft.workflowType() != WorkflowType.INBODY_EXTRACT) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "REFRESH_INBODY_SOURCE is only supported for INBODY_EXTRACT drafts.");
                    }
                    InbodyReportCommandPort reportPort = inbodyReportCommandPortProvider != null
                            ? inbodyReportCommandPortProvider.getIfAvailable()
                            : null;
                    if (reportPort != null) {
                        InbodyReportCommandPort.InbodyReportSnapshot latest = reportPort.latestReport(actorId);
                        nextSourceVersions.put("inbodyReportVersion", latest.version());
                        if (latest.id() != null) {
                            nextSourceVersions.put("inbodyReportId", latest.id().toString());
                        }
                        String priorMeasuredAt = latest.fields() != null ? latest.fields().get("measuredAt") : null;
                        if (priorMeasuredAt != null && priorMeasuredAt.length() >= 10) {
                            nextSourceVersions.put("inbodyMeasuredDate", priorMeasuredAt.substring(0, 10));
                        }
                        if (latest.version() > 0) {
                            nextSourceVersions.put("inbodyPriorReport", Map.of(
                                    "reportId", latest.id() != null ? latest.id().toString() : "",
                                    "version", latest.version(),
                                    "measuredAt", priorMeasuredAt != null ? priorMeasuredAt : "",
                                    "fields", latest.fields() != null ? latest.fields() : Map.of()
                            ));
                        }
                    }
                    message = "InBody source version refreshed.";
                }
                case "PROVIDE_INBODY_MEASURED_AT" -> {
                    if (draft.workflowType() != WorkflowType.INBODY_EXTRACT) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "PROVIDE_INBODY_MEASURED_AT is only supported for INBODY_EXTRACT drafts.");
                    }
                    Object rawMeasuredAt = safeSelection.get("measuredAt");
                    String normalizedMeasuredAt = normalizeInbodyMeasuredAtSelection(
                            rawMeasuredAt != null ? String.valueOf(rawMeasuredAt) : null);
                    WorkflowDraftStatus inbodyStatus = applyInbodyPatch(
                            Map.of("userEditedFields", Map.of("measuredAt", normalizedMeasuredAt)),
                            nextSourceVersions,
                            nextPayload);
                    if (inbodyStatus == WorkflowDraftStatus.DRAFT_READY) {
                        nextMissing.clear();
                        nextClarification.clear();
                        long validMetricCount = countValidInbodyMetrics(nextPayload.get("mergedFields"));
                        message = "Đã đọc được " + validMetricCount + " chỉ số InBody.";
                    } else {
                        nextMissing.remove("measuredAt");
                        if (!nextMissing.contains("inbodyReview")) {
                            nextMissing.add("inbodyReview");
                        }
                        operationStatus = "CONTEXT_NEEDS_INPUT";
                        message = "Đã cập nhật ngày đo cho phiếu InBody.";
                    }
                }
                case "SELECT_PERIOD" -> {
                    nextResolvedPeriod = applyPeriodClarification(currentView, safeSelection);
                    nextMissing.removeIf(item -> "resolvedPeriod".equals(item) || "period".equals(item) || "targetDate".equals(item));
                    nextClarification.put("selectedOptionId", safeSelection.get("optionId"));
                    if (draft.workflowType() == WorkflowType.PLAN_DAY_PATCH && !hasGeneratedPlanDays(nextPayload)) {
                        PlanDayPatchService patchService = planDayPatchServiceProvider != null
                                ? planDayPatchServiceProvider.getIfAvailable()
                                : null;
                        if (patchService != null && nextResolvedPeriod.startDate() != null
                                && nextPayload.get("resolvedExerciseRef") != null) {
                            nextPayload.put("targetDate", nextResolvedPeriod.startDate().toString());
                            PlanDayPatchService.PatchOutcome outcome = patchService.autoSelectSourceAndPatch(
                                    actorId, draft.id(), draft.subjectId(), draft.coachingMode(),
                                    draft.currentRevision() + 1, nextResolvedPeriod.startDate(),
                                    currentView.timeContext(), nextPayload, null);
                            nextSourceVersions.clear();
                            nextSourceVersions.putAll(outcome.sourceVersions());
                            nextPayload.clear();
                            nextPayload.putAll(outcome.payload());
                            nextMissing.clear();
                            nextMissing.addAll(outcome.missingData());
                            nextClarification.clear();
                            if (outcome.clarification() != null) {
                                nextClarification.putAll(outcome.clarification());
                            }
                            operationStatus = outcome.operationStatus();
                            message = outcome.message();
                        }
                    } else if (draft.workflowType() == WorkflowType.PLAN_RANGE_CREATE && !hasGeneratedPlanDays(nextPayload)) {
                        nextClarification.put("nextStep", "GENERATOR_NOT_IMPLEMENTED");
                        operationStatus = "GENERATOR_NOT_IMPLEMENTED";
                        message = "Period selection recorded; plan generation is deferred to WF-21.";
                    }
                }
                case "SELECT_SOURCE_TEMPLATE" -> {
                    applyOptionValidatedClarification(currentView.clarification(), safeSelection, "sourceTemplateId");
                    PlanDayPatchService patchService = planDayPatchServiceProvider != null
                            ? planDayPatchServiceProvider.getIfAvailable()
                            : null;
                    if (draft.workflowType() == WorkflowType.PLAN_DAY_PATCH && patchService != null) {
                        LocalDate targetDate = resolveDraftTargetDate(nextResolvedPeriod, nextPayload);
                        PlanDayPatchService.PatchOutcome outcome = patchService.applySourceSelectionAndPatch(
                                actorId, draft.id(), draft.subjectId(), draft.coachingMode(),
                                draft.currentRevision() + 1, targetDate, nextPayload, safeSelection
                        );
                        nextSourceVersions.clear();
                        nextSourceVersions.putAll(outcome.sourceVersions());
                        nextPayload.clear();
                        nextPayload.putAll(outcome.payload());
                        nextMissing.clear();
                        nextMissing.addAll(outcome.missingData());
                        nextClarification.clear();
                        if (outcome.clarification() != null) {
                            nextClarification.putAll(outcome.clarification());
                        }
                        nextClarification.put("selectedOptionId", safeSelection.get("optionId"));
                        operationStatus = outcome.operationStatus();
                        message = outcome.message();
                    } else {
                        Object tmplId = safeSelection.get("sourceTemplateId") != null
                                ? safeSelection.get("sourceTemplateId")
                                : safeSelection.get("optionId");
                        if (tmplId != null) {
                            nextSourceVersions.put("sourceTemplateId", String.valueOf(tmplId));
                        }
                        if (safeSelection.get("sourceTemplateVersion") != null) {
                            nextSourceVersions.put("sourceTemplateVersion", safeSelection.get("sourceTemplateVersion"));
                        }
                        nextMissing.removeIf(item -> "sourceTemplate".equals(item) || "sourceTemplateId".equals(item));
                        nextClarification.put("selectedOptionId", safeSelection.get("optionId"));
                    }
                }
                case "SELECT_EXERCISE_MATCH" -> {
                    applyOptionValidatedClarification(currentView.clarification(), safeSelection, "source");
                    Map<String, Object> matchedOption = findSelectedOptionMap(currentView.clarification(), safeSelection);
                    String src = matchedOption != null && matchedOption.get("source") != null
                            ? String.valueOf(matchedOption.get("source")).trim().toUpperCase()
                            : String.valueOf(safeSelection.getOrDefault("source", "CUSTOM")).trim().toUpperCase();
                    if (matchedOption != null && safeSelection.get("source") != null
                            && !src.equals(String.valueOf(safeSelection.get("source")).trim().toUpperCase())) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Selection source does not match the selected clarification option.");
                    }
                    if (!"CATALOG".equals(src) && !"CUSTOM".equals(src) && !"RECOGNIZED".equals(src)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Exercise match source must be CATALOG, CUSTOM, or RECOGNIZED.");
                    }

                    UUID sourceMediaId = parseOptionalUuid(nextPayload.get("sourceMediaId"));
                    UUID recognitionTurnId = parseOptionalUuid(nextPayload.get("recognitionTurnId"));
                    UUID recognitionId = parseOptionalUuid(nextPayload.get("sourceRecognitionId"));
                    ExerciseCatalogMatcherService matcher = catalogMatcherProvider != null
                            ? catalogMatcherProvider.getIfAvailable()
                            : null;

                    Map<String, Object> exerciseRef = null;
                    if ("RECOGNIZED".equals(src)) {
                        if (matchedOption == null) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "RECOGNIZED option must match draft clarification options.");
                        }
                        UUID recId = parseOptionalUuid(matchedOption.get("recognitionId"));
                        UUID recMediaId = parseOptionalUuid(matchedOption.get("mediaId"));
                        UUID recTurnId = parseOptionalUuid(matchedOption.get("turnId"));
                        String label = matchedOption.get("displayName") != null
                                ? String.valueOf(matchedOption.get("displayName")) : "";
                        String observed = matchedOption.get("observedExercise") != null
                                ? String.valueOf(matchedOption.get("observedExercise")) : label;
                        if (matcher != null) {
                            ExerciseRecognitionContextService.RecognitionSummary recSummary =
                                    new ExerciseRecognitionContextService.RecognitionSummary(
                                            recId, draft.conversationId(), recTurnId, recMediaId, null,
                                            "SUPPORTED", label, observed, null, null, null,
                                            "CACHE", null, null, null, null, false, Instant.now(clock));
                            ExerciseCatalogMatcherService.ExerciseMatchResult matchRes =
                                    matcher.matchFromRecognition(recSummary);
                            if (matchRes.status() == ExerciseCatalogMatcherService.MatchStatus.MATCHED) {
                                exerciseRef = matchRes.resolvedExerciseRef().toMap();
                            } else if (matchRes.status() == ExerciseCatalogMatcherService.MatchStatus.UNMATCHED) {
                                exerciseRef = matchRes.proposedCustomRef().toMap();
                            } else if (matchRes.status() == ExerciseCatalogMatcherService.MatchStatus.AMBIGUOUS) {
                                List<Map<String, Object>> optionMaps = matchRes.candidates().stream()
                                        .map(ExerciseCatalogMatcherService.MatchCandidate::toOptionMap)
                                        .toList();
                                if (matchRes.proposedCustomRef() != null) {
                                    nextPayload.put("proposedCustomRef", matchRes.proposedCustomRef().toMap());
                                }
                                nextPayload.put("sourceRecognitionId", recId != null ? recId.toString() : null);
                                nextPayload.put("sourceMediaId", recMediaId != null ? recMediaId.toString() : null);
                                nextPayload.put("recognitionTurnId", recTurnId != null ? recTurnId.toString() : null);
                                nextMissing.clear();
                                nextMissing.add("exerciseMatch");
                                nextClarification.clear();
                                nextClarification.put("clarificationType", "SELECT_EXERCISE_MATCH");
                                nextClarification.put("question", matchRes.clarificationQuestion());
                                nextClarification.put("options", optionMaps);
                                operationStatus = "CLARIFICATION_REQUIRED";
                                message = matchRes.clarificationQuestion();
                            }
                        }
                    } else if ("CUSTOM".equals(src)) {
                        if (safeSelection.get("catalogExerciseId") != null || safeSelection.get("catalogVariationId") != null) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "CUSTOM exercise cannot specify catalogExerciseId or catalogVariationId.");
                        }
                        String chosenName = safeSelection.get("displayName") != null
                                ? String.valueOf(safeSelection.get("displayName"))
                                : (matchedOption != null && matchedOption.get("displayName") != null
                                        ? String.valueOf(matchedOption.get("displayName"))
                                        : null);
                        String chosenVariant = safeSelection.get("variantLabel") != null
                                ? String.valueOf(safeSelection.get("variantLabel"))
                                : (matchedOption != null && matchedOption.get("variantLabel") != null
                                        ? String.valueOf(matchedOption.get("variantLabel"))
                                        : null);
                        if (matcher != null) {
                            exerciseRef = matcher.buildUserConfirmedCustomReference(
                                    chosenName, chosenVariant, sourceMediaId, recognitionTurnId, recognitionId).toMap();
                        } else {
                            exerciseRef = new LinkedHashMap<>();
                            exerciseRef.put("source", "CUSTOM");
                            exerciseRef.put("catalogExerciseId", null);
                            exerciseRef.put("catalogVariationId", null);
                            exerciseRef.put("displayName", chosenName);
                            exerciseRef.put("variantLabel", chosenVariant);
                            exerciseRef.put("confirmationState", "USER_CONFIRMED_CUSTOM");
                            exerciseRef.put("matchMethod", "USER_CONFIRMED_CUSTOM");
                        }
                    } else {
                        Object rawExId = matchedOption != null
                                ? matchedOption.get("catalogExerciseId")
                                : safeSelection.get("catalogExerciseId");
                        Object rawVarId = matchedOption != null
                                ? matchedOption.get("catalogVariationId")
                                : safeSelection.get("catalogVariationId");
                        if (matchedOption != null && safeSelection.get("catalogExerciseId") != null
                                && !Objects.equals(String.valueOf(rawExId), String.valueOf(safeSelection.get("catalogExerciseId")))) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "catalogExerciseId does not match the selected clarification option.");
                        }
                        if (matchedOption != null && safeSelection.get("catalogVariationId") != null
                                && !Objects.equals(String.valueOf(rawVarId), String.valueOf(safeSelection.get("catalogVariationId")))) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "catalogVariationId does not match the selected clarification option.");
                        }
                        validateUuidField(rawExId, "catalogExerciseId");
                        UUID exUuid = UUID.fromString(String.valueOf(rawExId));
                        UUID varUuid = null;
                        if (rawVarId != null) {
                            validateUuidField(rawVarId, "catalogVariationId");
                            varUuid = UUID.fromString(String.valueOf(rawVarId));
                        }
                        if (matcher != null) {
                            exerciseRef = matcher.revalidateAndBuildCatalogReference(
                                    exUuid, varUuid, sourceMediaId, recognitionTurnId, recognitionId).toMap();
                        } else {
                            exerciseRef = new LinkedHashMap<>();
                            exerciseRef.put("source", "CATALOG");
                            exerciseRef.put("catalogExerciseId", exUuid.toString());
                            if (varUuid != null) {
                                exerciseRef.put("catalogVariationId", varUuid.toString());
                            }
                            if (safeSelection.get("displayName") != null) {
                                exerciseRef.put("displayName", String.valueOf(safeSelection.get("displayName")));
                            }
                            exerciseRef.put("confirmationState", "USER_SELECTED_CATALOG");
                            exerciseRef.put("matchMethod", "USER_SELECTED_CATALOG");
                        }
                    }

                    if (exerciseRef != null) {
                        nextPayload.put("resolvedExerciseRef", exerciseRef);
                        nextMissing.removeIf(item -> "exerciseMatch".equals(item) || "exerciseReference".equals(item));
                        nextClarification.put("selectedOptionId", safeSelection.get("optionId"));
                        PlanDayPatchService patchService = planDayPatchServiceProvider != null
                                ? planDayPatchServiceProvider.getIfAvailable()
                                : null;
                        if (draft.workflowType() == WorkflowType.PLAN_DAY_PATCH && !hasGeneratedPlanDays(nextPayload)) {
                            if (patchService != null) {
                                LocalDate targetDate = resolveDraftTargetDate(nextResolvedPeriod, nextPayload);
                                PlanDayPatchService.PatchOutcome outcome = patchService.autoSelectSourceAndPatch(
                                        actorId, draft.id(), draft.subjectId(), draft.coachingMode(),
                                        draft.currentRevision() + 1, targetDate,
                                        currentView.timeContext(), nextPayload, null);
                                nextSourceVersions.clear();
                                nextSourceVersions.putAll(outcome.sourceVersions());
                                nextPayload.clear();
                                nextPayload.putAll(outcome.payload());
                                nextMissing.clear();
                                nextMissing.addAll(outcome.missingData());
                                nextClarification.clear();
                                if (outcome.clarification() != null) {
                                    nextClarification.putAll(outcome.clarification());
                                }
                                operationStatus = outcome.operationStatus();
                                message = outcome.message();
                            } else {
                                nextClarification.put("nextStep", "WF_PLAN_PATCH_NOT_IMPLEMENTED");
                                if (!nextMissing.contains("planPatch")) {
                                    nextMissing.add("planPatch");
                                }
                                operationStatus = "PLAN_PATCH_NOT_IMPLEMENTED";
                                message = "Exercise selection recorded; plan day patch is deferred to WF-12.";
                            }
                        }
                    }
                }
                case "PROVIDE_MISSING_TIME" -> {
                    Object rawTime = safeSelection.get("time");
                    if (!(rawTime instanceof String timeStr) || timeStr.isBlank()) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "time (HH:mm) is required for PROVIDE_MISSING_TIME.");
                    }
                    try {
                        LocalTime.parse(timeStr.trim());
                    } catch (DateTimeParseException ex) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Invalid time format; expected HH:mm.");
                    }
                    PlanDayPatchService patchService = planDayPatchServiceProvider != null
                            ? planDayPatchServiceProvider.getIfAvailable()
                            : null;
                    if (draft.workflowType() == WorkflowType.PLAN_DAY_PATCH
                            && patchService != null
                            && nextPayload.get("addedItemId") != null) {
                        LocalDate targetDate = resolveDraftTargetDate(nextResolvedPeriod, nextPayload);
                        PlanDayPatchService.PatchOutcome outcome = patchService.applyMissingTime(
                                draft.id(), draft.currentRevision() + 1, targetDate,
                                nextSourceVersions, nextPayload, timeStr.trim());
                        nextPayload.clear();
                        nextPayload.putAll(outcome.payload());
                        nextMissing.clear();
                        nextMissing.addAll(outcome.missingData());
                        nextClarification.clear();
                        operationStatus = outcome.operationStatus();
                        message = outcome.message();
                    } else {
                        nextPayload.put("time", timeStr.trim());
                        if (nextPayload.get("addedExercise") instanceof Map<?, ?> added) {
                            @SuppressWarnings("unchecked")
                            Map<String, Object> updatedAdded = new LinkedHashMap<>((Map<String, Object>) added);
                            updatedAdded.put("time", timeStr.trim());
                            nextPayload.put("addedExercise", updatedAdded);
                        }
                        nextMissing.removeIf(item -> "time".equals(item) || "missingTime".equals(item));
                    }
                }
                case "PROVIDE_RANGE_PREFERENCES" -> {
                    if (draft.workflowType() != WorkflowType.PLAN_RANGE_CREATE) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "PROVIDE_RANGE_PREFERENCES is only supported for PLAN_RANGE_CREATE drafts.");
                    }
                    Map<String, Object> mergedPrefs = mergeRangePreferences(currentView.payload(), validatedRangePrefs);
                    Map<String, String> mergedSources = mergeRangePreferenceSources(currentView.payload(), validatedRangePrefs);
                    nextPayload.put("preferences", mergedPrefs);
                    nextPayload.put("preferenceSources", mergedSources);

                    if (prebuiltRangeEnvelope != null) {
                        if (prebuiltRangeEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.RESTRICTED) {
                            throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_COACHING_AUTHORITY_DENIED",
                                    "Coaching authority denied while rebuilding range context.");
                        }
                        if (prebuiltRangeEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.ERROR) {
                            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CONTEXT_QUERY_FAILED",
                                    "Domain query failed while rebuilding range context.");
                        }
                        nextSourceVersions.clear();
                        nextSourceVersions.putAll(prebuiltRangeEnvelope.sourceVersions());
                        if (revision != null) {
                            if (revision.meals() != null) {
                                revision.meals().copyTo(nextPayload, nextSourceVersions, expectedRevision + 1);
                            } else if (nextPayload.remove("nutritionPlan") instanceof Map<?,?> menu
                                    && menu.get("dietaryProfile") instanceof Map<?,?> diet) {
                                nextPayload.put("pendingMealProfile",diet);
                            }
                        }
                        nextResolvedPeriod = prebuiltRangeEnvelope.requestedPeriod();
                        nextPayload.put("contextReadiness", prebuiltRangeEnvelope.readiness().name());
                        nextPayload.put("contextBuiltAt", prebuiltRangeEnvelope.builtAt().toString());
                        nextPayload.put("consistencyNote", prebuiltRangeEnvelope.consistencyNote());
                        nextMissing.clear();
                        prebuiltRangeEnvelope.missingData().stream()
                                .filter(m -> "REQUIRED".equals(m.severity()))
                                .map(WorkflowRangeContextModels.MissingDataItem::field)
                                .forEach(nextMissing::add);
                        nextClarification.put("clarificationType", "PROVIDE_RANGE_PREFERENCES");
                        nextClarification.put("prompts", prebuiltRangeEnvelope.clarifications().stream().map(c -> {
                            Map<String, Object> m = new LinkedHashMap<>();
                            m.put("field", c.field());
                            m.put("reasonCode", c.reasonCode());
                            m.put("question", c.question());
                            return m;
                        }).toList());
                        if (step != null && step.ask()) {
                            step.apply(nextMissing, nextClarification);
                            nextPayload.remove("nextStep");
                            operationStatus = "CONTEXT_NEEDS_INPUT";
                            message = step.question();
                        } else if (prebuiltRangeEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY) {
                            nextPayload.put("nextStep", "GENERATOR_NOT_IMPLEMENTED");
                            nextClarification.put("nextStep", "GENERATOR_NOT_IMPLEMENTED");
                            operationStatus = "CONTEXT_READY_GENERATOR_PENDING";
                            message = "Preferences recorded and range context is READY; plan generation is deferred to WF-21.";
                        } else {
                            nextPayload.remove("nextStep");
                            nextClarification.remove("nextStep");
                            operationStatus = "CONTEXT_NEEDS_INPUT";
                            message = "Preferences recorded; additional required inputs are still needed.";
                        }
                    } else {
                        operationStatus = "CONTEXT_NEEDS_INPUT";
                        message = "Preferences recorded on draft.";
                    }
                }
                default -> throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Unsupported clarificationType.");
            }

            WorkflowDraftStatus nextStatus = determinePostClarifyStatus(
                    draft.workflowType(), nextMissing, nextResolvedPeriod, nextPayload);
            verifyDraftAuthority(actorId, draft, nextPayload, nextSourceVersions, currentView.references());

            int nextRevision = draft.currentRevision() + 1;
            final AgentResolvedPeriod revResolvedPeriod = nextResolvedPeriod;
            UUID chatRun = lockPendingChatRun(draft, commandKey);
            translateDraftExceptions(() -> {
                draftService.insertRevisionRow(
                        draft.id(), nextRevision, chatRun, commandKey, fingerprint,
                        attempt.time() != null ? attempt.time() : currentView.timeContext(), revResolvedPeriod, nextSourceVersions, nextPayload,
                        currentView.explanation(), nextMissing, nextClarification,
                        currentView.warnings(), currentView.references(), actorId, now
                );
                return null;
            });
            updateDraftRevisionAndStatus(draft.id(), expectedRevision, nextRevision, nextStatus, now);

            WorkflowCommandResponse response = new WorkflowCommandResponse(
                    draft.id(),
                    draft.workflowType(),
                    nextRevision,
                    nextStatus,
                    CommandOperationType.CLARIFY,
                    operationStatus,
                    attempt.time() != null ? attempt.time() : currentView.timeContext(),
                    nextResolvedPeriod,
                    nextSourceVersions,
                    nextPayload,
                    currentView.explanation(),
                    nextMissing,
                    nextClarification,
                    currentView.warnings(),
                    currentView.references(),
                    null,
                    null,
                    message,
                    WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
            );
            insertCompletedReceipt(actorId, commandKey, draft.id(), CommandOperationType.CLARIFY,
                    expectedRevision, fingerprint, nextRevision, nextStatus, chatRun, response, now);
            draftService.recordAudit(actorId, draft.actorRole(), "WF_DRAFT_CLARIFIED", draft.id(), now);
            return response;
        });
    }

    public WorkflowCommandResponse decideDraft(UUID actorId, UUID draftId, WorkflowDecisionRequest request) {
        long startNanos = System.nanoTime();
        if (actorId == null || draftId == null || request == null || request.action() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "actorId, draftId, and decision action are required.");
        }
        String commandKey = validateCommandKey(request.commandKey());
        int expectedRevision = validateExpectedRevision(request.expectedRevision());
        DecisionAction action = request.action();
        CommandOperationType opType = switch (action) {
            case ACCEPT -> CommandOperationType.ACCEPT;
            case REJECT -> CommandOperationType.REJECT;
            case CANCEL -> CommandOperationType.CANCEL;
        };

        Map<String, Object> fpInput = new LinkedHashMap<>();
        fpInput.put("actorId", actorId.toString());
        fpInput.put("draftId", draftId.toString());
        fpInput.put("operationType", opType.name());
        fpInput.put("expectedRevision", expectedRevision);
        fpInput.put("action", action.name());
        fpInput.put("saveMode", request.saveMode());
        if (request.templateName() != null) {
            fpInput.put("templateName", request.templateName());
        }
        String fingerprint = draftService.computeFingerprint(fpInput);

        if (action == DecisionAction.ACCEPT && acceptHandlers.containsKey(WorkflowType.PLAN_RANGE_CREATE)) {
            WorkflowCommandResponse rangeAcceptResp = tryExecutePlanRangeAcceptWithSourceGuard(
                    actorId, draftId, commandKey, expectedRevision, fingerprint, request, startNanos);
            if (rangeAcceptResp != null) {
                return rangeAcceptResp;
            }
        }

        return txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(
                    actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return replayed.get();
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);

            if (action == DecisionAction.REJECT) {
                if (draft.status() != WorkflowDraftStatus.DRAFT_READY) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                            "REJECT is only allowed when draft status is DRAFT_READY.");
                }
                return completeTerminalDecision(
                        actorId, draft, currentView, expectedRevision, commandKey, fingerprint,
                        CommandOperationType.REJECT, WorkflowDraftStatus.REJECTED,
                        "WF_DRAFT_REJECTED", null, "Draft rejected.", now, startNanos);
            }

            if (action == DecisionAction.CANCEL) {
                if (draft.status() != WorkflowDraftStatus.NEEDS_INPUT && draft.status() != WorkflowDraftStatus.DRAFT_READY) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                            "CANCEL is not allowed in status " + draft.status() + ".");
                }
                return completeTerminalDecision(
                        actorId, draft, currentView, expectedRevision, commandKey, fingerprint,
                        CommandOperationType.CANCEL, WorkflowDraftStatus.CANCELLED,
                        "WF_DRAFT_CANCELLED", null, "Draft cancelled.", now, startNanos);
            }

            // ACCEPT path
            if (draft.workflowType() == WorkflowType.EXERCISE_IDENTIFY) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "EXERCISE_IDENTIFY drafts do not support ACCEPT.");
            }
            boolean unverifiedMealPlanAccept = draft.workflowType() == WorkflowType.NUTRITION_MEAL_PLAN
                    && draft.status() == WorkflowDraftStatus.NEEDS_INPUT
                    && "UNVERIFIED".equals(currentView.payload() != null ? currentView.payload().get("validationStatus") : null)
                    && !Boolean.TRUE.equals(currentView.payload() != null ? currentView.payload().get("mealPlanValidationPending") : null);
            if (draft.status() != WorkflowDraftStatus.DRAFT_READY && !unverifiedMealPlanAccept) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "ACCEPT is only allowed when draft status is DRAFT_READY.");
            }

            verifySourceVersionsForAccept(currentView.sourceVersions());

            WorkflowAcceptHandler handler = acceptHandlers.get(draft.workflowType());
            if (handler == null) {
                throw new AiWorkflowException(HttpStatus.NOT_IMPLEMENTED, "WF_DOMAIN_HANDLER_NOT_IMPLEMENTED",
                        "Domain save handler is not implemented for workflow type " + draft.workflowType()
                                + " (deferred to WF-14/WF-18).");
            }

            String childCommandKey = commandKey + ":accept:" + draft.id() + ":rev:" + expectedRevision;
            WorkflowAcceptHandler.AcceptContext acceptCtx = new WorkflowAcceptHandler.AcceptContext(
                    actorId,
                    draft.actorRole(),
                    draft.subjectId(),
                    draft.coachingMode(),
                    draft.coachingPeriodId(),
                    draft.id(),
                    expectedRevision,
                    draft.workflowType(),
                    commandKey,
                    childCommandKey,
                    request.saveMode(),
                    request.templateName(),
                    currentView.payload(),
                    currentView.sourceVersions(),
                    currentView.references(),
                    currentView.resolvedPeriod(),
                    currentView.timeContext()
            );

            Map<String, Object> domainResult = handler.accept(acceptCtx);
            WorkflowDraftStatus terminalStatus = switch (draft.workflowType()) {
                case INBODY_EXTRACT -> WorkflowDraftStatus.INBODY_SAVED;
                case NUTRITION_MEAL_PLAN -> WorkflowDraftStatus.MEAL_PLAN_SAVED;
                default -> WorkflowDraftStatus.SAVED_TO_LIBRARY;
            };
            String auditAction = switch (terminalStatus) {
                case INBODY_SAVED -> "WF_INBODY_CONFIRMED";
                case MEAL_PLAN_SAVED -> "WF_MEAL_PLAN_REFERENCE_SAVED";
                default -> "WF_DRAFT_ACCEPTED";
            };

            return completeTerminalDecision(
                    actorId, draft, currentView, expectedRevision, commandKey, fingerprint,
                    CommandOperationType.ACCEPT, terminalStatus, auditAction,
                    domainResult, "Draft accepted.", now, startNanos);
        });
    }

    /**
     * Minimal in-flight operation registration (executed in a short transaction BEFORE external LLM/provider work).
     * Never keeps DB transaction open during external calls.
     * Only PATCH and CLARIFY are allowed; async CLARIFY requires a non-null aiRunId.
     */
    public WorkflowCommandResponse startInFlightOperation(
            UUID actorId,
            UUID draftId,
            String commandKeyRaw,
            int expectedRevision,
            CommandOperationType operationType,
            Map<String, Object> requestBody,
            UUID aiRunId
    ) {
        long startNanos = System.nanoTime();
        if (actorId == null || draftId == null || operationType == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "actorId, draftId, and operationType are required.");
        }
        if (operationType != CommandOperationType.PATCH && operationType != CommandOperationType.CLARIFY) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "In-flight operations are only allowed for PATCH and CLARIFY.");
        }
        if (operationType == CommandOperationType.CLARIFY && aiRunId == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "aiRunId is required for in-flight CLARIFY operations; code-only clarify must use clarifyDraft.");
        }
        String commandKey = validateCommandKey(commandKeyRaw);
        validateExpectedRevision(expectedRevision);
        Map<String, Object> safeBody = requestBody != null ? requestBody : Map.of();

        Map<String, Object> fpInput = new LinkedHashMap<>();
        fpInput.put("actorId", actorId.toString());
        fpInput.put("draftId", draftId.toString());
        fpInput.put("operationType", operationType.name());
        fpInput.put("expectedRevision", expectedRevision);
        fpInput.put("aiRunId", aiRunId != null ? aiRunId.toString() : null);
        fpInput.put("requestBody", safeBody);
        String fingerprint = draftService.computeFingerprint(fpInput);

        return txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(
                    actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return replayed.get();
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            plannerWrites.require(draft.workflowType());
            if (aiRunId != null) {
                translateDraftExceptions(() -> {
                    draftService.verifyAiRunValidForMutation(aiRunId, actorId, draft.subjectId());
                    return null;
                });
            }

            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_workflow_command_receipts (
                        actor_id, command_key, draft_id, operation_type, expected_revision,
                        request_fingerprint, status, ai_run_id, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, 'IN_FLIGHT', ?, ?, ?)
                    """,
                    actorId, commandKey, draft.id(), operationType.name(), expectedRevision,
                    fingerprint, aiRunId, Timestamp.from(now), Timestamp.from(now));

            return new WorkflowCommandResponse(
                    draft.id(),
                    draft.workflowType(),
                    draft.currentRevision(),
                    draft.status(),
                    operationType,
                    "IN_FLIGHT",
                    currentView.timeContext(),
                    currentView.resolvedPeriod(),
                    currentView.sourceVersions(),
                    currentView.payload(),
                    currentView.explanation(),
                    currentView.missingData(),
                    currentView.clarification(),
                    currentView.warnings(),
                    currentView.references(),
                    null,
                    aiRunId,
                    "Operation is in progress.",
                    WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
            );
        });
    }

    /**
     * Hardened conditional completion guard for out-of-transaction operations.
     * Enforces strict receipt binding (actorId, draftId, commandKey, operationType, expectedRevision, aiRunId),
     * re-verifies current permissions/AiRun/expiry, restricts nextStatus to NEEDS_INPUT/DRAFT_READY,
     * and distinguishes binding conflict vs ALREADY_COMPLETED vs DISCARDED_LATE.
     */
    public OperationCompletionResult completeInFlightOperation(
            UUID actorId,
            UUID draftId,
            String commandKeyRaw,
            CommandOperationType expectedOperationType,
            int expectedBaseRevision,
            UUID expectedAiRunId,
            WorkflowDraftStatus nextStatus,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> payload,
            String explanation,
            List<String> missingData,
            Map<String, Object> clarification,
            List<String> warnings
    ) {
        long startNanos = System.nanoTime();
        if (actorId == null || draftId == null || expectedOperationType == null || nextStatus == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "actorId, draftId, expectedOperationType, and nextStatus are required.");
        }
        if (expectedOperationType != CommandOperationType.PATCH && expectedOperationType != CommandOperationType.CLARIFY) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Only PATCH and CLARIFY operations can complete via completeInFlightOperation.");
        }
        if (nextStatus != WorkflowDraftStatus.NEEDS_INPUT && nextStatus != WorkflowDraftStatus.DRAFT_READY) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Generic operation completion cannot set status " + nextStatus
                            + "; only NEEDS_INPUT or DRAFT_READY is allowed.");
        }
        validateExpectedRevision(expectedBaseRevision);
        String commandKey = validateCommandKey(commandKeyRaw);
        if (payload != null) {
            translateDraftExceptions(() -> {
                AiWorkflowDraftService.validateNoEmbeddedImageBytes(payload, "payload");
                return null;
            });
        }
        if (clarification != null) {
            translateDraftExceptions(() -> {
                AiWorkflowDraftService.validateNoEmbeddedImageBytes(clarification, "clarification");
                return null;
            });
        }

        return txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, true);
            Optional<ReceiptRecord> existingOpt = findReceipt(actorId, commandKey);
            if (existingOpt.isEmpty()) {
                if (draft == null) {
                    return new OperationCompletionResult(
                            OperationCompletionOutcome.DISCARDED_LATE, draftId, 0,
                            WorkflowDraftStatus.CANCELLED, "WF_DRAFT_NOT_FOUND");
                }
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_COMMAND_CONFLICT",
                        "No registered operation receipt exists for commandKey.");
            }
            ReceiptRecord receipt = existingOpt.get();

            // 1. Strict binding verification BEFORE mutating draft or receipt
            if (!receipt.draftId().equals(draftId)
                    || receipt.operationType() != expectedOperationType
                    || receipt.expectedRevision() != expectedBaseRevision
                    || (expectedAiRunId != null && !Objects.equals(receipt.aiRunId(), expectedAiRunId))) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_COMMAND_CONFLICT",
                        "Operation completion does not match receipt binding (draftId, operationType, expectedRevision, or aiRunId).");
            }
            if (receipt.operationType() == CommandOperationType.CLARIFY && receipt.aiRunId() == null) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CLARIFY in-flight operation requires a bound aiRunId.");
            }
            if (draft == null) {
                return new OperationCompletionResult(
                        OperationCompletionOutcome.DISCARDED_LATE, draftId, 0,
                        WorkflowDraftStatus.CANCELLED, "WF_DRAFT_NOT_FOUND");
            }

            // 2. Re-verify current actor/capability/coaching/media authority BEFORE applying or replaying
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            Map<String, Object> safePayload = payload != null ? payload : currentView.payload();
            verifyDraftAuthority(actorId, draft, safePayload, currentView.sourceVersions(), currentView.references());

            // 3. Idempotent replay vs already failed/recovered receipt
            if (receipt.status() == ReceiptStatus.COMPLETED) {
                return new OperationCompletionResult(
                        OperationCompletionOutcome.ALREADY_COMPLETED,
                        draft.id(),
                        draft.currentRevision(),
                        draft.status(),
                        "WF_ALREADY_COMPLETED"
                );
            }
            if (receipt.status() == ReceiptStatus.FAILED) {
                return new OperationCompletionResult(
                        OperationCompletionOutcome.DISCARDED_LATE,
                        draft.id(),
                        draft.currentRevision(),
                        draft.status(),
                        receipt.errorCode() != null ? receipt.errorCode() : "WF_OPERATION_INTERRUPTED"
                );
            }

            // 4. Verify AiRun validity, draft expiry, and non-stale state/revision
            boolean aiRunInvalid = false;
            if (receipt.aiRunId() != null) {
                try {
                    draftService.verifyAiRunValidForMutation(receipt.aiRunId(), actorId, draft.subjectId());
                } catch (AiRunAccessDeniedException ex) {
                    throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_ACCESS_DENIED", ex.getMessage());
                } catch (AiRunLifecycleConflictException ex) {
                    aiRunInvalid = true;
                }
            }

            Instant now = Instant.now(clock);
            boolean expired = draft.expiresAt() != null && !now.isBefore(draft.expiresAt());
            if (draft.erasedAt() != null
                    || draft.status().isTerminal()
                    || draft.status() == WorkflowDraftStatus.FAILED
                    || draft.currentRevision() != expectedBaseRevision
                    || expired
                    || aiRunInvalid) {
                String reasonCode = expired ? "WF_DRAFT_EXPIRED" : "WF_LATE_COMPLETION_DISCARDED";
                jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_command_receipts
                        SET status = 'FAILED',
                            error_code = ?,
                            error_message = 'Late operation result discarded because draft expired, terminated, changed revision, or AiRun was invalidated.',
                            updated_at = ?
                        WHERE id = ? AND status = 'IN_FLIGHT'
                        """, reasonCode, Timestamp.from(now), receipt.id());
                return new OperationCompletionResult(
                        OperationCompletionOutcome.DISCARDED_LATE,
                        draft.id(),
                        draft.currentRevision(),
                        draft.status(),
                        reasonCode
                );
            }

            plannerWrites.require(draft.workflowType());
            // 5. Reject fake DRAFT_READY when required data/period/plan days are missing
            List<String> safeMissing = missingData != null ? missingData : currentView.missingData();
            AgentResolvedPeriod nextPeriod = resolvedPeriod != null ? resolvedPeriod : currentView.resolvedPeriod();
            if (nextStatus == WorkflowDraftStatus.DRAFT_READY) {
                if (!safeMissing.isEmpty()
                        || safePayload.isEmpty()
                        || (nextPeriod != null && nextPeriod.status() != AgentResolvedPeriod.Status.RESOLVED)
                        || (draft.workflowType() == WorkflowType.PLAN_RANGE_CREATE && (!hasGeneratedPlanDays(safePayload)
                            || !PlanSchedule.valid((Map<?,?>)safePayload.get("days"),safePayload.get("preferences"))))) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Cannot set DRAFT_READY when required data, resolvedPeriod, or plan days are missing.");
                }
            }

            // 6. Commit immutable revision + update draft + complete receipt atomically
            int nextRevision = draft.currentRevision() + 1;
            List<String> safeWarnings = warnings != null ? warnings : currentView.warnings();
            String nextExplanation = explanation != null ? explanation : currentView.explanation();
            Map<String, Object> nextClarification = clarification != null ? clarification : currentView.clarification();

            translateDraftExceptions(() -> {
                draftService.insertRevisionRow(
                        draft.id(), nextRevision, receipt.aiRunId(), commandKey, receipt.requestFingerprint(),
                        currentView.timeContext(), nextPeriod,
                        currentView.sourceVersions(), safePayload,
                        nextExplanation, safeMissing, nextClarification,
                        safeWarnings, currentView.references(), actorId, now
                );
                return null;
            });
            updateDraftRevisionAndStatus(draft.id(), expectedBaseRevision, nextRevision, nextStatus, now);

            WorkflowCommandResponse response = new WorkflowCommandResponse(
                    draft.id(),
                    draft.workflowType(),
                    nextRevision,
                    nextStatus,
                    receipt.operationType(),
                    "COMPLETED",
                    currentView.timeContext(),
                    nextPeriod,
                    currentView.sourceVersions(),
                    safePayload,
                    nextExplanation,
                    safeMissing,
                    nextClarification,
                    safeWarnings,
                    currentView.references(),
                    null,
                    receipt.aiRunId(),
                    "Operation completed.",
                    WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
            );
            completeReceipt(jdbcTemplate.update("""
                    UPDATE fitness.ai_workflow_command_receipts
                    SET status = 'COMPLETED',
                        resulting_revision = ?,
                        resulting_status = ?,
                        response_json = CAST(? AS jsonb),
                        updated_at = ?
                    WHERE id = ? AND status = 'IN_FLIGHT'
                    """,
                    nextRevision, nextStatus.name(), draftService.toJson(response), Timestamp.from(now), receipt.id()));
            draftService.recordAudit(actorId, draft.actorRole(), "WF_DRAFT_OPERATION_COMPLETED", draft.id(), now);
            return new OperationCompletionResult(
                    OperationCompletionOutcome.APPLIED,
                    draft.id(),
                    nextRevision,
                    nextStatus,
                    "COMPLETED"
            );
        });
    }

    /**
     * Crash-recovery helper for interrupted IN_FLIGHT operations (similar to AiRunOrphanRecoveryService).
     * Marks expired IN_FLIGHT receipts FAILED so clients can retry with a new commandKey without re-running stale work.
     */
    public int recoverStaleInFlightOperations(Duration maxAge) {
        if (maxAge == null || maxAge.isNegative()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "maxAge must be non-negative.");
        }
        Instant now = Instant.now(clock);
        Instant cutoff = now.minus(maxAge);
        return jdbcTemplate.update("""
                UPDATE fitness.ai_workflow_command_receipts
                SET status = 'FAILED',
                    error_code = 'WF_OPERATION_INTERRUPTED',
                    error_message = 'In-flight workflow operation exceeded timeout and was marked FAILED for safe retry.',
                    updated_at = ?
                WHERE status = 'IN_FLIGHT'
                  AND updated_at <= ?
                """, Timestamp.from(now), Timestamp.from(cutoff));
    }

    // Provider budgets are measured in seconds. Allow extra time for a temporarily busy server.
    @org.springframework.scheduling.annotation.Scheduled(
            initialDelayString = "${ai.agent.v4.recovery-delay-ms:60000}",
            fixedDelayString = "${ai.agent.v4.recovery-delay-ms:60000}")
    void recoverInterruptedCommands() {
        if (v4Enabled) recoverStaleInFlightOperations(Duration.ofMinutes(5));
    }

    // Lock in cancelTurn order. A completed receipt may still be replayed after the
    // original turn finishes, so invoke only on a new mutation or a worker's commit.
    private UUID lockPendingChatRun(DraftHeader draft, String commandKey) {
        if (!v4Enabled || !commandKey.startsWith("chat:")) return null;
        String operation = commandKey.substring("chat:".length());
        List<UUID> runs = jdbcTemplate.queryForList("""
                SELECT ai_run_id FROM fitness.ai_conversation_turns
                WHERE conversation_id = ? AND status = 'PENDING'
                  AND COALESCE(operation_key, id::text) = ?
                FOR UPDATE
                """, UUID.class, draft.conversationId(), operation);
        if (runs.size() != 1 || runs.getFirst() == null || jdbcTemplate.queryForList("""
                SELECT id FROM fitness.ai_runs WHERE id = ? AND requested_by = ?
                  AND (student_id IS NULL OR student_id = ?) AND status = 'RUNNING'
                FOR UPDATE
                """, UUID.class, runs.getFirst(), draft.actorId(), draft.subjectId()).isEmpty()) {
            throw lateCompletion();
        }
        return runs.getFirst();
    }

    private UUID lockPendingReceipt(DraftHeader draft, String commandKey, int revision, String fingerprint) {
        if (!v4Enabled) return null;
        UUID runId = lockPendingChatRun(draft, commandKey);
        var receipt = findReceipt(draft.actorId(), commandKey).orElseThrow(AiWorkflowCommandService::lateCompletion);
        if (receipt.status() != ReceiptStatus.IN_FLIGHT || !draft.id().equals(receipt.draftId())
                || receipt.expectedRevision() != revision || !fingerprint.equals(receipt.requestFingerprint())
                || !Objects.equals(receipt.aiRunId(), runId)) {
            throw lateCompletion();
        }
        return runId;
    }

    private static AiWorkflowException lateCompletion() {
        return new AiWorkflowException(HttpStatus.CONFLICT, "WF_LATE_COMPLETION_DISCARDED",
                "Thao tác đã dừng hoặc hết hạn. Vui lòng kiểm tra lại bản nháp.");
    }

    private void completeReceipt(int updated) {
        if (v4Enabled && updated != 1) throw lateCompletion();
    }

    // The reservation has already committed. Only its owner may record failure,
    // after the final draft transaction rolls back, including provider exceptions.
    private WorkflowCommandResponse finishReservedCommand(UUID actorId, String commandKey,
                                                           Supplier<WorkflowCommandResponse> worker) {
        try {
            return worker.get();
        } catch (RuntimeException failure) {
            if (v4Enabled) {
                String code = failure instanceof AiWorkflowException ex ? ex.getErrorCode() : "WF_OPERATION_INTERRUPTED";
                markInFlightReceiptFailed(actorId, commandKey, code);
            }
            throw failure;
        }
    }

    private WorkflowCommandResponse completeTerminalDecision(
            UUID actorId,
            DraftHeader draft,
            WorkflowDraftView currentView,
            int expectedRevision,
            String commandKey,
            String fingerprint,
            CommandOperationType opType,
            WorkflowDraftStatus terminalStatus,
            String auditAction,
            Map<String, Object> domainResult,
            String message,
            Instant now,
            long startNanos
    ) {
        int updated = jdbcTemplate.update("""
                UPDATE fitness.ai_workflow_drafts
                SET status = ?, updated_at = ?
                WHERE id = ? AND current_revision = ? AND erased_at IS NULL
                """, terminalStatus.name(), Timestamp.from(now), draft.id(), expectedRevision);
        if (updated != 1) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_REVISION_CONFLICT",
                    "Concurrent draft modification detected.");
        }

        WorkflowCommandResponse response = new WorkflowCommandResponse(
                draft.id(),
                draft.workflowType(),
                expectedRevision,
                terminalStatus,
                opType,
                "COMPLETED",
                currentView.timeContext(),
                currentView.resolvedPeriod(),
                currentView.sourceVersions(),
                currentView.payload(),
                currentView.explanation(),
                currentView.missingData(),
                currentView.clarification(),
                currentView.warnings(),
                currentView.references(),
                domainResult,
                null,
                message,
                WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
        );
        insertCompletedReceipt(actorId, commandKey, draft.id(), opType, expectedRevision, fingerprint,
                expectedRevision, terminalStatus, lockPendingChatRun(draft, commandKey), response, now);
        draftService.recordAudit(actorId, draft.actorRole(), auditAction, draft.id(), now);
        return response;
    }

    private DraftHeader authorizeAndAcquireLocks(UUID actorId, UUID draftId, String commandKey, boolean allowMissingOrErased) {
        translateDraftExceptions(() -> {
            draftService.lockNotErased(actorId);
            return null;
        });
        Optional<DraftHeader> draftOpt = draftService.loadDraftHeaderById(draftId);
        if (draftOpt.isEmpty() || draftOpt.get().erasedAt() != null) {
            if (allowMissingOrErased) {
                return null;
            }
            throw new AiWorkflowException(HttpStatus.NOT_FOUND, "WF_DRAFT_NOT_FOUND", "Workflow draft not found.");
        }
        DraftHeader initial = draftOpt.get();
        internalPilot.check(actorId, initial.subjectId(), initial.actorRole(), initial.coachingMode());
        if (!initial.actorId().equals(actorId)) {
            throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_ACCESS_DENIED", "Access denied to workflow draft.");
        }
        if (initial.subjectId() != null && !actorId.equals(initial.subjectId())) {
            translateDraftExceptions(() -> {
                draftService.lockNotErased(initial.subjectId());
                return null;
            });
        }
        translateDraftExceptions(() -> draftService.lockAndVerifyConversation(actorId, initial.conversationId(), false));

        // Deterministic advisory lock ordering: wf-cmd first, then wf-draft (prevents cross-draft commandKey races & deadlocks)
        jdbcTemplate.execute("SELECT pg_advisory_xact_lock(hashtextextended('"
                + sanitizeLockKey("wf-cmd:" + actorId + ":" + commandKey) + "', 0))");
        jdbcTemplate.execute("SELECT pg_advisory_xact_lock(hashtextextended('"
                + sanitizeLockKey("wf-draft:" + draftId) + "', 0))");

        Optional<DraftHeader> lockedOpt = draftService.lockDraftHeaderById(draftId);
        if (lockedOpt.isEmpty() || lockedOpt.get().erasedAt() != null) {
            if (allowMissingOrErased) {
                return null;
            }
            throw new AiWorkflowException(HttpStatus.NOT_FOUND, "WF_DRAFT_NOT_FOUND", "Workflow draft not found.");
        }
        return lockedOpt.get();
    }

    private static String sanitizeLockKey(String raw) {
        return raw.replace("'", "");
    }

    private AuthorityResolution verifyDraftAuthority(
            UUID actorId,
            DraftHeader draft,
            Map<String, Object> payload,
            Map<String, Object> sourceVersions,
            Map<String, Object> references
    ) {
        return translateDraftExceptions(() -> draftService.resolveAndVerifyAuthority(
                actorId, draft.actorRole(), draft.subjectId(), draft.coachingPeriodId(),
                draft.workflowType(), draft.conversationId(), payload, sourceVersions, references));
    }

    private WorkflowDraftView loadViewStrict(DraftHeader draft, int revision) {
        return translateDraftExceptions(() -> draftService.loadDraftView(draft, revision));
    }

    private Optional<WorkflowCommandResponse> checkExistingReceipt(
            UUID actorId,
            String commandKey,
            String fingerprint,
            long startNanos
    ) {
        Optional<ReceiptRecord> existingOpt = findReceipt(actorId, commandKey);
        if (existingOpt.isEmpty()) {
            return Optional.empty();
        }
        ReceiptRecord existing = existingOpt.get();
        if (!Objects.equals(existing.requestFingerprint(), fingerprint)) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_COMMAND_CONFLICT",
                    "commandKey was already used for another draft, operation, or payload.");
        }
        if (existing.status() == ReceiptStatus.COMPLETED) {
            try {
                WorkflowCommandResponse stored = objectMapper.readValue(
                        existing.responseText(), WorkflowCommandResponse.class);
                return Optional.of(stored);
            } catch (Exception ex) {
                throw new IllegalStateException("Failed to deserialize stored workflow receipt response.", ex);
            }
        }
        if (existing.status() == ReceiptStatus.IN_FLIGHT) {
            DraftHeader draft = draftService.loadDraftHeaderById(existing.draftId())
                    .orElseThrow(() -> new AiWorkflowException(HttpStatus.NOT_FOUND, "WF_DRAFT_NOT_FOUND",
                            "Workflow draft not found."));
            WorkflowDraftView view = loadViewStrict(draft, draft.currentRevision());
            return Optional.of(new WorkflowCommandResponse(
                    draft.id(),
                    draft.workflowType(),
                    draft.currentRevision(),
                    draft.status(),
                    existing.operationType(),
                    "IN_FLIGHT",
                    view.timeContext(),
                    view.resolvedPeriod(),
                    view.sourceVersions(),
                    view.payload(),
                    view.explanation(),
                    view.missingData(),
                    view.clarification(),
                    view.warnings(),
                    view.references(),
                    null,
                    existing.aiRunId(),
                    "Operation is already in progress.",
                    WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
            ));
        }
        throw new AiWorkflowException(HttpStatus.CONFLICT,
                existing.errorCode() != null ? existing.errorCode() : "WF_COMMAND_FAILED",
                existing.errorMessage() != null ? existing.errorMessage() : "Previous command failed.");
    }

    private Optional<ReceiptRecord> findReceipt(UUID actorId, String commandKey) {
        List<ReceiptRecord> rows = jdbcTemplate.query("""
                SELECT id, draft_id, operation_type, expected_revision, request_fingerprint,
                       status, ai_run_id, response_json::text AS response_text, error_code, error_message
                FROM fitness.ai_workflow_command_receipts
                WHERE actor_id = ? AND command_key = ? FOR UPDATE
                """, (rs, n) -> new ReceiptRecord(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("draft_id"),
                CommandOperationType.valueOf(rs.getString("operation_type")),
                rs.getInt("expected_revision"),
                rs.getString("request_fingerprint"),
                ReceiptStatus.valueOf(rs.getString("status")),
                (UUID) rs.getObject("ai_run_id"),
                rs.getString("response_text"),
                rs.getString("error_code"),
                rs.getString("error_message")
        ), actorId, commandKey);
        return rows.stream().findFirst();
    }

    private void insertCompletedReceipt(
            UUID actorId,
            String commandKey,
            UUID draftId,
            CommandOperationType opType,
            int expectedRevision,
            String fingerprint,
            int resultingRevision,
            WorkflowDraftStatus resultingStatus,
            UUID aiRunId,
            WorkflowCommandResponse response,
            Instant now
    ) {
        jdbcTemplate.update("""
                INSERT INTO fitness.ai_workflow_command_receipts (
                    actor_id, command_key, draft_id, operation_type, expected_revision,
                    request_fingerprint, status, resulting_revision, resulting_status,
                    ai_run_id, response_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, CAST(? AS jsonb), ?, ?)
                """,
                actorId, commandKey, draftId, opType.name(), expectedRevision,
                fingerprint, resultingRevision, resultingStatus.name(),
                aiRunId, draftService.toJson(response), Timestamp.from(now), Timestamp.from(now));
    }

    private void updateDraftRevisionAndStatus(
            UUID draftId,
            int expectedRevision,
            int nextRevision,
            WorkflowDraftStatus nextStatus,
            Instant now
    ) {
        int updated = jdbcTemplate.update("""
                UPDATE fitness.ai_workflow_drafts
                SET current_revision = ?, status = ?, updated_at = ?
                WHERE id = ? AND current_revision = ? AND erased_at IS NULL
                """, nextRevision, nextStatus.name(), Timestamp.from(now), draftId, expectedRevision);
        if (updated != 1) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_REVISION_CONFLICT",
                    "Concurrent draft modification detected.");
        }
    }

    private static void validateMutableStateAndRevision(
            DraftHeader draft,
            int expectedRevision,
            Instant now,
            boolean ignoreTerminal
    ) {
        if (!ignoreTerminal && (draft.status().isTerminal() || draft.status() == WorkflowDraftStatus.FAILED)) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                    "Draft is already in terminal state: " + draft.status());
        }
        if (draft.expiresAt() != null && !now.isBefore(draft.expiresAt())) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                    "Workflow draft has expired.");
        }
        if (draft.currentRevision() != expectedRevision) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_REVISION_CONFLICT",
                    "Expected revision " + expectedRevision + " does not match current revision " + draft.currentRevision() + ".");
        }
    }

    private void applyPlanPatch(
            UUID actorId,
            DraftHeader draft,
            Map<String, Object> changes,
            Map<String, Object> nextPayload
    ) {
        for (String key : changes.keySet()) {
            if (!ALLOWED_PLAN_PATCH_KEYS.contains(key)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Field '" + key + "' cannot be modified via PATCH for " + draft.workflowType() + ".");
            }
        }
        if (changes.containsKey("targetDayKey")) {
            Object rawDay = changes.get("targetDayKey");
            if (rawDay == null || String.valueOf(rawDay).isBlank()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "targetDayKey cannot be blank.");
            }
            nextPayload.put("targetDayKey", String.valueOf(rawDay).trim());
        }
        if (changes.containsKey("addedExercise")) {
            if (!(changes.get("addedExercise") instanceof Map<?, ?> exMap)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "addedExercise must be an object.");
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> validated = validateAndMergeExerciseMap(
                    nextPayload.get("addedExercise") instanceof Map<?, ?> existing ? (Map<String, Object>) existing : Map.of(),
                    (Map<String, Object>) exMap);
            nextPayload.put("addedExercise", validated);
        }
        if (changes.containsKey("items")) {
            if (!(changes.get("items") instanceof List<?> list)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "items must be an array.");
            }
            List<Map<String, Object>> validatedItems = new ArrayList<>();
            for (Object item : list) {
                if (!(item instanceof Map<?, ?> itemMap)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Each item in items must be an object.");
                }
                @SuppressWarnings("unchecked")
                Map<String, Object> validated = validateAndMergeExerciseMap(Map.of(), (Map<String, Object>) itemMap);
                validatedItems.add(validated);
            }
            nextPayload.put("items", validatedItems);
        }
        if (changes.containsKey("exerciseUpdates")) {
            if (!(changes.get("exerciseUpdates") instanceof Map<?, ?> updates)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "exerciseUpdates must be an object.");
            }
            @SuppressWarnings("unchecked")
            Map<String, Object> safeUpdates = (Map<String, Object>) updates;
            for (String key : safeUpdates.keySet()) {
                if (!ALLOWED_EXERCISE_ITEM_KEYS.contains(key)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Exercise field '" + key + "' is not allowed.");
                }
            }
            PlanDayPatchService patchService = planDayPatchServiceProvider != null
                    ? planDayPatchServiceProvider.getIfAvailable()
                    : null;
            if (draft.workflowType() == WorkflowType.PLAN_DAY_PATCH
                    && patchService != null
                    && nextPayload.get("addedItemId") != null) {
                LocalDate targetDate = nextPayload.get("targetDate") instanceof String s && !s.isBlank()
                        ? LocalDate.parse(s.trim())
                        : null;
                Map<String, Object> patched = patchService.applyExercisePatch(
                        draft.currentRevision() + 1, targetDate, nextPayload, safeUpdates);
                nextPayload.clear();
                nextPayload.putAll(patched);
            } else {
                @SuppressWarnings("unchecked")
                Map<String, Object> merged = validateAndMergeExerciseMap(
                        nextPayload.get("addedExercise") instanceof Map<?, ?> existing ? (Map<String, Object>) existing : Map.of(),
                        safeUpdates);
                nextPayload.put("addedExercise", merged);
            }
        }
    }

    private Map<String, Object> validateAndMergeExerciseMap(Map<String, Object> base, Map<String, Object> patch) {
        Map<String, Object> merged = new LinkedHashMap<>(base);
        for (Map.Entry<String, Object> entry : patch.entrySet()) {
            if (!ALLOWED_EXERCISE_ITEM_KEYS.contains(entry.getKey())) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Exercise field '" + entry.getKey() + "' is not allowed.");
            }
            merged.put(entry.getKey(), entry.getValue());
        }
        Object sourceRaw = merged.get("source");
        if (sourceRaw != null) {
            String src = String.valueOf(sourceRaw).toUpperCase();
            if (!"CATALOG".equals(src) && !"CUSTOM".equals(src)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Exercise source must be CATALOG or CUSTOM.");
            }
            if ("CUSTOM".equals(src)
                    && (merged.get("catalogExerciseId") != null || merged.get("catalogVariationId") != null)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise must have null catalogExerciseId and catalogVariationId.");
            }
            if ("CATALOG".equals(src) && merged.get("catalogExerciseId") != null) {
                validateUuidField(merged.get("catalogExerciseId"), "catalogExerciseId");
            }
        }
        if (merged.get("time") instanceof String timeStr && !timeStr.isBlank()) {
            try {
                LocalTime.parse(timeStr.trim());
            } catch (DateTimeParseException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid exercise time format; expected HH:mm.");
            }
        }
        return merged;
    }

    private AgentTimeContext resolveFreshTimeContext(UUID actorId) {
        AgentTimeContextResolver resolver = timeContextResolverProvider != null
                ? timeContextResolverProvider.getIfAvailable()
                : null;
        if (resolver != null) {
            return resolver.resolveForActor(actorId);
        }
        Instant now = Instant.now(clock);
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        return new AgentTimeContext(now, zone.getId(), LocalDate.ofInstant(now, zone), "MONDAY", now);
    }

    private AgentResolvedPeriod resolvePatchedTargetDate(
            Map<String, Object> changes,
            AgentTimeContext freshTimeContext,
            Map<String, Object> nextPayload
    ) {
        if (changes.containsKey("targetDate")) {
            Object rawDate = changes.get("targetDate");
            if (!(rawDate instanceof String dateStr) || dateStr.isBlank()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "targetDate must be an ISO date (YYYY-MM-DD).");
            }
            try {
                LocalDate parsed = LocalDate.parse(dateStr.trim());
                nextPayload.put("targetDayKey", String.valueOf(parsed.getDayOfMonth()));
                return AgentResolvedPeriod.resolved(
                        parsed, parsed.plusDays(1), freshTimeContext,
                        dateStr.trim(), "PATCH_EXPLICIT_ISO_DATE");
            } catch (DateTimeParseException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid targetDate format; expected YYYY-MM-DD.");
            }
        }
        String expr = String.valueOf(changes.get("targetDateExpression"));
        AgentResolvedPeriod period = new AgentDateResolver().resolve(expr, freshTimeContext);
        if (period.status() == AgentResolvedPeriod.Status.NEEDS_CLARIFICATION) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_PERIOD_AMBIGUOUS",
                    period.clarificationQuestion() != null ? period.clarificationQuestion() : "Target date expression is ambiguous.");
        }
        if (period.status() != AgentResolvedPeriod.Status.RESOLVED || period.startDate() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target date expression could not be resolved.");
        }
        nextPayload.put("targetDayKey", String.valueOf(period.startDate().getDayOfMonth()));
        return period;
    }

    private WorkflowDraftStatus applyInbodyPatch(
            Map<String, Object> changes,
            Map<String, Object> sourceVersions,
            Map<String, Object> nextPayload
    ) {
        for (String key : changes.keySet()) {
            if (!ALLOWED_INBODY_PATCH_KEYS.contains(key)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Field '" + key + "' cannot be modified via PATCH for INBODY_EXTRACT.");
            }
        }
        InbodyExtractionContract.InbodySaveMode saveMode = InbodyExtractionContract.InbodySaveMode.INBODY_NEW_VERSION;
        Object existingMode = nextPayload.get("saveMode");
        if (existingMode != null) {
            try {
                saveMode = InbodyExtractionContract.InbodySaveMode.valueOf(String.valueOf(existingMode));
            } catch (IllegalArgumentException ignored) {
                // validated below if overridden
            }
        }
        if (changes.containsKey("saveMode")) {
            String rawMode = String.valueOf(changes.get("saveMode"));
            if (!"INBODY_NEW_VERSION".equals(rawMode) && !"INBODY_UPDATE_SAME_DATE".equals(rawMode)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "saveMode must be INBODY_NEW_VERSION or INBODY_UPDATE_SAME_DATE.");
            }
            saveMode = InbodyExtractionContract.InbodySaveMode.valueOf(rawMode);
        }

        Map<String, String> mergedEdits = new LinkedHashMap<>();
        if (nextPayload.get("userEditedFields") instanceof Map<?, ?> existing) {
            existing.forEach((k, v) -> {
                if (v != null && !String.valueOf(v).trim().isEmpty()) {
                    mergedEdits.put(String.valueOf(k), String.valueOf(v).trim());
                }
            });
        }
        Set<String> mergedCleared = new LinkedHashSet<>();
        if (nextPayload.get("userClearedFields") instanceof Collection<?> existingCleared) {
            existingCleared.forEach(k -> {
                if (k != null) {
                    mergedCleared.add(String.valueOf(k));
                }
            });
        }

        if (changes.containsKey("userClearedFields")) {
            if (!(changes.get("userClearedFields") instanceof Collection<?> clearedList)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "userClearedFields must be an array.");
            }
            for (Object item : clearedList) {
                String fieldKey = String.valueOf(item);
                if (!inbodySchemaKeys.contains(fieldKey)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unknown InBody field key in userClearedFields: " + fieldKey);
                }
                mergedCleared.add(fieldKey);
                mergedEdits.remove(fieldKey);
            }
        }

        if (changes.containsKey("userEditedFields")) {
            if (!(changes.get("userEditedFields") instanceof Map<?, ?> edits)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "userEditedFields must be an object.");
            }
            for (Map.Entry<?, ?> entry : edits.entrySet()) {
                String fieldKey = String.valueOf(entry.getKey());
                if (!inbodySchemaKeys.contains(fieldKey)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unknown or disallowed InBody field key in userEditedFields: " + fieldKey);
                }
                if (entry.getValue() == null || String.valueOf(entry.getValue()).trim().isEmpty()) {
                    mergedEdits.remove(fieldKey);
                    mergedCleared.add(fieldKey);
                } else {
                    mergedEdits.put(fieldKey, String.valueOf(entry.getValue()).trim());
                    mergedCleared.remove(fieldKey);
                }
            }
        }

        List<Map<String, String>> historyRows = List.of();
        if (nextPayload.get("historyRows") instanceof List<?> existingRows) {
            historyRows = convertHistoryRows(existingRows);
        }
        if (changes.containsKey("historyRows")) {
            if (!(changes.get("historyRows") instanceof List<?> rows) || rows.size() > 8) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "historyRows must be an array with at most 8 rows.");
            }
            historyRows = convertHistoryRows(rows);
        }

        boolean sameDateConfirmed = Boolean.TRUE.equals(nextPayload.get("sameDateSessionConfirmed"));
        if (changes.containsKey("sameDateSessionConfirmed")) {
            sameDateConfirmed = Boolean.TRUE.equals(changes.get("sameDateSessionConfirmed"));
        }

        InbodyExtractionValidatorService validator = inbodyValidatorProvider != null
                ? inbodyValidatorProvider.getIfAvailable(this::createFallbackInbodyValidator)
                : createFallbackInbodyValidator();

        InbodyExtractionContract.ExtractionStatus extractionStatus = InbodyExtractionContract.ExtractionStatus.PARTIAL;
        if (nextPayload.get("extractionStatus") != null) {
            try {
                extractionStatus = InbodyExtractionContract.ExtractionStatus.valueOf(
                        String.valueOf(nextPayload.get("extractionStatus")));
            } catch (IllegalArgumentException ignored) {
                extractionStatus = InbodyExtractionContract.ExtractionStatus.PARTIAL;
            }
        }
        String extractedMeasuredAt = nextPayload.get("measuredAt") != null
                ? String.valueOf(nextPayload.get("measuredAt")) : null;
        Map<String, String> extractedFields = convertStringMap(nextPayload.get("extractedFields"));
        Map<String, InbodyExtractionContract.NormalizedFieldView> observedFields = nextPayload.get("observedFields") != null
                ? objectMapper.convertValue(nextPayload.get("observedFields"),
                        new TypeReference<Map<String, InbodyExtractionContract.NormalizedFieldView>>() {})
                : Map.of();
        List<String> unreadableFields = nextPayload.get("unreadableFields") instanceof Collection<?> c
                ? c.stream().map(String::valueOf).toList() : List.of();
        List<InbodyExtractionContract.ExtractionWarning> warnings = nextPayload.get("warnings") != null
                ? objectMapper.convertValue(nextPayload.get("warnings"),
                        new TypeReference<List<InbodyExtractionContract.ExtractionWarning>>() {})
                : List.of();
        InbodyExtractionContract.ServerProvenance provenance = nextPayload.get("provenance") != null
                ? objectMapper.convertValue(nextPayload.get("provenance"), InbodyExtractionContract.ServerProvenance.class)
                : null;

        InbodyExtractionContract.NormalizedExtractionResult extraction = new InbodyExtractionContract.NormalizedExtractionResult(
                extractionStatus,
                extractedMeasuredAt,
                extractedFields,
                observedFields,
                historyRows,
                unreadableFields,
                warnings,
                provenance
        );

        InbodyExtractionContract.PriorReportContext priorReport = null;
        if (sourceVersions != null && sourceVersions.get("inbodyPriorReport") != null) {
            priorReport = objectMapper.convertValue(
                    sourceVersions.get("inbodyPriorReport"),
                    InbodyExtractionContract.PriorReportContext.class);
        }

        InbodyExtractionContract.InbodyDraftPayload rebuilt = validator.buildAndValidateDraftPayload(
                extraction,
                saveMode,
                priorReport,
                mergedEdits,
                mergedCleared,
                sameDateConfirmed
        );
        Map<String, Object> rebuiltMap = objectMapper.convertValue(
                rebuilt, new TypeReference<Map<String, Object>>() {});
        nextPayload.clear();
        nextPayload.putAll(rebuiltMap);

        if (extractionStatus == InbodyExtractionContract.ExtractionStatus.NEEDS_BETTER_IMAGE
                || extractionStatus == InbodyExtractionContract.ExtractionStatus.NOT_INBODY_REPORT) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        String effectiveMeasuredAt = rebuilt.mergedFields() != null ? rebuilt.mergedFields().get("measuredAt") : null;
        if (effectiveMeasuredAt == null || effectiveMeasuredAt.isBlank()) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        long validMetricCount = countValidInbodyMetrics(rebuilt.mergedFields());
        if (validMetricCount == 0) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        if (rebuilt.sameDateSessionConfirmationRequired() && !rebuilt.sameDateSessionConfirmed()) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        return WorkflowDraftStatus.DRAFT_READY;
    }

    private static long countValidInbodyMetrics(Object mergedFieldsObj) {
        if (!(mergedFieldsObj instanceof Map<?, ?> map)) {
            return 0;
        }
        return map.entrySet().stream()
                .filter(e -> e.getKey() != null && !"measuredAt".equals(String.valueOf(e.getKey())))
                .filter(e -> e.getValue() != null && !String.valueOf(e.getValue()).isBlank())
                .count();
    }

    private static String normalizeInbodyMeasuredAtSelection(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "measuredAt is required for PROVIDE_INBODY_MEASURED_AT.");
        }
        String trimmed = raw.trim();
        if (trimmed.matches("^\\d{4}-\\d{2}-\\d{2}$")) {
            try {
                LocalDate.parse(trimmed);
                return trimmed + "T00:00";
            } catch (DateTimeParseException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid measuredAt date.");
            }
        }
        if (trimmed.matches("^\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}(?::\\d{2})?$")) {
            String normalized = trimmed.replace(' ', 'T').substring(0, 16);
            try {
                java.time.LocalDateTime.parse(normalized);
                return normalized;
            } catch (DateTimeParseException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid measuredAt datetime.");
            }
        }
        var slashMatcher = Pattern.compile("^(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})(?:[T\\s]+(\\d{1,2}):(\\d{2}))?$").matcher(trimmed);
        if (slashMatcher.matches()) {
            int day = Integer.parseInt(slashMatcher.group(1));
            int month = Integer.parseInt(slashMatcher.group(2));
            int year = Integer.parseInt(slashMatcher.group(3));
            int hour = slashMatcher.group(4) != null ? Integer.parseInt(slashMatcher.group(4)) : 0;
            int minute = slashMatcher.group(5) != null ? Integer.parseInt(slashMatcher.group(5)) : 0;
            try {
                var ldt = java.time.LocalDateTime.of(year, month, day, hour, minute);
                return String.format("%04d-%02d-%02dT%02d:%02d",
                        ldt.getYear(), ldt.getMonthValue(), ldt.getDayOfMonth(), ldt.getHour(), ldt.getMinute());
            } catch (java.time.DateTimeException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid measuredAt date/time.");
            }
        }
        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                "measuredAt must include a valid date with year (YYYY-MM-DD or DD/MM/YYYY).");
    }

    private InbodyExtractionValidatorService createFallbackInbodyValidator() {
        try {
            return new InbodyExtractionValidatorService(objectMapper);
        } catch (java.io.IOException ex) {
            throw new IllegalStateException("Failed to load InbodyExtractionValidatorService schema.", ex);
        }
    }

    private List<Map<String, String>> convertHistoryRows(List<?> rows) {
        List<Map<String, String>> out = new ArrayList<>();
        for (Object item : rows) {
            if (!(item instanceof Map<?, ?> rowMap)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Each historyRow must be an object.");
            }
            Map<String, String> clean = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : rowMap.entrySet()) {
                String k = String.valueOf(entry.getKey());
                if (!ALLOWED_INBODY_HISTORY_KEYS.contains(k)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Disallowed historyRow key: " + k);
                }
                clean.put(k, entry.getValue() != null ? String.valueOf(entry.getValue()).trim() : "");
            }
            out.add(clean);
        }
        return out;
    }

    private static Map<String, String> convertStringMap(Object raw) {
        if (!(raw instanceof Map<?, ?> m)) {
            return Map.of();
        }
        Map<String, String> out = new LinkedHashMap<>();
        m.forEach((k, v) -> {
            if (v != null) {
                out.put(String.valueOf(k), String.valueOf(v));
            }
        });
        return out;
    }

    private AgentResolvedPeriod applyPeriodClarification(
            WorkflowDraftView view,
            Map<String, Object> selection
    ) {
        Object rawOptId = selection.get("optionId");
        if (rawOptId == null || String.valueOf(rawOptId).isBlank()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "optionId is required for SELECT_PERIOD.");
        }
        String optionId = String.valueOf(rawOptId).trim();
        AgentResolvedPeriod current = view.resolvedPeriod();
        if ("EXPLICIT_DATE".equals(optionId)
                && view.workflowType() == WorkflowType.PLAN_DAY_PATCH
                && selection.get("startDate") instanceof String rawDate) {
            try {
                LocalDate d = LocalDate.parse(rawDate.trim());
                return AgentResolvedPeriod.resolved(
                        d, d.plusDays(1), view.timeContext(), rawDate.trim(), "USER_CLARIFIED:EXPLICIT_DATE");
            } catch (DateTimeParseException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid startDate format; expected YYYY-MM-DD.");
            }
        }
        if (current == null || current.clarificationOptions() == null || current.clarificationOptions().isEmpty()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft has no period clarification options at current revision.");
        }
        AgentResolvedPeriod.ClarificationOption matched = current.clarificationOptions().stream()
                .filter(o -> optionId.equals(o.optionId()))
                .findFirst()
                .orElseThrow(() -> new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Selected period optionId '" + optionId + "' does not match draft options."));

        if (selection.get("startDate") != null) {
            String reqStart = String.valueOf(selection.get("startDate")).trim();
            if (!Objects.equals(reqStart, matched.startDate().toString())) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Selected startDate does not match option '" + optionId + "'.");
            }
        }
        return AgentResolvedPeriod.resolved(
                matched.startDate(),
                matched.endExclusive(),
                view.timeContext(),
                current.rawExpression(),
                "USER_CLARIFIED:" + matched.optionId()
        );
    }

    private static void applyOptionValidatedClarification(
            Map<String, Object> clarification,
            Map<String, Object> selection,
            String fallbackKey
    ) {
        Object rawOptId = selection.get("optionId");
        if (clarification != null && clarification.get("options") instanceof List<?> options && !options.isEmpty()) {
            if (rawOptId == null || String.valueOf(rawOptId).isBlank()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "optionId is required to match clarification options.");
            }
            String targetId = String.valueOf(rawOptId).trim();
            boolean found = options.stream().anyMatch(item -> {
                if (item instanceof Map<?, ?> optMap) {
                    return targetId.equals(String.valueOf(optMap.get("optionId")));
                }
                return targetId.equals(String.valueOf(item));
            });
            if (!found) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Clarification optionId '" + targetId + "' is invalid for this draft revision.");
            }
        } else if (rawOptId == null && selection.get(fallbackKey) == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Selection requires optionId or " + fallbackKey + ".");
        }
    }

    private static Map<String, Object> findSelectedOptionMap(
            Map<String, Object> clarification,
            Map<String, Object> selection
    ) {
        if (clarification == null || !(clarification.get("options") instanceof List<?> options)) {
            return null;
        }
        Object rawOptId = selection.get("optionId");
        if (rawOptId == null) {
            return null;
        }
        String targetId = String.valueOf(rawOptId).trim();
        for (Object item : options) {
            if (item instanceof Map<?, ?> optMap && targetId.equals(String.valueOf(optMap.get("optionId")))) {
                Map<String, Object> result = new LinkedHashMap<>();
                for (Map.Entry<?, ?> entry : optMap.entrySet()) {
                    if (entry.getKey() != null) {
                        result.put(String.valueOf(entry.getKey()), entry.getValue());
                    }
                }
                return result;
            }
        }
        return null;
    }

    private static UUID parseOptionalUuid(Object raw) {
        if (raw == null) {
            return null;
        }
        String s = String.valueOf(raw).trim();
        if (s.isEmpty() || "null".equals(s)) {
            return null;
        }
        try {
            return UUID.fromString(s);
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static boolean hasGeneratedPlanDays(Map<String, Object> payload) {
        if (payload == null) {
            return false;
        }
        Object days = payload.get("days") != null ? payload.get("days") : payload.get("planDays");
        if (days instanceof List<?> list) {
            return !list.isEmpty();
        }
        if (days instanceof Map<?, ?> map) {
            return !map.isEmpty();
        }
        return false;
    }

    private static WorkflowDraftStatus determinePostClarifyStatus(
            WorkflowType type,
            List<String> nextMissing,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> payload
    ) {
        if (!nextMissing.isEmpty()) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        if (resolvedPeriod != null && resolvedPeriod.status() != AgentResolvedPeriod.Status.RESOLVED) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        if (type == WorkflowType.PLAN_RANGE_CREATE && !hasGeneratedPlanDays(payload)) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        if (payload == null || payload.isEmpty()) {
            return WorkflowDraftStatus.NEEDS_INPUT;
        }
        return WorkflowDraftStatus.DRAFT_READY;
    }

    private void verifySourceVersionsForAccept(Map<String, Object> sourceVersions) {
        if (sourceVersions == null || sourceVersions.isEmpty()) {
            return;
        }
        Object rawTemplateId = sourceVersions.get("sourceTemplateId");
        Object rawTemplateVer = sourceVersions.get("sourceTemplateVersion");
        if (rawTemplateId != null && rawTemplateVer instanceof Number expectedVer) {
            UUID templateId = validateUuidField(rawTemplateId, "sourceTemplateId");
            List<Integer> versions = jdbcTemplate.query(
                    "SELECT version FROM fitness.monthly_planner_templates WHERE id = ?",
                    (rs, n) -> rs.getInt(1), templateId);
            if (versions.isEmpty() || versions.getFirst() != expectedVer.intValue()) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Source planner template version changed or no longer exists.");
            }
        }
        Object rawInbodyId = sourceVersions.get("inbodyReportId");
        Object rawInbodyVer = sourceVersions.get("inbodyReportVersion");
        if (rawInbodyId != null && rawInbodyVer instanceof Number expectedVer) {
            UUID reportId = validateUuidField(rawInbodyId, "inbodyReportId");
            List<Integer> versions = jdbcTemplate.query(
                    "SELECT version FROM fitness.inbody_reports WHERE id = ?",
                    (rs, n) -> rs.getInt(1), reportId);
            if (versions.isEmpty() || versions.getFirst() != expectedVer.intValue()) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Source InBody report version changed or no longer exists.");
            }
        }
    }

    private static LocalDate resolveDraftTargetDate(AgentResolvedPeriod resolvedPeriod, Map<String, Object> payload) {
        if (resolvedPeriod != null && resolvedPeriod.startDate() != null) {
            return resolvedPeriod.startDate();
        }
        if (payload != null && payload.get("targetDate") instanceof String s && !s.isBlank()) {
            return LocalDate.parse(s.trim());
        }
        return null;
    }

    private static void rejectForbiddenKeys(Map<String, Object> map, String label) {
        for (Map.Entry<String, Object> entry : map.entrySet()) {
            if (FORBIDDEN_PATCH_KEYS.contains(entry.getKey())) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Field '" + entry.getKey() + "' is immutable and cannot be modified in " + label + ".");
            }
            if (entry.getValue() instanceof Map<?, ?> nested) {
                @SuppressWarnings("unchecked")
                Map<String, Object> nestedMap = (Map<String, Object>) nested;
                rejectForbiddenKeys(nestedMap, label);
            } else if (entry.getValue() instanceof List<?> list) {
                for (Object item : list) {
                    if (item instanceof Map<?, ?> nestedItem) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> nestedMap = (Map<String, Object>) nestedItem;
                        rejectForbiddenKeys(nestedMap, label);
                    }
                }
            }
        }
    }

    private static String validateCommandKey(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "commandKey is required.");
        }
        String trimmed = raw.trim();
        if (!COMMAND_KEY_PATTERN.matcher(trimmed).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "commandKey must match [A-Za-z0-9:_-]{1,120}.");
        }
        return trimmed;
    }

    private static int validateExpectedRevision(Integer expectedRevision) {
        if (expectedRevision == null || expectedRevision < 1) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "expectedRevision must be >= 1.");
        }
        return expectedRevision;
    }

    private static UUID validateUuidField(Object raw, String field) {
        if (raw == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " is required.");
        }
        try {
            return UUID.fromString(String.valueOf(raw));
        } catch (IllegalArgumentException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid UUID for " + field + ".");
        }
    }

    private <T> T translateDraftExceptions(Supplier<T> supplier) {
        try {
            return supplier.get();
        } catch (AiRunNotFoundException ex) {
            throw new AiWorkflowException(HttpStatus.NOT_FOUND, "WF_DRAFT_NOT_FOUND", ex.getMessage());
        } catch (AiRunAccessDeniedException ex) {
            String msg = ex.getMessage() != null ? ex.getMessage() : "Access denied.";
            String code = (msg.contains("HUMAN_COACH") || msg.contains("Coaching") || msg.contains("trainer"))
                    ? "WF_COACHING_AUTHORITY_DENIED"
                    : "WF_ACCESS_DENIED";
            throw new AiWorkflowException(HttpStatus.FORBIDDEN, code, msg);
        } catch (AiRunValidationException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED", ex.getMessage());
        } catch (AiRunLifecycleConflictException ex) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION", ex.getMessage());
        }
    }

    private record RangeAttempt(Map<String,Object> rangeInput, AgentTimeContext time, AgentResolvedPeriod period) {}

    private RangeAttempt validatedSelection(UUID actor, UUID draft, int revision, Map<String,Object> input,
                                             AgentTimeContext turn, AgentResolvedPeriod requested) {
        boolean chat=turn!=null;
        Map<String,Object> base = new LinkedHashMap<>();
        Map<String,Object> extra = new LinkedHashMap<>();
        input.forEach((key,value) -> {
            if (chat && PlanReply.CHAT_FIELDS.contains(key)) extra.put(key,value);
            else base.put(key,value);
        });
        if (!base.isEmpty() || !chat) extra.putAll(validateRangePreferencesSelection(base));
        // A failed receipt is never replayed as a successful command. Recover only validated input
        // from this owner's exact revision. The normal prebuild and phase 1 recheck authority.
        var failed = jdbcTemplate.query("""
                SELECT response_json::text FROM fitness.ai_workflow_command_receipts
                WHERE actor_id=? AND draft_id=? AND expected_revision=? AND operation_type='CLARIFY'
                  AND status='FAILED' AND response_json->'rangeInput' IS NOT NULL
                ORDER BY updated_at DESC, created_at DESC LIMIT 1
                """, (rs,n)->rs.getString(1),actor,draft,revision);
        if (AgentRecovery.enabled() && chat && extra.isEmpty() && requested==null && !failed.isEmpty()) {
            var history = jdbcTemplate.query("""
                    SELECT error_code, response_json::text FROM fitness.ai_workflow_command_receipts
                    WHERE actor_id=? AND draft_id=? AND expected_revision=? AND operation_type='CLARIFY'
                    AND status='FAILED' AND response_json->'rangeInput' IS NOT NULL
                    ORDER BY updated_at DESC, created_at DESC LIMIT 3
                    """, (rs,n)->new String[]{rs.getString(1),rs.getString(2)},actor,draft,revision);
            if (history.size()==3 && history.stream().allMatch(h -> failed.getFirst().equals(h[1])
                    && AgentRecovery.category(h[0])!=null)) {
                translateDraftExceptions(() -> draftService.getDraft(actor,draft,revision));
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY,"WF_VALIDATION_FAILED",
                        "Ba lần tạo lịch tập chưa thành công. Hãy điều chỉnh yêu cầu tập trước khi thử lại.");
            }
        }
        if (!failed.isEmpty()) {
            translateDraftExceptions(() -> draftService.getDraft(actor,draft,null));
            var previous=objectMapper.readValue(failed.getFirst(),RangeAttempt.class);
            return new RangeAttempt(PlanReply.merge(previous.rangeInput(),extra),
                    extra.isEmpty() || turn==null ? previous.time() : turn,
                    requested==null ? previous.period() : requested);
        }
        return new RangeAttempt(extra,turn,requested);
    }

    private Map<String, Object> validateRangePreferencesSelection(Map<String, Object> selection) {
        Map<String, Object> validated = new LinkedHashMap<>();
        for (Map.Entry<String, Object> entry : selection.entrySet()) {
            String key = entry.getKey();
            if ("requireGeneration".equals(key)) {
                continue;
            }
            if ("scheduleResolution".equals(key) && ("ADD".equals(entry.getValue()) || "REPLACE".equals(entry.getValue()))) {
                validated.put(key,entry.getValue());
                continue;
            }
            if (!ALLOWED_RANGE_PREFERENCE_KEYS.contains(key)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Unsupported preference field in selection: " + key);
            }
            Object val = entry.getValue();
            if (val == null) {
                continue;
            }
            switch (key) {
                case "preferredDaysPerWeek" -> {
                    if (!(val instanceof Number n) || n.doubleValue()!=n.intValue() || n.intValue() < 1 || n.intValue() > 7) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "preferredDaysPerWeek must be an integer between 1 and 7.");
                    }
                    validated.put(key, n.intValue());
                }
                case "preferredSessionMinutes" -> {
                    if (!(val instanceof Number n) || n.doubleValue()!=n.intValue() || n.intValue() < 15 || n.intValue() > 180) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "preferredSessionMinutes must be an integer between 15 and 180.");
                    }
                    validated.put(key, n.intValue());
                }
                case "equipment", "limitations" -> {
                    if (!(val instanceof List<?> list)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                key + " must be a list of strings.");
                    }
                    List<String> cleaned = new ArrayList<>();
                    for (Object item : list) {
                        if (!(item instanceof String s) || s.isBlank() || s.trim().length() > 64) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "Invalid item in " + key + ".");
                        }
                        String norm = "equipment".equals(key)
                                ? WorkflowRangeContextBuilder.normalizeEquipmentCode(s)
                                : s.trim();
                        if (!cleaned.contains(norm)) {
                            cleaned.add(norm);
                        }
                    }
                    validated.put(key, List.copyOf(cleaned));
                }
                case "bodyweightOnly", "allowBodyweight", "noLimitations", "includeNutrition" -> {
                    if (!(val instanceof Boolean b)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                key + " must be a boolean.");
                    }
                    validated.put(key, b);
                }
                default -> throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Unsupported preference field: " + key);
            }
        }
        if (validated.isEmpty()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "At least one valid preference field is required.");
        }

        Boolean bwOnly = (Boolean) validated.get("bodyweightOnly");
        Boolean allowBw = (Boolean) validated.get("allowBodyweight");
        @SuppressWarnings("unchecked")
        List<String> eq = (List<String>) validated.getOrDefault("equipment", List.of());
        boolean hasNonBw = eq.stream().anyMatch(item -> !"BODYWEIGHT".equals(item));
        if ((Boolean.TRUE.equals(bwOnly) && hasNonBw)
                || (Boolean.TRUE.equals(bwOnly) && Boolean.FALSE.equals(allowBw))) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Conflicting equipment selection: bodyweightOnly cannot be combined with non-bodyweight equipment or allowBodyweight=false.");
        }
        return validated;
    }

    private AgentTimeContext refreshTimeContextToNow(AgentTimeContext base) {
        Instant now = Instant.now(clock);
        String tzStr = base != null && base.timezone() != null && !base.timezone().isBlank()
                ? base.timezone()
                : "Asia/Ho_Chi_Minh";
        java.time.ZoneId tz = java.time.ZoneOffset.UTC;
        try {
            tz = java.time.ZoneId.of(tzStr.trim());
        } catch (Exception ignored) {
            tzStr = "UTC";
        }
        String weekStartsOn = base != null && base.weekStartsOn() != null && !base.weekStartsOn().isBlank()
                ? base.weekStartsOn()
                : "MONDAY";
        return new AgentTimeContext(now, tzStr, now.atZone(tz).toLocalDate(), weekStartsOn, now);
    }

    private WorkflowRangeContextModels.WorkflowRangeContextEnvelope prebuildRangeContextOutsideTx(
            UUID actorId,
            UUID draftId,
            Map<String, Object> validatedPrefs,
            boolean refreshToNow, AgentTimeContext turnClock, AgentResolvedPeriod period
    ) {
        WorkflowRangeContextBuilder builder = rangeContextBuilderProvider != null
                ? rangeContextBuilderProvider.getIfAvailable()
                : null;
        if (builder == null) {
            return null;
        }
        WorkflowDraftView view = translateDraftExceptions(() -> draftService.getDraft(actorId, draftId, null));
        if (view.workflowType() != WorkflowType.PLAN_RANGE_CREATE) {
            return null;
        }
        Map<String, Object> mergedPrefs = mergeRangePreferences(view.payload(), validatedPrefs);
        boolean includeNutrition = Boolean.TRUE.equals(mergedPrefs.get("includeNutrition"));
        String actorRole = actorId.equals(view.subjectId()) ? "STUDENT" : "TRAINER";
        return builder.build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                actorId,
                actorRole,
                view.subjectId(),
                "PLAN_RANGE_CREATE",
                refreshToNow ? refreshTimeContextToNow(view.timeContext()) : turnClock != null ? turnClock : view.timeContext(),
                period != null ? period : view.resolvedPeriod(),
                view.sourceTurnId()!=null ? PlanSchedule.forChat(mergedPrefs) : mergedPrefs,
                includeNutrition
        ));
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> mergeRangePreferences(Map<String, Object> payload, Map<String, Object> newPrefs) {
        Map<String, Object> merged = new LinkedHashMap<>();
        if (payload != null && payload.get("preferences") instanceof Map<?, ?> existing) {
            existing.forEach((k, v) -> {
                if (k != null && v != null) {
                    merged.put(String.valueOf(k), v);
                }
            });
        }
        if (newPrefs.containsKey("scheduleResolution") && !merged.containsKey("pendingExclusions"))
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Không có lựa chọn ngày nghỉ đang chờ xác nhận.");
        return PlanReply.merge(merged,newPrefs);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, String> mergeRangePreferenceSources(Map<String, Object> payload, Map<String, Object> newPrefs) {
        Map<String, String> sources = new LinkedHashMap<>();
        if (payload != null && payload.get("preferenceSources") instanceof Map<?, ?> existing) {
            existing.forEach((k, v) -> {
                if (k != null && v != null) {
                    sources.put(String.valueOf(k), String.valueOf(v));
                }
            });
        }
        for (String key : newPrefs.keySet()) {
            sources.put(key, "REQUEST_PROVIDED");
        }
        return sources;
    }

    private static AiWorkflowException invalidTimeBatch() {
        return new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                "Kiểm tra lại ngày, bài tập và giờ tập trước khi lưu.");
    }

    @SuppressWarnings("unchecked")
    private void applyPlanRangePatch(
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> changes,
            Map<String, Object> nextPayload
    ) {
        if (resolvedPeriod == null || resolvedPeriod.startDate() == null || resolvedPeriod.endExclusive() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "resolvedPeriod is required before editing range plan days.");
        }
        if (changes.containsKey("summary")) {
            Object rawSum = changes.get("summary");
            if (rawSum == null || String.valueOf(rawSum).isBlank() || String.valueOf(rawSum).length() > 500) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "summary must be non-blank and <= 500 characters.");
            }
            nextPayload.put("summary", String.valueOf(rawSum).trim());
        }
        if (changes.containsKey("templateName")) {
            Object rawName = changes.get("templateName");
            if (rawName != null && String.valueOf(rawName).length() > 160) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "templateName must be <= 160 characters.");
            }
            if (rawName != null && !String.valueOf(rawName).isBlank()) {
                nextPayload.put("templateName", String.valueOf(rawName).trim());
            }
        }
        if (!changes.containsKey("rangeDayUpdates")) {
            return;
        }
        if (v4Enabled && changes.get("rangeDayUpdates") instanceof List<?> updates) {
            int days = (int) java.time.temporal.ChronoUnit.DAYS.between(resolvedPeriod.startDate(), resolvedPeriod.endExclusive());
            if (updates.isEmpty() || updates.size() > days) throw invalidTimeBatch();
            Set<String> dates = new HashSet<>();
            for (Object update : updates) {
                if (!(update instanceof Map<?, ?> row) || !row.keySet().equals(Set.of("date", "exerciseOps"))
                        || !(row.get("date") instanceof String date) || !dates.add(date.trim())
                        || !(row.get("exerciseOps") instanceof List<?> ops) || ops.isEmpty()) {
                    throw invalidTimeBatch();
                }
                Set<String> items = new HashSet<>();
                for (Object value : ops) {
                    if (!(value instanceof Map<?, ?> op) || !op.keySet().equals(Set.of("op", "itemId", "time"))
                            || !"UPDATE_ITEM".equals(op.get("op")) || !(op.get("itemId") instanceof String id)
                            || !items.add(id.trim()) || !(op.get("time") instanceof String time)
                            || !time.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]")) {
                        throw invalidTimeBatch();
                    }
                }
                applyPlanRangePatch(resolvedPeriod, Map.of("rangeDayUpdates", row), nextPayload);
            }
            return;
        }
        if (!(changes.get("rangeDayUpdates") instanceof Map<?, ?> dayUpdate)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "rangeDayUpdates must be an object.");
        }
        Object rawDate = dayUpdate.get("date");
        if (rawDate == null || String.valueOf(rawDate).isBlank()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "rangeDayUpdates.date is required.");
        }
        LocalDate targetDate;
        try {
            targetDate = LocalDate.parse(String.valueOf(rawDate).trim());
        } catch (Exception ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid ISO date in rangeDayUpdates.date: " + rawDate);
        }
        if (targetDate.isBefore(resolvedPeriod.startDate()) || !targetDate.isBefore(resolvedPeriod.endExclusive())) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "rangeDayUpdates.date must be within [" + resolvedPeriod.startDate() + ", " + resolvedPeriod.endExclusive() + ").");
        }

        if (!(nextPayload.get("days") instanceof Map<?, ?> rawDays)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft has no generated days to edit.");
        }
        Map<String, Object> daysCopy = new LinkedHashMap<>();
        rawDays.forEach((k, v) -> daysCopy.put(String.valueOf(k), v));
        String dateKey = targetDate.toString();
        Map<String, Object> dayObj = daysCopy.get(dateKey) instanceof Map<?, ?> existingDay
                ? new LinkedHashMap<>((Map<String, Object>) existingDay)
                : new LinkedHashMap<>(Map.of("date", dateKey, "isRestDay", true, "exercises", List.of()));

        if (dayUpdate.containsKey("focus")) {
            Object rawFocus = dayUpdate.get("focus");
            if (rawFocus == null || String.valueOf(rawFocus).isBlank()) {
                dayObj.remove("focus");
            } else {
                String focus = String.valueOf(rawFocus).trim();
                if (focus.length() > 160) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "focus must be <= 160 characters.");
                }
                dayObj.put("focus", focus);
            }
        }
        if (dayUpdate.containsKey("notes")) {
            Object rawNotes = dayUpdate.get("notes");
            if (rawNotes == null || String.valueOf(rawNotes).isBlank()) {
                dayObj.remove("notes");
            } else {
                dayObj.put("notes", String.valueOf(rawNotes).trim());
            }
        }
        if (dayUpdate.containsKey("estimatedDurationMinutes")) {
            Object rawDur = dayUpdate.get("estimatedDurationMinutes");
            if (rawDur == null || String.valueOf(rawDur).isBlank()) {
                dayObj.remove("estimatedDurationMinutes");
            } else {
                int dur = parseStrictInt(rawDur, "estimatedDurationMinutes", 10, 240);
                dayObj.put("estimatedDurationMinutes", dur);
            }
        }

        List<Map<String, Object>> exercises = new ArrayList<>();
        if (dayObj.get("exercises") instanceof List<?> exList) {
            for (int i = 0; i < exList.size(); i++) {
                if (exList.get(i) instanceof Map<?, ?> exM) {
                    Map<String, Object> exCopy = new LinkedHashMap<>((Map<String, Object>) exM);
                    if (exCopy.get("itemId") == null) {
                        exCopy.put("itemId", "wf21-" + dateKey + "-" + (i + 1));
                    }
                    exercises.add(exCopy);
                }
            }
        }

        if (dayUpdate.containsKey("exerciseOps")) {
            if (!(dayUpdate.get("exerciseOps") instanceof List<?> ops)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "exerciseOps must be an array.");
            }
            for (Object opObj : ops) {
                if (!(opObj instanceof Map<?, ?> opMap)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Each exerciseOp must be an object.");
                }
                String op = opMap.get("op") != null ? String.valueOf(opMap.get("op")).trim().toUpperCase() : "";
                String itemId = opMap.get("itemId") != null ? String.valueOf(opMap.get("itemId")).trim() : null;
                switch (op) {
                    case "REMOVE_ITEM" -> {
                        if (itemId == null || itemId.isBlank()) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "itemId is required for REMOVE_ITEM.");
                        }
                        boolean removed = exercises.removeIf(e -> itemId.equals(String.valueOf(e.get("itemId"))));
                        if (!removed) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "Exercise itemId not found: " + itemId);
                        }
                    }
                    case "UPDATE_ITEM" -> {
                        if (itemId == null || itemId.isBlank()) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "itemId is required for UPDATE_ITEM.");
                        }
                        Map<String, Object> target = exercises.stream()
                                .filter(e -> itemId.equals(String.valueOf(e.get("itemId"))))
                                .findFirst()
                                .orElseThrow(() -> new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                        "Exercise itemId not found: " + itemId));
                        applyRangeExerciseFieldUpdates(target, opMap);
                    }
                    case "ADD_ITEM", "REPLACE_ITEM" -> {
                        Map<String, Object> built = buildValidatedRangeExerciseItem(opMap, dateKey, exercises.size() + 1);
                        if ("REPLACE_ITEM".equals(op)) {
                            if (itemId == null || itemId.isBlank()) {
                                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                        "itemId is required for REPLACE_ITEM.");
                            }
                            int idx = -1;
                            for (int i = 0; i < exercises.size(); i++) {
                                if (itemId.equals(String.valueOf(exercises.get(i).get("itemId")))) {
                                    idx = i;
                                    break;
                                }
                            }
                            if (idx < 0) {
                                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                        "Exercise itemId not found: " + itemId);
                            }
                            built.put("itemId", itemId);
                            exercises.set(idx, built);
                        } else {
                            exercises.add(built);
                        }
                    }
                    default -> throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unsupported exerciseOp: " + op);
                }
            }
        }

        boolean isRestDay = dayUpdate.containsKey("isRestDay")
                ? Boolean.TRUE.equals(dayUpdate.get("isRestDay"))
                : Boolean.TRUE.equals(dayObj.get("isRestDay"));
        if (isRestDay) {
            exercises.clear();
            dayObj.put("isRestDay", true);
        } else {
            dayObj.put("isRestDay", false);
        }
        for (int i = 0; i < exercises.size(); i++) {
            exercises.get(i).put("sequenceNumber", i + 1);
        }
        dayObj.put("exercises", exercises);
        daysCopy.put(dateKey, dayObj);
        nextPayload.put("days", daysCopy);
    }

    private Map<String, Object> buildValidatedRangeExerciseItem(Map<?, ?> opMap, String dateKey, int seq) {
        String source = opMap.get("source") != null ? String.valueOf(opMap.get("source")).trim().toUpperCase() : "";
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("itemId", "wf24-" + UUID.randomUUID());
        item.put("sequenceNumber", seq);
        if ("CATALOG".equals(source)) {
            UUID exId = validateUuidField(opMap.get("catalogExerciseId"), "catalogExerciseId");
            UUID varId = validateUuidField(opMap.get("catalogVariationId"), "catalogVariationId");
            var catalog = exerciseCatalogProvider != null ? exerciseCatalogProvider.getIfAvailable() : null;
            if (catalog == null) {
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CATALOG_UNAVAILABLE",
                        "Exercise catalog service is unavailable.");
            }
            var detail = catalog.getDetail(exId);
            var variation = detail.variations().stream()
                    .filter(v -> varId.equals(v.id()))
                    .findFirst()
                    .orElseThrow(() -> new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Variation does not belong to exercise or is inactive."));
            item.put("source", "CATALOG");
            item.put("catalogExerciseId", exId.toString());
            item.put("catalogVariationId", varId.toString());
            item.put("displayName", detail.name());
            item.put("variationName", variation.name());
        } else if ("CUSTOM".equals(source)) {
            if (opMap.get("catalogExerciseId") != null || opMap.get("catalogVariationId") != null) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise must not have catalogExerciseId or catalogVariationId.");
            }
            String displayName = opMap.get("displayName") != null ? String.valueOf(opMap.get("displayName")).trim() : "";
            String confState = opMap.get("confirmationState") != null ? String.valueOf(opMap.get("confirmationState")).trim() : "";
            if (displayName.isBlank() || !"USER_CONFIRMED_CUSTOM".equalsIgnoreCase(confState)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise requires non-blank displayName and USER_CONFIRMED_CUSTOM confirmationState.");
            }
            item.put("source", "CUSTOM");
            item.put("catalogExerciseId", null);
            item.put("catalogVariationId", null);
            item.put("displayName", displayName);
            item.put("confirmationState", "USER_CONFIRMED_CUSTOM");
        } else {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "source must be CATALOG or CUSTOM.");
        }
        item.put("sets", 3);
        item.put("kind", "REPS");
        item.put("count", 10);
        item.put("restSeconds", 60);
        applyRangeExerciseFieldUpdates(item, opMap);
        return item;
    }

    private static void applyRangeExerciseFieldUpdates(Map<String, Object> target, Map<?, ?> updates) {
        if (updates.containsKey("sets")) {
            target.put("sets", parseStrictInt(updates.get("sets"), "sets", 1, 20));
        }
        if (updates.containsKey("kind")) {
            String kind = updates.get("kind") != null ? String.valueOf(updates.get("kind")).trim().toUpperCase() : "";
            if (!"REPS".equals(kind) && !"DURATION".equals(kind)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "kind must be REPS or DURATION.");
            }
            target.put("kind", kind);
        }
        if (updates.containsKey("count")) {
            target.put("count", parseStrictInt(updates.get("count"), "count", 1, 3600));
        }
        if (updates.containsKey("restSeconds")) {
            target.put("restSeconds", parseStrictInt(updates.get("restSeconds"), "restSeconds", 0, 600));
        }
        if (updates.containsKey("load")) {
            Object rawLoad = updates.get("load");
            if (rawLoad == null || String.valueOf(rawLoad).isBlank()) {
                target.remove("load");
            } else {
                target.put("load", String.valueOf(rawLoad).trim());
            }
        }
        if (updates.containsKey("time")) {
            Object rawTime = updates.get("time");
            if (rawTime == null || String.valueOf(rawTime).isBlank()) {
                target.remove("time");
            } else {
                String t = String.valueOf(rawTime).trim();
                if (!t.matches("^([01][0-9]|2[0-3]):[0-5][0-9]$")) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "time must be HH:mm.");
                }
                target.put("time", t);
            }
        }
        if (updates.containsKey("notes")) {
            Object rawNotes = updates.get("notes");
            if (rawNotes == null || String.valueOf(rawNotes).isBlank()) {
                target.remove("notes");
            } else {
                target.put("notes", String.valueOf(rawNotes).trim());
            }
        }
    }

    private static int parseStrictInt(Object raw, String field, int min, int max) {
        int val;
        if (raw instanceof Number n) {
            val = n.intValue();
        } else {
            try {
                val = Integer.parseInt(String.valueOf(raw).trim());
            } catch (Exception ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        field + " must be an integer.");
            }
        }
        if (val < min || val > max) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " must be between " + min + " and " + max + ".");
        }
        return val;
    }

    private record CombinedMeals(NutritionMealPlanService.MealPlanOutcome food,
            WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope foodContext, boolean missing, boolean graphPrompt) {
        void apply(WorkflowDraftView currentView, int nextRevision, Map<String,Object> nextPayload,
                Map<String,Object> nextClarification, Map<String,Object> nextSourceVersions, boolean retain) {
            if (missing) {
                if (food != null && "WF_MEAL_PLAN_INCOMPLETE_RANGE".equals(food.reasonCode())
                        && !food.daysByIsoDate().isEmpty()) {
                    nextPayload.put("partialMealDays", food.daysByIsoDate());
                    nextPayload.put("partialRevision", nextRevision);
                }
                nextClarification.put("clarificationType","PROVIDE_DIETARY_PREFERENCES");
                nextClarification.put("reasonCode",food == null ? "WF_FEATURE_DISABLED" : food.reasonCode());
                if (foodContext != null) nextPayload.put("pendingMealProfile",foodContext.dietaryProfile());
                nextClarification.put("message",food != null && "WF_MISSING_NUTRITION_TARGET".equals(food.reasonCode())
                        ? MealPlanChatPreferences.GOAL_QUESTION : food != null && "WF_UNKNOWN_ALLERGIES".equals(food.reasonCode())
                        ? "Bạn có dị ứng thực phẩm nào không?" : "Đã giữ phần tập. Bạn có thể thử lại phần ăn.");
                if (graphPrompt) nextClarification.putAll(PlanGraph.mealPrompt(nextClarification, food));
                else nextClarification.put("generationFailure","PARTIAL_GENERATION");
            } else if (retain && food == null && currentView.payload().get("nutritionPlan") instanceof Map<?,?> previous
                    && previous.get("validatedRevision") instanceof Number prior && prior.intValue() == currentView.revision()) {
                Map<String,Object> retained = new LinkedHashMap<>();
                previous.forEach((k,v) -> retained.put(k.toString(),v));
                retained.put("validatedRevision",nextRevision);
                nextPayload.put("nutritionPlan", PlanRevision.scheduleMeals(nextPayload, retained));
                if (currentView.sourceVersions().containsKey("nutritionSources")) {
                    nextSourceVersions.put("nutritionSources",currentView.sourceVersions().get("nutritionSources"));
                }
            } else if (food != null) {
                Map<String,Object> nutrition = new LinkedHashMap<>();
                nutrition.put("days",food.daysByIsoDate());
                nutrition.put("validatedRevision",nextRevision);
                nutrition.put("validationStatus",food.validationStatus());
                nutrition.put("mealPlanValidationPending",false);
                nutrition.put("fullyValidated",food.fullyValidated());
                nutrition.put("findings",food.findings());
                nutrition.put("dietaryProfile",foodContext.dietaryProfile());
                nutrition.put("mealGoal",foodContext.nutritionTarget().goalTypeName());
                nextPayload.remove("pendingMealProfile");
                nextPayload.put("nutritionPlan", PlanRevision.scheduleMeals(nextPayload, nutrition));
                nextSourceVersions.put("nutritionSources",foodContext.sourceVersions());
            }
        }
    }

    // Share selection, goal and allergy handling between initial generation and review.
    // Provider requests must complete before acquiring the revision write lock.
    private CombinedMeals prepareCombinedMeals(UUID actorId, String commandKey, WorkflowDraftView original,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope, Map<String,Object> validatedRangePrefs,
            WorkflowRouterModels.WorkflowOperationBudget budget, boolean needFood, boolean chat) {
        var mealService = needFood && nutritionMealPlanServiceProvider != null ? nutritionMealPlanServiceProvider.getIfAvailable() : null;
        var nutritionBuilder = needFood && nutritionContextBuilderProvider != null ? nutritionContextBuilderProvider.getIfAvailable() : null;
        WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope foodContextForDraft = null;
        if (mealService != null && mealService.isEnabled() && nutritionBuilder != null) {
            Map<String,Object> originalFood = v6Enabled || original.sourceTurnId() == null ? Map.of() : MealPlanChatPreferences.merge(
                    jdbcTemplate.queryForObject("SELECT user_message FROM fitness.ai_conversation_turns WHERE id=? AND conversation_id=?",
                            String.class,original.sourceTurnId(),original.conversationId()), Map.of());
            if (planGraph != null && original.payload().get("nutritionPlan") instanceof Map<?,?> menu
                    && menu.get("dietaryProfile") instanceof Map<?,?> diet) {
                originalFood = MealPlanChatPreferences.fromProfile(diet);
            } else if (original.payload().get("pendingMealProfile") instanceof Map<?,?> previous) {
                originalFood = MealPlanChatPreferences.fromProfile(previous);
            }
            var merged = mergeRangePreferences(original.payload(), validatedRangePrefs);
            var preferences = PlanReply.merge(originalFood, merged);
            // The user may answer the goal while the workout lane still needs a schedule.
            // Preserve the food preferences from the original message in that case.
            if (!v6Enabled && merged.get("temporaryGoal") instanceof String goal) {
                String label = switch (goal) {
                    case "MUSCLE_GAIN" -> "Tăng cơ";
                    case "WEIGHT_LOSS" -> "Giảm cân";
                    default -> null;
                };
                if (label != null) MealPlanChatPreferences.remember(preferences,label);
            }
            preferences.put("useChatGoal",true);
            foodContextForDraft = nutritionBuilder.build(new WorkflowNutritionContextModels.BuildNutritionContextRequest(
                    actorId, original.actorRole(), original.subjectId(), envelope.timeContext(),
                    envelope.requestedPeriod(), true, preferences));
        }
        var foodContext = foodContextForDraft;
        PlanGraph.Step mealStep = null;
        NutritionMealPlanService.MealPlanOutcome question = null;
        if (planGraph != null && foodContext != null) {
            try {
                mealStep = planGraph.meals(foodContext, PlanGraph.cycle(original), commandKey,
                        chat, original.revision(), true);
                question = PlanGraph.mealQuestion(mealStep);
            } catch (AiWorkflowException unavailable) {
                // Keep the validated workout as NEEDS_INPUT. Retry only the meals on the next turn.
                question = NutritionMealPlanService.MealPlanOutcome.nonProposed("ERROR", unavailable.getErrorCode(),
                        "Đã giữ lịch tập. Bạn có thể thử lại phần thực đơn.");
            }
        }
        var food = question != null ? question : foodContext == null ? null : mealService.proposeAndCompute(foodContext, budget);
        if (mealStep != null) planGraph.mealsFinished(mealStep, food, envelope.requestedPeriod());
        if (food != null && "BLOCKED".equals(food.status())) {
            markInFlightReceiptFailed(actorId,commandKey,food.reasonCode());
            throw new AiWorkflowException(HttpStatus.FORBIDDEN,food.reasonCode(),"Không thể truy cập phần dinh dưỡng.");
        }
        boolean missingFood = needFood && (food == null || !Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(food.validationStatus()))
                || !PlanGenerationGuard.completeMeals(food.daysByIsoDate(),envelope.requestedPeriod()));

        return new CombinedMeals(food,foodContext,missingFood,question != null && "NEEDS_INPUT".equals(question.status()));
    }

    @SuppressWarnings("unchecked")
    private WorkflowCommandResponse executePlanRangeRevalidation(
            UUID actorId,
            UUID draftId,
            String commandKey,
            int expectedRevision,
            String fingerprint,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope,
            Map<String, Object> reviewSelection,
            long startNanos
    ) {
        final List<String> reviewedCodes;
        try { reviewedCodes = PlanRangeReferenceReview.requestedCodes(reviewSelection); }
        catch (IllegalArgumentException invalid) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED", invalid.getMessage());
        }
        record Phase1Result(WorkflowCommandResponse replayed, WorkflowDraftView currentView) {}
        Phase1Result p1 = txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return new Phase1Result(replayed.get(), currentView);
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            if (draft.workflowType() != WorkflowType.PLAN_RANGE_CREATE) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "REVALIDATE_PLAN_RANGE is only supported for PLAN_RANGE_CREATE drafts.");
            }
            if (currentView.payload().get("days") instanceof Map<?,?> days &&
                    !PlanSchedule.valid(days,currentView.payload().get("preferences"))) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY,"WF_VALIDATION_FAILED",
                        "Kiểm tra lại ngày nghỉ và số buổi trước khi xác nhận.");
            }
            if (!reviewedCodes.isEmpty() && (!(currentView.payload().get("validationReport") instanceof Map<?, ?> prior)
                    || !PlanRangeReferenceReview.matchesPreviousReport(prior, reviewSelection, reviewedCodes))) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_REVISION_CONFLICT", "Các lưu ý đã thay đổi. Vui lòng xem lại giáo án mới nhất.");
            }
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_workflow_command_receipts (
                        actor_id, command_key, draft_id, operation_type, expected_revision,
                        request_fingerprint, status, ai_run_id, created_at, updated_at
                    ) VALUES (?, ?, ?, 'CLARIFY', ?, ?, 'IN_FLIGHT', ?, ?, ?)
                    """, actorId, commandKey, draft.id(), expectedRevision, fingerprint, lockPendingChatRun(draft, commandKey), Timestamp.from(now), Timestamp.from(now));
            return new Phase1Result(null, currentView);
        });

        if (p1 != null && p1.replayed() != null) {
            return p1.replayed();
        }
        return finishReservedCommand(actorId, commandKey, () -> {
            // Phase 2 (OUTSIDE TX): deterministic WF-22 validation (0 LLM calls)
            PlanRangeDomainValidator validator = planRangeValidatorProvider != null
                    ? planRangeValidatorProvider.getIfAvailable()
                    : null;
            if (validator == null) {
                validator = new PlanRangeDomainValidator(exerciseCatalogProvider, clock);
            }
            WorkflowDraftView baseView = p1 != null ? p1.currentView() : null;
            Map<String, Object> basePayload = baseView != null && baseView.payload() != null ? baseView.payload() : Map.of();
            Map<String, Object> daysMap = basePayload.get("days") instanceof Map<?, ?> m
                    ? new LinkedHashMap<>((Map<String, Object>) m)
                    : Map.of();
            Map<String, Object> draftMeta = new LinkedHashMap<>();
            draftMeta.put("summary", basePayload.getOrDefault("summary", ""));
            draftMeta.put("limitations", basePayload.getOrDefault("limitations", List.of()));
            draftMeta.put("assumptions", basePayload.getOrDefault("assumptions", List.of()));

            var rawReport = validator.validate(
                    envelope,
                    daysMap,
                    extractImageConstraintsFromDraft(baseView),
                    draftMeta,
                    null
            );
            Map<?, ?> previousReport = basePayload.get("validationReport") instanceof Map<?, ?> m ? m : Map.of();
            final var report = PlanRangeReferenceReview.apply(rawReport, previousReport, reviewedCodes);

            boolean continueMeals = report.passed() && PlanSchedule.valid(daysMap,basePayload.get("preferences"))
                    && Boolean.TRUE.equals(basePayload.get("combinedRequested"))
                    && !(basePayload.get("nutritionPlan") instanceof Map<?,?>);
            var reviewMeals = prepareCombinedMeals(actorId, commandKey, baseView, envelope, Map.of(),
                    new WorkflowRouterModels.WorkflowOperationBudget(5,1,8,1,25_000L,startNanos), continueMeals, false);
            var food = reviewMeals.food();

            // Phase 3 (TX): commit revalidated revision atomically
            return txTemplate.execute(status -> {
                DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
                UUID chatRun = lockPendingReceipt(draft, commandKey, expectedRevision, fingerprint);
                WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
                Instant now = Instant.now(clock);
                boolean late = draft.currentRevision() != expectedRevision
                        || draft.status().isTerminal()
                        || draft.status() == WorkflowDraftStatus.FAILED
                        || (draft.expiresAt() != null && !draft.expiresAt().isAfter(now));
                if (late) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_LATE_COMPLETION_DISCARDED",
                            "Draft revision or state changed while revalidation was running.");
                }
                verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

                if (report.status() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus.ERROR) {
                    throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF22_VALIDATION_ERROR",
                            "Không thể kiểm chứng giáo án do lỗi nguồn dữ liệu.");
                }

                boolean passed = PlanSchedule.valid(daysMap,basePayload.get("preferences")) && report.status() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus.PASSED;
                boolean waitingForFood = continueMeals ? reviewMeals.missing() : Boolean.TRUE.equals(currentView.payload().get("combinedRequested"))
                        && (!(currentView.payload().get("nutritionPlan") instanceof Map<?,?> menu)
                        || !Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(menu.get("validationStatus"))));
                WorkflowDraftStatus targetStatus = passed && !waitingForFood ? WorkflowDraftStatus.DRAFT_READY : WorkflowDraftStatus.NEEDS_INPUT;
                int nextRevision = draft.currentRevision() + 1;

                List<String> nextMissing = passed ? List.of() : report.findings().stream()
                        .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.NEEDS_INPUT
                                || f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.UNVERIFIED
                                || f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.BLOCKING)
                        .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::reasonCode)
                        .distinct()
                        .toList();

                Map<String, Object> nextPayload = new LinkedHashMap<>(currentView.payload());
                nextPayload.put("validationLevel", "WF22_DOMAIN_VALIDATED");
                nextPayload.put("wf22ValidationPending", !passed);
                nextPayload.put("validationStatus", report.status().name());
                nextPayload.put("validationReport", report);
                nextPayload.put("validatedRevision", nextRevision);
                // A workout-only revalidation retains the immutable meal proposal. The nutrition
                // handler still verifies live daily targets and date coverage on ACCEPT.
                if (nextPayload.get("nutritionPlan") instanceof Map<?,?> previousMeals
                        && Boolean.FALSE.equals(previousMeals.get("mealPlanValidationPending"))
                        && previousMeals.get("validatedRevision") instanceof Number prior && prior.intValue() <= expectedRevision
                        && Set.of("VALIDATED", "UNVERIFIED").contains(String.valueOf(previousMeals.get("validationStatus")))) {
                    Map<String,Object> meals = new LinkedHashMap<>();
                    previousMeals.forEach((key,value) -> meals.put(key.toString(),value));
                    meals.put("validatedRevision",nextRevision);
                    nextPayload.put("nutritionPlan",meals);
                }
                nextPayload.remove("referenceReview");
                if (!reviewedCodes.isEmpty() && report.checkedChecks().stream().anyMatch(c -> c.startsWith("HUMAN_REFERENCE_REVIEW:"))) nextPayload.put("referenceReview", Map.of(
                        "actorId", actorId.toString(), "reviewedRevision", expectedRevision,
                        "reviewedAt", now.toString(), "findingCodes", reviewedCodes,
                        "planDigest", report.planDigest(), "catalogMetadataDigest", report.catalogMetadataDigest()));

                Map<String, Object> nextClarification = new LinkedHashMap<>();
                nextClarification.put("validationLevel", "WF22_DOMAIN_VALIDATED");
                nextClarification.put("wf22ValidationPending", !passed);
                nextClarification.put("validationStatus", report.status().name());
                if (!passed) {
                    nextClarification.put("clarificationType", "REVALIDATE_PLAN_RANGE");
                } else if (waitingForFood) {
                    nextClarification.put("clarificationType","PROVIDE_DIETARY_PREFERENCES");
                    if (currentView.clarification() != null && currentView.clarification().get("reasonCode") != null) {
                        nextClarification.put("reasonCode",currentView.clarification().get("reasonCode"));
                    }
                }

                Map<String, Object> freshSourceVersions = new LinkedHashMap<>(envelope != null && envelope.sourceVersions() != null
                        ? envelope.sourceVersions()
                        : currentView.sourceVersions());
                if (currentView.sourceVersions().containsKey("nutritionSources")) {
                    freshSourceVersions.put("nutritionSources", currentView.sourceVersions().get("nutritionSources"));
                }
                if (continueMeals) {
                    nextClarification.remove("reasonCode");
                    reviewMeals.apply(currentView,nextRevision,nextPayload,nextClarification,freshSourceVersions,false);
                }
                AgentTimeContext freshTimeContext = envelope != null && envelope.timeContext() != null
                        ? envelope.timeContext()
                        : currentView.timeContext();
                translateDraftExceptions(() -> {
                    draftService.insertRevisionRow(
                            draft.id(), nextRevision, chatRun, commandKey, fingerprint,
                            freshTimeContext, currentView.resolvedPeriod(), freshSourceVersions, nextPayload,
                            currentView.explanation(), nextMissing, nextClarification,
                            currentView.warnings(), currentView.references(), actorId, now
                    );
                    return null;
                });
                updateDraftRevisionAndStatus(draft.id(), expectedRevision, nextRevision, targetStatus, now);

                WorkflowCommandResponse response = new WorkflowCommandResponse(
                        draft.id(), draft.workflowType(), nextRevision, targetStatus,
                        CommandOperationType.CLARIFY,
                        passed ? "REVALIDATED_PASSED" : "REVALIDATED_" + report.status().name(),
                        freshTimeContext, currentView.resolvedPeriod(), freshSourceVersions,
                        nextPayload, currentView.explanation(), nextMissing, nextClarification,
                        currentView.warnings(), currentView.references(), null, null,
                        reviewMeals.missing() ? String.valueOf(nextClarification.get("message")) :
                                passed ? "Kiểm chứng lại thành công." : "Kiểm chứng lại phát hiện mục cần xử lý.",
                        food == null ? WorkflowStepUsage.codeOnly(elapsedMs(startNanos)) :
                                new WorkflowStepUsage(food.modelCalls(),0,0,food.inputTokens(),food.outputTokens(),
                                        food.totalTokens(),elapsedMs(startNanos),null)
                );
                completeReceipt(jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_command_receipts
                        SET status = 'COMPLETED', resulting_revision = ?, resulting_status = ?, response_json = CAST(? AS jsonb), updated_at = ?
                        WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                        """, nextRevision, targetStatus.name(), draftService.toJson(response), Timestamp.from(now), actorId, commandKey));
                draftService.recordAudit(actorId, draft.actorRole(), "WF_PLAN_RANGE_REVALIDATED", draft.id(), now);
                return response;
            });
        });
    }

    private WorkflowCommandResponse tryExecutePlanRangeAcceptWithSourceGuard(
            UUID actorId,
            UUID draftId,
            String commandKey,
            int expectedRevision,
            String fingerprint,
            WorkflowDecisionRequest request,
            long startNanos
    ) {
        // Phase 1 (Short TX): authorize, replay check FIRST, check if PLAN_RANGE_CREATE, insert IN_FLIGHT receipt
        record Phase1AcceptResult(boolean notPlanRange, WorkflowCommandResponse replayed, WorkflowDraftView currentView) {}
        Phase1AcceptResult p1 = txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return new Phase1AcceptResult(false, replayed.get(), currentView);
            }
            if (draft.workflowType() != WorkflowType.PLAN_RANGE_CREATE) {
                return new Phase1AcceptResult(true, null, currentView);
            }
            if (acceptHandlers.get(WorkflowType.PLAN_RANGE_CREATE) instanceof PlanRangeAcceptHandler prh && !prh.isEnabled()) {
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_FEATURE_DISABLED",
                        "Tính năng lưu giáo án nhiều ngày vào kho hiện đang tắt.");
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            boolean unverifiedMealPlanAccept = draft.workflowType() == WorkflowType.NUTRITION_MEAL_PLAN
                    && draft.status() == WorkflowDraftStatus.NEEDS_INPUT
                    && "UNVERIFIED".equals(currentView.payload() != null ? currentView.payload().get("validationStatus") : null)
                    && !Boolean.TRUE.equals(currentView.payload() != null ? currentView.payload().get("mealPlanValidationPending") : null);
            if (draft.status() != WorkflowDraftStatus.DRAFT_READY && !unverifiedMealPlanAccept) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "ACCEPT is only allowed when draft status is DRAFT_READY.");
            }
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_workflow_command_receipts (
                        actor_id, command_key, draft_id, operation_type, expected_revision,
                        request_fingerprint, status, ai_run_id, created_at, updated_at
                    ) VALUES (?, ?, ?, 'ACCEPT', ?, ?, 'IN_FLIGHT', ?, ?, ?)
                    """, actorId, commandKey, draft.id(), expectedRevision, fingerprint, lockPendingChatRun(draft, commandKey), Timestamp.from(now), Timestamp.from(now));
            return new Phase1AcceptResult(false, null, currentView);
        });

        if (p1 == null || p1.notPlanRange()) {
            return null;
        }
        if (p1.replayed() != null) {
            return p1.replayed();
        }

        WorkflowDraftView baseView = p1.currentView();
        // Phase 2 (OUTSIDE TX): full multi-source context check via WorkflowRangeContextBuilder (0 LLM calls, avoids REQUIRES_NEW deadlock)
        WorkflowRangeContextModels.WorkflowRangeContextEnvelope freshEnvelope;
        InbodyReportCommandPort.InbodyReportSnapshot phase2InbodyLatest = null;
        try {
            WorkflowRangeContextBuilder builder = rangeContextBuilderProvider != null
                    ? rangeContextBuilderProvider.getIfAvailable()
                    : null;
            if (builder != null) {
                @SuppressWarnings("unchecked")
                Map<String, Object> prefs = baseView.payload() != null && baseView.payload().get("preferences") instanceof Map<?, ?> pm
                        ? (Map<String, Object>) pm
                        : Map.of();
                freshEnvelope = builder.build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                        actorId, baseView.actorRole(), baseView.subjectId(), "PLAN_RANGE_CREATE",
                        refreshTimeContextToNow(baseView.timeContext()), baseView.resolvedPeriod(), prefs, false));
                if (freshEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.RESTRICTED
                        || !freshEnvelope.planDecisionAuthorized()) {
                    throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_COACHING_AUTHORITY_DENIED",
                            "Quyền coaching hoặc truy cập dữ liệu đã thay đổi; không thể lưu giáo án.");
                }
                if (freshEnvelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.ERROR) {
                    throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CONTEXT_QUERY_FAILED",
                            "Không thể xác minh dữ liệu nguồn do lỗi truy vấn.");
                }
                if (PlanRangeDomainValidator.hasSourceVersionDrift(baseView.sourceVersions(), freshEnvelope.sourceVersions())) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                            "Dữ liệu nguồn đã thay đổi. Vui lòng kiểm tra lại thông tin tập luyện, số đo và kỳ huấn luyện trước khi lưu.");
                }
            }
            InbodyReportCommandPort inbodyPort = inbodyReportCommandPortProvider != null
                    ? inbodyReportCommandPortProvider.getIfAvailable()
                    : null;
            if (inbodyPort != null && actorId.equals(baseView.subjectId())) {
                phase2InbodyLatest = inbodyPort.latestReport(baseView.subjectId());
            }
        } catch (RuntimeException ex) {
            markInFlightAcceptFailed(actorId, commandKey, ex);
            throw ex;
        }

        final InbodyReportCommandPort.InbodyReportSnapshot expectedInbodyLatest = phase2InbodyLatest;
        if (planRangeAcceptPostPhase2Hook != null) {
            try {
                planRangeAcceptPostPhase2Hook.run();
            } catch (RuntimeException ex) {
                markInFlightAcceptFailed(actorId, commandKey, ex);
                throw ex;
            }
        }
        // Phase 3 (Atomic Save TX): re-lock, final in-TX anti-TOCTOU source check, save template, complete draft & receipt
        try {
            return txTemplate.execute(status -> {
                DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
                lockPendingReceipt(draft, commandKey, expectedRevision, fingerprint);
                // Template persistence will acquire these rows again in this transaction.
                // Take them before wf-src, in the same order as concurrent calendar apply.
                if (Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED"))) {
                    jdbcTemplate.queryForList("SELECT id FROM fitness.users WHERE id=? FOR SHARE",
                            UUID.class, actorId);
                    jdbcTemplate.queryForList("SELECT user_id FROM fitness.student_profiles WHERE user_id=? FOR NO KEY UPDATE",
                            UUID.class, draft.subjectId());
                }
                SubjectSourceLock.lockStudentSources(jdbcTemplate, draft.subjectId());
                WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
                SubjectSourceLock.lockCatalogExercisesShared(jdbcTemplate, extractCatalogExerciseIds(currentView.payload()));
                Instant now = Instant.now(clock);
                if (draft.currentRevision() != expectedRevision
                        || draft.status() != WorkflowDraftStatus.DRAFT_READY
                        || (draft.expiresAt() != null && !draft.expiresAt().isAfter(now))) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_LATE_COMPLETION_DISCARDED",
                            "Bản nháp đã thay đổi hoặc hết hạn trong lúc xác nhận.");
                }
                verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());
                verifySourceVersionsForAccept(currentView.sourceVersions());
                verifyRangeSourcesInTx(actorId, draft.subjectId(), currentView, expectedInbodyLatest);
                if (planRangeAcceptPostVerifyHook != null) {
                    planRangeAcceptPostVerifyHook.run();
                }

                WorkflowAcceptHandler handler = acceptHandlers.get(WorkflowType.PLAN_RANGE_CREATE);
                if (handler == null) {
                    throw new AiWorkflowException(HttpStatus.NOT_IMPLEMENTED, "WF_DOMAIN_HANDLER_NOT_IMPLEMENTED",
                            "Domain save handler is not implemented for PLAN_RANGE_CREATE.");
                }
                String childCommandKey = commandKey + ":accept:" + draft.id() + ":rev:" + expectedRevision;
                WorkflowAcceptHandler.AcceptContext acceptCtx = new WorkflowAcceptHandler.AcceptContext(
                        actorId, draft.actorRole(), draft.subjectId(), draft.coachingMode(), draft.coachingPeriodId(),
                        draft.id(), expectedRevision, WorkflowType.PLAN_RANGE_CREATE, commandKey, childCommandKey,
                        request.saveMode(), request.templateName(), currentView.payload(), currentView.sourceVersions(),
                        currentView.references(), currentView.resolvedPeriod(), currentView.timeContext());
                Map<String, Object> domainResult = handler.accept(acceptCtx);

                int updated = jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_drafts
                        SET status = 'SAVED_TO_LIBRARY', updated_at = ?
                        WHERE id = ? AND current_revision = ? AND erased_at IS NULL
                        """, Timestamp.from(now), draft.id(), expectedRevision);
                if (updated != 1) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_REVISION_CONFLICT",
                            "Concurrent draft modification detected.");
                }
                WorkflowCommandResponse response = new WorkflowCommandResponse(
                        draft.id(), draft.workflowType(), expectedRevision, WorkflowDraftStatus.SAVED_TO_LIBRARY,
                        CommandOperationType.ACCEPT, "COMPLETED", currentView.timeContext(), currentView.resolvedPeriod(),
                        currentView.sourceVersions(), currentView.payload(), currentView.explanation(),
                        currentView.missingData(), currentView.clarification(), currentView.warnings(),
                        currentView.references(), domainResult, null, "Draft accepted.",
                        WorkflowStepUsage.codeOnly(elapsedMs(startNanos)));
                completeReceipt(jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_command_receipts
                        SET status = 'COMPLETED', resulting_revision = ?, resulting_status = 'SAVED_TO_LIBRARY',
                            response_json = CAST(? AS jsonb), updated_at = ?
                        WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                        """, expectedRevision, draftService.toJson(response),
                        Timestamp.from(now), actorId, commandKey));
                draftService.recordAudit(actorId, draft.actorRole(), "WF_DRAFT_ACCEPTED", draft.id(), now);
                return response;
            });
        } catch (RuntimeException ex) {
            markInFlightAcceptFailed(actorId, commandKey, ex);
            throw ex;
        }
    }

    private void markInFlightAcceptFailed(UUID actorId, String commandKey, RuntimeException ex) {
        String errCode = ex instanceof AiWorkflowException awe ? awe.getErrorCode() : "WF_ACCEPT_FAILED";
        String errMsg = ex.getMessage() != null ? ex.getMessage() : "Accept failed";
        if (errMsg.length() > 400) {
            errMsg = errMsg.substring(0, 400);
        }
        final String finalMsg = errMsg;
        txTemplate.executeWithoutResult(s -> jdbcTemplate.update("""
                UPDATE fitness.ai_workflow_command_receipts
                SET status = 'FAILED', error_code = ?, error_message = ?, updated_at = ?
                WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                """, errCode, finalMsg, Timestamp.from(Instant.now(clock)), actorId, commandKey));
    }

    private static List<UUID> extractCatalogExerciseIds(Map<String, Object> payload) {
        if (payload == null || !(payload.get("days") instanceof Map<?, ?> days)) {
            return List.of();
        }
        Set<UUID> ids = new LinkedHashSet<>();
        for (Object dayVal : days.values()) {
            if (!(dayVal instanceof Map<?, ?> dayMap) || !(dayMap.get("exercises") instanceof List<?> exList)) {
                continue;
            }
            for (Object exObj : exList) {
                if (!(exObj instanceof Map<?, ?> exMap)) {
                    continue;
                }
                Object rawId = exMap.get("catalogExerciseId") != null
                        ? exMap.get("catalogExerciseId")
                        : exMap.get("exerciseId");
                if (rawId != null) {
                    try {
                        ids.add(UUID.fromString(String.valueOf(rawId).trim()));
                    } catch (IllegalArgumentException ignored) {
                    }
                }
            }
        }
        return new ArrayList<>(ids);
    }

    private void verifyRangeSourcesInTx(
            UUID actorId,
            UUID subjectId,
            WorkflowDraftView currentView,
            InbodyReportCommandPort.InbodyReportSnapshot expectedInbodyLatest
    ) {
        Map<String, Object> sv = currentView.sourceVersions() != null ? currentView.sourceVersions() : Map.of();
        F02ContextBuilder f02 = f02ContextBuilderProvider != null ? f02ContextBuilderProvider.getIfAvailable() : null;
        if (f02 != null && sv.containsKey("coachingMode")) {
            var coaching = f02.resolveCoachingContext(subjectId);
            String currMode = coaching.mode();
            String currPeriod = coaching.periodId() != null ? coaching.periodId().toString() : "NONE";
            if (!Objects.equals(String.valueOf(sv.get("coachingMode")), currMode)
                    || !Objects.equals(String.valueOf(sv.get("coachingPeriodId")), currPeriod)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Coaching mode hoặc coaching period đã thay đổi.");
            }
        }
        var planQuery = workoutPlanQueryProvider != null ? workoutPlanQueryProvider.getIfAvailable() : null;
        if (planQuery != null && sv.containsKey("activePlanId")) {
            var planOpt = planQuery.findActive(actorId, subjectId);
            String currPlanId = planOpt.map(p -> p.plan().id().toString()).orElse("NONE");
            String currPlanVer = planOpt.map(p -> String.valueOf(p.plan().aggregateVersion())).orElse("NONE");
            if (!Objects.equals(String.valueOf(sv.get("activePlanId")), currPlanId)
                    || !Objects.equals(String.valueOf(sv.get("activePlanVersion")), currPlanVer)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Kế hoạch tập luyện hiện hành đã thay đổi sau khi kiểm chứng.");
            }
        }
        java.time.ZoneId timezone = java.time.ZoneOffset.UTC;
        if (currentView.timeContext() != null && currentView.timeContext().timezone() != null
                && !currentView.timeContext().timezone().isBlank()) {
            try {
                timezone = java.time.ZoneId.of(currentView.timeContext().timezone().trim());
            } catch (Exception ignored) {
            }
        }
        Instant asOf = Instant.now(clock);
        java.time.LocalDate asOfDate = asOf.atZone(timezone).toLocalDate();

        InbodyReportContextQuery inbodyContextQuery = inbodyContextQueryProvider != null
                ? inbodyContextQueryProvider.getIfAvailable()
                : null;
        if (actorId.equals(subjectId) && inbodyContextQuery != null && sv.containsKey("inbodyReportId")) {
            var inbodySnap = inbodyContextQuery.queryLatestMeasuredContext(actorId, subjectId, timezone, asOf);
            boolean hasInbody = inbodySnap != null && inbodySnap.available();
            String currId = hasInbody && inbodySnap.reportId() != null ? inbodySnap.reportId().toString() : "NONE";
            String currVer = hasInbody && inbodySnap.reportVersion() != null ? String.valueOf(inbodySnap.reportVersion()) : "NONE";
            String currMeasuredAt = hasInbody && inbodySnap.measuredAt() != null ? inbodySnap.measuredAt().toString() : "NONE";
            String currWatermark = hasInbody && inbodySnap.sourceWatermark() != null ? inbodySnap.sourceWatermark() : "NONE";
            if (!Objects.equals(String.valueOf(sv.get("inbodyReportId")), currId)
                    || !Objects.equals(String.valueOf(sv.get("inbodyReportVersion")), currVer)
                    || (sv.containsKey("inbodyMeasuredAt") && !Objects.equals(String.valueOf(sv.get("inbodyMeasuredAt")), currMeasuredAt))
                    || (sv.containsKey("inbodyWatermark") && !Objects.equals(String.valueOf(sv.get("inbodyWatermark")), currWatermark))) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Phiếu InBody hiệu lực đã thay đổi sau khi kiểm chứng.");
            }
        } else {
            InbodyReportCommandPort inbodyPort = inbodyReportCommandPortProvider != null
                    ? inbodyReportCommandPortProvider.getIfAvailable()
                    : null;
            if (actorId.equals(subjectId) && inbodyPort != null && expectedInbodyLatest != null) {
                var currLatest = inbodyPort.latestReport(subjectId);
                if (currLatest == null
                        || !Objects.equals(expectedInbodyLatest.id(), currLatest.id())
                        || expectedInbodyLatest.version() != currLatest.version()) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                            "Phiếu InBody vừa thay đổi trong lúc xác nhận lưu.");
                }
            }
        }

        MeasurementProgressQuery measQuery = measurementProgressQueryProvider != null
                ? measurementProgressQueryProvider.getIfAvailable()
                : null;
        if (actorId.equals(subjectId) && measQuery != null && sv.containsKey("measurementWatermark")) {
            java.time.LocalDate measFrom = asOfDate.minusDays(364L);
            var measSnap = measQuery.queryInTransaction(
                    actorId, subjectId, WorkflowRangeContextBuilder.BODY_METRIC_CODES,
                    measFrom, asOfDate, timezone, asOf);
            String currMeasWatermark = measSnap != null && measSnap.sourceWatermark() != null
                    ? measSnap.sourceWatermark()
                    : "NONE";
            if (!Objects.equals(String.valueOf(sv.get("measurementWatermark")), currMeasWatermark)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Chỉ số đo cơ thể đã thay đổi sau khi kiểm chứng.");
            }
        }

        ProgressEngineQuery progressQuery = progressEngineQueryProvider != null
                ? progressEngineQueryProvider.getIfAvailable()
                : null;
        if (progressQuery != null && sv.containsKey("continuityState")) {
            java.time.LocalDate fromDate = asOfDate.minusDays(27L);
            var progressSnap = progressQuery.queryInTransaction(actorId, subjectId, fromDate, asOfDate, timezone, asOf);
            String currContinuity = progressSnap != null && progressSnap.continuity() != null
                    && progressSnap.continuity().state() != null
                    ? progressSnap.continuity().state().name()
                    : "NONE";
            if (!Objects.equals(String.valueOf(sv.get("continuityState")), currContinuity)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Trạng thái duy trì tập luyện (continuity) đã thay đổi sau khi kiểm chứng.");
            }
        }

        if (sv.get("plannerDates") instanceof List<?> expected && currentView.resolvedPeriod() != null) {
            var period = currentView.resolvedPeriod();
            int count = (int) Math.min(90, java.time.temporal.ChronoUnit.DAYS.between(
                    period.startDate(), period.endExclusive()));
            var actual = plannerActivity.days(actorId, subjectId, period.startDate(), count).stream()
                    .map(day -> day.date().toString()).toList();
            if (!actual.equals(expected)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Lịch tập cá nhân hóa đã thay đổi. Hãy kiểm tra lại bản nháp.");
            }
        }
        var calendarQuery = scheduleCalendarQueryProvider != null
                ? scheduleCalendarQueryProvider.getIfAvailable()
                : null;
        if (calendarQuery != null && sv.get("scheduledWorkoutDates") instanceof List<?> expectedDates
                && currentView.resolvedPeriod() != null
                && currentView.resolvedPeriod().startDate() != null
                && currentView.resolvedPeriod().endExclusive() != null) {
            java.time.LocalDate startDate = currentView.resolvedPeriod().startDate();
            java.time.LocalDate boundedEnd = currentView.resolvedPeriod().endExclusive().isAfter(startDate.plusDays(90))
                    ? startDate.plusDays(90)
                    : currentView.resolvedPeriod().endExclusive();
            Instant fromInst = startDate.atStartOfDay(timezone).toInstant();
            Instant untilInst = boundedEnd.atStartOfDay(timezone).toInstant();
            boolean isSelf = actorId.equals(subjectId);
            var page = isSelf
                    ? calendarQuery.listMine(actorId, fromInst, untilInst, 0, 100)
                    : calendarQuery.listForTrainer(actorId, subjectId, fromInst, untilInst, 0, 100);
            final java.time.ZoneId tzFinal = timezone;
            List<String> currDates = page.items().stream()
                    .map(o -> o.plannedStartAt().atZone(tzFinal).toLocalDate().toString())
                    .distinct()
                    .sorted()
                    .toList();
            List<String> expectedList = expectedDates.stream().map(String::valueOf).toList();
            if (!Objects.equals(expectedList, currDates)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Lịch tập đã lên kế hoạch trong khoảng ngày đã thay đổi sau khi kiểm chứng.");
            }
        }
    }

    private record RangeRevision(PlanRevision.Meals meals, Map<String,Object> days) {}

    private WorkflowDraftView validatedBase(WorkflowDraftView view, Map<?,?> component) {
        if (!(component.get("validatedRevision") instanceof Number value) || value.intValue() < 1
                || value.intValue() > view.revision()) return null;
        return value.intValue() == view.revision() ? view : translateDraftExceptions(() ->
                draftService.getDraft(view.actorId(),view.draftId(),value.intValue()));
    }

    // An intervening preference question may advance the draft without editing either set of days.
    // Recover only from the same authorized draft, and compare each component with its own revision.
    private RangeRevision rangeRevision(WorkflowDraftView view,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope context, Map<String,Object> patch,
            Map<String,Object> merged) {
        var period = context.requestedPeriod();
        PlanRevision.Meals meals = null;
        if (view.payload().get("nutritionPlan") instanceof Map<?,?> menu) {
            meals = PlanRevision.meals(view,validatedBase(view,menu),period,patch);
            if (meals != null) {
                var builder = nutritionContextBuilderProvider == null ? null : nutritionContextBuilderProvider.getIfAvailable();
                if (builder == null || !(menu.get("dietaryProfile") instanceof Map<?,?> profile))
                    throw new AiWorkflowException(HttpStatus.CONFLICT,"WF_VALIDATION_STALE",
                            "Cần kiểm tra lại thông tin thực đơn.");
                var preferences = MealPlanChatPreferences.fromProfile(profile);
                if (menu.containsKey("mealGoal")) preferences.put("useChatGoal",true);
                var fresh = builder.build(new WorkflowNutritionContextModels.BuildNutritionContextRequest(
                        view.actorId(),view.actorRole(),view.subjectId(),context.timeContext(),period,true,preferences));
                if (fresh.readiness() == WorkflowRangeContextModels.ReadinessStatus.RESTRICTED)
                    throw new AiWorkflowException(HttpStatus.FORBIDDEN,"WF_NUTRITION_AUTHORITY_DENIED",
                            "Không thể truy cập phần dinh dưỡng.");
                if (fresh.readiness() != WorkflowRangeContextModels.ReadinessStatus.READY
                        || !PlanRevision.sameSources(meals.sources(), fresh.sourceVersions()))
                    throw new AiWorkflowException(HttpStatus.CONFLICT,"WF_SOURCE_VERSION_DRIFT",
                            "Dữ liệu dinh dưỡng đã thay đổi. Hãy kiểm tra lại thực đơn.");
            }
        }
        Map<String,Object> days = null;
        if (Integer.valueOf(6).equals(merged.get("preferredDaysPerWeek"))
                && context.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY) {
            var base = validatedBase(view,view.payload());
            if (base != null && !hasRangeSourceVersionDrift(base.sourceVersions(),context.sourceVersions()))
                days = PlanRevision.restDays(view,base,period,merged);
        }
        return new RangeRevision(meals,days);
    }

    PlanRangeGenerationService.GenerationOutcome validateRestDays(WorkflowDraftView view,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope context, Map<String,Object> days) {
        var validator = planRangeValidatorProvider == null ? null : planRangeValidatorProvider.getIfAvailable();
        if (validator == null) validator = new PlanRangeDomainValidator(exerciseCatalogProvider,clock);
        var data = view.payload();
        var report = validator.validate(context,days,extractImageConstraintsFromDraft(view),data,view.sourceVersions());
        org.slf4j.LoggerFactory.getLogger(AiWorkflowCommandService.class).info(
                "stage=PLAN_LOCAL_EDIT operation=EXCLUDE_WEEKDAY revision={} result={} modelCalls=0",
                view.revision(),report.status());
        if (!report.passed() && !Set.of("NEEDS_INPUT","UNVERIFIED").contains(report.status().name())) {
            return PlanRangeGenerationService.GenerationOutcome.nonGenerated("VALIDATION_FAILED",
                    "WF_VALIDATION_FAILED","Không thể xác thực lịch tập mới. Bản nháp trước vẫn được giữ nguyên.");
        }
        String summary = "Đã điều chỉnh lịch tập còn 6 buổi mỗi tuần và giữ nguyên các buổi tập khác.";
        return new PlanRangeGenerationService.GenerationOutcome("GENERATED",report.passed()?"NONE":"WF22_NEEDS_INPUT",
                summary,(String)data.get("generationProvider"),(String)data.get("generationModel"),
                (String)data.get("promptVersion"),days,summary,toStringList(data.get("reasoning")),
                toStringList(data.get("usedData")),toStringList(data.get("missingData")),
                toStringList(data.get("assumptions")),toStringList(data.get("limitations")),
                0,0,0,0,0,0,true,report);
    }

    private WorkflowCommandResponse executePlanRangeClarifyAndGenerate(
            UUID actorId,
            UUID draftId,
            String commandKey,
            int expectedRevision,
            String fingerprint,
            Map<String, Object> validatedRangePrefs,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope,
            PlanRangeGenerationService genService,
            long startNanos,
            WorkflowRouterModels.WorkflowOperationBudget turnBudget, PlanGraph.Step step, RangeRevision revision
    ) {
        // Phase 1 (TX): authorize, replay/in-flight check, source drift check, insert IN_FLIGHT receipt
        record Phase1Result(WorkflowCommandResponse replayed, WorkflowDraftView currentView) {}
        Phase1Result p1 = txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(
                    actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return new Phase1Result(replayed.get(), currentView);
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            if (draft.workflowType() != WorkflowType.PLAN_RANGE_CREATE) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "PROVIDE_RANGE_PREFERENCES is only supported for PLAN_RANGE_CREATE drafts.");
            }
            if (PlanPatch.hasSkips(currentView.payload().get("days"))
                    || currentView.payload().get("nutritionPlan") instanceof Map<?,?> existingMenu && PlanPatch.hasSkips(existingMenu.get("days"))) {
                throw new AiWorkflowException(HttpStatus.CONFLICT,"WF_VALIDATION_FAILED",
                        "Bản nháp có ngày nghỉ riêng. Hãy chỉnh từng ngày hoặc tạo lịch mới để giữ nguyên bản này.");
            }
            if (hasRangeSourceVersionDrift(currentView.sourceVersions(), envelope.sourceVersions())) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Source goal or plan version changed; please refresh context before generating.");
            }

            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_workflow_command_receipts (
                        actor_id, command_key, draft_id, operation_type, expected_revision,
                        request_fingerprint, status, ai_run_id, created_at, updated_at
                    ) VALUES (?, ?, ?, 'CLARIFY', ?, ?, 'IN_FLIGHT', ?, ?, ?)
                    """,
                    actorId, commandKey, draft.id(), expectedRevision,
                    fingerprint, lockPendingChatRun(draft, commandKey), Timestamp.from(now), Timestamp.from(now));
            return new Phase1Result(null, currentView);
        });

        if (p1 != null && p1.replayed() != null) {
            return p1.replayed();
        }
        return finishReservedCommand(actorId, commandKey, () -> {
            // Phase 2 (OUTSIDE TX): run generator + minimum WF-21 validator
            // A chat continuation belongs to its original turn, including token, retry and time limits.
            long limitMs = Boolean.TRUE.equals(p1.currentView().payload().get("combinedRequested"))
                    ? 45_000L : 25_000L;
            var budget = turnBudget != null ? turnBudget : new WorkflowRouterModels.WorkflowOperationBudget(
                    5, 1, 8, 1, limitMs, startNanos);
            budget.limitDeadline(startNanos, limitMs);
            boolean local = revision != null && revision.days() != null;
            var priorWorkout = local ? validateRestDays(p1.currentView(), envelope, revision.days())
                    : checkExistingWorkout(p1.currentView(),envelope,validatedRangePrefs);
            var generationInput = mergeRangePreferences(p1.currentView().payload(), validatedRangePrefs);
            if (planGraph != null) generationInput = PlanRevision.withDiet(p1.currentView().payload(), generationInput);
            PlanRangeGenerationService.GenerationOutcome outcome = priorWorkout!=null ? priorWorkout
                    : genService.generateAndValidate(envelope,extractImageConstraintsFromDraft(p1.currentView()),
                            budget, planGraph == null ? generationInput : PlanGraph.workoutInput(generationInput));

            if (local && outcome.validationReport() != null && outcome.validationReport().passed()) {
                if (step != null && (revision.meals() != null || !Boolean.TRUE.equals(p1.currentView().payload().get("combinedRequested"))))
                    planGraph.localComplete(step);
            } else if (planGraph != null) planGraph.workoutFinished(step, outcome);
            if (!"GENERATED".equals(outcome.status())) {
                // Commit the operational failure separately. Throwing inside Phase 3
                // rolls this update back and strands the command as IN_FLIGHT.
                txTemplate.executeWithoutResult(status -> jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_command_receipts
                        SET status = 'FAILED', error_code = ?, response_json=CAST(? AS jsonb), updated_at = ?
                        WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                        """, outcome.reasonCode(), draftService.toJson(new RangeAttempt(validatedRangePrefs,envelope.timeContext(),envelope.requestedPeriod())), Timestamp.from(Instant.now(clock)), actorId, commandKey));
                HttpStatus failureStatus = "BUDGET_EXCEEDED".equals(outcome.status()) ? HttpStatus.TOO_MANY_REQUESTS
                        : (("PROVIDER_ERROR".equals(outcome.status()) || "VALIDATION_ERROR".equals(outcome.status()))
                                ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.UNPROCESSABLE_ENTITY);
                throw new AiWorkflowException(failureStatus, outcome.reasonCode(), outcome.message());
            }

            // A preferences reply must not turn a combined request into a workout-only save.
            var original = p1.currentView();
            boolean combined = Boolean.TRUE.equals(original.payload().get("combinedRequested"));
            boolean samePeriod = original.resolvedPeriod().startDate().equals(envelope.requestedPeriod().startDate())
                    && original.resolvedPeriod().endExclusive().equals(envelope.requestedPeriod().endExclusive());
            boolean reuseFood = samePeriod && java.util.Collections.disjoint(validatedRangePrefs.keySet(),
                    Set.of("allergies","foodRestrictions","dietaryPreferences","noAllergiesReported","temporaryGoal"));
            boolean mealsReady = revision != null ? revision.meals() != null
                    : reuseFood && original.payload().get("nutritionPlan") instanceof Map<?,?> prior
                    && prior.get("validatedRevision") instanceof Number priorRev && priorRev.intValue()==original.revision()
                    && Set.of("UNVERIFIED","VALIDATED").contains(String.valueOf(prior.get("validationStatus")))
                    && PlanGenerationGuard.completeMeals(prior.get("days"),envelope.requestedPeriod());
            boolean needFood = combined && outcome.validationReport() != null && outcome.validationReport().passed() && !mealsReady;
            var mealStep = prepareCombinedMeals(actorId,commandKey,original,envelope,validatedRangePrefs,budget,needFood,turnBudget != null);
            boolean missingFood = mealStep.missing();

            // Phase 3 (TX): re-verify authority, revision, expiry, source drift, and persist atomically
            return txTemplate.execute(status -> {
                DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
                UUID chatRun = lockPendingReceipt(draft, commandKey, expectedRevision, fingerprint);
                WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
                Instant now = Instant.now(clock);

                boolean lateOrDrifted = draft.currentRevision() != expectedRevision
                        || (draft.status() != WorkflowDraftStatus.NEEDS_INPUT && draft.status() != WorkflowDraftStatus.DRAFT_READY)
                        || (draft.expiresAt() != null && !draft.expiresAt().isAfter(now))
                        || hasRangeSourceVersionDrift(currentView.sourceVersions(), envelope.sourceVersions());
                if (lateOrDrifted) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_LATE_COMPLETION_DISCARDED",
                            "Draft revision, state, or source versions changed while generation was running.");
                }
                verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

                var report = outcome.validationReport();
                boolean passed = report != null
                        && report.status() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus.PASSED;
                WorkflowDraftStatus targetStatus = passed && !missingFood ? WorkflowDraftStatus.DRAFT_READY : WorkflowDraftStatus.NEEDS_INPUT;
                String opStatus = passed && !missingFood ? "GENERATED_DRAFT_VALIDATED" : "GENERATED_DRAFT_NEEDS_INPUT";
                List<String> nextMissing = passed || report == null ? List.of() : report.findings().stream()
                        .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.NEEDS_INPUT
                                || f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.UNVERIFIED)
                        .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::reasonCode)
                        .distinct()
                        .toList();

                Map<String, Object> nextPayload = new LinkedHashMap<>(currentView.payload());
                nextPayload.put("preferences", mergeRangePreferences(currentView.payload(), validatedRangePrefs));
                nextPayload.put("preferenceSources", mergeRangePreferenceSources(currentView.payload(), validatedRangePrefs));
                nextPayload.put("contextReadiness", envelope.readiness().name());
                nextPayload.put("contextBuiltAt", envelope.builtAt().toString());
                nextPayload.put("consistencyNote", envelope.consistencyNote());
                nextPayload.put("days", outcome.daysByIsoDate());
                nextPayload.put("summary", outcome.summary());
                nextPayload.put("reasoning", outcome.reasoning());
                nextPayload.put("usedData", outcome.usedData());
                nextPayload.put("missingData", outcome.missingData());
                nextPayload.put("assumptions", outcome.assumptions());
                nextPayload.put("limitations", outcome.limitations());
                nextPayload.put("validationLevel", "WF22_DOMAIN_VALIDATED");
                nextPayload.put("wf22ValidationPending", !passed);
                nextPayload.put("validationStatus", report != null ? report.status().name() : "UNVERIFIED");
                if (report != null) {
                    nextPayload.put("validationReport", report);
                }
                nextPayload.put("generationProvider", outcome.providerSource());
                if (outcome.model() != null) {
                    nextPayload.put("generationModel", outcome.model());
                }
                if (outcome.promptVersion() != null) {
                    nextPayload.put("promptVersion", outcome.promptVersion());
                }
                nextPayload.remove("nextStep");

                Map<String, Object> nextSourceVersions = new LinkedHashMap<>(envelope.sourceVersions());
                Map<String, Object> nextClarification = new LinkedHashMap<>();
                nextClarification.put("validationLevel", "WF22_DOMAIN_VALIDATED");
                nextClarification.put("wf22ValidationPending", !passed);
                nextClarification.put("validationStatus", report != null ? report.status().name() : "UNVERIFIED");
                if (!passed) {
                    nextClarification.put("clarificationType", "PROVIDE_RANGE_PREFERENCES");
                }

                int nextRevision = draft.currentRevision() + 1;
                if (report != null) {
                    nextPayload.put("validatedRevision", nextRevision);
                }
                if (revision != null) {
                    nextPayload.remove("referenceReview");
                    if (local) nextPayload.put("scheduleEdit", Map.of("kind", "EXCLUDE_WEEKDAY",
                            "revision", nextRevision, "mealsPreserved", mealsReady));
                    else nextPayload.remove("scheduleEdit");
                    if (!mealsReady && nextPayload.remove("nutritionPlan") instanceof Map<?,?> menu
                            && menu.get("dietaryProfile") instanceof Map<?,?> diet) nextPayload.put("pendingMealProfile",diet);
                } else if (!reuseFood || missingFood) nextPayload.remove("nutritionPlan");
                nextPayload.remove("partialMealDays");
                nextPayload.remove("partialRevision");
                if (revision != null && mealsReady) {
                    revision.meals().copyTo(nextPayload,nextSourceVersions,nextRevision);
                } else {
                    mealStep.apply(currentView,nextRevision,nextPayload,nextClarification,nextSourceVersions,
                            revision == null && combined && reuseFood);
                }
                translateDraftExceptions(() -> {
                    draftService.insertRevisionRow(
                            draft.id(), nextRevision, chatRun, commandKey, fingerprint,
                            envelope.timeContext(), envelope.requestedPeriod(), nextSourceVersions, nextPayload,
                            outcome.summary(), nextMissing, nextClarification,
                            currentView.warnings(), currentView.references(), actorId, now
                    );
                    return null;
                });
                updateDraftRevisionAndStatus(draft.id(), expectedRevision, nextRevision, targetStatus, now);

                WorkflowStepUsage stepUsage = new WorkflowStepUsage(
                        outcome.modelCalls(), 0, 0,
                        outcome.inputTokens(), outcome.outputTokens(), outcome.totalTokens(),
                        elapsedMs(startNanos), null
                );
                WorkflowCommandResponse response = new WorkflowCommandResponse(
                        draft.id(),
                        draft.workflowType(),
                        nextRevision,
                        targetStatus,
                        CommandOperationType.CLARIFY,
                        opStatus,
                        envelope.timeContext(),
                        envelope.requestedPeriod(),
                        nextSourceVersions,
                        nextPayload,
                        outcome.summary(),
                        nextMissing,
                        nextClarification,
                        currentView.warnings(),
                        currentView.references(),
                        null,
                        null,
                        passed
                                ? "Generated range workout draft (WF-22 deterministic domain validation passed; Save pending WF-24)."
                                : "Generated range workout draft requires additional user/trainer input per WF-22 validation.",
                        stepUsage
                );
                completeReceipt(jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_command_receipts
                        SET status = 'COMPLETED', resulting_revision = ?, resulting_status = ?, response_json = CAST(? AS jsonb), updated_at = ?
                        WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                        """, nextRevision, targetStatus.name(), draftService.toJson(response), Timestamp.from(now), actorId, commandKey));
                return response;
            });
        });
    }

    // A negative answer about injuries does not change exercises. Re-run domain checks
    // on the exact current days; the normal transaction still rechecks access and revision.
    @SuppressWarnings("unchecked")
    private PlanRangeGenerationService.GenerationOutcome checkExistingWorkout(
            WorkflowDraftView view, WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope,
            Map<String,Object> patch) {
        var payload=view.payload();
        if (!Boolean.TRUE.equals(patch.get("noLimitations"))
                || !Set.of("noLimitations","limitations").containsAll(patch.keySet())
                || patch.containsKey("limitations") && !List.of().equals(patch.get("limitations"))
                || view.status()!=WorkflowDraftStatus.NEEDS_INPUT || !view.missingData().contains("WF22_LIMITATIONS_UNKNOWN")
                || !(payload.get("validatedRevision") instanceof Number rev) || rev.intValue()!=view.revision()
                || !(payload.get("days") instanceof Map<?,?> days) || days.isEmpty()
                || !view.resolvedPeriod().startDate().equals(envelope.requestedPeriod().startDate())
                || !view.resolvedPeriod().endExclusive().equals(envelope.requestedPeriod().endExclusive())
                || hasRangeSourceVersionDrift(view.sourceVersions(),envelope.sourceVersions())) return null;
        var existing=(Map<String,Object>) days;
        if (!PlanSchedule.valid(existing,payload.get("preferences"))) return null;
        var validator=planRangeValidatorProvider!=null ? planRangeValidatorProvider.getIfAvailable() : null;
        if (validator==null) validator=new PlanRangeDomainValidator(exerciseCatalogProvider,clock);
        String summary=String.valueOf(payload.getOrDefault("summary",""));
        Map<String,Object> meta=Map.of("summary",summary,"limitations",toStringList(payload.get("limitations")),
                "assumptions",toStringList(payload.get("assumptions")));
        var report=validator.validate(envelope,existing,extractImageConstraintsFromDraft(view),meta,null);
        if (!report.passed() && !Set.of("NEEDS_INPUT","UNVERIFIED").contains(report.status().name())) return null;
        return new PlanRangeGenerationService.GenerationOutcome("GENERATED",report.passed()?"NONE":"WF22_NEEDS_INPUT",
                summary, (String)payload.get("generationProvider"), (String)payload.get("generationModel"),
                (String)payload.get("promptVersion"),existing,summary,toStringList(payload.get("reasoning")),
                toStringList(payload.get("usedData")),toStringList(payload.get("missingData")),
                toStringList(payload.get("assumptions")),toStringList(payload.get("limitations")),
                0,0,0,0,0,0,true,report);
    }

    private static boolean hasRangeSourceVersionDrift(Map<String, Object> prev, Map<String, Object> curr) {
        return PlanRangeDomainValidator.hasSourceVersionDrift(prev, curr);
    }

    private static List<PlanRangeGenerationService.ImageExerciseConstraintInput> extractImageConstraintsFromDraft(
            WorkflowDraftView view
    ) {
        if (view == null || view.payload() == null) {
            return List.of();
        }
        Object raw = view.payload().get("imageConstraints");
        if (!(raw instanceof List<?> list)) {
            return List.of();
        }
        List<PlanRangeGenerationService.ImageExerciseConstraintInput> out = new ArrayList<>();
        for (Object item : list) {
            if (item instanceof Map<?, ?> m) {
                String name = m.get("displayName") != null ? String.valueOf(m.get("displayName")) : null;
                String src = m.get("source") != null ? String.valueOf(m.get("source")) : "CUSTOM";
                UUID exId = parseOptionalUuid(m.get("catalogExerciseId"));
                UUID varId = parseOptionalUuid(m.get("catalogVariationId"));
                boolean req = m.get("required") == null || Boolean.TRUE.equals(m.get("required"));
                String confState = m.get("confirmationState") != null ? String.valueOf(m.get("confirmationState")) : null;
                LocalDate targetDate = parseOptionalLocalDate(m.get("targetDate"));
                LocalDate rangeStart = parseOptionalLocalDate(m.get("targetRangeStart"));
                LocalDate rangeEnd = parseOptionalLocalDate(m.get("targetRangeEndExclusive"));
                List<String> eq = m.get("equipment") instanceof List<?> eqList
                        ? eqList.stream().filter(Objects::nonNull).map(String::valueOf).toList()
                        : List.of();
                String diff = m.get("difficulty") != null ? String.valueOf(m.get("difficulty")) : null;
                if (name != null && !name.isBlank()) {
                    out.add(new PlanRangeGenerationService.ImageExerciseConstraintInput(
                            name, src, exId, varId, req, confState, targetDate, rangeStart, rangeEnd, eq, diff));
                }
            }
        }
        return out;
    }

    private static LocalDate parseOptionalLocalDate(Object raw) {
        if (raw == null || String.valueOf(raw).isBlank()) {
            return null;
        }
        try {
            return LocalDate.parse(String.valueOf(raw).trim());
        } catch (Exception ex) {
            return null;
        }
    }

    private static long elapsedMs(long startNanos) {
        return Math.max(0L, (System.nanoTime() - startNanos) / 1_000_000L);
    }

    @SuppressWarnings("unchecked")
    private void applyNutritionMealPlanPatch(
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> changes,
            Map<String, Object> nextPayload
    ) {
        for (String key : changes.keySet()) {
            if (!ALLOWED_NUTRITION_PATCH_KEYS.contains(key)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Field '" + key + "' cannot be modified via PATCH for NUTRITION_MEAL_PLAN.");
            }
        }
        if (resolvedPeriod == null || resolvedPeriod.startDate() == null || resolvedPeriod.endExclusive() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "resolvedPeriod is required before editing meal plan days.");
        }
        if (changes.containsKey("summary")) {
            Object rawSum = changes.get("summary");
            if (rawSum == null || String.valueOf(rawSum).isBlank() || String.valueOf(rawSum).length() > 500) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "summary must be non-blank and <= 500 characters.");
            }
            nextPayload.put("summary", String.valueOf(rawSum).trim());
        }
        if (!changes.containsKey("mealDayUpdates")) {
            return;
        }
        if (!(changes.get("mealDayUpdates") instanceof Map<?, ?> dayUpdate)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "mealDayUpdates must be an object.");
        }
        Object rawDate = dayUpdate.get("date");
        if (rawDate == null || String.valueOf(rawDate).isBlank()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "mealDayUpdates.date is required.");
        }
        LocalDate targetDate;
        try {
            targetDate = LocalDate.parse(String.valueOf(rawDate).trim());
        } catch (Exception ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid ISO date in mealDayUpdates.date: " + rawDate);
        }
        if (targetDate.isBefore(resolvedPeriod.startDate()) || !targetDate.isBefore(resolvedPeriod.endExclusive())) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "mealDayUpdates.date must be within [" + resolvedPeriod.startDate() + ", " + resolvedPeriod.endExclusive() + ").");
        }
        if (!(nextPayload.get("days") instanceof Map<?, ?> rawDays) || rawDays.isEmpty()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft has no generated meal plan days to edit.");
        }
        Map<String, Object> daysCopy = new LinkedHashMap<>();
        rawDays.forEach((k, v) -> daysCopy.put(String.valueOf(k), v));
        String dateKey = targetDate.toString();
        if (!(daysCopy.get(dateKey) instanceof Map<?, ?> existingDay)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "No meal plan day found for date " + dateKey + ".");
        }
        Map<String, Object> dayObj = new LinkedHashMap<>((Map<String, Object>) existingDay);

        if (dayUpdate.containsKey("notes")) {
            Object rawNotes = dayUpdate.get("notes");
            if (rawNotes == null || String.valueOf(rawNotes).isBlank()) {
                dayObj.remove("notes");
            } else {
                String notes = String.valueOf(rawNotes).trim();
                if (notes.length() > 500) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "notes must be <= 500 characters.");
                }
                dayObj.put("notes", notes);
            }
        }

        List<Map<String, Object>> meals = new ArrayList<>();
        if (dayObj.get("meals") instanceof List<?> mList) {
            for (Object mObj : mList) {
                if (mObj instanceof Map<?, ?> mMap) {
                    Map<String, Object> mCopy = new LinkedHashMap<>((Map<String, Object>) mMap);
                    List<Map<String, Object>> itemsCopy = new ArrayList<>();
                    if (mCopy.get("items") instanceof List<?> iList) {
                        for (int idx = 0; idx < iList.size(); idx++) {
                            if (iList.get(idx) instanceof Map<?, ?> iMap) {
                                Map<String, Object> iCopy = new LinkedHashMap<>((Map<String, Object>) iMap);
                                if (iCopy.get("itemId") == null) {
                                    iCopy.put("itemId", "wf26-" + dateKey + "-" + (meals.size() + 1) + "-" + (idx + 1));
                                }
                                itemsCopy.add(iCopy);
                            }
                        }
                    }
                    mCopy.put("items", itemsCopy);
                    meals.add(mCopy);
                }
            }
        }

        if (dayUpdate.containsKey("itemOps")) {
            if (!(dayUpdate.get("itemOps") instanceof List<?> ops)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "itemOps must be an array.");
            }
            for (Object opObj : ops) {
                if (!(opObj instanceof Map<?, ?> opMap)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Each itemOp must be an object.");
                }
                String op = opMap.get("op") != null ? String.valueOf(opMap.get("op")).trim().toUpperCase(Locale.ROOT) : "";
                if ("UPDATE".equals(op)) {
                    String itemId = opMap.get("itemId") != null ? String.valueOf(opMap.get("itemId")).trim() : "";
                    if (itemId.isBlank()) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "itemId is required for UPDATE itemOp.");
                    }
                    Map<String, Object> targetItem = null;
                    Map<String, Object> targetMeal = null;
                    for (Map<String, Object> m : meals) {
                        List<Map<String, Object>> items = (List<Map<String, Object>>) m.get("items");
                        for (Map<String, Object> it : items) {
                            if (itemId.equals(String.valueOf(it.get("itemId")))) {
                                targetItem = it;
                                targetMeal = m;
                                break;
                            }
                        }
                        if (targetItem != null) break;
                    }
                    if (targetItem == null) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Unknown meal itemId: " + itemId);
                    }
                    applyMealItemFieldEdits(targetItem, opMap, false);
                    targetMeal.put("totalsComplete", false);
                    targetMeal.put("totals", null);
                } else if ("ADD".equals(op)) {
                    String mealSlot = opMap.get("mealSlot") != null ? String.valueOf(opMap.get("mealSlot")).trim().toUpperCase(Locale.ROOT) : "";
                    if (mealSlot.isBlank() || mealSlot.length() > 40) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "mealSlot is required (<= 40 chars) for ADD itemOp.");
                    }
                    Map<String, Object> targetMeal = meals.stream()
                            .filter(m -> mealSlot.equalsIgnoreCase(String.valueOf(m.get("mealSlot"))))
                            .findFirst()
                            .orElse(null);
                    if (targetMeal == null) {
                        targetMeal = new LinkedHashMap<>();
                        targetMeal.put("mealSlot", mealSlot);
                        targetMeal.put("title", mealSlot);
                        targetMeal.put("totalsComplete", false);
                        targetMeal.put("totals", null);
                        targetMeal.put("items", new ArrayList<Map<String, Object>>());
                        meals.add(targetMeal);
                    }
                    Map<String, Object> newItem = new LinkedHashMap<>();
                    newItem.put("itemId", UUID.randomUUID().toString());
                    List<Map<String, Object>> items = (List<Map<String, Object>>) targetMeal.get("items");
                    newItem.put("sequenceNumber", items.size() + 1);
                    newItem.put("basis", "GRAM");
                    newItem.put("preparationState", "UNSPECIFIED");
                    applyMealItemFieldEdits(newItem, opMap, true);
                    items.add(newItem);
                    targetMeal.put("totalsComplete", false);
                    targetMeal.put("totals", null);
                } else if ("REMOVE".equals(op)) {
                    String itemId = opMap.get("itemId") != null ? String.valueOf(opMap.get("itemId")).trim() : "";
                    if (itemId.isBlank()) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "itemId is required for REMOVE itemOp.");
                    }
                    boolean removed = false;
                    Iterator<Map<String, Object>> mIt = meals.iterator();
                    while (mIt.hasNext()) {
                        Map<String, Object> m = mIt.next();
                        List<Map<String, Object>> items = (List<Map<String, Object>>) m.get("items");
                        if (items.removeIf(it -> itemId.equals(String.valueOf(it.get("itemId"))))) {
                            removed = true;
                            m.put("totalsComplete", false);
                            m.put("totals", null);
                            if (items.isEmpty()) {
                                mIt.remove();
                            }
                            break;
                        }
                    }
                    if (!removed) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Unknown meal itemId: " + itemId);
                    }
                    if (meals.isEmpty()) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Cannot remove all meals from day " + dateKey + ".");
                    }
                } else {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unsupported meal itemOp: " + op);
                }
            }
        }

        dayObj.put("meals", meals);
        dayObj.put("totalsComplete", false);
        dayObj.put("totals", null);
        dayObj.put("targetComparison", null);
        dayObj.put("validationStatus", "NOT_VALIDATED");
        dayObj.put("fullyValidated", false);
        daysCopy.put(dateKey, dayObj);
        nextPayload.put("days", daysCopy);
    }

    private void applyMealItemFieldEdits(Map<String, Object> item, Map<?, ?> patch, boolean isAdd) {
        if (patch.containsKey("catalogFoodId")) {
            Object rawCid = patch.get("catalogFoodId");
            if (rawCid == null || String.valueOf(rawCid).isBlank()) {
                item.remove("catalogFoodId");
            } else {
                try {
                    UUID cid = UUID.fromString(String.valueOf(rawCid).trim());
                    item.put("catalogFoodId", cid.toString());
                    item.remove("catalogKey");
                } catch (IllegalArgumentException ex) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Invalid catalogFoodId UUID.");
                }
            }
        }
        if (patch.containsKey("foodNameQuery")) {
            Object rawQuery = patch.get("foodNameQuery");
            if (rawQuery == null || String.valueOf(rawQuery).isBlank()) {
                item.remove("foodNameQuery");
            } else {
                String q = String.valueOf(rawQuery).trim();
                if (q.length() > 160) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "foodNameQuery must be <= 160 characters.");
                }
                item.put("foodNameQuery", q);
                if (!patch.containsKey("catalogFoodId")) {
                    // User changed food query text without picking a specific catalogFoodId -> force re-match on revalidate
                    item.remove("catalogFoodId");
                    item.remove("catalogFoodName");
                    item.remove("catalogKey");
                }
            }
        }
        if (isAdd && item.get("catalogFoodId") == null && item.get("foodNameQuery") == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "ADD itemOp requires catalogFoodId or foodNameQuery.");
        }
        if (patch.containsKey("quantity") || isAdd) {
            Object rawQty = patch.get("quantity");
            if (rawQty == null) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "quantity is required and must be > 0.");
            }
            java.math.BigDecimal qty;
            try {
                qty = new java.math.BigDecimal(String.valueOf(rawQty).trim());
            } catch (Exception ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "quantity must be a valid positive number.");
            }
            if (qty.signum() <= 0 || qty.compareTo(new java.math.BigDecimal("10000")) > 0) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "quantity must be > 0 and <= 10000.");
            }
            item.put("quantity", qty);
        }
        if (patch.containsKey("basis")) {
            String basis = patch.get("basis") != null ? String.valueOf(patch.get("basis")).trim().toUpperCase(Locale.ROOT) : "";
            if (!ALLOWED_MEAL_BASES.contains(basis)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "basis must be GRAM, SERVING, or MILLILITRE.");
            }
            item.put("basis", basis);
        }
        if (patch.containsKey("portionLabel")) {
            Object rawPortion = patch.get("portionLabel");
            if (rawPortion == null || String.valueOf(rawPortion).isBlank()) {
                item.remove("portionLabel");
            } else {
                String p = String.valueOf(rawPortion).trim();
                if (p.length() > 120) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "portionLabel must be <= 120 characters.");
                }
                item.put("portionLabel", p);
            }
        }
        if (patch.containsKey("preparationState")) {
            String prep = patch.get("preparationState") != null
                    ? String.valueOf(patch.get("preparationState")).trim().toUpperCase(Locale.ROOT)
                    : "";
            if (!ALLOWED_PREP_STATES.contains(prep)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "preparationState must be RAW, COOKED, or UNSPECIFIED.");
            }
            item.put("preparationState", prep);
        }
        // Invalidate computed/verified fields on the edited item
        if (patch.containsKey("foodNameQuery") || patch.containsKey("catalogFoodId")
                || patch.containsKey("preparationState") || patch.containsKey("basis")) {
            item.remove("aiKcalPer100g");
        }
        item.put("computedNutrients", null);
        item.remove("computedGrams");
        item.put("resolutionStatus", "NEEDS_RECALCULATION");
        item.put("allergenVerificationStatus", "UNVERIFIED");
        item.put("restrictionVerificationStatus", "UNVERIFIED");
    }

    @SuppressWarnings("unchecked")
    private WorkflowCommandResponse executeNutritionMealPlanClarifyOrRevalidate(
            UUID actorId,
            UUID draftId,
            String commandKey,
            int expectedRevision,
            String fingerprint,
            String clarificationType,
            Map<String, Object> selection,
            long startNanos, boolean chat
    ) {
        NutritionMealPlanService mealPlanService = nutritionMealPlanServiceProvider != null
                ? nutritionMealPlanServiceProvider.getIfAvailable()
                : null;
        WorkflowNutritionContextBuilder nutritionBuilder = nutritionContextBuilderProvider != null
                ? nutritionContextBuilderProvider.getIfAvailable()
                : null;

        // Phase 1 (Short TX): authorize, replay check FIRST, validate mutable state & insert IN_FLIGHT receipt
        record Phase1Result(WorkflowCommandResponse replayed, WorkflowDraftView currentView, DraftHeader draft) {}
        Phase1Result p1 = txTemplate.execute(status -> {
            DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
            WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
            verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

            Optional<WorkflowCommandResponse> replayed = checkExistingReceipt(actorId, commandKey, fingerprint, startNanos);
            if (replayed.isPresent()) {
                return new Phase1Result(replayed.get(), currentView, draft);
            }

            Instant now = Instant.now(clock);
            validateMutableStateAndRevision(draft, expectedRevision, now, false);
            if (draft.workflowType() != WorkflowType.NUTRITION_MEAL_PLAN) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        clarificationType + " is only supported for NUTRITION_MEAL_PLAN drafts.");
            }
            if (draft.status() != WorkflowDraftStatus.NEEDS_INPUT && draft.status() != WorkflowDraftStatus.DRAFT_READY) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "Clarify is not allowed in status " + draft.status() + ".");
            }
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_workflow_command_receipts (
                        actor_id, command_key, draft_id, operation_type, expected_revision,
                        request_fingerprint, status, ai_run_id, created_at, updated_at
                    ) VALUES (?, ?, ?, 'CLARIFY', ?, ?, 'IN_FLIGHT', ?, ?, ?)
                    """, actorId, commandKey, draft.id(), expectedRevision, fingerprint, lockPendingChatRun(draft, commandKey), Timestamp.from(now), Timestamp.from(now));
            return new Phase1Result(null, currentView, draft);
        });

        if (p1 != null && p1.replayed() != null) {
            return p1.replayed();
        }
        return finishReservedCommand(actorId, commandKey, () -> {
            WorkflowDraftView baseView = p1 != null ? p1.currentView() : null;
            DraftHeader baseDraft = p1 != null ? p1.draft() : null;
            if (mealPlanService == null || !mealPlanService.isEnabled()) {
                markInFlightReceiptFailed(actorId, commandKey, "WF_FEATURE_DISABLED");
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_FEATURE_DISABLED",
                        "Tính năng gợi ý thực đơn theo ngày hiện đang tắt.");
            }
            if (nutritionBuilder == null || baseView == null || baseDraft == null) {
                markInFlightReceiptFailed(actorId, commandKey, "WF_CONTEXT_QUERY_FAILED");
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CONTEXT_QUERY_FAILED",
                        "WorkflowNutritionContextBuilder is unavailable.");
            }

            Map<String, Object> basePayload = baseView.payload() != null ? baseView.payload() : Map.of();
            Map<String, Object> dietarySelection = new LinkedHashMap<>();
            if ("PROVIDE_DIETARY_PREFERENCES".equals(clarificationType)) {
                dietarySelection.putAll(selection);
            } else if (basePayload.get("dietaryProfile") instanceof Map<?, ?> dp) {
                dietarySelection.putAll(MealPlanChatPreferences.fromProfile(dp));
            }

            if (basePayload.containsKey("mealGoal")) dietarySelection.put("useChatGoal", true);
            // Phase 2 (OUTSIDE TX): rebuild context & recalculate/revalidate (or propose if no days yet)
            WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope envelope;
            try {
                AgentTimeContext freshTc = resolveFreshTimeContext(actorId);
                if (freshTc == null) {
                    freshTc = baseView.timeContext();
                }
                envelope = nutritionBuilder.build(
                        new WorkflowNutritionContextModels.BuildNutritionContextRequest(
                                actorId,
                                baseDraft.actorRole(),
                                baseDraft.subjectId(),
                                freshTc,
                                baseView.resolvedPeriod(),
                                true,
                                dietarySelection
                        )
                );
            } catch (AiWorkflowException ex) {
                markInFlightReceiptFailed(actorId, commandKey, ex.getErrorCode());
                throw ex;
            } catch (Exception ex) {
                markInFlightReceiptFailed(actorId, commandKey, "WF_CONTEXT_QUERY_FAILED");
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CONTEXT_QUERY_FAILED",
                        "Không thể đọc ngữ cảnh dinh dưỡng: " + ex.getMessage());
            }

            Map<String, Object> existingDays = basePayload.get("days") instanceof Map<?, ?> dm
                    ? new LinkedHashMap<>((Map<String, Object>) dm)
                    : Map.of();

            NutritionMealPlanService.MealPlanOutcome outcome;
            boolean regenerateMeals = "PROVIDE_DIETARY_PREFERENCES".equals(clarificationType)
                    && Boolean.TRUE.equals(selection.get("regenerateMeals"));
            if (!existingDays.isEmpty() && !regenerateMeals) {
                outcome = mealPlanService.revalidateEditedDraft(
                        envelope,
                        existingDays,
                        basePayload.get("summary") != null ? String.valueOf(basePayload.get("summary")) : null,
                        toStringList(basePayload.get("suggestions")),
                        toStringList(basePayload.get("usedData")),
                        toStringList(basePayload.get("missingData")),
                        toStringList(basePayload.get("assumptions")),
                        toStringList(basePayload.get("limitations"))
                );
            } else {
                WorkflowRouterModels.WorkflowOperationBudget clarifyBudget =
                        new WorkflowRouterModels.WorkflowOperationBudget(1, 0, 2, 1, 45_000L, System.nanoTime());
                try {
                    var step = planGraph == null ? null : planGraph.meals(envelope, PlanGraph.cycle(baseView),
                            commandKey, chat, expectedRevision, false);
                    var question = PlanGraph.mealQuestion(step);
                    outcome = question == null ? mealPlanService.proposeAndCompute(envelope, clarifyBudget) : question;
                    if (step != null) planGraph.mealsFinished(step, outcome, envelope.resolvedPeriod());
                } catch (AiWorkflowException failure) {
                    markInFlightReceiptFailed(actorId, commandKey, failure.getErrorCode());
                    throw failure;
                }
            }

            if ("BLOCKED".equals(outcome.status())) {
                markInFlightReceiptFailed(actorId, commandKey, outcome.reasonCode());
                throw new AiWorkflowException(HttpStatus.FORBIDDEN, outcome.reasonCode(), outcome.message());
            }
            if ("ERROR".equals(outcome.status()) || "PROVIDER_ERROR".equals(outcome.status())
                    || "VALIDATION_FAILED".equals(outcome.status()) || "BUDGET_EXCEEDED".equals(outcome.status())
                    || ("INSUFFICIENT_DATA".equals(outcome.status()) && !"NO_PUBLISHED_FOODS".equals(outcome.reasonCode()))
                    || "FEATURE_DISABLED".equals(outcome.status())) {
                markInFlightReceiptFailed(actorId, commandKey, outcome.reasonCode());
                HttpStatus httpStatus = "VALIDATION_FAILED".equals(outcome.status())
                        ? HttpStatus.UNPROCESSABLE_ENTITY
                        : HttpStatus.SERVICE_UNAVAILABLE;
                throw new AiWorkflowException(httpStatus, outcome.reasonCode(), outcome.message());
            }

            // Phase 3 (TX): commit new revision atomically
            return txTemplate.execute(status -> {
                DraftHeader draft = authorizeAndAcquireLocks(actorId, draftId, commandKey, false);
                UUID chatRun = lockPendingReceipt(draft, commandKey, expectedRevision, fingerprint);
                WorkflowDraftView currentView = loadViewStrict(draft, draft.currentRevision());
                Instant now = Instant.now(clock);
                boolean late = draft.currentRevision() != expectedRevision
                        || draft.status().isTerminal()
                        || draft.status() == WorkflowDraftStatus.FAILED
                        || (draft.expiresAt() != null && !draft.expiresAt().isAfter(now));
                if (late) {
                    throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_LATE_COMPLETION_DISCARDED",
                            "Draft revision or state changed while meal plan revalidation was running.");
                }
                verifyDraftAuthority(actorId, draft, currentView.payload(), currentView.sourceVersions(), currentView.references());

                boolean ready = "VALIDATED_READY".equals(outcome.status()) && outcome.fullyValidated();
                boolean needsPreInput = "NEEDS_INPUT".equals(outcome.status());
                boolean unverified = "UNVERIFIED".equals(outcome.status());
                WorkflowDraftStatus targetStatus = ready ? WorkflowDraftStatus.DRAFT_READY : WorkflowDraftStatus.NEEDS_INPUT;
                int nextRevision = draft.currentRevision() + 1;

                Map<String, Object> nextPayload = new LinkedHashMap<>(currentView.payload());
                boolean chatMenu = "CHAT_ONLY".equals(envelope.nutritionTarget().availabilityReason());
                if (chatMenu) {
                    nextPayload.put("wfO02Scope", "CHAT_MEAL_SUGGESTIONS");
                    nextPayload.put("calculationAuthority", "NONE");
                    for (String field : List.of("calculationRounding", "nutritionGoalId", "nutritionGoalVersion",
                            "nutritionTargetVersion", "effectiveTargets")) nextPayload.remove(field);
                } else {
                    nextPayload.put("wfO02Scope", "L2_TARGET_AND_DAILY_MEALS_NO_TARGET_MUTATION");
                    nextPayload.put("calculationAuthority", "CODE_FOOD_DB");
                    nextPayload.put("calculationRounding", "HALF_UP_SCALE_2");
                }
                nextPayload.put("totalsComplete", outcome.totalsComplete());
                nextPayload.put("validationStatus", outcome.validationStatus());
                nextPayload.put("fullyValidated", outcome.fullyValidated());
                nextPayload.put("genericUserConfirmationCannotVerify", true);
                nextPayload.put("mealPlanValidationPending", false);
                nextPayload.remove("validationInvalidatedReason");
                nextPayload.put("validatedRevision", nextRevision);
                if (!chatMenu) {
                    nextPayload.put("nutritionGoalId", envelope.nutritionTarget().nutritionGoalId() != null
                            ? envelope.nutritionTarget().nutritionGoalId().toString() : null);
                    nextPayload.put("nutritionGoalVersion", envelope.nutritionTarget().goalAggregateVersion());
                    nextPayload.put("nutritionTargetVersion", envelope.nutritionTarget().targetVersionNumber());
                    nextPayload.put("effectiveTargets", envelope.nutritionTarget().effectiveTargets());
                }
                nextPayload.put("dietaryProfile", envelope.dietaryProfile());
                if ("CHAT_ONLY".equals(envelope.nutritionTarget().availabilityReason()))
                    nextPayload.put("mealGoal", envelope.nutritionTarget().goalTypeName());
                if (!outcome.daysByIsoDate().isEmpty()) {
                    nextPayload.put("days", outcome.daysByIsoDate());
                }
                if (outcome.summary() != null) {
                    nextPayload.put("summary", outcome.summary());
                }
                nextPayload.put("suggestions", outcome.suggestions());
                nextPayload.put("usedData", outcome.usedData());
                nextPayload.put("missingData", outcome.missingData());
                nextPayload.put("assumptions", outcome.assumptions());
                nextPayload.put("limitations", outcome.limitations());
                nextPayload.put("findings", outcome.findings());
                nextPayload.put("unresolvedItems", outcome.unresolvedItems());
                nextPayload.put("acceptHandlerStatus", acceptHandlers.containsKey(WorkflowType.NUTRITION_MEAL_PLAN)
                        ? "REFERENCE_SAVE_HANDLER_REGISTERED"
                        : "NOT_IMPLEMENTED");

                Map<String, Object> nextClarification;
                if (ready) {
                    nextClarification = Map.of(
                            "validationStatus", "VALIDATED",
                            "fullyValidated", true,
                            "totalsComplete", outcome.totalsComplete()
                    );
                } else if (needsPreInput) {
                    String missingField = "WF_MISSING_NUTRITION_TARGET".equals(outcome.reasonCode())
                            ? "mealGoal"
                            : ("MISSING_OR_UNRESOLVED_PERIOD".equals(outcome.reasonCode()) ? "period" : "allergies");
                    var prompt = Map.<String,Object>of(
                            "clarificationType", "PROVIDE_DIETARY_PREFERENCES",
                            "validationStatus", outcome.validationStatus(),
                            "reasonCode", outcome.reasonCode(),
                            "prompts", List.of(Map.of(
                                    "field", missingField,
                                    "question", outcome.message() != null ? outcome.message()
                                            : "Vui lòng bổ sung thông tin bắt buộc trước khi lập thực đơn."
                            ))
                    );
                    nextClarification = planGraph == null ? prompt : PlanGraph.mealPrompt(prompt, outcome);
                } else if (unverified) {
                    nextClarification = Map.of(
                            "clarificationType", "INSUFFICIENT_VERIFICATION_EVIDENCE",
                            "validationStatus", "UNVERIFIED",
                            "fullyValidated", false,
                            "totalsComplete", outcome.totalsComplete(),
                            "genericUserConfirmationAllowed", false,
                            "reasonCode", outcome.reasonCode(),
                            "message", outcome.message()
                    );
                } else {
                    nextClarification = Map.of(
                            "clarificationType", "RESOLVE_MEAL_PLAN_FINDINGS",
                            "validationStatus", outcome.validationStatus(),
                            "fullyValidated", false,
                            "totalsComplete", outcome.totalsComplete(),
                            "reasonCode", outcome.reasonCode(),
                            "message", outcome.message()
                    );
                }

                List<String> nextMissing = envelope.missingData().stream()
                        .map(WorkflowRangeContextModels.MissingDataItem::field)
                        .toList();
                AgentTimeContext freshTc = envelope.timeContext() != null ? envelope.timeContext() : currentView.timeContext();
                Map<String, Object> freshSourceVersions = envelope.sourceVersions() != null
                        ? envelope.sourceVersions()
                        : currentView.sourceVersions();
                Map<String, Object> nextRefs = new LinkedHashMap<>(currentView.references() != null ? currentView.references() : Map.of());
                nextRefs.put("sourceWatermarks", envelope.sourceWatermarks());

                translateDraftExceptions(() -> {
                    draftService.insertRevisionRow(
                            draft.id(), nextRevision, chatRun, commandKey, fingerprint,
                            freshTc, currentView.resolvedPeriod(), freshSourceVersions, nextPayload,
                            outcome.summary() != null ? outcome.summary() : outcome.message(),
                            nextMissing, nextClarification,
                            envelope.warnings(), nextRefs, actorId, now
                    );
                    return null;
                });
                updateDraftRevisionAndStatus(draft.id(), expectedRevision, nextRevision, targetStatus, now);

                String opStatus = ready ? "REVALIDATED_PASSED" : ("REVALIDATED_" + outcome.validationStatus());
                WorkflowCommandResponse response = new WorkflowCommandResponse(
                        draft.id(), draft.workflowType(), nextRevision, targetStatus,
                        CommandOperationType.CLARIFY, opStatus,
                        freshTc, currentView.resolvedPeriod(), freshSourceVersions,
                        nextPayload, outcome.summary() != null ? outcome.summary() : outcome.message(),
                        nextMissing, nextClarification, envelope.warnings(), nextRefs,
                        null, null, outcome.message(),
                        WorkflowStepUsage.codeOnly(elapsedMs(startNanos))
                );
                completeReceipt(jdbcTemplate.update("""
                        UPDATE fitness.ai_workflow_command_receipts
                        SET status = 'COMPLETED', resulting_revision = ?, resulting_status = ?, response_json = CAST(? AS jsonb), updated_at = ?
                        WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                        """, nextRevision, targetStatus.name(), draftService.toJson(response), Timestamp.from(now), actorId, commandKey));
                draftService.recordAudit(actorId, draft.actorRole(), "WF_NUTRITION_MEAL_PLAN_REVALIDATED", draft.id(), now);
                return response;
            });
        });
    }

    private void markInFlightReceiptFailed(UUID actorId, String commandKey, String errorCode) {
        txTemplate.executeWithoutResult(st -> {
            Instant now = Instant.now(clock);
            jdbcTemplate.update("""
                    UPDATE fitness.ai_workflow_command_receipts
                    SET status = 'FAILED', error_code = ?, updated_at = ?
                    WHERE actor_id = ? AND command_key = ? AND status = 'IN_FLIGHT'
                    """, errorCode, Timestamp.from(now), actorId, commandKey);
        });
    }

    private static List<String> toStringList(Object raw) {
        if (!(raw instanceof List<?> list)) return List.of();
        List<String> out = new ArrayList<>();
        for (Object o : list) {
            if (o != null) out.add(String.valueOf(o));
        }
        return out;
    }

    private static Set<String> loadInbodySchemaKeys(ObjectMapper mapper) {
        try (InputStream is = new ClassPathResource("inbody-field-schema.json").getInputStream()) {
            List<Map<String, Object>> defs = mapper.readValue(is, new TypeReference<List<Map<String, Object>>>() {});
            Set<String> keys = new HashSet<>();
            for (Map<String, Object> def : defs) {
                Object key = def.get("key");
                if (key instanceof String s && !s.isBlank()) {
                    keys.add(s);
                }
            }
            return Collections.unmodifiableSet(keys);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to load inbody-field-schema.json", ex);
        }
    }
}
