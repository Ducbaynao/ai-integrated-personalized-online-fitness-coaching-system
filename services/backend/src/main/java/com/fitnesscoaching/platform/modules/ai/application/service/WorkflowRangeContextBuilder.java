package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BodyMetricsSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BuildRangeContextRequest;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ClarificationPrompt;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ConflictSummary;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.CurrentPlanSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.FutureScheduleSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.GoalSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.LimitationsStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.MetricEvidence;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.MissingDataItem;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionTargetSummary;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.PreferencesSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionError;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.TrainingContinuitySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.goal.application.port.in.GetCurrentFitnessGoalUseCase;
import com.fitnesscoaching.platform.modules.goal.domain.FitnessGoal;
import com.fitnesscoaching.platform.modules.goal.domain.GoalStatus;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery.InbodyContextSnapshot;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementObservationFact;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementProgressSnapshot;
import com.fitnesscoaching.platform.modules.measurement.domain.MeasurementFailure;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionAvailability;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionContextSnapshot;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.ContinuityState;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.ProgressSnapshot;
import com.fitnesscoaching.platform.modules.progress.domain.ProgressError;
import com.fitnesscoaching.platform.modules.progress.domain.ProgressFailure;
import com.fitnesscoaching.platform.modules.student.application.port.in.GetStudentProfileUseCase;
import com.fitnesscoaching.platform.modules.student.domain.StudentProfile;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutPlanViews.PlanDetail;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanError;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutPlanFailure;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * WF-20 Multi-source Context Builder for range-based workout plan preparation (WF-21).
 *
 * <p>Transaction boundary: Intentionally NOT annotated {@code @Transactional} so that
 * {@link InbodyReportContextQuery} executes Phase 1 ({@code FOR SHARE}) and Phase 2
 * ({@code MeasurementProgressQuery} {@code REQUIRES_NEW}) without holding outer DB locks
 * across independent domain reads (avoiding self-deadlock on concurrent revoke/erasure).
 */
@Service
public class WorkflowRangeContextBuilder {

    public static final String CONSISTENCY_NOTE = "MULTI_SNAPSHOT_READ_NOT_GLOBALLY_ATOMIC";

    static String normalizeEquipmentCode(String raw) {
        String code = raw.trim().toUpperCase(java.util.Locale.ROOT).replace(' ', '_').replace('-', '_');
        return "CABLE".equals(code) ? "CABLE_MACHINE" : code;
    }
    private static final int BOUNDED_HISTORY_DAYS = 28;
    private static final int BOUNDED_MEASUREMENT_DAYS = 365;
    private static final int MAX_FUTURE_CALENDAR_DAYS = 90;
    static final Set<String> BODY_METRIC_CODES = Set.of(
            "WEIGHT", "HEIGHT", "BMI", "BODY_FAT_PERCENTAGE", "MUSCLE_MASS", "VISCERAL_FAT"
    );

    private final F02ContextBuilder f02ContextBuilder;
    private final ObjectProvider<UserAccountStatusQuery> accountStatusQueryProvider;
    private final ObjectProvider<UserRoleQuery> userRoleQueryProvider;
    private final ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    private final ObjectProvider<GetStudentProfileUseCase> studentProfileProvider;
    private final ObjectProvider<GetCurrentFitnessGoalUseCase> goalProvider;
    private final ObjectProvider<InbodyReportContextQuery> inbodyContextQueryProvider;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ObjectProvider<MeasurementProgressQuery> measurementProgressQueryProvider;
    private final ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider;
    private final ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider;
    private final ObjectProvider<WorkoutScheduleCalendarQuery> scheduleCalendarQueryProvider;
    private final ObjectProvider<NutritionContextQuery> nutritionContextQueryProvider;
    private final Clock clock;

    public WorkflowRangeContextBuilder(
            F02ContextBuilder f02ContextBuilder,
            ObjectProvider<UserAccountStatusQuery> accountStatusQueryProvider,
            ObjectProvider<UserRoleQuery> userRoleQueryProvider,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            ObjectProvider<GetStudentProfileUseCase> studentProfileProvider,
            ObjectProvider<GetCurrentFitnessGoalUseCase> goalProvider,
            ObjectProvider<InbodyReportContextQuery> inbodyContextQueryProvider,
            ObjectProvider<ProgressEngineQuery> progressEngineQueryProvider,
            ObjectProvider<WorkoutPlanQueryUseCase> workoutPlanQueryProvider,
            ObjectProvider<WorkoutScheduleCalendarQuery> scheduleCalendarQueryProvider,
            ObjectProvider<NutritionContextQuery> nutritionContextQueryProvider,
            Clock clock
    ) {
        this.f02ContextBuilder = f02ContextBuilder;
        this.accountStatusQueryProvider = accountStatusQueryProvider;
        this.userRoleQueryProvider = userRoleQueryProvider;
        this.coachingAuthorityQueryProvider = coachingAuthorityQueryProvider;
        this.studentProfileProvider = studentProfileProvider;
        this.goalProvider = goalProvider;
        this.inbodyContextQueryProvider = inbodyContextQueryProvider;
        this.progressEngineQueryProvider = progressEngineQueryProvider;
        this.workoutPlanQueryProvider = workoutPlanQueryProvider;
        this.scheduleCalendarQueryProvider = scheduleCalendarQueryProvider;
        this.nutritionContextQueryProvider = nutritionContextQueryProvider;
        this.clock = clock != null ? clock : Clock.systemUTC();
    }

    void setMeasurementProgressQueryProvider(ObjectProvider<MeasurementProgressQuery> provider) {
        this.measurementProgressQueryProvider = provider;
    }

    public WorkflowRangeContextEnvelope build(BuildRangeContextRequest request) {
        if (request == null || request.actorId() == null) {
            throw new IllegalArgumentException("actorId is required");
        }
        UUID actorId = request.actorId();
        String actorRole = request.actorRole() != null ? request.actorRole().trim().toUpperCase() : "STUDENT";
        UUID studentId = request.subjectId() != null ? request.subjectId() : actorId;
        String purpose = (request.purpose() != null && !request.purpose().isBlank())
                ? request.purpose().trim()
                : "PLAN_RANGE_CREATE";
        Instant asOf = request.timeContext() != null && request.timeContext().serverNow() != null
                ? request.timeContext().serverNow()
                : Instant.now(clock);
        ZoneId timezone = resolveTimezone(request.timeContext());

        List<MissingDataItem> missingData = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        List<ClarificationPrompt> clarifications = new ArrayList<>();
        List<SectionError> errors = new ArrayList<>();
        Map<String, Object> sourceVersions = new LinkedHashMap<>();
        Map<String, String> sourceWatermarks = new LinkedHashMap<>();
        warnings.add(CONSISTENCY_NOTE);

        // 1. Validate actor & subject active status + cross-account authority
        if (!isAccountActive(actorId) || !isAccountActive(studentId)) {
            return restrictedEnvelope(request, actorId, actorRole, studentId, purpose, asOf,
                    "ACCOUNT_INACTIVE", "Tài khoản không ở trạng thái hoạt động.", sourceVersions, sourceWatermarks, warnings);
        }

        boolean isSelf = actorId.equals(studentId);
        if ("STUDENT".equals(actorRole) && !isSelf) {
            return restrictedEnvelope(request, actorId, actorRole, studentId, purpose, asOf,
                    "CROSS_STUDENT_DENIED", "Học viên không thể tạo ngữ cảnh cho người dùng khác.", sourceVersions, sourceWatermarks, warnings);
        }

        F02ContextBuilder.CoachingContextDetails coaching = f02ContextBuilder != null
                ? f02ContextBuilder.resolveCoachingContext(studentId)
                : new F02ContextBuilder.CoachingContextDetails(null, "SELF_DIRECTED", null);
        sourceVersions.put("coachingMode", coaching.mode());
        sourceVersions.put("coachingPeriodId", coaching.periodId() != null ? coaching.periodId().toString() : "NONE");

        boolean planDecisionAuthorized = evaluatePlanAuthority(actorId, actorRole, studentId, coaching, warnings);
        if (!isSelf && !planDecisionAuthorized) {
            return restrictedEnvelope(request, actorId, actorRole, studentId, purpose, asOf,
                    "WORKOUT_PLAN_AUTHORITY_DENIED",
                    "Không có quyền lập đề xuất giáo án cho học viên này trong kỳ coaching hiện hành.",
                    sourceVersions, sourceWatermarks, warnings);
        }

        // 2. Period readiness (WF-06)
        AgentResolvedPeriod period = request.resolvedPeriod();
        if (period == null || period.status() != AgentResolvedPeriod.Status.RESOLVED
                || period.startDate() == null || period.endExclusive() == null) {
            String q = (period != null && period.clarificationQuestion() != null && !period.clarificationQuestion().isBlank())
                    ? period.clarificationQuestion()
                    : "Bạn muốn lập giáo án từ ngày nào đến ngày nào?";
            String rc = (period != null && period.clarificationReason() != null)
                    ? period.clarificationReason()
                    : "MISSING_OR_UNRESOLVED_PERIOD";
            missingData.add(new MissingDataItem("requestedPeriod", "REQUIRED", rc));
            clarifications.add(new ClarificationPrompt("requestedPeriod", rc, q));
        }

        // 3. Student Profile + Preferences (DOMAIN_PROFILE vs REQUEST_PROVIDED; never fabricated)
        StudentProfile profile = loadStudentProfile(studentId, errors);
        PreferencesSection preferences = resolvePreferences(
                profile, request.inputPreferences(), missingData, clarifications, warnings);

        // 4. Fitness Goal (never inferred from body metrics)
        GoalSection goal = loadGoalSection(actorId, studentId, isSelf, missingData, clarifications, errors, sourceVersions);

        // 5. Body Metrics & InBody (WF-19 read-only, never reads unconfirmed drafts)
        BodyMetricsSection bodyMetrics = loadBodyMetricsSection(
                actorId, studentId, timezone, asOf, missingData, warnings, errors, sourceVersions, sourceWatermarks);

        // 6. Training Continuity & Progress Engine (bounded 28-day window, never lifetime history)
        TrainingContinuitySection continuity = loadTrainingContinuitySection(
                actorId, studentId, timezone, asOf, warnings, errors, sourceWatermarks);
        if (continuity != null && continuity.continuityState() != null) {
            sourceVersions.put("continuityState", continuity.continuityState());
        }

        // 7. Current Active Plan & Bounded Future Schedule (never inferred from past history)
        CurrentPlanSection currentPlan = loadCurrentPlanSection(
                actorId, studentId, errors, sourceVersions);
        FutureScheduleSection futureSchedule = loadFutureScheduleSection(
                actorId, studentId, isSelf, period, timezone, errors);
        if (futureSchedule != null && futureSchedule.availability() == SectionAvailability.AVAILABLE) {
            sourceVersions.put("scheduledWorkoutDates",
                    futureSchedule.upcomingWorkoutDates().stream().map(LocalDate::toString).toList());
        }

        // 8. Nutrition (only when requested and scope permits)
        NutritionSection nutrition = loadNutritionSection(
                actorId, studentId, timezone, asOf, request.includeNutrition(),
                missingData, warnings, errors, sourceVersions, sourceWatermarks);

        ReadinessStatus readiness;
        if (!errors.isEmpty()) {
            readiness = ReadinessStatus.ERROR;
        } else if (!clarifications.isEmpty()) {
            readiness = ReadinessStatus.NEEDS_INPUT;
        } else {
            readiness = ReadinessStatus.READY;
        }

        return new WorkflowRangeContextEnvelope(
                actorId,
                actorRole,
                studentId,
                coaching.periodId(),
                coaching.mode(),
                coaching.trainerId(),
                planDecisionAuthorized,
                purpose,
                request.timeContext(),
                period,
                readiness,
                goal,
                bodyMetrics,
                continuity,
                currentPlan,
                futureSchedule,
                preferences,
                nutrition,
                List.copyOf(missingData),
                List.copyOf(warnings),
                List.copyOf(clarifications),
                List.copyOf(errors),
                Map.copyOf(sourceVersions),
                Map.copyOf(sourceWatermarks),
                CONSISTENCY_NOTE,
                asOf
        );
    }

    private boolean isAccountActive(UUID userId) {
        UserAccountStatusQuery query = accountStatusQueryProvider != null
                ? accountStatusQueryProvider.getIfAvailable()
                : null;
        if (query == null) {
            return true;
        }
        return query.getAccountStatus(userId).orElse(null) == AccountStatus.ACTIVE;
    }

    private boolean evaluatePlanAuthority(
            UUID actorId,
            String actorRole,
            UUID studentId,
            F02ContextBuilder.CoachingContextDetails coaching,
            List<String> warnings
    ) {
        if (actorId.equals(studentId)) {
            if ("HUMAN_COACH".equals(coaching.mode())) {
                warnings.add("HUMAN_COACH_STUDENT_PERSONAL_DRAFT_ONLY");
            }
            return true;
        }
        if (!"TRAINER".equals(actorRole)) {
            return false;
        }
        UserRoleQuery roleQuery = userRoleQueryProvider != null ? userRoleQueryProvider.getIfAvailable() : null;
        if (roleQuery != null && !roleQuery.hasActiveRole(actorId, "TRAINER")) {
            return false;
        }
        if (coaching.trainerId() == null || !coaching.trainerId().equals(actorId) || coaching.periodId() == null) {
            return false;
        }
        CoachingAuthorityQuery authorityQuery = coachingAuthorityQueryProvider != null
                ? coachingAuthorityQueryProvider.getIfAvailable()
                : null;
        if (authorityQuery == null) {
            return false;
        }
        AuthorityDecision decision = authorityQuery.evaluateCurrent(new AuthorityRequest(
                actorId, studentId, DataScope.WORKOUT_PLAN, DataAccessLevel.VIEW));
        return decision != null && decision.allowed();
    }

    private StudentProfile loadStudentProfile(UUID studentId, List<SectionError> errors) {
        GetStudentProfileUseCase profileUseCase = studentProfileProvider != null
                ? studentProfileProvider.getIfAvailable()
                : null;
        if (profileUseCase == null) {
            errors.add(new SectionError("studentProfile", "SERVICE_UNAVAILABLE", "StudentProfile service unavailable"));
            return null;
        }
        try {
            return profileUseCase.getStudentProfile(studentId);
        } catch (Exception ex) {
            errors.add(new SectionError("studentProfile", "QUERY_FAILED", ex.getMessage()));
            return null;
        }
    }

    private PreferencesSection resolvePreferences(
            StudentProfile profile,
            Map<String, Object> rawPrefs,
            List<MissingDataItem> missingData,
            List<ClarificationPrompt> clarifications,
            List<String> warnings
    ) {
        Map<String, Object> prefs = rawPrefs != null ? rawPrefs : Map.of();

        String expLevel = profile != null && profile.trainingExperienceLevel() != null
                ? profile.trainingExperienceLevel().name()
                : null;
        ValueSource expSource = expLevel != null ? ValueSource.DOMAIN_PROFILE : ValueSource.UNKNOWN;
        if (expLevel == null) {
            missingData.add(new MissingDataItem("trainingExperienceLevel", "REQUIRED", "MISSING_EXPERIENCE_LEVEL"));
            clarifications.add(new ClarificationPrompt(
                    "trainingExperienceLevel",
                    "MISSING_EXPERIENCE_LEVEL",
                    "Trình độ tập luyện hiện tại của bạn là gì (ví dụ: BEGINNER, INTERMEDIATE, ADVANCED)?"));
        }

        boolean confirm=Boolean.TRUE.equals(prefs.get("confirmSchedule"));
        if (prefs.containsKey("pendingExclusions")) {
            missingData.add(new MissingDataItem("scheduleResolution","REQUIRED","AMBIGUOUS_EXCLUSIONS"));
            clarifications.add(new ClarificationPrompt("scheduleResolution","AMBIGUOUS_EXCLUSIONS",
                    "Bạn muốn thay ngày nghỉ cũ hay thêm ngày nghỉ mới?"));
        }
        Integer daysPerWeek = parsePositiveInt(prefs.get("preferredDaysPerWeek"));
        if (daysPerWeek == null) {
            daysPerWeek = parsePositiveInt(prefs.get("daysPerWeek"));
        }
        ValueSource daysSource = ValueSource.UNKNOWN;
        if (daysPerWeek != null) {
            daysSource = ValueSource.REQUEST_PROVIDED;
        } else if (!confirm && profile != null && profile.availableDaysPerWeek() != null) {
            daysPerWeek = profile.availableDaysPerWeek();
            daysSource = ValueSource.DOMAIN_PROFILE;
        }
        if (daysPerWeek!=null && prefs.get("unavailableWeekdays") instanceof List<?> unavailable
                && !prefs.containsKey("pendingExclusions") && daysPerWeek>7-unavailable.size()) {
            missingData.add(new MissingDataItem("preferredDaysPerWeek","REQUIRED","INFEASIBLE_SCHEDULE"));
            clarifications.add(new ClarificationPrompt("preferredDaysPerWeek","INFEASIBLE_SCHEDULE",
                    "Chỉ còn "+(7-unavailable.size())+" ngày trống. Hãy chọn số buổi khác hoặc đổi ngày nghỉ."));
        }
        if (daysPerWeek == null || daysPerWeek < 1 || daysPerWeek > 7) {
            daysPerWeek = null;
            daysSource = ValueSource.UNKNOWN;
            missingData.add(new MissingDataItem("preferredDaysPerWeek", "REQUIRED", "MISSING_DAYS_PER_WEEK"));
            clarifications.add(new ClarificationPrompt(
                    "preferredDaysPerWeek",
                    "MISSING_DAYS_PER_WEEK",
                    (confirm && profile!=null && profile.availableDaysPerWeek()!=null ?
                        "Hồ sơ ghi bạn rảnh "+profile.availableDaysPerWeek()+" ngày/tuần. " : "") +
                    "Bạn dự kiến tập bao nhiêu buổi mỗi tuần (1–7 buổi)?"));
        }

        Integer sessionMinutes = parsePositiveInt(prefs.get("preferredSessionMinutes"));
        if (sessionMinutes == null) {
            sessionMinutes = parsePositiveInt(prefs.get("sessionMinutes"));
        }
        ValueSource minutesSource = ValueSource.UNKNOWN;
        if (sessionMinutes != null) {
            minutesSource = ValueSource.REQUEST_PROVIDED;
        } else if (!confirm && profile != null && profile.preferredSessionMinutes() != null) {
            sessionMinutes = profile.preferredSessionMinutes();
            minutesSource = ValueSource.DOMAIN_PROFILE;
        }
        if (sessionMinutes == null || sessionMinutes < 15 || sessionMinutes > 180) {
            sessionMinutes = null;
            minutesSource = ValueSource.UNKNOWN;
            missingData.add(new MissingDataItem("preferredSessionMinutes", "REQUIRED", "MISSING_SESSION_MINUTES"));
            clarifications.add(new ClarificationPrompt(
                    "preferredSessionMinutes",
                    "MISSING_SESSION_MINUTES",
                    (confirm && profile!=null && profile.preferredSessionMinutes()!=null ?
                        "Hồ sơ gợi ý "+profile.preferredSessionMinutes()+" phút. " : "") +
                    "Mỗi buổi tập bạn có thể dành khoảng bao nhiêu phút (15–180 phút)?"));
        }

        List<String> rawEquipment = extractStringList(prefs.get("equipment"));
        List<String> equipment = new ArrayList<>();
        for (String item : rawEquipment) {
            String norm = normalizeEquipmentCode(item);
            if (!norm.isEmpty() && !equipment.contains(norm)) {
                equipment.add(norm);
            }
        }
        Boolean bodyweightOnly = parseOptionalBoolean(prefs.get("bodyweightOnly"));
        Boolean allowBodyweight = parseOptionalBoolean(prefs.get("allowBodyweight"));
        List<String> nonBodyweightEquipment = equipment.stream()
                .filter(e -> !"BODYWEIGHT".equals(e))
                .toList();

        boolean conflictingInput = (Boolean.TRUE.equals(bodyweightOnly) && !nonBodyweightEquipment.isEmpty())
                || (Boolean.TRUE.equals(bodyweightOnly) && Boolean.FALSE.equals(allowBodyweight));

        EquipmentStatus eqStatus;
        ValueSource eqSource;
        if (conflictingInput) {
            eqStatus = EquipmentStatus.CONFLICT;
            eqSource = ValueSource.REQUEST_PROVIDED;
            missingData.add(new MissingDataItem("equipment", "REQUIRED", "EQUIPMENT_CONFLICT"));
            clarifications.add(new ClarificationPrompt(
                    "equipment",
                    "EQUIPMENT_CONFLICT",
                    "Thông tin thiết bị đang mâu thuẫn (chọn chỉ bodyweight nhưng lại khai báo thêm dụng cụ hoặc tắt bodyweight). Vui lòng xác nhận lại danh sách thiết bị hoặc chỉ tập bodyweight."));
        } else if (Boolean.TRUE.equals(bodyweightOnly)
                || (!equipment.isEmpty() && nonBodyweightEquipment.isEmpty() && !Boolean.FALSE.equals(bodyweightOnly))) {
            eqStatus = EquipmentStatus.BODYWEIGHT_ONLY;
            eqSource = ValueSource.REQUEST_PROVIDED;
            if (!equipment.contains("BODYWEIGHT")) {
                equipment = List.of("BODYWEIGHT");
            }
        } else if (!nonBodyweightEquipment.isEmpty()) {
            eqStatus = EquipmentStatus.EXPLICIT;
            eqSource = ValueSource.REQUEST_PROVIDED;
        } else {
            // allowBodyweight=true alone does NOT mean BODYWEIGHT_ONLY; equipment remains UNKNOWN
            eqStatus = EquipmentStatus.UNKNOWN;
            eqSource = Boolean.TRUE.equals(allowBodyweight) ? ValueSource.REQUEST_PROVIDED : ValueSource.UNKNOWN;
            missingData.add(new MissingDataItem("equipment", "REQUIRED", "UNKNOWN_EQUIPMENT"));
            clarifications.add(new ClarificationPrompt(
                    "equipment",
                    "UNKNOWN_EQUIPMENT",
                    "Bạn có thiết bị tập nào (hoặc xác nhận chỉ tập bodyweight không cần dụng cụ)?"));
        }

        List<String> limitations = extractStringList(prefs.get("limitations"));
        LimitationsStatus limStatus;
        ValueSource limSource;
        if (!limitations.isEmpty()) {
            limStatus = LimitationsStatus.EXPLICIT;
            limSource = ValueSource.REQUEST_PROVIDED;
        } else if (Boolean.TRUE.equals(prefs.get("noLimitations"))
                || "true".equalsIgnoreCase(String.valueOf(prefs.get("noLimitations")))) {
            limStatus = LimitationsStatus.NONE_REPORTED;
            limSource = ValueSource.REQUEST_PROVIDED;
        } else {
            limStatus = LimitationsStatus.UNKNOWN;
            limSource = ValueSource.UNKNOWN;
            missingData.add(new MissingDataItem("limitations", "OPTIONAL", "UNKNOWN_LIMITATIONS"));
            warnings.add("LIMITATIONS_NOT_SPECIFIED");
        }

        return new PreferencesSection(
                expLevel, expSource,
                daysPerWeek, daysSource,
                sessionMinutes, minutesSource,
                List.copyOf(equipment), eqStatus, eqSource,
                bodyweightOnly, allowBodyweight,
                List.copyOf(limitations), limStatus, limSource
        );
    }

    GoalSection loadGoalSection(
            UUID actorId,
            UUID studentId,
            boolean isSelf,
            List<MissingDataItem> missingData,
            List<ClarificationPrompt> clarifications,
            List<SectionError> errors,
            Map<String, Object> sourceVersions
    ) {
        if (!isSelf) {
            CoachingAuthorityQuery authorityQuery = coachingAuthorityQueryProvider != null
                    ? coachingAuthorityQueryProvider.getIfAvailable()
                    : null;
            AuthorityDecision decision = authorityQuery != null
                    ? authorityQuery.evaluateCurrent(new AuthorityRequest(
                            actorId, studentId, DataScope.FITNESS_GOAL, DataAccessLevel.VIEW))
                    : null;
            if (decision == null || !decision.allowed()) {
                return new GoalSection(SectionAvailability.RESTRICTED, null, null, null, null, "FITNESS_GOAL_SCOPE_DENIED");
            }
        }

        GetCurrentFitnessGoalUseCase goalUseCase = goalProvider != null ? goalProvider.getIfAvailable() : null;
        if (goalUseCase == null) {
            errors.add(new SectionError("fitnessGoal", "SERVICE_UNAVAILABLE", "FitnessGoal service unavailable"));
            return new GoalSection(SectionAvailability.ERROR, null, null, null, null, "SERVICE_UNAVAILABLE");
        }
        try {
            Optional<FitnessGoal> goalOpt = goalUseCase.getCurrentFitnessGoal(studentId, false);
            if (goalOpt.isEmpty()) {
                missingData.add(new MissingDataItem("fitnessGoal", "REQUIRED", "NO_ACTIVE_GOAL"));
                clarifications.add(new ClarificationPrompt(
                        "fitnessGoal",
                        "NO_ACTIVE_GOAL",
                        "Bạn chưa có mục tiêu tập luyện đang hoạt động. Vui lòng thiết lập hoặc xác nhận mục tiêu trước khi lập giáo án."));
                return new GoalSection(SectionAvailability.UNAVAILABLE, null, null, null, null, "NO_ACTIVE_GOAL");
            }
            FitnessGoal goal = goalOpt.get();
            Integer versionNumber = goal.currentVersion() != null ? goal.currentVersion().versionNumber() : null;
            if (goal.status() != GoalStatus.ACTIVE || versionNumber == null) {
                missingData.add(new MissingDataItem("fitnessGoal", "REQUIRED", "GOAL_NOT_ACTIVE"));
                clarifications.add(new ClarificationPrompt(
                        "fitnessGoal",
                        "GOAL_NOT_ACTIVE",
                        "Mục tiêu tập luyện hiện tại chưa ở trạng thái ACTIVE. Vui lòng kích hoạt mục tiêu trước."));
                return new GoalSection(
                        SectionAvailability.UNAVAILABLE, goal.id(), versionNumber,
                        goal.status() != null ? goal.status().name() : null, goal.title(), "GOAL_NOT_ACTIVE");
            }
            sourceVersions.put("goalId", goal.id().toString());
            sourceVersions.put("goalVersion", versionNumber);
            return new GoalSection(
                    SectionAvailability.AVAILABLE,
                    goal.id(),
                    versionNumber,
                    goal.status().name(),
                    goal.title(),
                    "OK"
            );
        } catch (Exception ex) {
            errors.add(new SectionError("fitnessGoal", "QUERY_FAILED", ex.getMessage()));
            return new GoalSection(SectionAvailability.ERROR, null, null, null, null, "QUERY_FAILED");
        }
    }

    BodyMetricsSection loadBodyMetricsSection(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf,
            List<MissingDataItem> missingData,
            List<String> warnings,
            List<SectionError> errors,
            Map<String, Object> sourceVersions,
            Map<String, String> sourceWatermarks
    ) {
        LocalDate asOfDate = asOf.atZone(timezone).toLocalDate();
        LocalDate measFrom = asOfDate.minusDays(BOUNDED_MEASUREMENT_DAYS - 1L);

        // 1. Read Measurement independently via MeasurementProgressQuery (VALID, non-superseded, measuredAt <= asOf, within sharing window)
        MeasurementProgressQuery measQuery = measurementProgressQueryProvider != null
                ? measurementProgressQueryProvider.getIfAvailable()
                : null;
        MeasurementProgressSnapshot measSnap = null;
        boolean measRestricted = false;
        String measRestrictedReason = null;
        boolean measError = false;
        if (measQuery != null) {
            try {
                measSnap = measQuery.query(actorId, studentId, BODY_METRIC_CODES, measFrom, asOfDate, timezone, asOf);
                if (measSnap != null && measSnap.sourceWatermark() != null) {
                    sourceWatermarks.put("measurement", measSnap.sourceWatermark());
                    sourceVersions.put("measurementWatermark", measSnap.sourceWatermark());
                    sourceVersions.putIfAbsent("measurementObservationIds", List.of());
                }
            } catch (MeasurementFailure mf) {
                measRestricted = true;
                measRestrictedReason = mf.getMessage();
            } catch (Exception ex) {
                measError = true;
                errors.add(new SectionError("bodyMetrics.measurement", "QUERY_FAILED", ex.getMessage()));
            }
        }

        // Pick latest VALID observation per metricCode strictly by measuredAt (tie-break createdAt, id)
        Map<String, MeasurementObservationFact> latestMeasByCode = new LinkedHashMap<>();
        if (measSnap != null && measSnap.observations() != null) {
            for (MeasurementObservationFact obs : measSnap.observations()) {
                if (obs.metricCode() == null || obs.measuredAt() == null || obs.measuredAt().isAfter(asOf)) {
                    continue;
                }
                if (!"VALID".equals(obs.validationStatus()) || obs.supersededById() != null || obs.numericValue() == null) {
                    continue;
                }
                MeasurementObservationFact existing = latestMeasByCode.get(obs.metricCode());
                if (existing == null || compareObservationsByMeasuredAt(obs, existing) > 0) {
                    latestMeasByCode.put(obs.metricCode(), obs);
                }
            }
        }

        // 2. Read InBody independently via InbodyReportContextQuery (WF-19)
        InbodyReportContextQuery inbodyQuery = inbodyContextQueryProvider != null
                ? inbodyContextQueryProvider.getIfAvailable()
                : null;
        InbodyContextSnapshot inbodySnap = null;
        boolean inbodyRestricted = false;
        String inbodyRestrictedReason = null;
        boolean inbodyError = false;
        if (inbodyQuery != null) {
            try {
                inbodySnap = inbodyQuery.queryLatestMeasuredContext(actorId, studentId, timezone, asOf);
                if (inbodySnap != null && inbodySnap.sourceWatermark() != null) {
                    sourceWatermarks.put("inbody", inbodySnap.sourceWatermark());
                }
            } catch (MeasurementFailure mf) {
                inbodyRestricted = true;
                inbodyRestrictedReason = mf.getMessage();
            } catch (Exception ex) {
                inbodyError = true;
                errors.add(new SectionError("bodyMetrics.inbody", "QUERY_FAILED", ex.getMessage()));
            }
        }

        if (measError || inbodyError) {
            return new BodyMetricsSection(
                    SectionAvailability.ERROR, null, null, List.of(), null, "UNCLASSIFIED", null,
                    List.of(), List.of(), List.of(), List.of(), null, "QUERY_FAILED");
        }
        if (measRestricted && (inbodyQuery == null || inbodyRestricted)) {
            return new BodyMetricsSection(
                    SectionAvailability.RESTRICTED, null, null, List.of(), null, "UNCLASSIFIED", null,
                    List.of(), List.of(), List.of(), List.of(), null,
                    measRestrictedReason != null ? measRestrictedReason : inbodyRestrictedReason);
        }

        boolean hasInbody = inbodySnap != null && inbodySnap.available();
        boolean hasMeas = !latestMeasByCode.isEmpty();

        if (!hasInbody && !hasMeas) {
            sourceVersions.putIfAbsent("inbodyReportId", "NONE");
            sourceVersions.putIfAbsent("inbodyReportVersion", "NONE");
            sourceVersions.putIfAbsent("inbodyMeasuredAt", "NONE");
            sourceVersions.putIfAbsent("inbodyWatermark", inbodySnap != null && inbodySnap.sourceWatermark() != null ? inbodySnap.sourceWatermark() : "NONE");
            if (inbodySnap != null && ("MISSING_TIMESTAMP".equals(inbodySnap.availabilityReason())
                    || "FUTURE_TIMESTAMP".equals(inbodySnap.availabilityReason()))) {
                warnings.add("INBODY_REPORT_" + inbodySnap.availabilityReason());
            } else {
                missingData.add(new MissingDataItem("bodyMetrics", "OPTIONAL",
                        inbodySnap != null ? inbodySnap.availabilityReason() : "NO_BODY_METRICS"));
            }
            return new BodyMetricsSection(
                    SectionAvailability.UNAVAILABLE,
                    inbodySnap != null ? inbodySnap.reportId() : null,
                    inbodySnap != null ? inbodySnap.reportVersion() : null,
                    List.of(),
                    inbodySnap != null ? inbodySnap.measuredAt() : null,
                    "UNCLASSIFIED",
                    null,
                    List.of(),
                    List.of(),
                    List.of(),
                    List.of(),
                    inbodySnap != null ? inbodySnap.sourceWatermark() : (measSnap != null ? measSnap.sourceWatermark() : null),
                    inbodySnap != null ? inbodySnap.availabilityReason() : "NO_BODY_METRICS"
            );
        }

        if (hasInbody && inbodySnap.reportId() != null) {
            sourceVersions.put("inbodyReportId", inbodySnap.reportId().toString());
            if (inbodySnap.reportVersion() != null) {
                sourceVersions.put("inbodyReportVersion", inbodySnap.reportVersion());
            }
        }

        Map<String, InbodyReportContextQuery.InbodyMetricContext> inbodyByCode = new LinkedHashMap<>();
        if (hasInbody && inbodySnap.metrics() != null) {
            for (var m : inbodySnap.metrics()) {
                inbodyByCode.put(m.metricCode(), m);
            }
        }

        List<MetricEvidence> usable = new ArrayList<>();
        List<MetricEvidence> reviewNeeded = new ArrayList<>();
        List<String> unavailable = new ArrayList<>();
        List<UUID> usedMeasIds = new ArrayList<>();
        Instant latestEffectiveMeasuredAt = hasInbody ? inbodySnap.measuredAt() : null;

        Set<String> allCodes = new LinkedHashSet<>(BODY_METRIC_CODES);
        allCodes.addAll(latestMeasByCode.keySet());
        allCodes.addAll(inbodyByCode.keySet());

        for (String code : allCodes) {
            MeasurementObservationFact meas = latestMeasByCode.get(code);
            var inbodyM = inbodyByCode.get(code);

            if (meas != null && inbodyM != null) {
                boolean linkedDedup = (inbodyM.deduplicatedMeasurementId() != null && inbodyM.deduplicatedMeasurementId().equals(meas.id()))
                        || isExactInbodyLinkage(meas.externalRecordId(), inbodySnap.reportId(), inbodyM.inbodyFieldKey());
                if (linkedDedup) {
                    // Linked dedup: emit one MetricEvidence (from Measurement), never duplicate
                    usable.add(toMeasurementEvidence(meas, asOfDate, timezone));
                    usedMeasIds.add(meas.id());
                    latestEffectiveMeasuredAt = maxInstant(latestEffectiveMeasuredAt, meas.measuredAt());
                    continue;
                }
                if (inbodyM.conflictWithMeasurement()) {
                    // Conflict detected by domain port: do NOT silently pick InBody; mark reviewNeeded
                    reviewNeeded.add(new MetricEvidence(
                            code, null, meas.unitCode() != null ? meas.unitCode() : inbodyM.unitCode(),
                            "CONFLICT", "UNCLASSIFIED", inbodyM.ageDays(), inbodyM.domainStaleAfterDays(),
                            inbodySnap.measuredAt(), "CONFLICT_MEASUREMENT_AND_INBODY"));
                    usedMeasIds.add(meas.id());
                    continue;
                }
                if (inbodySnap.measuredAt() == null || meas.measuredAt().isAfter(inbodySnap.measuredAt())) {
                    usable.add(toMeasurementEvidence(meas, asOfDate, timezone));
                    usedMeasIds.add(meas.id());
                    latestEffectiveMeasuredAt = maxInstant(latestEffectiveMeasuredAt, meas.measuredAt());
                    continue;
                }
                if ("AVAILABLE".equals(inbodyM.availability()) && inbodyM.value() != null) {
                    usable.add(new MetricEvidence(
                            code, inbodyM.value(), inbodyM.unitCode(), inbodyM.validationState(),
                            inbodyM.freshnessState(), inbodyM.ageDays(), inbodyM.domainStaleAfterDays(),
                            inbodySnap.measuredAt(), inbodySnap.originKind()));
                } else if ("INVALID_VALUE".equals(inbodyM.availability())) {
                    reviewNeeded.add(new MetricEvidence(
                            code, null, inbodyM.unitCode(), inbodyM.validationState(),
                            inbodyM.freshnessState(), inbodyM.ageDays(), inbodyM.domainStaleAfterDays(),
                            inbodySnap.measuredAt(), inbodySnap.originKind()));
                } else {
                    usable.add(toMeasurementEvidence(meas, asOfDate, timezone));
                    usedMeasIds.add(meas.id());
                    latestEffectiveMeasuredAt = maxInstant(latestEffectiveMeasuredAt, meas.measuredAt());
                }
            } else if (meas != null) {
                usable.add(toMeasurementEvidence(meas, asOfDate, timezone));
                usedMeasIds.add(meas.id());
                latestEffectiveMeasuredAt = maxInstant(latestEffectiveMeasuredAt, meas.measuredAt());
            } else if (inbodyM != null) {
                if ("AVAILABLE".equals(inbodyM.availability()) && inbodyM.value() != null) {
                    usable.add(new MetricEvidence(
                            code, inbodyM.value(), inbodyM.unitCode(), inbodyM.validationState(),
                            inbodyM.freshnessState(), inbodyM.ageDays(), inbodyM.domainStaleAfterDays(),
                            inbodySnap.measuredAt(), inbodySnap.originKind()));
                } else if ("INVALID_VALUE".equals(inbodyM.availability())) {
                    reviewNeeded.add(new MetricEvidence(
                            code, null, inbodyM.unitCode(), inbodyM.validationState(),
                            inbodyM.freshnessState(), inbodyM.ageDays(), inbodyM.domainStaleAfterDays(),
                            inbodySnap.measuredAt(), inbodySnap.originKind()));
                } else {
                    unavailable.add(code);
                }
            } else {
                unavailable.add(code);
            }
        }

        sourceVersions.put("measurementObservationIds",
                usedMeasIds.stream().map(UUID::toString).sorted().toList());
        if (measSnap != null && measSnap.sourceWatermark() != null) {
            sourceVersions.put("measurementWatermark", measSnap.sourceWatermark());
        }
        if (hasInbody) {
            sourceVersions.put("inbodyReportId", inbodySnap.reportId().toString());
            sourceVersions.put("inbodyReportVersion", inbodySnap.reportVersion());
            if (inbodySnap.measuredAt() != null) {
                sourceVersions.put("inbodyMeasuredAt", inbodySnap.measuredAt().toString());
            }
            if (inbodySnap.sourceWatermark() != null) {
                sourceVersions.put("inbodyWatermark", inbodySnap.sourceWatermark());
            }
        } else {
            sourceVersions.put("inbodyReportId", "NONE");
            sourceVersions.put("inbodyReportVersion", "NONE");
        }

        List<ConflictSummary> conflicts = (hasInbody && inbodySnap.conflicts() != null)
                ? inbodySnap.conflicts().stream()
                .map(c -> new ConflictSummary(
                        c.metricCode(),
                        c.reason(),
                        "measurement=" + c.measurementValue() + ", inbody=" + c.inbodyValue()))
                .toList()
                : List.of();
        if (!conflicts.isEmpty()) {
            warnings.add("INBODY_MEASUREMENT_CONFLICT_PRESENT");
        }
        if (!reviewNeeded.isEmpty()) {
            warnings.add("BODY_METRICS_REVIEW_NEEDED");
        }

        Long ageDays = latestEffectiveMeasuredAt != null
                ? Math.max(0L, ChronoUnit.DAYS.between(latestEffectiveMeasuredAt.atZone(timezone).toLocalDate(), asOfDate))
                : null;
        String combinedReason = hasInbody && hasMeas ? "MEASUREMENT_AND_INBODY"
                : (hasInbody ? inbodySnap.availabilityReason() : "MEASUREMENT_ONLY");
        String primaryWatermark = hasInbody ? inbodySnap.sourceWatermark()
                : (measSnap != null ? measSnap.sourceWatermark() : null);

        return new BodyMetricsSection(
                SectionAvailability.AVAILABLE,
                hasInbody ? inbodySnap.reportId() : null,
                hasInbody ? inbodySnap.reportVersion() : null,
                List.copyOf(usedMeasIds),
                latestEffectiveMeasuredAt,
                "UNCLASSIFIED",
                ageDays,
                List.copyOf(usable),
                List.copyOf(reviewNeeded),
                List.copyOf(unavailable),
                conflicts,
                primaryWatermark,
                combinedReason
        );
    }

    private static boolean isExactInbodyLinkage(String externalRecordId, UUID reportId, String fieldKey) {
        if (externalRecordId == null || reportId == null) {
            return false;
        }
        String trimmed = externalRecordId.trim();
        String reportStr = reportId.toString();
        if (trimmed.equals(reportStr)) {
            return true;
        }
        return fieldKey != null && !fieldKey.isBlank() && trimmed.equals(reportStr + ":" + fieldKey);
    }

    private static int compareObservationsByMeasuredAt(MeasurementObservationFact a, MeasurementObservationFact b) {
        return Comparator.comparing(MeasurementObservationFact::measuredAt)
                .thenComparing(MeasurementObservationFact::createdAt, Comparator.nullsFirst(Comparator.naturalOrder()))
                .thenComparing(MeasurementObservationFact::id, Comparator.nullsFirst(Comparator.naturalOrder()))
                .compare(a, b);
    }

    private static MetricEvidence toMeasurementEvidence(MeasurementObservationFact obs, LocalDate asOfDate, ZoneId timezone) {
        long ageDays = Math.max(0L, ChronoUnit.DAYS.between(obs.measuredAt().atZone(timezone).toLocalDate(), asOfDate));
        String source = obs.sourceCode() != null ? obs.sourceCode() : (obs.sourceKind() != null ? obs.sourceKind() : "MEASUREMENT");
        return new MetricEvidence(
                obs.metricCode(),
                obs.numericValue(),
                obs.unitCode(),
                obs.validationStatus(),
                "UNCLASSIFIED",
                ageDays,
                null,
                obs.measuredAt(),
                source
        );
    }

    private static Instant maxInstant(Instant a, Instant b) {
        if (a == null) {
            return b;
        }
        if (b == null) {
            return a;
        }
        return a.isAfter(b) ? a : b;
    }

    TrainingContinuitySection loadTrainingContinuitySection(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf,
            List<String> warnings,
            List<SectionError> errors,
            Map<String, String> sourceWatermarks
    ) {
        ProgressEngineQuery progressQuery = progressEngineQueryProvider != null
                ? progressEngineQueryProvider.getIfAvailable()
                : null;
        if (progressQuery == null) {
            errors.add(new SectionError("trainingContinuity", "SERVICE_UNAVAILABLE", "ProgressEngineQuery unavailable"));
            return new TrainingContinuitySection(
                    SectionAvailability.ERROR, null, null, null, null, 0, 0, 0, 0,
                    null, List.of(), null, "SERVICE_UNAVAILABLE");
        }
        LocalDate toDate = asOf.atZone(timezone).toLocalDate();
        LocalDate fromDate = toDate.minusDays(BOUNDED_HISTORY_DAYS - 1L);
        try {
            ProgressSnapshot snap = progressQuery.query(actorId, studentId, fromDate, toDate, timezone, asOf);
            if (snap.compositeWatermark() != null) {
                sourceWatermarks.put("progressEngine", snap.compositeWatermark());
            }
            var workout = snap.workout();
            var continuity = snap.continuity();
            if (workout != null && workout.availability() == ProgressEngineQuery.SourceAvailability.RESTRICTED) {
                return new TrainingContinuitySection(
                        SectionAvailability.RESTRICTED,
                        ContinuityState.RESTRICTED_HISTORY.name(),
                        null, null, null, 0, 0, 0, 0, null,
                        continuity != null && continuity.safetyFlags() != null ? continuity.safetyFlags() : List.of(),
                        snap.compositeWatermark(),
                        workout.restrictionReason()
                );
            }
            if (continuity != null && continuity.state() == ContinuityState.PROLONGED_INACTIVITY) {
                warnings.add("PROLONGED_INACTIVITY_RETURN_ASSESSMENT_REQUIRED");
            }
            var adherence = workout != null ? workout.adherence() : null;
            var volume = workout != null ? workout.volumeAndIntensity() : null;
            return new TrainingContinuitySection(
                    SectionAvailability.AVAILABLE,
                    continuity != null && continuity.state() != null ? continuity.state().name() : ContinuityState.UNKNOWN_HISTORY.name(),
                    continuity != null ? continuity.daysSinceLastWorkout() : null,
                    adherence != null ? adherence.onTimeAdherenceRate() : null,
                    adherence != null ? adherence.rawCompletionRate() : null,
                    adherence != null ? adherence.completedDueCount() : 0,
                    adherence != null ? adherence.scheduledDueCount() : 0,
                    adherence != null ? adherence.missedCount() : 0,
                    adherence != null ? adherence.rescheduledCount() : 0,
                    volume != null ? volume.knownVolumeKg() : null,
                    continuity != null && continuity.safetyFlags() != null ? continuity.safetyFlags() : List.of(),
                    snap.compositeWatermark(),
                    "OK"
            );
        } catch (ProgressFailure pf) {
            if (pf.error() == ProgressError.PROGRESS_ACCESS_DENIED) {
                return new TrainingContinuitySection(
                        SectionAvailability.RESTRICTED, ContinuityState.RESTRICTED_HISTORY.name(),
                        null, null, null, 0, 0, 0, 0, null, List.of(), null, pf.getMessage());
            }
            errors.add(new SectionError("trainingContinuity", "QUERY_FAILED", pf.getMessage()));
            return new TrainingContinuitySection(
                    SectionAvailability.ERROR, null, null, null, null, 0, 0, 0, 0,
                    null, List.of(), null, "QUERY_FAILED");
        } catch (Exception ex) {
            errors.add(new SectionError("trainingContinuity", "QUERY_FAILED", ex.getMessage()));
            return new TrainingContinuitySection(
                    SectionAvailability.ERROR, null, null, null, null, 0, 0, 0, 0,
                    null, List.of(), null, "QUERY_FAILED");
        }
    }

    private CurrentPlanSection loadCurrentPlanSection(
            UUID actorId,
            UUID studentId,
            List<SectionError> errors,
            Map<String, Object> sourceVersions
    ) {
        WorkoutPlanQueryUseCase planQuery = workoutPlanQueryProvider != null
                ? workoutPlanQueryProvider.getIfAvailable()
                : null;
        if (planQuery == null) {
            errors.add(new SectionError("currentPlan", "SERVICE_UNAVAILABLE", "WorkoutPlanQueryUseCase unavailable"));
            return new CurrentPlanSection(SectionAvailability.ERROR, null, null, null, null, "SERVICE_UNAVAILABLE");
        }
        try {
            Optional<PlanDetail> detailOpt = planQuery.findActive(actorId, studentId);
            if (detailOpt.isEmpty()) {
                sourceVersions.put("activePlanId", "NONE");
                sourceVersions.put("activePlanVersion", "NONE");
                return new CurrentPlanSection(SectionAvailability.UNAVAILABLE, null, null, null, null, "NO_ACTIVE_PLAN");
            }
            PlanDetail detail = detailOpt.get();
            sourceVersions.put("activePlanId", detail.plan().id().toString());
            sourceVersions.put("activePlanVersion", detail.plan().aggregateVersion());
            return new CurrentPlanSection(
                    SectionAvailability.AVAILABLE,
                    detail.plan().id(),
                    detail.plan().aggregateVersion(),
                    detail.plan().name(),
                    detail.plan().currentVersionNumber(),
                    "OK"
            );
        } catch (WorkoutPlanFailure wf) {
            if (wf.error() == WorkoutPlanError.WORKOUT_PLAN_ACCESS_DENIED) {
                return new CurrentPlanSection(SectionAvailability.RESTRICTED, null, null, null, null, "WORKOUT_PLAN_SCOPE_DENIED");
            }
            errors.add(new SectionError("currentPlan", "QUERY_FAILED", wf.getMessage()));
            return new CurrentPlanSection(SectionAvailability.ERROR, null, null, null, null, "QUERY_FAILED");
        } catch (AccessDeniedException ade) {
            return new CurrentPlanSection(SectionAvailability.RESTRICTED, null, null, null, null, "WORKOUT_PLAN_SCOPE_DENIED");
        } catch (Exception ex) {
            errors.add(new SectionError("currentPlan", "QUERY_FAILED", ex.getMessage()));
            return new CurrentPlanSection(SectionAvailability.ERROR, null, null, null, null, "QUERY_FAILED");
        }
    }

    private FutureScheduleSection loadFutureScheduleSection(
            UUID actorId,
            UUID studentId,
            boolean isSelf,
            AgentResolvedPeriod period,
            ZoneId timezone,
            List<SectionError> errors
    ) {
        if (period == null || period.status() != AgentResolvedPeriod.Status.RESOLVED
                || period.startDate() == null || period.endExclusive() == null) {
            return new FutureScheduleSection(
                    SectionAvailability.NOT_REQUESTED, null, null, 0, List.of(), 0,
                    "FUTURE_SCHEDULE_NOT_INFERRED_WITHOUT_RESOLVED_PERIOD", "UNRESOLVED_PERIOD");
        }
        WorkoutScheduleCalendarQuery calendarQuery = scheduleCalendarQueryProvider != null
                ? scheduleCalendarQueryProvider.getIfAvailable()
                : null;
        if (calendarQuery == null) {
            return new FutureScheduleSection(
                    SectionAvailability.UNAVAILABLE, period.startDate(), period.endExclusive(),
                    0, List.of(), 0, "CALENDAR_PORT_UNAVAILABLE", "CALENDAR_PORT_UNAVAILABLE");
        }
        LocalDate boundedEnd = period.endExclusive().isAfter(period.startDate().plusDays(MAX_FUTURE_CALENDAR_DAYS))
                ? period.startDate().plusDays(MAX_FUTURE_CALENDAR_DAYS)
                : period.endExclusive();
        Instant fromInst = period.startDate().atStartOfDay(timezone).toInstant();
        Instant untilInst = boundedEnd.atStartOfDay(timezone).toInstant();
        try {
            WorkoutScheduleCalendarQuery.Page page = isSelf
                    ? calendarQuery.listMine(actorId, fromInst, untilInst, 0, 100)
                    : calendarQuery.listForTrainer(actorId, studentId, fromInst, untilInst, 0, 100);
            List<LocalDate> dates = page.items().stream()
                    .map(o -> o.plannedStartAt().atZone(timezone).toLocalDate())
                    .distinct()
                    .sorted()
                    .toList();
            int linkedAppts = (int) page.items().stream().filter(o -> o.linkedAppointmentId() != null).count();
            return new FutureScheduleSection(
                    SectionAvailability.AVAILABLE,
                    period.startDate(),
                    boundedEnd,
                    (int) page.totalItems(),
                    dates,
                    linkedAppts,
                    "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS",
                    "OK"
            );
        } catch (WorkoutScheduleFailure wsf) {
            if (wsf.status() == 403 || wsf.status() == 404) {
                return new FutureScheduleSection(
                        SectionAvailability.RESTRICTED, period.startDate(), boundedEnd,
                        0, List.of(), 0, "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS", wsf.code());
            }
            errors.add(new SectionError("futureSchedule", "QUERY_FAILED", wsf.getMessage()));
            return new FutureScheduleSection(
                    SectionAvailability.ERROR, period.startDate(), boundedEnd,
                    0, List.of(), 0, "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS", "QUERY_FAILED");
        } catch (Exception ex) {
            errors.add(new SectionError("futureSchedule", "QUERY_FAILED", ex.getMessage()));
            return new FutureScheduleSection(
                    SectionAvailability.ERROR, period.startDate(), boundedEnd,
                    0, List.of(), 0, "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS", "QUERY_FAILED");
        }
    }

    private NutritionSection loadNutritionSection(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf,
            boolean includeNutrition,
            List<MissingDataItem> missingData,
            List<String> warnings,
            List<SectionError> errors,
            Map<String, Object> sourceVersions,
            Map<String, String> sourceWatermarks
    ) {
        if (!includeNutrition) {
            return new NutritionSection(
                    SectionAvailability.NOT_REQUESTED, null, null, null, null, null, null,
                    List.of(), NutritionAvailability.NOT_REQUESTED.name(), null, null, null, "NOT_REQUESTED");
        }
        NutritionContextQuery nutritionQuery = nutritionContextQueryProvider != null
                ? nutritionContextQueryProvider.getIfAvailable()
                : null;
        if (nutritionQuery == null) {
            errors.add(new SectionError("nutrition", "SERVICE_UNAVAILABLE", "NutritionContextQuery unavailable"));
            return new NutritionSection(
                    SectionAvailability.ERROR, null, null, null, null, null, null,
                    List.of(), NutritionAvailability.UNAVAILABLE.name(), null, null, null, "SERVICE_UNAVAILABLE");
        }
        try {
            NutritionContextSnapshot snap = nutritionQuery.queryContext(actorId, studentId, timezone, asOf, true);
            if (snap.sourceWatermark() != null) {
                sourceWatermarks.put("nutrition", snap.sourceWatermark());
            }
            if (snap.nutritionGoalId() != null) {
                sourceVersions.put("nutritionGoalId", snap.nutritionGoalId().toString());
                sourceVersions.put("nutritionGoalVersion", snap.goalAggregateVersion());
            }
            if (snap.targetVersionNumber() != null) {
                sourceVersions.put("nutritionTargetVersion", snap.targetVersionNumber());
            }
            SectionAvailability avail = switch (snap.goalAvailability()) {
                case AVAILABLE -> SectionAvailability.AVAILABLE;
                case RESTRICTED -> SectionAvailability.RESTRICTED;
                case UNAVAILABLE -> SectionAvailability.UNAVAILABLE;
                case NOT_REQUESTED -> SectionAvailability.NOT_REQUESTED;
            };
            if (avail == SectionAvailability.UNAVAILABLE) {
                missingData.add(new MissingDataItem("nutritionTarget", "OPTIONAL", snap.availabilityReason()));
            } else if (avail == SectionAvailability.RESTRICTED) {
                warnings.add("NUTRITION_SCOPE_RESTRICTED");
            }
            List<NutritionTargetSummary> targets = snap.effectiveTargets().stream()
                    .map(t -> new NutritionTargetSummary(t.nutrientCode(), t.unitCode(), t.dayType(), t.targetAmount()))
                    .toList();
            return new NutritionSection(
                    avail,
                    snap.nutritionGoalId(),
                    snap.goalAggregateVersion(),
                    snap.targetVersionNumber(),
                    snap.goalTypeCode(),
                    snap.effectiveFrom(),
                    snap.effectiveUntil(),
                    targets,
                    snap.actualIntake() != null ? snap.actualIntake().availability().name() : null,
                    snap.actualIntake() != null ? snap.actualIntake().latestCompleteness() : null,
                    snap.actualIntake() != null ? snap.actualIntake().loggedDaysCount() : null,
                    snap.sourceWatermark(),
                    snap.availabilityReason()
            );
        } catch (Exception ex) {
            errors.add(new SectionError("nutrition", "QUERY_FAILED", ex.getMessage()));
            return new NutritionSection(
                    SectionAvailability.ERROR, null, null, null, null, null, null,
                    List.of(), NutritionAvailability.UNAVAILABLE.name(), null, null, null, "QUERY_FAILED");
        }
    }

    private static WorkflowRangeContextEnvelope restrictedEnvelope(
            BuildRangeContextRequest request,
            UUID actorId,
            String actorRole,
            UUID studentId,
            String purpose,
            Instant asOf,
            String reasonCode,
            String message,
            Map<String, Object> sourceVersions,
            Map<String, String> sourceWatermarks,
            List<String> warnings
    ) {
        return new WorkflowRangeContextEnvelope(
                actorId, actorRole, studentId, null, "SELF_DIRECTED", null, false,
                purpose, request.timeContext(), request.resolvedPeriod(),
                ReadinessStatus.RESTRICTED,
                new GoalSection(SectionAvailability.RESTRICTED, null, null, null, null, reasonCode),
                new BodyMetricsSection(SectionAvailability.RESTRICTED, null, null, List.of(), null, "UNCLASSIFIED", null,
                        List.of(), List.of(), List.of(), List.of(), null, reasonCode),
                new TrainingContinuitySection(SectionAvailability.RESTRICTED, null, null, null, null,
                        0, 0, 0, 0, null, List.of(), null, reasonCode),
                new CurrentPlanSection(SectionAvailability.RESTRICTED, null, null, null, null, reasonCode),
                new FutureScheduleSection(SectionAvailability.RESTRICTED, null, null, 0, List.of(), 0,
                        "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS", reasonCode),
                new PreferencesSection(null, ValueSource.UNKNOWN, null, ValueSource.UNKNOWN, null, ValueSource.UNKNOWN,
                        List.of(), EquipmentStatus.UNKNOWN, ValueSource.UNKNOWN,
                        null, null,
                        List.of(), LimitationsStatus.UNKNOWN, ValueSource.UNKNOWN),
                new NutritionSection(SectionAvailability.RESTRICTED, null, null, null, null, null, null,
                        List.of(), NutritionAvailability.RESTRICTED.name(), null, null, null, reasonCode),
                List.of(),
                List.copyOf(warnings),
                List.of(new ClarificationPrompt("authority", reasonCode, message)),
                List.of(),
                Map.copyOf(sourceVersions),
                Map.copyOf(sourceWatermarks),
                CONSISTENCY_NOTE,
                asOf
        );
    }

    private static ZoneId resolveTimezone(AgentTimeContext tc) {
        if (tc != null && tc.timezone() != null && !tc.timezone().isBlank()) {
            try {
                return ZoneId.of(tc.timezone().trim());
            } catch (Exception ignored) {
                return ZoneOffset.UTC;
            }
        }
        return ZoneOffset.UTC;
    }

    private static Boolean parseOptionalBoolean(Object raw) {
        if (raw == null) {
            return null;
        }
        if (raw instanceof Boolean b) {
            return b;
        }
        String s = raw.toString().trim();
        if ("true".equalsIgnoreCase(s)) {
            return Boolean.TRUE;
        }
        if ("false".equalsIgnoreCase(s)) {
            return Boolean.FALSE;
        }
        return null;
    }

    private static Integer parsePositiveInt(Object raw) {
        if (raw == null) {
            return null;
        }
        if (raw instanceof Number n) {
            return n.intValue();
        }
        if (raw instanceof String s && !s.isBlank()) {
            try {
                return Integer.parseInt(s.trim());
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    private static List<String> extractStringList(Object raw) {
        if (raw == null) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        if (raw instanceof List<?> list) {
            for (Object item : list) {
                if (item != null && !item.toString().isBlank()) {
                    out.add(item.toString().trim());
                }
            }
        } else if (raw instanceof String s && !s.isBlank()) {
            for (String part : s.split(",")) {
                if (!part.isBlank()) {
                    out.add(part.trim());
                }
            }
        }
        return out;
    }
}
