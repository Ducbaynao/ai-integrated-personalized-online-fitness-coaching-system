package com.fitnesscoaching.platform.modules.ai.domain;

import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BodyMetricsSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.GoalSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.MissingDataItem;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionTargetSummary;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionError;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.TrainingContinuitySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * WF-25 Nutrition Context Builder models:
 * - Strict separation between internal audit/provenance envelope and model-facing payload (no PII/UUIDs).
 * - Explicit representation of WF-O02 (OPEN) capabilities so unratified branches stay disabled.
 * - Missing targets, body metrics, food logs, or allergies are never encoded as 0 or "none".
 */
public final class WorkflowNutritionContextModels {

    private WorkflowNutritionContextModels() {
    }

    public enum AllergyStatus {
        DECLARED,
        NONE_DECLARED_EXPLICITLY,
        UNKNOWN
    }

    public enum DietaryPreferenceStatus {
        DECLARED,
        UNKNOWN
    }

    public record NutritionScopeCapabilities(
            String wfO02DecisionStatus,
            boolean targetBasedSuggestionsEnabled,
            boolean dailyMealPlanEnabled,
            boolean newTargetProposalEnabled,
            List<String> pendingOwnerQuestions
    ) {
        public static NutritionScopeCapabilities wfO02DecidedL2(boolean featureEnabled) {
            return new NutritionScopeCapabilities(
                    "DECIDED_L2",
                    featureEnabled,
                    featureEnabled,
                    false,
                    List.of()
            );
        }

        public static NutritionScopeCapabilities wfO02OpenDefault() {
            return wfO02DecidedL2(false);
        }
    }

    public record NutritionTargetSection(
            SectionAvailability availability,
            UUID nutritionGoalId,
            Long goalAggregateVersion,
            String goalStatus,
            String goalTypeCode,
            String goalTypeName,
            UUID activeTargetVersionId,
            Integer targetVersionNumber,
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            List<NutritionTargetSummary> effectiveTargets,
            String sourceWatermark,
            String availabilityReason
    ) {}

    public record NutritionHistorySection(
            SectionAvailability availability,
            LocalDate windowFrom,
            LocalDate windowTo,
            int loggedDaysCount,
            int completeDaysCount,
            int partialDaysCount,
            int notLoggedDaysCount,
            String latestCompleteness,
            String restrictionReason
    ) {}

    public record DietaryProfileSection(
            AllergyStatus allergyStatus,
            List<String> allergies,
            ValueSource allergySource,
            DietaryPreferenceStatus preferenceStatus,
            List<String> dietaryPreferences,
            List<String> foodRestrictions,
            ValueSource preferenceSource
    ) {}

    public record BuildNutritionContextRequest(
            UUID actorId,
            String actorRole,
            UUID studentId,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            boolean includeActualIntake,
            Map<String, Object> inputDietaryPreferences
    ) {}

    public record WorkflowNutritionContextEnvelope(
            UUID actorId,
            String actorRole,
            UUID studentId,
            UUID coachingPeriodId,
            String coachingMode,
            UUID trainerId,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            ReadinessStatus readiness,
            NutritionScopeCapabilities scopeCapabilities,
            NutritionTargetSection nutritionTarget,
            NutritionHistorySection nutritionHistory,
            DietaryProfileSection dietaryProfile,
            GoalSection fitnessGoal,
            BodyMetricsSection bodyMetrics,
            TrainingContinuitySection trainingContinuity,
            List<MissingDataItem> missingData,
            List<String> warnings,
            List<SectionError> errors,
            Map<String, Object> sourceVersions,
            Map<String, String> sourceWatermarks,
            String consistencyNote,
            Instant builtAt
    ) {
        /**
         * Sanitized projection for future WF-26 prompt/rule engine:
         * excludes internal UUIDs (actorId, studentId, nutritionGoalId, activeTargetVersionId, goalId, inbodyReportId)
         * and omits unnecessary free-text such as fitnessGoal.title.
         *
         * <p>Limitation: user-provided free-text arrays ({@code allergies}, {@code dietaryPreferences},
         * {@code foodRestrictions}) still pass through for nutrition reasoning and are NOT automatically
         * scanned/redacted for PII by an LLM/NLP detector; do not claim "zero PII" solely from stripping UUIDs.</p>
         */
        public Map<String, Object> toModelContext() {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("coachingMode", coachingMode);
            out.put("readiness", readiness != null ? readiness.name() : null);
            out.put("asOfDate", timeContext != null && timeContext.localToday() != null ? timeContext.localToday().toString() : null);
            out.put("timezone", timeContext != null ? timeContext.timezone() : null);
            if (resolvedPeriod != null && resolvedPeriod.startDate() != null && resolvedPeriod.endExclusive() != null) {
                out.put("requestedPeriod", Map.of(
                        "startDate", resolvedPeriod.startDate().toString(),
                        "endExclusive", resolvedPeriod.endExclusive().toString(),
                        "totalDays", resolvedPeriod.totalDays()
                ));
            }
            if (scopeCapabilities != null) {
                out.put("scopeCapabilities", Map.of(
                        "wfO02DecisionStatus", scopeCapabilities.wfO02DecisionStatus(),
                        "targetBasedSuggestionsEnabled", scopeCapabilities.targetBasedSuggestionsEnabled(),
                        "dailyMealPlanEnabled", scopeCapabilities.dailyMealPlanEnabled(),
                        "newTargetProposalEnabled", scopeCapabilities.newTargetProposalEnabled()
                ));
            }
            if (nutritionTarget != null) {
                Map<String, Object> nt = new LinkedHashMap<>();
                nt.put("availability", nutritionTarget.availability().name());
                nt.put("goalStatus", nutritionTarget.goalStatus());
                nt.put("goalTypeCode", nutritionTarget.goalTypeCode());
                nt.put("targetVersionNumber", nutritionTarget.targetVersionNumber());
                nt.put("effectiveFrom", nutritionTarget.effectiveFrom() != null ? nutritionTarget.effectiveFrom().toString() : null);
                nt.put("effectiveUntil", nutritionTarget.effectiveUntil() != null ? nutritionTarget.effectiveUntil().toString() : null);
                nt.put("availabilityReason", nutritionTarget.availabilityReason());
                if (nutritionTarget.availability() == SectionAvailability.AVAILABLE) {
                    nt.put("effectiveTargets", nutritionTarget.effectiveTargets().stream().map(t -> Map.of(
                            "nutrientCode", t.nutrientCode(),
                            "unitCode", t.unitCode() != null ? t.unitCode() : "",
                            "dayType", t.dayType(),
                            "targetAmount", t.targetAmount()
                    )).toList());
                } else {
                    nt.put("effectiveTargets", List.of());
                }
                out.put("nutritionTarget", nt);
            }
            if (nutritionHistory != null) {
                Map<String, Object> nh = new LinkedHashMap<>();
                nh.put("availability", nutritionHistory.availability().name());
                nh.put("loggedDaysCount", nutritionHistory.loggedDaysCount());
                nh.put("completeDaysCount", nutritionHistory.completeDaysCount());
                nh.put("partialDaysCount", nutritionHistory.partialDaysCount());
                nh.put("notLoggedDaysCount", nutritionHistory.notLoggedDaysCount());
                nh.put("latestCompleteness", nutritionHistory.latestCompleteness());
                nh.put("restrictionReason", nutritionHistory.restrictionReason());
                out.put("nutritionHistory", nh);
            }
            if (dietaryProfile != null) {
                out.put("dietaryProfile", Map.of(
                        "allergyStatus", dietaryProfile.allergyStatus().name(),
                        "allergies", dietaryProfile.allergies(),
                        "allergySource", dietaryProfile.allergySource().name(),
                        "preferenceStatus", dietaryProfile.preferenceStatus().name(),
                        "dietaryPreferences", dietaryProfile.dietaryPreferences(),
                        "foodRestrictions", dietaryProfile.foodRestrictions(),
                        "preferenceSource", dietaryProfile.preferenceSource().name()
                ));
            }
            if (fitnessGoal != null) {
                Map<String, Object> fg = new LinkedHashMap<>();
                fg.put("availability", fitnessGoal.availability().name());
                fg.put("status", fitnessGoal.status());
                fg.put("versionNumber", fitnessGoal.versionNumber());
                out.put("fitnessGoal", fg);
            }
            if (bodyMetrics != null) {
                Map<String, Object> bm = new LinkedHashMap<>();
                bm.put("availability", bodyMetrics.availability().name());
                bm.put("freshnessState", bodyMetrics.freshnessState());
                bm.put("hasInbodyConflicts", bodyMetrics.conflicts() != null && !bodyMetrics.conflicts().isEmpty());
                bm.put("usableMetrics", bodyMetrics.usableMetrics().stream().map(m -> Map.of(
                        "metricCode", m.metricCode(),
                        "value", m.value(),
                        "unitCode", m.unitCode() != null ? m.unitCode() : "",
                        "measuredAt", m.measuredAt() != null ? m.measuredAt().toString() : "",
                        "sourceKind", m.sourceKind() != null ? m.sourceKind() : ""
                )).toList());
                out.put("bodyMetrics", bm);
            }
            if (trainingContinuity != null) {
                Map<String, Object> tc = new LinkedHashMap<>();
                tc.put("availability", trainingContinuity.availability().name());
                tc.put("continuityState", trainingContinuity.continuityState());
                tc.put("daysSinceLastWorkout", trainingContinuity.daysSinceLastWorkout());
                out.put("trainingContinuity", tc);
            }
            out.put("warnings", warnings);
            out.put("missingData", missingData.stream().map(MissingDataItem::field).toList());
            return out;
        }
    }
}
