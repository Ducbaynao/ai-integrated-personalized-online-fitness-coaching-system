package com.fitnesscoaching.platform.modules.ai.domain;

import com.fitnesscoaching.platform.modules.ai.application.service.AgentResolvedPeriod;
import com.fitnesscoaching.platform.modules.ai.application.service.AgentTimeContext;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * WF-20 Multi-source Context Builder models:
 * - {@link WorkflowRangeContextEnvelope}: internal audit-ready envelope with source/version refs.
 * - {@link ModelFacingRangeContext}: minimal projection for future WF-21 generator with zero PII/internal IDs.
 */
public final class WorkflowRangeContextModels {

    private WorkflowRangeContextModels() {}

    public enum ReadinessStatus {
        READY,
        NEEDS_INPUT,
        RESTRICTED,
        ERROR
    }

    public enum SectionAvailability {
        AVAILABLE,
        UNAVAILABLE,
        RESTRICTED,
        NOT_REQUESTED,
        ERROR
    }

    public enum ValueSource {
        DOMAIN_PROFILE,
        DOMAIN_AUTHORITY,
        REQUEST_PROVIDED,
        UNKNOWN
    }

    public enum EquipmentStatus {
        EXPLICIT,
        BODYWEIGHT_ONLY,
        UNKNOWN,
        CONFLICT
    }

    public enum LimitationsStatus {
        EXPLICIT,
        NONE_REPORTED,
        UNKNOWN
    }

    public record BuildRangeContextRequest(
            UUID actorId,
            String actorRole,
            UUID subjectId,
            String purpose,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> inputPreferences,
            boolean includeNutrition
    ) {}

    public record GoalSection(
            SectionAvailability availability,
            UUID goalId,
            Integer versionNumber,
            String status,
            String title,
            String reason
    ) {}

    public record MetricEvidence(
            String metricCode,
            BigDecimal value,
            String unitCode,
            String qualityStatus,
            String freshnessState,
            Long ageDays,
            Integer domainStaleAfterDays,
            Instant measuredAt,
            String sourceKind
    ) {}

    public record ConflictSummary(
            String metricCode,
            String conflictType,
            String note
    ) {}

    public record BodyMetricsSection(
            SectionAvailability availability,
            UUID inbodyReportId,
            Long inbodyReportVersion,
            List<UUID> measurementObservationIds,
            Instant measuredAt,
            String freshnessState,
            Long ageDays,
            List<MetricEvidence> usableMetrics,
            List<MetricEvidence> reviewNeededMetrics,
            List<String> unavailableMetricCodes,
            List<ConflictSummary> conflicts,
            String sourceWatermark,
            String reason
    ) {}

    public record TrainingContinuitySection(
            SectionAvailability availability,
            String continuityState,
            Integer daysSinceLastWorkout,
            BigDecimal scheduleAdherenceRate,
            BigDecimal completionRate,
            int completedSessions28d,
            int plannedSessions28d,
            int missedSessions28d,
            int rescheduledSessions28d,
            BigDecimal totalVolume28d,
            List<String> safetyFlags,
            String sourceWatermark,
            String reason
    ) {}

    public record CurrentPlanSection(
            SectionAvailability availability,
            UUID activePlanId,
            Long aggregateVersion,
            String title,
            Integer weeksCount,
            String reason
    ) {}

    public record FutureScheduleSection(
            SectionAvailability availability,
            LocalDate windowFrom,
            LocalDate windowEndExclusive,
            int plannedWorkoutCount,
            List<LocalDate> upcomingWorkoutDates,
            int appointmentLinkedCount,
            String boundaryNote,
            String reason
    ) {}

    public record PreferencesSection(
            String trainingExperienceLevel,
            ValueSource experienceLevelSource,
            Integer preferredDaysPerWeek,
            ValueSource daysPerWeekSource,
            Integer preferredSessionMinutes,
            ValueSource sessionMinutesSource,
            List<String> equipment,
            EquipmentStatus equipmentStatus,
            ValueSource equipmentSource,
            Boolean bodyweightOnly,
            Boolean allowBodyweight,
            List<String> limitations,
            LimitationsStatus limitationsStatus,
            ValueSource limitationsSource
    ) {}

    public record NutritionTargetSummary(
            String nutrientCode,
            String unitCode,
            String dayType,
            BigDecimal targetAmount
    ) {}

    public record NutritionSection(
            SectionAvailability availability,
            UUID nutritionGoalId,
            Long goalAggregateVersion,
            Integer targetVersionNumber,
            String goalTypeCode,
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            List<NutritionTargetSummary> targets,
            String actualIntakeAvailability,
            String latestIntakeCompleteness,
            Integer loggedDays7d,
            String sourceWatermark,
            String reason
    ) {}

    public record MissingDataItem(
            String field,
            String severity,
            String reason
    ) {}

    public record ClarificationPrompt(
            String field,
            String reasonCode,
            String question
    ) {}

    public record SectionError(
            String section,
            String reasonCode,
            String message
    ) {}

    public record ModelFacingRangeContext(
            String purpose,
            String coachingMode,
            String timezone,
            LocalDate currentDate,
            LocalDate requestedStartDate,
            LocalDate requestedEndExclusive,
            Integer requestedDurationDays,
            ReadinessStatus readiness,
            String goalStatus,
            String goalTitle,
            Integer goalVersionNumber,
            String continuityState,
            Integer daysSinceLastWorkout,
            BigDecimal scheduleAdherenceRate,
            BigDecimal completionRate,
            List<String> safetyFlags,
            String inbodyFreshnessState,
            Long inbodyAgeDays,
            List<MetricEvidence> usableBodyMetrics,
            List<MetricEvidence> reviewNeededBodyMetrics,
            List<ConflictSummary> bodyMetricConflicts,
            boolean hasActivePlan,
            String activePlanTitle,
            Integer activePlanWeeksCount,
            int upcomingPlannedWorkoutCount,
            List<LocalDate> upcomingWorkoutDates,
            PreferencesSection preferences,
            String nutritionAvailability,
            String nutritionGoalTypeCode,
            List<NutritionTargetSummary> nutritionTargets,
            String latestIntakeCompleteness,
            List<MissingDataItem> missingData,
            List<String> warnings,
            List<ClarificationPrompt> clarifications,
            String consistencyNote
    ) {}

    public record WorkflowRangeContextEnvelope(
            UUID actorId,
            String actorRole,
            UUID studentId,
            UUID coachingPeriodId,
            String coachingMode,
            UUID trainerId,
            boolean planDecisionAuthorized,
            String purpose,
            AgentTimeContext timeContext,
            AgentResolvedPeriod requestedPeriod,
            ReadinessStatus readiness,
            GoalSection goal,
            BodyMetricsSection bodyMetrics,
            TrainingContinuitySection trainingContinuity,
            CurrentPlanSection currentPlan,
            FutureScheduleSection futureSchedule,
            PreferencesSection preferences,
            NutritionSection nutrition,
            List<MissingDataItem> missingData,
            List<String> warnings,
            List<ClarificationPrompt> clarifications,
            List<SectionError> errors,
            Map<String, Object> sourceVersions,
            Map<String, String> sourceWatermarks,
            String consistencyNote,
            Instant builtAt
    ) {
        public ModelFacingRangeContext toModelContext() {
            return new ModelFacingRangeContext(
                    purpose,
                    coachingMode,
                    timeContext != null ? timeContext.timezone() : null,
                    timeContext != null ? timeContext.localToday() : null,
                    requestedPeriod != null ? requestedPeriod.startDate() : null,
                    requestedPeriod != null ? requestedPeriod.endExclusive() : null,
                    requestedPeriod != null ? requestedPeriod.totalDays() : null,
                    readiness,
                    goal != null ? goal.status() : null,
                    goal != null ? goal.title() : null,
                    goal != null ? goal.versionNumber() : null,
                    trainingContinuity != null ? trainingContinuity.continuityState() : null,
                    trainingContinuity != null ? trainingContinuity.daysSinceLastWorkout() : null,
                    trainingContinuity != null ? trainingContinuity.scheduleAdherenceRate() : null,
                    trainingContinuity != null ? trainingContinuity.completionRate() : null,
                    trainingContinuity != null ? trainingContinuity.safetyFlags() : List.of(),
                    bodyMetrics != null ? bodyMetrics.freshnessState() : null,
                    bodyMetrics != null ? bodyMetrics.ageDays() : null,
                    bodyMetrics != null ? bodyMetrics.usableMetrics() : List.of(),
                    bodyMetrics != null ? bodyMetrics.reviewNeededMetrics() : List.of(),
                    bodyMetrics != null ? bodyMetrics.conflicts() : List.of(),
                    currentPlan != null && currentPlan.availability() == SectionAvailability.AVAILABLE,
                    currentPlan != null ? currentPlan.title() : null,
                    currentPlan != null ? currentPlan.weeksCount() : null,
                    futureSchedule != null ? futureSchedule.plannedWorkoutCount() : 0,
                    futureSchedule != null ? futureSchedule.upcomingWorkoutDates() : List.of(),
                    preferences,
                    nutrition != null && nutrition.availability() != null ? nutrition.availability().name() : null,
                    nutrition != null ? nutrition.goalTypeCode() : null,
                    nutrition != null ? nutrition.targets() : List.of(),
                    nutrition != null ? nutrition.latestIntakeCompleteness() : null,
                    missingData,
                    warnings,
                    clarifications,
                    consistencyNote
            );
        }
    }
}
