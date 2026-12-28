package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.PlannerActivityQuery;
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
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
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
    private final PlannerActivityQuery plannerActivity;
    private final MonthlyPlannerReadPort monthlyPlanner;

    private static final ZoneId DEFAULT_FALLBACK_TIMEZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final int MAX_TEXT_FIELD_LEN = 160;

    private record ResolvedZone(ZoneId zone, String source) {}

    private final AiRunRepository aiRunRepository;
    private final ObjectProvider<AiRunF01UseCase> aiRunF01UseCaseProvider;
    private final ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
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
            PlannerActivityQuery plannerActivity,
            MonthlyPlannerReadPort monthlyPlanner,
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
        this.plannerActivity = plannerActivity;
        this.monthlyPlanner = monthlyPlanner;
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
            PlannerActivityQuery plannerActivity,
            MonthlyPlannerReadPort monthlyPlanner,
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
                plannerActivity, monthlyPlanner,
                currentUserQueryProvider, workoutAdjustmentUseCaseProvider, workoutRescheduleUseCaseProvider,
                exerciseImageMediaPortProvider, jdbcTemplate, clock, proposalsEnabled, exerciseImageEnabled, false);
    }

    public AgentToolGatewayService(
            AiRunRepository aiRunRepository,
            ObjectProvider<AiRunF01UseCase> aiRunF01UseCaseProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            PlannerActivityQuery plannerActivity,
            MonthlyPlannerReadPort monthlyPlanner,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<AiWorkoutAdjustmentUseCase> workoutAdjustmentUseCaseProvider,
            ObjectProvider<AiWorkoutRescheduleUseCase> workoutRescheduleUseCaseProvider,
            Clock clock,
            boolean proposalsEnabled
    ) {
        this(aiRunRepository, aiRunF01UseCaseProvider, coachingAuthorityQueryProvider,
                plannerActivity, monthlyPlanner,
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
        var zone = resolveSubjectZone(subjectId).zone();
        var month = java.time.YearMonth.from(LocalDate.now(clock.withZone(zone)));
        Map<String,Object> data = new LinkedHashMap<>();
        data.put("month", month.toString());
        data.put("timezone", zone.getId());
        var rows = plannerDays(input.actorId(), subjectId, month.atDay(1), month.lengthOfMonth());
        var sessions = rows.stream().flatMap(d -> d.sessions().stream())
                .map(s -> sessionData(s, zone)).toList();
        data.put("scheduledCount", sessions.size());
        data.put("sessions", sessions.stream().limit(42).toList());
        data.put("sessionMeaning", "Calendar sessions. Library templates are not scheduled.");
        if (input.actorId().equals(subjectId)) {
            var calendar = monthlyPlanner.readOwnedMonth(subjectId, month);
            var today = calendar.days().get(String.valueOf(LocalDate.now(clock.withZone(zone)).getDayOfMonth()));
            if (today != null) {
                data.put("todayExercises", today.exercises().stream().limit(30)
                        .map(e -> truncateText(e.name(), MAX_TEXT_FIELD_LEN)).toList());
                data.put("todayMeals", today.meals().stream().limit(12)
                        .map(e -> truncateText(e.name(), MAX_TEXT_FIELD_LEN)).toList());
            }
            var library = monthlyPlanner.listOwnedTemplates(subjectId);
            data.put("libraryCount", library.size());
            data.put("library", library.stream().limit(10).map(t -> truncateText(t.name(), MAX_TEXT_FIELD_LEN)).toList());
        }
        data.put("activePlan", !sessions.isEmpty());
        data.put("title", "Lịch cá nhân hóa tháng " + month.getMonthValue() + "/" + month.getYear());
        return new ToolCallOutput("OK", "Lịch tháng và kho giáo án là hai nguồn riêng.",
                data, List.of("planner_month:" + month), null);
    }

    private List<PlannerActivityQuery.ActivityDay> plannerDays(UUID actor, UUID student, LocalDate from, int days) {
        try {
            return plannerActivity.days(actor, student, from, days);
        } catch (org.springframework.web.server.ResponseStatusException ex) {
            throw new AiRunAccessDeniedException("Không thể truy cập lịch tập này.");
        }
    }

    private static Map<String,Object> sessionData(PlannerActivityQuery.Session session, ZoneId zone) {
        Map<String,Object> item = new LinkedHashMap<>();
        item.put("localStart", session.start().atZone(zone).toOffsetDateTime().toString());
        item.put("sessionName", truncateText(session.name(), MAX_TEXT_FIELD_LEN));
        item.put("source", session.source());
        item.put("exerciseCount", session.exerciseCount());
        return item;
    }

    public ToolCallOutput getProgressSummary(ToolCallInput input) {
        UUID subjectId = verifyRunAndResolveSubject(input);
        int windowDays = extractInt(input.arguments(), "windowDays", 14, 1, 90);
        var resolved = resolveSubjectZone(subjectId);
        ZoneId zone = resolved.zone();
        LocalDate to = LocalDate.now(clock.withZone(zone));
        LocalDate from = to.minusDays(windowDays - 1L);
        List<String> confirmed;
        try {
            confirmed = plannerActivity.confirmedDates(input.actorId(), subjectId, from, windowDays, zone)
                    .stream().map(LocalDate::toString).toList();
        } catch (org.springframework.web.server.ResponseStatusException ex) {
            throw new AiRunAccessDeniedException("Không thể truy cập lịch sử tập này.");
        }
        return new ToolCallOutput("OK", "Check-in được ghi theo ngày. Chưa xác nhận không có nghĩa là nghỉ tập.",
                Map.of("windowDays", windowDays, "fromDate", from.toString(), "toDate", to.toString(),
                        "timezone", zone.getId(), "timezoneSource", resolved.source(), "confirmedDays", confirmed.size(),
                        "checkinDates", confirmed), List.of("checkin_window:" + from + ".." + to), null);
    }

    public ToolCallOutput getAvailability(ToolCallInput input) {
        UUID subjectId = verifyRunAndResolveSubject(input);
        if (!input.actorId().equals(subjectId)) {
            requireCoachingScope(input.actorId(), subjectId, DataScope.WORKOUT_PLAN);
        }
        int days = extractInt(input.arguments(), "days", 7, 1, 30);
        var resolved = resolveSubjectZone(subjectId);
        var zone = resolved.zone();
        var from = clock.instant().atZone(zone);
        var until = from.plusDays(days);
        var rows = plannerDays(input.actorId(), subjectId, from.toLocalDate(), days + 1);
        var occurrences = rows.stream().flatMap(d -> d.sessions().stream())
                .filter(session -> !session.start().isBefore(from.toInstant()) && session.start().isBefore(until.toInstant()))
                .map(session -> sessionData(session, zone)).toList();
        return new ToolCallOutput("OK", "Lịch cá nhân hóa và các buổi đã lên lịch.",
                Map.of("days", days, "timezone", zone.getId(), "timezoneSource", resolved.source(),
                        "from", from.toInstant().toString(), "until", until.toInstant().toString(),
                        "localFrom", from.toOffsetDateTime().toString(), "localUntil", until.toOffsetDateTime().toString(),
                        "scheduledCount", occurrences.size(), "occurrences", occurrences.stream().limit(60).toList()),
                List.of("schedule_window:" + from.toInstant() + ".." + until.toInstant()), null);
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
