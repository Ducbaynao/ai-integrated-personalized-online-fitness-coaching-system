package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.F03WorkoutAdjustmentPayload.ChangeType;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.F03WorkoutAdjustmentPayload.TargetRef;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.F03WorkoutAdjustmentPayload.TargetScope;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.WorkoutAdjustmentApiRequest;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.WorkoutAdjustmentApiResponse;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.WorkoutRescheduleApiRequest;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.WorkoutRescheduleApiResponse;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkoutAdjustmentUseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiWorkoutRescheduleUseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.domain.AiRun;
import com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.AuthorizedMediaBytes;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;
import com.fitnesscoaching.platform.modules.progress.domain.ProgressError;
import com.fitnesscoaching.platform.modules.progress.domain.ProgressFailure;
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutPlanViews.PlanDetail;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutPlanViews.PrescriptionView;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutPlanViews.SessionView;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutPlanViews.VersionDetail;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanFailure;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Server-authorized gateway for internal agent tool calls.
 * Enforces run binding, actor/subject/coaching-authority authorization on every call,
 * and non-authoritative draft-only proposals.
 */
@Service
public class AgentToolGatewayService {

    private static final ZoneId DEFAULT_FALLBACK_TIMEZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final int MAX_TEXT_FIELD_LEN = 160;

    private record ResolvedZone(ZoneId zone, String source) {}

    private final AiRunRepository aiRunRepository;
    private final ObjectProvider<AiRunF01UseCase> aiRunF01UseCaseProvider;
    private final ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    private final ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider;
    private final ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider;
    private final ObjectProvider<WorkoutScheduleCalendarQuery> scheduleCalendarProvider;
    private final ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    private final ObjectProvider<AiWorkoutAdjustmentUseCase> workoutAdjustmentUseCaseProvider;
    private final ObjectProvider<AiWorkoutRescheduleUseCase> workoutRescheduleUseCaseProvider;
    private final ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    private final org.springframework.jdbc.core.JdbcTemplate jdbcTemplate;
    private final Clock clock;
    private final boolean proposalsEnabled;
    private final boolean exerciseImageEnabled;
    private final boolean inbodyExtractEnabled;

    @org.springframework.beans.factory.annotation.Autowired
    public AgentToolGatewayService(
            AiRunRepository aiRunRepository,
            ObjectProvider<AiRunF01UseCase> aiRunF01UseCaseProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider,
            ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider,
            ObjectProvider<WorkoutScheduleCalendarQuery> scheduleCalendarProvider,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<AiWorkoutAdjustmentUseCase> workoutAdjustmentUseCaseProvider,
            ObjectProvider<AiWorkoutRescheduleUseCase> workoutRescheduleUseCaseProvider,
            ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider,
            org.springframework.jdbc.core.JdbcTemplate jdbcTemplate,
            Clock clock,
            @Value("${ai.agent.proposals-enabled:false}") boolean proposalsEnabled,
            @Value("${ai.exercise-image.enabled:false}") boolean exerciseImageEnabled,
            @Value("${ai.workflow.inbody-extract-enabled:false}") boolean inbodyExtractEnabled
    ) {
        this.aiRunRepository = aiRunRepository;
        this.aiRunF01UseCaseProvider = aiRunF01UseCaseProvider;
        this.coachingAuthorityQueryProvider = coachingAuthorityQueryProvider;
        this.workoutPlanQueryProvider = workoutPlanQueryProvider;
        this.progressEngineQueryProvider = progressEngineQueryProvider;
        this.scheduleCalendarProvider = scheduleCalendarProvider;
        this.currentUserQueryProvider = currentUserQueryProvider;
        this.workoutAdjustmentUseCaseProvider = workoutAdjustmentUseCaseProvider;
        this.workoutRescheduleUseCaseProvider = workoutRescheduleUseCaseProvider;
        this.exerciseImageMediaPortProvider = exerciseImageMediaPortProvider;
        this.jdbcTemplate = jdbcTemplate;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.proposalsEnabled = proposalsEnabled;
        this.exerciseImageEnabled = exerciseImageEnabled;
        this.inbodyExtractEnabled = inbodyExtractEnabled;
    }

    public AgentToolGatewayService(
            AiRunRepository aiRunRepository,
            ObjectProvider<AiRunF01UseCase> aiRunF01UseCaseProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider,
            ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider,
            ObjectProvider<WorkoutScheduleCalendarQuery> scheduleCalendarProvider,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<AiWorkoutAdjustmentUseCase> workoutAdjustmentUseCaseProvider,
            ObjectProvider<AiWorkoutRescheduleUseCase> workoutRescheduleUseCaseProvider,
            ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider,
            org.springframework.jdbc.core.JdbcTemplate jdbcTemplate,
            Clock clock,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(aiRunRepository, aiRunF01UseCaseProvider, coachingAuthorityQueryProvider,
                workoutPlanQueryProvider, progressEngineQueryProvider, scheduleCalendarProvider,
                currentUserQueryProvider, workoutAdjustmentUseCaseProvider, workoutRescheduleUseCaseProvider,
                exerciseImageMediaPortProvider, jdbcTemplate, clock, proposalsEnabled, exerciseImageEnabled, false);
    }

    public AgentToolGatewayService(
            AiRunRepository aiRunRepository,
            ObjectProvider<AiRunF01UseCase> aiRunF01UseCaseProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider,
            ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider,
            ObjectProvider<WorkoutScheduleCalendarQuery> scheduleCalendarProvider,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<AiWorkoutAdjustmentUseCase> workoutAdjustmentUseCaseProvider,
            ObjectProvider<AiWorkoutRescheduleUseCase> workoutRescheduleUseCaseProvider,
            Clock clock,
            boolean proposalsEnabled
    ) {
        this(aiRunRepository, aiRunF01UseCaseProvider, coachingAuthorityQueryProvider,
                workoutPlanQueryProvider, progressEngineQueryProvider, scheduleCalendarProvider,
                currentUserQueryProvider, workoutAdjustmentUseCaseProvider, workoutRescheduleUseCaseProvider,
                null, null, clock, proposalsEnabled, false);
    }

    public record ToolCallInput(
            UUID runId,
            UUID actorId,
            String actorRole,
            UUID subjectId,
            Map<String, Object> arguments
    ) {}

    public record ProposalDraftOutput(
            String proposalType,
            UUID recommendationId,
            String status,
            String summary,
            Map<String, Object> payload
    ) {}

    public record ToolCallOutput(
            String status,
            String summary,
            Map<String, Object> data,
            List<String> sourceRefs,
            ProposalDraftOutput proposalDraft
    ) {}

    public ToolCallOutput getCurrentPlan(ToolCallInput input) {
        UUID subjectId = verifyRunAndResolveSubject(input);
        if (!input.actorId().equals(subjectId)) {
            requireCoachingScope(input.actorId(), subjectId, DataScope.WORKOUT_PLAN);
        }
        WorkoutPlanQueryUseCase query = workoutPlanQueryProvider.getIfAvailable();
        if (query == null) {
            return new ToolCallOutput("UNKNOWN_DATA", "Workout plan query unavailable.", Map.of(), List.of(), null);
        }
        Optional<PlanDetail> active = query.findActive(input.actorId(), subjectId);
        if (active.isEmpty()) {
            return new ToolCallOutput("NOT_FOUND", "No active workout plan found.", Map.of("activePlan", false), List.of(), null);
        }
        PlanDetail plan = active.get();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("planId", plan.plan().id().toString());
        data.put("title", truncateText(plan.plan().name(), MAX_TEXT_FIELD_LEN));
        data.put("status", plan.plan().status().name());
        if (plan.currentVersion() != null) {
            data.put("planVersionNumber", plan.currentVersion().versionNumber());
            try {
                VersionDetail versionDetail = query.version(input.actorId(), plan.plan().id(), plan.currentVersion().id());
                if (versionDetail != null && versionDetail.sessions() != null) {
                    List<Map<String, Object>> sessions = new ArrayList<>();
                    for (SessionView s : versionDetail.sessions().stream().limit(14).toList()) {
                        Map<String, Object> sm = new LinkedHashMap<>();
                        sm.put("weekNumber", s.weekNumber());
                        sm.put("dayNumber", s.dayNumber());
                        sm.put("sequenceNumber", s.sequenceNumber());
                        sm.put("name", truncateText(s.name(), MAX_TEXT_FIELD_LEN));
                        if (s.focus() != null) sm.put("focus", truncateText(s.focus(), MAX_TEXT_FIELD_LEN));
                        if (s.estimatedDurationMinutes() != null) sm.put("estimatedDurationMinutes", s.estimatedDurationMinutes());
                        if (s.supervisionRequirement() != null) sm.put("supervisionRequirement", s.supervisionRequirement());
                        List<Map<String, Object>> exercises = new ArrayList<>();
                        if (s.prescriptions() != null) {
                            for (PrescriptionView p : s.prescriptions().stream().limit(12).toList()) {
                                Map<String, Object> ex = new LinkedHashMap<>();
                                if (p.exercise() != null) {
                                    ex.put("exerciseName", truncateText(p.exercise().exerciseName(), MAX_TEXT_FIELD_LEN));
                                    if (p.exercise().variationName() != null) ex.put("variationName", truncateText(p.exercise().variationName(), MAX_TEXT_FIELD_LEN));
                                }
                                ex.put("sets", p.targetSets());
                                ex.put("repsMin", p.targetRepsMin());
                                ex.put("repsMax", p.targetRepsMax());
                                ex.put("durationSeconds", p.durationSeconds());
                                ex.put("restSeconds", p.restSeconds());
                                exercises.add(ex);
                            }
                        }
                        sm.put("exercises", exercises);
                        sessions.add(sm);
                    }
                    data.put("sessions", sessions);
                }
            } catch (WorkoutPlanFailure ignored) {
                // Plan summary remains valid even if detailed version rows cannot be expanded
            }
        }
        return new ToolCallOutput(
                "OK",
                "Active plan: " + plan.plan().name() + " (" + plan.plan().status().name() + ")",
                data,
                List.of("workout_plan:" + plan.plan().id()),
                null
        );
    }

    public ToolCallOutput getProgressSummary(ToolCallInput input) {
        UUID subjectId = verifyRunAndResolveSubject(input);
        ProgressEngineQuery query = progressEngineQueryProvider.getIfAvailable();
        if (query == null) {
            return new ToolCallOutput("UNKNOWN_DATA", "Progress engine unavailable.", Map.of(), List.of(), null);
        }
        int windowDays = extractInt(input.arguments(), "windowDays", 14, 1, 90);
        ResolvedZone resolvedZone = resolveSubjectZone(subjectId);
        ZoneId subjectZone = resolvedZone.zone();
        Instant now = Instant.now(clock);
        LocalDate toDate = LocalDate.ofInstant(now, subjectZone);
        LocalDate fromDate = toDate.minusDays(windowDays - 1L);

        ProgressEngineQuery.ProgressSnapshot snapshot;
        try {
            snapshot = query.query(input.actorId(), subjectId, fromDate, toDate, subjectZone, now);
        } catch (ProgressFailure pf) {
            if (pf.error() == ProgressError.PROGRESS_ACCESS_DENIED) {
                throw new AiRunAccessDeniedException(pf.getMessage());
            }
            throw pf;
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("windowDays", windowDays);
        data.put("fromDate", fromDate.toString());
        data.put("toDate", toDate.toString());
        data.put("timezone", subjectZone.getId());
        data.put("timezoneSource", resolvedZone.source());
        data.put("sourceWatermark", snapshot.compositeWatermark());
        data.put("continuityAvailable", snapshot.continuity() != null);
        if (snapshot.continuity() != null) {
            data.put("daysSinceLastWorkout", snapshot.continuity().daysSinceLastWorkout());
            data.put("continuityState", snapshot.continuity().state().name());
            data.put("lastWorkoutDate", snapshot.continuity().lastWorkoutDate() != null
                    ? snapshot.continuity().lastWorkoutDate().toString()
                    : null);
        }
        data.put("workoutAvailability", snapshot.workout() != null ? snapshot.workout().availability().name() : "NO_DATA");
        data.put("measurementAvailability", snapshot.measurement() != null ? snapshot.measurement().availability().name() : "NO_DATA");
        if (snapshot.workout() != null
                && snapshot.workout().availability() != ProgressEngineQuery.SourceAvailability.RESTRICTED
                && snapshot.workout().adherence() != null) {
            var adh = snapshot.workout().adherence();
            Map<String, Object> adherenceMap = new LinkedHashMap<>();
            adherenceMap.put("scheduledDueCount", adh.scheduledDueCount());
            adherenceMap.put("completedDueCount", adh.completedDueCount());
            adherenceMap.put("completedOnTimeCount", adh.completedOnTimeCount());
            adherenceMap.put("completedOffScheduleCount", adh.completedOffScheduleCount());
            adherenceMap.put("missedCount", adh.missedCount());
            adherenceMap.put("upcomingCount", adh.upcomingCount());
            adherenceMap.put("rawCompletionRate", adh.rawCompletionRate());
            adherenceMap.put("onTimeAdherenceRate", adh.onTimeAdherenceRate());
            data.put("adherence", adherenceMap);
        }
        return new ToolCallOutput(
                "OK",
                "Progress window " + fromDate + " to " + toDate + " (" + subjectZone.getId() + ") retrieved.",
                data,
                List.of("progress:" + snapshot.compositeWatermark()),
                null
        );
    }

    public ToolCallOutput getAvailability(ToolCallInput input) {
        UUID subjectId = verifyRunAndResolveSubject(input);
        if (!input.actorId().equals(subjectId)) {
            requireCoachingScope(input.actorId(), subjectId, DataScope.WORKOUT_PLAN);
        }
        WorkoutScheduleCalendarQuery query = scheduleCalendarProvider.getIfAvailable();
        if (query == null) {
            return new ToolCallOutput("UNKNOWN_DATA", "Schedule calendar query unavailable.", Map.of(), List.of(), null);
        }
        int days = extractInt(input.arguments(), "days", 7, 1, 30);
        ResolvedZone resolvedZone = resolveSubjectZone(subjectId);
        ZoneId subjectZone = resolvedZone.zone();
        Instant from = Instant.now(clock);
        Instant until = from.plus(days, ChronoUnit.DAYS);

        WorkoutScheduleCalendarQuery.Page page;
        try {
            page = input.actorId().equals(subjectId)
                    ? query.listMine(input.actorId(), from, until, 0, 20)
                    : query.listForTrainer(input.actorId(), subjectId, from, until, 0, 20);
        } catch (WorkoutScheduleFailure ex) {
            if (ex.status() == 403 || ex.status() == 404) {
                throw new AiRunAccessDeniedException("Schedule access denied for target student.");
            }
            throw ex;
        }

        List<Map<String, Object>> occurrences = new ArrayList<>();
        for (WorkoutScheduleCalendarQuery.Occurrence occ : page.items().stream().limit(20).toList()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("occurrenceId", occ.occurrenceId().toString());
            item.put("status", occ.status());
            item.put("timezone", occ.timezone() != null ? occ.timezone() : subjectZone.getId());
            item.put("localStart", occ.localStart());
            item.put("localEnd", occ.localEnd());
            item.put("startUtcOffset", occ.startUtcOffset());
            item.put("endUtcOffset", occ.endUtcOffset());
            if (occ.sessionSummary() != null) {
                item.put("sessionName", truncateText(occ.sessionSummary().name(), MAX_TEXT_FIELD_LEN));
                item.put("supervisionRequirement", occ.sessionSummary().supervisionRequirement());
            }
            occurrences.add(item);
        }

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("days", days);
        data.put("timezone", subjectZone.getId());
        data.put("timezoneSource", resolvedZone.source());
        data.put("from", from.toString());
        data.put("until", until.toString());
        data.put("localFrom", from.atZone(subjectZone).toOffsetDateTime().toString());
        data.put("localUntil", until.atZone(subjectZone).toOffsetDateTime().toString());
        data.put("scheduledCount", page.items().size());
        data.put("occurrences", occurrences);
        return new ToolCallOutput(
                "OK",
                "Found " + page.items().size() + " scheduled occurrences in the next " + days + " days (" + subjectZone.getId() + ").",
                data,
                List.of("schedule_window:" + from + ".." + until),
                null
        );
    }

    private ResolvedZone resolveSubjectZone(UUID subjectId) {
        CurrentUserQuery userQuery = currentUserQueryProvider.getIfAvailable();
        if (userQuery != null && subjectId != null) {
            Optional<String> tz = userQuery.findCurrentUserById(subjectId).map(CurrentUserView::timezone);
            if (tz.isPresent() && !tz.get().isBlank()) {
                try {
                    return new ResolvedZone(ZoneId.of(tz.get().trim()), "USER_PROFILE");
                } catch (DateTimeException ignored) {
                    // Fall back to platform default timezone if persisted timezone is invalid
                }
            }
        }
        return new ResolvedZone(DEFAULT_FALLBACK_TIMEZONE, "DEFAULT_FALLBACK");
    }

    private static String truncateText(String value, int maxLen) {
        if (value == null || value.length() <= maxLen) {
            return value;
        }
        return value.substring(0, maxLen) + "...";
    }

    public ToolCallOutput prepareWorkoutAdjustment(ToolCallInput input) {
        if (!proposalsEnabled) {
            return new ToolCallOutput("DENIED", "Proposal tools are disabled by configuration.", Map.of(), List.of(), null);
        }
        UUID subjectId = verifyRunAndResolveSubject(input);
        AiWorkoutAdjustmentUseCase useCase = workoutAdjustmentUseCaseProvider.getIfAvailable();
        if (useCase == null) {
            return new ToolCallOutput("ERROR", "Workout adjustment service unavailable.", Map.of(), List.of(), null);
        }

        String scopeRaw = stringArg(input.arguments(), "scope");
        String reason = stringArg(input.arguments(), "reason");
        if (reason == null) {
            return new ToolCallOutput("ERROR", "reason is required.", Map.of(), List.of(), null);
        }

        TargetRef targetRef;
        try {
            TargetScope scope = scopeRaw != null
                    ? TargetScope.valueOf(scopeRaw)
                    : TargetScope.TEMPLATE_OR_FUTURE_OCCURRENCES;

            if (scope == TargetScope.ONE_MATERIALIZED_OCCURRENCE) {
                UUID plannedWorkoutId = uuidArg(input.arguments(), "plannedWorkoutId");
                UUID plannedSessionExerciseId = uuidArg(input.arguments(), "plannedSessionExerciseId");
                if (plannedWorkoutId == null || plannedSessionExerciseId == null) {
                    return new ToolCallOutput(
                            "ERROR",
                            "ONE_MATERIALIZED_OCCURRENCE requires plannedWorkoutId and plannedSessionExerciseId.",
                            Map.of(), List.of(), null
                    );
                }
                targetRef = new TargetRef(scope, plannedWorkoutId, plannedSessionExerciseId, null, null, null, null);
            } else {
                UUID planId = uuidArg(input.arguments(), "targetPlanId");
                Integer planVersionNumber = nullableIntArg(input.arguments(), "planVersionNumber");
                UUID prescriptionId = uuidArg(input.arguments(), "exercisePrescriptionId");
                if (planId == null || planVersionNumber == null || prescriptionId == null) {
                    return new ToolCallOutput(
                            "ERROR",
                            "TEMPLATE_OR_FUTURE_OCCURRENCES requires targetPlanId, planVersionNumber, and exercisePrescriptionId.",
                            Map.of(), List.of(), null
                    );
                }
                targetRef = new TargetRef(scope, null, null, planId, planVersionNumber, null, prescriptionId);
            }
        } catch (IllegalArgumentException ex) {
            return new ToolCallOutput("ERROR", "Invalid F03 TargetRef arguments: " + ex.getMessage(), Map.of(), List.of(), null);
        }

        WorkoutAdjustmentApiRequest req = new WorkoutAdjustmentApiRequest(
                subjectId,
                "agent-f03-" + input.runId(),
                targetRef.scope(),
                targetRef,
                ChangeType.EXERCISE_SUBSTITUTION,
                reason + ": " + String.valueOf(input.arguments().getOrDefault("requestedChange", "Exercise substitution")),
                List.of(),
                List.of(),
                Boolean.FALSE
        );
        WorkoutAdjustmentApiResponse res = useCase.generateAdjustment(input.actorId(), req);
        String statusStr = res.status() != null ? res.status().name() : "PENDING";
        ProposalDraftOutput draft = new ProposalDraftOutput(
                "F03_WORKOUT_ADJUSTMENT",
                res.recommendationId(),
                statusStr,
                "Bản nháp đề xuất điều chỉnh giáo án đã được tạo (" + statusStr + "), chưa áp dụng và đang chờ người có thẩm quyền xác nhận.",
                Map.of("status", statusStr)
        );
        return new ToolCallOutput(
                "OK",
                draft.summary(),
                Map.of("recommendationId", String.valueOf(res.recommendationId()), "status", statusStr),
                List.of("f03_recommendation:" + res.recommendationId()),
                draft
        );
    }

    public ToolCallOutput prepareReschedule(ToolCallInput input) {
        if (!proposalsEnabled) {
            return new ToolCallOutput("DENIED", "Proposal tools are disabled by configuration.", Map.of(), List.of(), null);
        }
        UUID subjectId = verifyRunAndResolveSubject(input);
        AiWorkoutRescheduleUseCase useCase = workoutRescheduleUseCaseProvider.getIfAvailable();
        if (useCase == null) {
            return new ToolCallOutput("ERROR", "Workout reschedule service unavailable.", Map.of(), List.of(), null);
        }
        UUID occurrenceId = uuidArg(input.arguments(), "occurrenceId");
        String reason = stringArg(input.arguments(), "reason");
        if (occurrenceId == null || reason == null) {
            return new ToolCallOutput("ERROR", "Valid occurrenceId and reason are required.", Map.of(), List.of(), null);
        }
        WorkoutRescheduleApiRequest req = new WorkoutRescheduleApiRequest(
                subjectId,
                occurrenceId,
                null,
                "agent-f05-" + input.runId(),
                reason,
                null
        );
        WorkoutRescheduleApiResponse res = useCase.generateReschedule(input.actorId(), req);
        String statusStr = res.status() != null ? res.status().name() : "PENDING";
        ProposalDraftOutput draft = new ProposalDraftOutput(
                "F05_WORKOUT_RESCHEDULE",
                res.recommendationId(),
                statusStr,
                "Bản nháp đề xuất xếp lại lịch tập đã được tạo (" + statusStr + "), chưa áp dụng và đang chờ người có thẩm quyền xác nhận.",
                Map.of("occurrenceId", occurrenceId.toString(), "status", statusStr)
        );
        return new ToolCallOutput(
                "OK",
                draft.summary(),
                Map.of("recommendationId", String.valueOf(res.recommendationId()), "status", statusStr),
                List.of("f05_recommendation:" + res.recommendationId()),
                draft
        );
    }

    public ToolCallOutput authorizeKnowledgeSearch(ToolCallInput input) {
        verifyRunAndResolveSubject(input);
        return new ToolCallOutput("OK", "Current run authorization verified.", Map.of(), List.of(), null);
    }

    public AuthorizedMediaBytes getExerciseImageBytes(ToolCallInput input) {
        if (!exerciseImageEnabled) {
            throw new AiRunAccessDeniedException("Exercise image recognition feature is disabled.");
        }
        return loadBoundAiImageBytes(input, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE);
    }

    public AuthorizedMediaBytes getInbodyImageBytes(ToolCallInput input) {
        if (!inbodyExtractEnabled) {
            throw new AiRunAccessDeniedException("InBody image extraction feature is disabled.");
        }
        return loadBoundAiImageBytes(input, ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE);
    }

    private AuthorizedMediaBytes loadBoundAiImageBytes(ToolCallInput input, String expectedPurpose) {
        UUID subjectId = verifyRunAndResolveSubject(input);
        if (!input.actorId().equals(subjectId)) {
            throw new AiRunAccessDeniedException("AI image access is restricted to Student-own requests.");
        }
        UUID mediaId = uuidArg(input.arguments(), "mediaId");
        if (mediaId == null) {
            throw new AiRunAccessDeniedException("mediaId is required.");
        }
        Integer boundCount = jdbcTemplate.queryForObject("""
                SELECT count(*)
                FROM fitness.ai_conversation_turns
                WHERE ai_run_id = ?
                  AND attached_media_id = ?
                  AND status = 'PENDING'
                """, Integer.class, input.runId(), mediaId);
        if (boundCount == null || boundCount == 0) {
            throw new AiRunAccessDeniedException("Requested mediaId is not bound to this active AI run.");
        }
        ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider.getIfAvailable();
        if (mediaPort == null) {
            throw new AiRunAccessDeniedException("AI image media service is unavailable.");
        }
        return mediaPort.loadCleanOwnedMediaBytes(
                mediaId,
                input.actorId(),
                expectedPurpose,
                10 * 1024 * 1024
        );
    }

    private UUID verifyRunAndResolveSubject(ToolCallInput input) {
        if (input == null || input.runId() == null || input.actorId() == null) {
            throw new AiRunAccessDeniedException("runId and actorId are required.");
        }
        AiRun run = aiRunRepository.findById(input.runId())
                .orElseThrow(() -> new AiRunAccessDeniedException("Unknown AI run binding."));
        if (run.status() == AiRunStatus.CANCELLED || run.isTerminal()) {
            throw new AiRunAccessDeniedException("AI run is already terminal or cancelled.");
        }
        if (run.requestedBy() == null || !run.requestedBy().equals(input.actorId())) {
            throw new AiRunAccessDeniedException("Actor does not match bound AI run.");
        }

        UUID resolvedSubject = input.subjectId() != null ? input.subjectId() : input.actorId();
        if (run.studentId() != null && !run.studentId().equals(resolvedSubject)) {
            throw new AiRunAccessDeniedException("Subject does not match bound AI run.");
        }

        AiRunF01UseCase aiRunUseCase = aiRunF01UseCaseProvider.getIfAvailable();
        if (aiRunUseCase != null) {
            aiRunUseCase.revalidateActorAuthorization(input.actorId());
        }

        if (!input.actorId().equals(resolvedSubject)) {
            requireCoachingScope(input.actorId(), resolvedSubject, DataScope.WORKOUT_HISTORY);
        }

        return resolvedSubject;
    }

    private void requireCoachingScope(UUID actorId, UUID subjectId, DataScope scope) {
        CoachingAuthorityQuery authorityQuery = coachingAuthorityQueryProvider.getIfAvailable();
        if (authorityQuery == null) {
            throw new AiRunAccessDeniedException("Coaching authority verification unavailable.");
        }
        AuthorityDecision decision = authorityQuery.evaluateCurrent(
                new AuthorityRequest(actorId, subjectId, scope, DataAccessLevel.VIEW)
        );
        if (decision == null || !decision.allowed()) {
            throw new AiRunAccessDeniedException("Trainer lacks active authority (" + scope + ") for target student.");
        }
    }

    private static int extractInt(Map<String, Object> args, String key, int def, int min, int max) {
        if (args == null || !args.containsKey(key) || args.get(key) == null) {
            return def;
        }
        Object val = args.get(key);
        int parsed = val instanceof Number n ? n.intValue() : Integer.parseInt(val.toString());
        return Math.min(Math.max(parsed, min), max);
    }

    private static Integer nullableIntArg(Map<String, Object> args, String key) {
        if (args == null || args.get(key) == null) {
            return null;
        }
        Object val = args.get(key);
        return val instanceof Number n ? n.intValue() : Integer.parseInt(val.toString());
    }

    private static UUID uuidArg(Map<String, Object> args, String key) {
        String s = stringArg(args, key);
        if (s == null) {
            return null;
        }
        return UUID.fromString(s);
    }

    private static String stringArg(Map<String, Object> args, String key) {
        if (args == null || args.get(key) == null) {
            return null;
        }
        String s = args.get(key).toString().trim();
        return s.isEmpty() ? null : s;
    }
}
