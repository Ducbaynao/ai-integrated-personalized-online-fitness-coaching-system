package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.AllergyStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.DietaryPreferenceStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.DietaryProfileSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionHistorySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionScopeCapabilities;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionTargetSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BodyMetricsSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ClarificationPrompt;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.MissingDataItem;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionTargetSummary;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionError;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.TrainingContinuitySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionAvailability;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionContextSnapshot;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * WF-25 Deterministic Nutrition Context Builder:
 * - Zero LLM calls, zero domain mutations.
 * - Reads nutrition targets/history, fitness goal, body metrics, and Progress Engine continuity via domain ports.
 * - Keeps WF-O02 OPEN (unratified suggestion/meal-plan/target-proposal branches explicitly disabled).
 * - Never fabricates missing targets, never encodes missing values as 0, and never treats unknown allergies as "none".
 */
@Service
public class WorkflowNutritionContextBuilder {

    public static final String CONSISTENCY_NOTE =
            "Nutrition context reads independent snapshots across nutrition, goals, measurements, and progress; "
                    + "not globally atomic. Check sourceVersions and sourceWatermarks before downstream actions.";

    // Technical input/projection guardrails (not ratified production budgets; see WF-O05/WF-O02).
    public static final int MAX_DIETARY_ITEMS_PER_LIST = 20;
    public static final int MAX_DIETARY_ITEM_LENGTH = 80;
    public static final int MAX_DIETARY_TOTAL_CHARS = 1500;

    private final ObjectProvider<NutritionContextQuery> nutritionContextQueryProvider;
    private final ObjectProvider<UserAccountStatusQuery> accountStatusQueryProvider;
    private final ObjectProvider<F02ContextBuilder> f02ContextBuilderProvider;
    private final ObjectProvider<WorkflowRangeContextBuilder> rangeContextBuilderProvider;
    private final boolean nutritionMealPlanEnabled;

    public WorkflowNutritionContextBuilder(
            ObjectProvider<NutritionContextQuery> nutritionContextQueryProvider,
            ObjectProvider<UserAccountStatusQuery> accountStatusQueryProvider,
            ObjectProvider<F02ContextBuilder> f02ContextBuilderProvider,
            ObjectProvider<WorkflowRangeContextBuilder> rangeContextBuilderProvider
    ) {
        this(nutritionContextQueryProvider, accountStatusQueryProvider, f02ContextBuilderProvider, rangeContextBuilderProvider, false);
    }

    @Autowired
    public WorkflowNutritionContextBuilder(
            ObjectProvider<NutritionContextQuery> nutritionContextQueryProvider,
            ObjectProvider<UserAccountStatusQuery> accountStatusQueryProvider,
            ObjectProvider<F02ContextBuilder> f02ContextBuilderProvider,
            ObjectProvider<WorkflowRangeContextBuilder> rangeContextBuilderProvider,
            @Value("${ai.workflow.nutrition-meal-plan-enabled:false}") boolean nutritionMealPlanEnabled
    ) {
        this.nutritionContextQueryProvider = nutritionContextQueryProvider;
        this.accountStatusQueryProvider = accountStatusQueryProvider;
        this.f02ContextBuilderProvider = f02ContextBuilderProvider;
        this.rangeContextBuilderProvider = rangeContextBuilderProvider;
        this.nutritionMealPlanEnabled = nutritionMealPlanEnabled;
    }

    /**
     * Builds the nutrition context without wrapping the whole method in a single outer DB transaction
     * so WF-19 (Phase 1 REPEATABLE_READ + Phase 2 REQUIRES_NEW) and domain queries keep safe boundaries.
     */
    public WorkflowNutritionContextEnvelope build(BuildNutritionContextRequest request) {
        if (request == null || request.actorId() == null || request.studentId() == null || request.timeContext() == null) {
            throw new IllegalArgumentException("actorId, studentId, and timeContext are required");
        }
        UUID actorId = request.actorId();
        UUID studentId = request.studentId();
        String actorRole = request.actorRole() != null ? request.actorRole().trim().toUpperCase() : "STUDENT";
        Instant asOf = request.timeContext().serverNow();
        ZoneId timezone = ZoneId.of(request.timeContext().timezone());
        boolean isSelf = actorId.equals(studentId);

        List<MissingDataItem> missingData = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        List<SectionError> errors = new ArrayList<>();
        Map<String, Object> sourceVersions = new LinkedHashMap<>();
        Map<String, String> sourceWatermarks = new LinkedHashMap<>();

        if (!areAccountsActive(actorId, studentId)) {
            return restrictedEnvelope(request, actorId, actorRole, studentId, null, "SELF_DIRECTED", null, asOf,
                    "ACCOUNT_INACTIVE_OR_UNAVAILABLE", sourceVersions, sourceWatermarks, warnings);
        }
        if (!isSelf && !"TRAINER".equals(actorRole)) {
            return restrictedEnvelope(request, actorId, actorRole, studentId, null, "SELF_DIRECTED", null, asOf,
                    "CROSS_STUDENT_DENIED", sourceVersions, sourceWatermarks, warnings);
        }

        F02ContextBuilder f02 = f02ContextBuilderProvider != null ? f02ContextBuilderProvider.getIfAvailable() : null;
        F02ContextBuilder.CoachingContextDetails coaching = f02 != null
                ? f02.resolveCoachingContext(studentId)
                : new F02ContextBuilder.CoachingContextDetails(null, "SELF_DIRECTED", null);
        sourceVersions.put("coachingMode", coaching.mode());
        sourceVersions.put("coachingPeriodId", coaching.periodId() != null ? coaching.periodId().toString() : "NONE");

        if (!isSelf && !"HUMAN_COACH".equalsIgnoreCase(coaching.mode())) {
            return restrictedEnvelope(request, actorId, actorRole, studentId, coaching.periodId(), coaching.mode(),
                    coaching.trainerId(), asOf, "NOT_IN_HUMAN_COACH_PERIOD", sourceVersions, sourceWatermarks, warnings);
        }

        // 1. Nutrition Target & Actual Intake Completeness (via NutritionContextQuery)
        NutritionTargetSection targetSection;
        NutritionHistorySection historySection;
        // 2. Dietary Preferences & Allergies (no persisted DB table exists -> explicit REQUEST_PROVIDED or UNKNOWN)
        DietaryProfileSection dietaryProfile = resolveDietaryProfile(request.inputDietaryPreferences(), missingData, warnings);

        // New chat requests use conversation preferences only. Older versioned drafts still
        // revalidate against their original target sources on the legacy path.
        String chatGoal = MealPlanChatPreferences.goalFrom(dietaryProfile.dietaryPreferences());
        boolean conversational = chatGoal != null || request.inputDietaryPreferences() != null
                && Boolean.TRUE.equals(request.inputDietaryPreferences().get("useChatGoal"));
        if (conversational) {
            historySection = new NutritionHistorySection(SectionAvailability.NOT_REQUESTED,
                    null, null, 0, 0, 0, 0, null, "CHAT_ONLY");
            targetSection = new NutritionTargetSection(SectionAvailability.UNAVAILABLE, null, null, null,
                    null, chatGoal, null, null, null, null, List.of(), null, "CHAT_ONLY");
            if (chatGoal == null) missingData.add(new MissingDataItem("mealGoal", "REQUIRED", "ASK_IN_CHAT"));
        } else {
            NutritionContextQuery nutritionQuery = nutritionContextQueryProvider != null
                    ? nutritionContextQueryProvider.getIfAvailable()
                    : null;
            if (nutritionQuery == null) {
                errors.add(new SectionError("nutrition", "SERVICE_UNAVAILABLE", "NutritionContextQuery unavailable"));
                targetSection = new NutritionTargetSection(
                        SectionAvailability.ERROR, null, null, null, null, null, null, null, null, null,
                        List.of(), null, "SERVICE_UNAVAILABLE");
                historySection = new NutritionHistorySection(
                        request.includeActualIntake() ? SectionAvailability.ERROR : SectionAvailability.NOT_REQUESTED,
                        null, null, 0, 0, 0, 0, null, "SERVICE_UNAVAILABLE");
            } else {
                try {
                    NutritionContextSnapshot snap = nutritionQuery.queryContext(
                            actorId, studentId, timezone, asOf, request.includeActualIntake());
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
                    SectionAvailability targetAvail = mapAvailability(snap.goalAvailability());
                    if (targetAvail == SectionAvailability.RESTRICTED && !isSelf) {
                        // Fail closed if caller (Trainer) does not even have NUTRITION_GOAL VIEW authority
                        return restrictedEnvelope(request, actorId, actorRole, studentId, coaching.periodId(), coaching.mode(),
                                coaching.trainerId(), asOf, snap.availabilityReason(), sourceVersions, sourceWatermarks, warnings);
                    }
                    if (targetAvail == SectionAvailability.UNAVAILABLE) {
                        missingData.add(new MissingDataItem("nutritionTarget", "OPTIONAL", snap.availabilityReason()));
                        warnings.add("MISSING_EFFECTIVE_NUTRITION_TARGET");
                    }
                    if ("PAUSED".equalsIgnoreCase(snap.goalStatus())) {
                        warnings.add("NUTRITION_GOAL_PAUSED");
                    }
                    List<NutritionTargetSummary> targets = snap.effectiveTargets().stream()
                            .map(t -> new NutritionTargetSummary(t.nutrientCode(), t.unitCode(), t.dayType(), t.targetAmount()))
                            .toList();
                    targetSection = new NutritionTargetSection(
                            targetAvail,
                            snap.nutritionGoalId(),
                            snap.goalAggregateVersion(),
                            snap.goalStatus(),
                            snap.goalTypeCode(),
                            snap.goalTypeName(),
                            snap.activeTargetVersionId(),
                            snap.targetVersionNumber(),
                            snap.effectiveFrom(),
                            snap.effectiveUntil(),
                            targets,
                            snap.sourceWatermark(),
                            snap.availabilityReason()
                    );
                    if (snap.actualIntake() != null) {
                        var ai = snap.actualIntake();
                        SectionAvailability histAvail = mapAvailability(ai.availability());
                        if (histAvail == SectionAvailability.UNAVAILABLE) {
                            missingData.add(new MissingDataItem("nutritionHistory", "OPTIONAL", ai.restrictionReason()));
                        } else if (histAvail == SectionAvailability.RESTRICTED) {
                            warnings.add("NUTRITION_LOGS_SCOPE_RESTRICTED");
                        }
                        historySection = new NutritionHistorySection(
                                histAvail,
                                ai.windowFrom(),
                                ai.windowTo(),
                                ai.loggedDaysCount(),
                                ai.completeDaysCount(),
                                ai.partialDaysCount(),
                                ai.notLoggedDaysCount(),
                                ai.latestCompleteness(),
                                ai.restrictionReason()
                        );
                    } else {
                        historySection = new NutritionHistorySection(
                                SectionAvailability.NOT_REQUESTED, null, null, 0, 0, 0, 0, null, "NOT_REQUESTED");
                    }
                } catch (Exception ex) {
                    errors.add(new SectionError("nutrition", "QUERY_FAILED", ex.getMessage()));
                    targetSection = new NutritionTargetSection(
                            SectionAvailability.ERROR, null, null, null, null, null, null, null, null, null,
                            List.of(), null, "QUERY_FAILED");
                    historySection = new NutritionHistorySection(
                            request.includeActualIntake() ? SectionAvailability.ERROR : SectionAvailability.NOT_REQUESTED,
                            null, null, 0, 0, 0, 0, null, "QUERY_FAILED");
                }
            }
        }

        // 3. Alignment Context: Fitness Goal + Body Metrics + Training Continuity (reuse WF-20 loaders via domain ports)
        WorkflowRangeContextBuilder rangeBuilder = rangeContextBuilderProvider != null
                ? rangeContextBuilderProvider.getIfAvailable()
                : null;
        BodyMetricsSection bodyMetrics;
        TrainingContinuitySection continuity;
        if (rangeBuilder != null) {
            bodyMetrics = rangeBuilder.loadBodyMetricsSection(
                    actorId, studentId, timezone, asOf, missingData, warnings, errors, sourceVersions, sourceWatermarks);
            continuity = rangeBuilder.loadTrainingContinuitySection(
                    actorId, studentId, timezone, asOf, warnings, errors, sourceWatermarks);
            if (continuity != null && continuity.continuityState() != null) {
                sourceVersions.put("continuityState", continuity.continuityState());
            }
        } else {
            bodyMetrics = new BodyMetricsSection(SectionAvailability.UNAVAILABLE, null, null, List.of(), null, "UNCLASSIFIED",
                    null, List.of(), List.of(), List.of(), List.of(), null, "RANGE_BUILDER_UNAVAILABLE");
            continuity = new TrainingContinuitySection(SectionAvailability.UNAVAILABLE, null, null, null, null,
                    0, 0, 0, 0, null, List.of(), null, "RANGE_BUILDER_UNAVAILABLE");
        }

        ReadinessStatus readiness;
        if (!errors.isEmpty()) {
            readiness = ReadinessStatus.ERROR;
        } else if ((targetSection.availability() == SectionAvailability.UNAVAILABLE && chatGoal == null)
                || dietaryProfile.allergyStatus() == AllergyStatus.UNKNOWN) {
            readiness = ReadinessStatus.NEEDS_INPUT;
        } else {
            readiness = ReadinessStatus.READY;
        }

        return new WorkflowNutritionContextEnvelope(
                actorId,
                actorRole,
                studentId,
                coaching.periodId(),
                coaching.mode(),
                coaching.trainerId(),
                request.timeContext(),
                request.resolvedPeriod(),
                readiness,
                NutritionScopeCapabilities.wfO02DecidedL2(nutritionMealPlanEnabled),
                targetSection,
                historySection,
                dietaryProfile,
                bodyMetrics,
                continuity,
                List.copyOf(missingData),
                List.copyOf(warnings),
                List.copyOf(errors),
                Map.copyOf(sourceVersions),
                Map.copyOf(sourceWatermarks),
                CONSISTENCY_NOTE,
                asOf
        );
    }

    private DietaryProfileSection resolveDietaryProfile(
            Map<String, Object> input,
            List<MissingDataItem> missingData,
            List<String> warnings
    ) {
        Map<String, Object> prefs = input != null ? input : Map.of();
        List<String> allergies = extractValidatedStringList(prefs, "allergies");
        boolean noAllergiesExplicit = extractValidatedBoolean(prefs, "noAllergiesReported");

        if (!allergies.isEmpty() && noAllergiesExplicit) {
            throw new AiWorkflowException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "WF_VALIDATION_FAILED",
                    "Conflicting dietary input: allergies cannot be declared when noAllergiesReported is true."
            );
        }

        List<String> dietaryPrefs = extractValidatedStringList(prefs, "dietaryPreferences");
        List<String> restrictions = extractValidatedStringList(prefs, "foodRestrictions");

        int totalChars = totalCharsOf(allergies) + totalCharsOf(dietaryPrefs) + totalCharsOf(restrictions);
        if (totalChars > MAX_DIETARY_TOTAL_CHARS) {
            throw new AiWorkflowException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "WF_VALIDATION_FAILED",
                    "Dietary input exceeds total character limit (" + MAX_DIETARY_TOTAL_CHARS + "). Please shorten entries instead of omitting allergies or restrictions."
            );
        }

        AllergyStatus allergyStatus;
        ValueSource allergySource;
        if (!allergies.isEmpty()) {
            allergyStatus = AllergyStatus.DECLARED;
            allergySource = ValueSource.REQUEST_PROVIDED;
        } else if (noAllergiesExplicit) {
            allergyStatus = AllergyStatus.NONE_DECLARED_EXPLICITLY;
            allergySource = ValueSource.REQUEST_PROVIDED;
        } else {
            // Missing allergy info (or empty [] without noAllergiesReported=true) NEVER means "no allergies"
            allergyStatus = AllergyStatus.UNKNOWN;
            allergySource = ValueSource.UNKNOWN;
            missingData.add(new MissingDataItem("allergies", "REQUIRED", "UNKNOWN_ALLERGIES"));
            warnings.add("ALLERGIES_UNKNOWN_DO_NOT_ASSUME_NONE");
        }

        DietaryPreferenceStatus prefStatus = (!dietaryPrefs.isEmpty() || !restrictions.isEmpty())
                ? DietaryPreferenceStatus.DECLARED
                : DietaryPreferenceStatus.UNKNOWN;
        ValueSource prefSource = prefStatus == DietaryPreferenceStatus.DECLARED
                ? ValueSource.REQUEST_PROVIDED
                : ValueSource.UNKNOWN;
        if (prefStatus == DietaryPreferenceStatus.UNKNOWN) {
            missingData.add(new MissingDataItem("dietaryPreferences", "OPTIONAL", "UNKNOWN_DIETARY_PREFERENCES"));
        }

        return new DietaryProfileSection(
                allergyStatus,
                List.copyOf(allergies),
                allergySource,
                prefStatus,
                List.copyOf(dietaryPrefs),
                List.copyOf(restrictions),
                prefSource
        );
    }

    private static boolean extractValidatedBoolean(Map<String, Object> prefs, String key) {
        if (!prefs.containsKey(key) || prefs.get(key) == null) {
            return false;
        }
        Object raw = prefs.get(key);
        if (!(raw instanceof Boolean b)) {
            throw new AiWorkflowException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "WF_VALIDATION_FAILED",
                    key + " must be a boolean."
            );
        }
        return b;
    }

    private static List<String> extractValidatedStringList(Map<String, Object> prefs, String key) {
        if (!prefs.containsKey(key) || prefs.get(key) == null) {
            return List.of();
        }
        Object raw = prefs.get(key);
        if (!(raw instanceof List<?> list)) {
            throw new AiWorkflowException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "WF_VALIDATION_FAILED",
                    key + " must be a list of strings."
            );
        }
        if (list.size() > MAX_DIETARY_ITEMS_PER_LIST) {
            throw new AiWorkflowException(
                    HttpStatus.UNPROCESSABLE_ENTITY,
                    "WF_VALIDATION_FAILED",
                    key + " exceeds maximum item count (" + MAX_DIETARY_ITEMS_PER_LIST + ")."
            );
        }
        Map<String, String> deduped = new LinkedHashMap<>();
        for (Object item : list) {
            if (!(item instanceof String str)) {
                throw new AiWorkflowException(
                        HttpStatus.UNPROCESSABLE_ENTITY,
                        "WF_VALIDATION_FAILED",
                        key + " must contain only non-null strings."
                );
            }
            String normalized = str.trim().replaceAll("\\s+", " ");
            if (normalized.isEmpty()) {
                throw new AiWorkflowException(
                        HttpStatus.UNPROCESSABLE_ENTITY,
                        "WF_VALIDATION_FAILED",
                        key + " must not contain blank items."
                );
            }
            if (normalized.length() > MAX_DIETARY_ITEM_LENGTH) {
                throw new AiWorkflowException(
                        HttpStatus.UNPROCESSABLE_ENTITY,
                        "WF_VALIDATION_FAILED",
                        key + " item exceeds maximum length (" + MAX_DIETARY_ITEM_LENGTH + ")."
                );
            }
            deduped.putIfAbsent(normalized.toLowerCase(Locale.ROOT), normalized);
        }
        return List.copyOf(deduped.values());
    }

    private static int totalCharsOf(List<String> items) {
        int sum = 0;
        for (String item : items) {
            sum += item.length();
        }
        return sum;
    }

    private boolean areAccountsActive(UUID actorId, UUID studentId) {
        UserAccountStatusQuery q = accountStatusQueryProvider != null ? accountStatusQueryProvider.getIfAvailable() : null;
        if (q == null) {
            return false;
        }
        return q.getAccountStatus(actorId).orElse(null) == AccountStatus.ACTIVE
                && q.getAccountStatus(studentId).orElse(null) == AccountStatus.ACTIVE;
    }

    private static SectionAvailability mapAvailability(NutritionAvailability avail) {
        if (avail == null) {
            return SectionAvailability.UNAVAILABLE;
        }
        return switch (avail) {
            case AVAILABLE -> SectionAvailability.AVAILABLE;
            case RESTRICTED -> SectionAvailability.RESTRICTED;
            case UNAVAILABLE -> SectionAvailability.UNAVAILABLE;
            case NOT_REQUESTED -> SectionAvailability.NOT_REQUESTED;
        };
    }

    private static WorkflowNutritionContextEnvelope restrictedEnvelope(
            BuildNutritionContextRequest request,
            UUID actorId,
            String actorRole,
            UUID studentId,
            UUID coachingPeriodId,
            String coachingMode,
            UUID trainerId,
            Instant asOf,
            String reasonCode,
            Map<String, Object> sourceVersions,
            Map<String, String> sourceWatermarks,
            List<String> warnings
    ) {
        return new WorkflowNutritionContextEnvelope(
                actorId,
                actorRole,
                studentId,
                coachingPeriodId,
                coachingMode,
                trainerId,
                request.timeContext(),
                request.resolvedPeriod(),
                ReadinessStatus.RESTRICTED,
                NutritionScopeCapabilities.wfO02DecidedL2(false),
                new NutritionTargetSection(SectionAvailability.RESTRICTED, null, null, null, null, null, null, null, null, null,
                        List.of(), null, reasonCode),
                new NutritionHistorySection(request.includeActualIntake() ? SectionAvailability.RESTRICTED : SectionAvailability.NOT_REQUESTED,
                        null, null, 0, 0, 0, 0, null, reasonCode),
                new DietaryProfileSection(AllergyStatus.UNKNOWN, List.of(), ValueSource.UNKNOWN,
                        DietaryPreferenceStatus.UNKNOWN, List.of(), List.of(), ValueSource.UNKNOWN),
                new BodyMetricsSection(SectionAvailability.RESTRICTED, null, null, List.of(), null, "UNCLASSIFIED", null,
                        List.of(), List.of(), List.of(), List.of(), null, reasonCode),
                new TrainingContinuitySection(SectionAvailability.RESTRICTED, null, null, null, null,
                        0, 0, 0, 0, null, List.of(), null, reasonCode),
                List.of(),
                List.copyOf(warnings),
                List.of(),
                Map.copyOf(sourceVersions),
                Map.copyOf(sourceWatermarks),
                CONSISTENCY_NOTE,
                asOf
        );
    }
}
