package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BuildRangeContextRequest;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ModelFacingRangeContext;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.goal.application.port.in.GetCurrentFitnessGoalUseCase;
import com.fitnesscoaching.platform.modules.goal.domain.FitnessGoal;
import com.fitnesscoaching.platform.modules.goal.domain.FitnessGoalVersion;
import com.fitnesscoaching.platform.modules.goal.domain.GoalStatus;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery.InbodyConflictNote;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery.InbodyContextSnapshot;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportContextQuery.InbodyMetricContext;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementObservationFact;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementProgressSnapshot;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementProgressQuery.MeasurementSummary;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.ActualIntakeCompletenessSummary;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionAvailability;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionContextSnapshot;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.ContinuitySignal;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.ContinuityState;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.HistoricalLimitsSummary;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.MeasurementProgressSection;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.ProgressSnapshot;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.SourceAvailability;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery.WorkoutProgressSection;
import com.fitnesscoaching.platform.modules.student.application.port.in.GetStudentProfileUseCase;
import com.fitnesscoaching.platform.modules.student.domain.Gender;
import com.fitnesscoaching.platform.modules.student.domain.StudentProfile;
import com.fitnesscoaching.platform.modules.student.domain.TrainingExperienceLevel;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WorkflowRangeContextBuilderTest {

    private static <T> ObjectProvider<T> providerOf(T bean) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (bean != null) {
            bf.addBean("bean", bean);
        }
        @SuppressWarnings("unchecked")
        Class<T> clazz = bean != null ? (Class<T>) bean.getClass() : (Class<T>) Object.class;
        return bf.getBeanProvider(clazz);
    }

    @Test
    void returnsNeedsInputWithStructuredClarificationsAndStripsPiiFromModelContext() {
        UUID studentId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-08T10:00:00Z");

        CurrentCoachingContextQuery coachingCtx = mock(CurrentCoachingContextQuery.class);
        when(coachingCtx.findEffectiveContext(studentId, false)).thenReturn(Optional.of(
                new CurrentCoachingContextQuery.CurrentCoachingContext(
                        null, CurrentCoachingContextQuery.Mode.SELF_DIRECTED, null, null, null, null)));

        F02ContextBuilder f02 = new F02ContextBuilder(
                coachingCtx, providerOf(null), providerOf(null), providerOf(null),
                providerOf(null), providerOf(null), Clock.fixed(now, ZoneOffset.UTC));

        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        GetStudentProfileUseCase profileUseCase = mock(GetStudentProfileUseCase.class);
        when(profileUseCase.getStudentProfile(studentId)).thenReturn(new StudentProfile(
                studentId, LocalDate.of(1995, 1, 1), Gender.MALE,
                TrainingExperienceLevel.INTERMEDIATE, BigDecimal.valueOf(12),
                4, 60, now, now, now));

        GetCurrentFitnessGoalUseCase goalUseCase = mock(GetCurrentFitnessGoalUseCase.class);
        when(goalUseCase.getCurrentFitnessGoal(studentId, false)).thenReturn(Optional.empty());

        ProgressEngineQuery progressQuery = mock(ProgressEngineQuery.class);
        when(progressQuery.query(eq(studentId), eq(studentId), any(LocalDate.class), any(LocalDate.class), any(), any()))
                .thenReturn(new ProgressSnapshot(
                        studentId, studentId, LocalDate.of(2026, 11, 11), LocalDate.of(2026, 12, 8),
                        ZoneId.of("Asia/Ho_Chi_Minh"), now,
                        new WorkoutProgressSection(SourceAvailability.NO_DATA, null, null, List.of(), List.of(), "w-wm", null),
                        new MeasurementProgressSection(SourceAvailability.NO_DATA, null, List.of(), List.of(), "m-wm", null),
                        new ContinuitySignal(ContinuityState.UNKNOWN_HISTORY, null, null, null, List.of(), "no history"),
                        new HistoricalLimitsSummary(false, false, false, null),
                        "pe-wm-1"));

        WorkoutPlanQueryUseCase planQuery = mock(WorkoutPlanQueryUseCase.class);
        when(planQuery.findActive(studentId, studentId)).thenReturn(Optional.empty());

        WorkoutScheduleCalendarQuery calendarQuery = mock(WorkoutScheduleCalendarQuery.class);
        when(calendarQuery.listMine(eq(studentId), any(), any(), eq(0), eq(100)))
                .thenReturn(new WorkoutScheduleCalendarQuery.Page(List.of(), 0, 100, 0, 0));

        InbodyReportContextQuery inbodyQuery = mock(InbodyReportContextQuery.class);
        UUID secretReportId = UUID.randomUUID();
        when(inbodyQuery.queryLatestMeasuredContext(eq(studentId), eq(studentId), any(), any()))
                .thenReturn(new InbodyContextSnapshot(
                        studentId, now, ZoneId.of("Asia/Ho_Chi_Minh"),
                        true, secretReportId, 2L, now, now, now.toString(), "MINUTE",
                        "AI_CONFIRMED", "InBody 270", "INBODY", "INBODY_BIA", Map.of(),
                        List.of(new InbodyMetricContext("WEIGHT", "weightKg", BigDecimal.valueOf(72.5), "KG",
                                "AVAILABLE", "VALID", 0L, "UNCLASSIFIED", 14, "AI_CONFIRMED", false, null, null)),
                        List.of(), List.of(), "OK", "inbody-wm-1"));

        NutritionContextQuery nutritionQuery = mock(NutritionContextQuery.class);
        when(nutritionQuery.queryContext(eq(studentId), eq(studentId), any(), any(), eq(true)))
                .thenReturn(new NutritionContextSnapshot(
                        NutritionAvailability.UNAVAILABLE, "NO_ACTIVE_NUTRITION_GOAL",
                        null, null, null, null, null, null, null, null, null,
                        List.of(),
                        new ActualIntakeCompletenessSummary(NutritionAvailability.UNAVAILABLE,
                                LocalDate.of(2026, 12, 2), LocalDate.of(2026, 12, 8),
                                0, 0, 0, 7, "NOT_LOGGED", "NO_RECENT_FOOD_LOGS"),
                        null, now));

        WorkflowRangeContextBuilder builder = new WorkflowRangeContextBuilder(
                f02,
                providerOf(accountStatus),
                providerOf(mock(UserRoleQuery.class)),
                providerOf(mock(CoachingAuthorityQuery.class)),
                providerOf(profileUseCase),
                providerOf(goalUseCase),
                providerOf(inbodyQuery),
                providerOf(progressQuery),
                providerOf(planQuery),
                providerOf(calendarQuery),
                providerOf(nutritionQuery),
                Clock.fixed(now, ZoneOffset.UTC)
        );

        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 16), tc, "7 ngày từ ngày mai", "EXPLICIT_DAYS");

        // Preferences attempt to spoof studentId/coachingMode — must be ignored; equipment missing -> NEEDS_INPUT
        WorkflowRangeContextEnvelope envelope = builder.build(new BuildRangeContextRequest(
                studentId, "STUDENT", studentId, "PLAN_RANGE_CREATE", tc, period,
                Map.of("studentId", UUID.randomUUID().toString(), "coachingMode", "HUMAN_COACH"),
                true
        ));

        assertThat(envelope.readiness()).isEqualTo(ReadinessStatus.NEEDS_INPUT);
        assertThat(envelope.studentId()).isEqualTo(studentId);
        assertThat(envelope.coachingMode()).isEqualTo("SELF_DIRECTED");
        assertThat(envelope.goal().availability()).isEqualTo(SectionAvailability.UNAVAILABLE);
        assertThat(envelope.preferences().equipmentStatus()).isEqualTo(EquipmentStatus.UNKNOWN);
        assertThat(envelope.preferences().daysPerWeekSource()).isEqualTo(ValueSource.DOMAIN_PROFILE);
        assertThat(envelope.nutrition().availability()).isEqualTo(SectionAvailability.UNAVAILABLE);
        assertThat(envelope.nutrition().targets()).isEmpty();
        assertThat(envelope.clarifications()).extracting("field")
                .containsExactlyInAnyOrder("equipment", "fitnessGoal");

        ModelFacingRangeContext modelContext = envelope.toModelContext();
        String json = new ObjectMapper().writeValueAsString(modelContext);
        assertThat(json).doesNotContain(studentId.toString());
        assertThat(json).doesNotContain(secretReportId.toString());
        assertThat(modelContext.consistencyNote()).isEqualTo(WorkflowRangeContextBuilder.CONSISTENCY_NOTE);
    }

    @Test
    void distinguishesDomainQueryErrorFromUnavailableData() {
        UUID studentId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-08T10:00:00Z");

        CurrentCoachingContextQuery coachingCtx = mock(CurrentCoachingContextQuery.class);
        when(coachingCtx.findEffectiveContext(studentId, false)).thenReturn(Optional.empty());
        F02ContextBuilder f02 = new F02ContextBuilder(
                coachingCtx, providerOf(null), providerOf(null), providerOf(null),
                providerOf(null), providerOf(null), Clock.fixed(now, ZoneOffset.UTC));

        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        GetStudentProfileUseCase profileUseCase = mock(GetStudentProfileUseCase.class);
        when(profileUseCase.getStudentProfile(studentId)).thenReturn(new StudentProfile(
                studentId, null, null, TrainingExperienceLevel.BEGINNER, BigDecimal.ZERO,
                3, 45, now, now, now));

        GetCurrentFitnessGoalUseCase goalUseCase = mock(GetCurrentFitnessGoalUseCase.class);
        when(goalUseCase.getCurrentFitnessGoal(studentId, false)).thenThrow(new RuntimeException("DB timeout"));

        ProgressEngineQuery progressQuery = mock(ProgressEngineQuery.class);
        when(progressQuery.query(any(), any(), any(LocalDate.class), any(LocalDate.class), any(), any()))
                .thenReturn(new ProgressSnapshot(
                        studentId, studentId, LocalDate.of(2026, 11, 11), LocalDate.of(2026, 12, 8),
                        ZoneId.of("Asia/Ho_Chi_Minh"), now,
                        new WorkoutProgressSection(SourceAvailability.NO_DATA, null, null, List.of(), List.of(), null, null),
                        new MeasurementProgressSection(SourceAvailability.NO_DATA, null, List.of(), List.of(), null, null),
                        new ContinuitySignal(ContinuityState.CONFIRMED_NEW, null, null, null, List.of(), "confirmed new"),
                        new HistoricalLimitsSummary(false, false, false, null),
                        "pe-wm"));

        WorkoutPlanQueryUseCase planQuery = mock(WorkoutPlanQueryUseCase.class);
        when(planQuery.findActive(studentId, studentId)).thenReturn(Optional.empty());

        WorkoutScheduleCalendarQuery calendarQuery = mock(WorkoutScheduleCalendarQuery.class);
        when(calendarQuery.listMine(eq(studentId), any(), any(), eq(0), eq(100)))
                .thenReturn(new WorkoutScheduleCalendarQuery.Page(List.of(), 0, 100, 0, 0));

        WorkflowRangeContextBuilder builder = new WorkflowRangeContextBuilder(
                f02,
                providerOf(accountStatus),
                providerOf(mock(UserRoleQuery.class)),
                providerOf(mock(CoachingAuthorityQuery.class)),
                providerOf(profileUseCase),
                providerOf(goalUseCase),
                providerOf(null),
                providerOf(progressQuery),
                providerOf(planQuery),
                providerOf(calendarQuery),
                providerOf(null),
                Clock.fixed(now, ZoneOffset.UTC)
        );

        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 16), tc, "7 ngày từ ngày mai", "EXPLICIT_DAYS");

        WorkflowRangeContextEnvelope envelope = builder.build(new BuildRangeContextRequest(
                studentId, "STUDENT", studentId, "PLAN_RANGE_CREATE", tc, period,
                Map.of("bodyweightOnly", true), false));

        assertThat(envelope.readiness()).isEqualTo(ReadinessStatus.ERROR);
        assertThat(envelope.goal().availability()).isEqualTo(SectionAvailability.ERROR);
        assertThat(envelope.errors()).anyMatch(e -> "fitnessGoal".equals(e.section()) && "QUERY_FAILED".equals(e.reasonCode()));
    }

    @Test
    void separatesEquipmentAllowBodyweightConflictAndReadsMeasurementIndependentlyWithDedupAndConflictRules() {
        UUID studentId = UUID.randomUUID();
        Instant now = Instant.parse("2026-12-08T10:00:00Z");

        CurrentCoachingContextQuery coachingCtx = mock(CurrentCoachingContextQuery.class);
        when(coachingCtx.findEffectiveContext(studentId, false)).thenReturn(Optional.empty());
        F02ContextBuilder f02 = new F02ContextBuilder(
                coachingCtx, providerOf(null), providerOf(null), providerOf(null),
                providerOf(null), providerOf(null), Clock.fixed(now, ZoneOffset.UTC));

        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        GetStudentProfileUseCase profileUseCase = mock(GetStudentProfileUseCase.class);
        when(profileUseCase.getStudentProfile(studentId)).thenReturn(new StudentProfile(
                studentId, null, null, TrainingExperienceLevel.INTERMEDIATE, BigDecimal.valueOf(10),
                4, 60, now, now, now));

        GetCurrentFitnessGoalUseCase goalUseCase = mock(GetCurrentFitnessGoalUseCase.class);
        UUID goalId = UUID.randomUUID();
        FitnessGoalVersion gv = mock(FitnessGoalVersion.class);
        when(gv.versionNumber()).thenReturn(1);
        when(goalUseCase.getCurrentFitnessGoal(studentId, false)).thenReturn(Optional.of(
                new FitnessGoal(goalId, studentId, "Fat loss", GoalStatus.ACTIVE,
                        studentId, now, null, null, null, null, now, now, gv)));

        ProgressEngineQuery progressQuery = mock(ProgressEngineQuery.class);
        when(progressQuery.query(any(), any(), any(LocalDate.class), any(LocalDate.class), any(), any()))
                .thenReturn(new ProgressSnapshot(
                        studentId, studentId, LocalDate.of(2026, 11, 11), LocalDate.of(2026, 12, 8),
                        ZoneId.of("Asia/Ho_Chi_Minh"), now,
                        new WorkoutProgressSection(SourceAvailability.NO_DATA, null, null, List.of(), List.of(), null, null),
                        new MeasurementProgressSection(SourceAvailability.NO_DATA, null, List.of(), List.of(), null, null),
                        new ContinuitySignal(ContinuityState.UNKNOWN_HISTORY, null, null, null, List.of(), "no history"),
                        new HistoricalLimitsSummary(false, false, false, null),
                        "pe-wm"));

        WorkoutPlanQueryUseCase planQuery = mock(WorkoutPlanQueryUseCase.class);
        when(planQuery.findActive(studentId, studentId)).thenReturn(Optional.empty());
        WorkoutScheduleCalendarQuery calendarQuery = mock(WorkoutScheduleCalendarQuery.class);
        when(calendarQuery.listMine(eq(studentId), any(), any(), eq(0), eq(100)))
                .thenReturn(new WorkoutScheduleCalendarQuery.Page(List.of(), 0, 100, 0, 0));

        UUID measWeightId = UUID.randomUUID();
        UUID measBmiId = UUID.randomUUID();
        UUID reportId = UUID.randomUUID();
        MeasurementProgressQuery measQuery = mock(MeasurementProgressQuery.class);
        when(measQuery.query(eq(studentId), eq(studentId), any(java.util.Set.class), any(), any(), any(), any()))
                .thenReturn(new MeasurementProgressSnapshot(
                        studentId, LocalDate.of(2025, 12, 9), LocalDate.of(2026, 12, 8),
                        ZoneId.of("Asia/Ho_Chi_Minh"), now,
                        new MeasurementSummary(2, 2, 1, false, null, null, false, "OK"),
                        List.of(
                                new MeasurementObservationFact(measWeightId, studentId, 1, "WEIGHT", "Weight",
                                        Instant.parse("2026-12-07T08:00:00Z"), LocalDate.of(2026, 12, 7),
                                        BigDecimal.valueOf(70.5), null, null, (short) 1, "KG", "kg",
                                        null, (short) 1, "MANUAL_STUDENT", "Manual", "MANUAL", (short) 1, "SCALE", "Scale",
                                        studentId, null, reportId + ":weightKg", null, null, "VALID", null, now, "NONE"),
                                new MeasurementObservationFact(measBmiId, studentId, 2, "BMI", "BMI",
                                        Instant.parse("2026-12-06T08:00:00Z"), LocalDate.of(2026, 12, 6),
                                        BigDecimal.valueOf(22.5), null, null, (short) 2, "SCORE", "",
                                        null, (short) 1, "MANUAL_STUDENT", "Manual", "MANUAL", (short) 1, "SCALE", "Scale",
                                        studentId, null, reportId + ":bmi-fake-prefix", null, null, "VALID", null, now, "NONE")
                        ),
                        "meas-wm-1"));

        InbodyReportContextQuery inbodyQuery = mock(InbodyReportContextQuery.class);
        when(inbodyQuery.queryLatestMeasuredContext(eq(studentId), eq(studentId), any(), any()))
                .thenReturn(new InbodyContextSnapshot(
                        studentId, now, ZoneId.of("Asia/Ho_Chi_Minh"),
                        true, reportId, 1L, now, Instant.parse("2026-12-06T09:00:00Z"), "2026-12-06T09:00", "MINUTE",
                        "AI_CONFIRMED", "InBody 270", "INBODY", "INBODY_BIA", Map.of(),
                        List.of(
                                new InbodyMetricContext("WEIGHT", "weightKg", BigDecimal.valueOf(70.5), "KG",
                                        "AVAILABLE", "VALID", 1L, "UNCLASSIFIED", 14, "AI_CONFIRMED", false, null, measWeightId),
                                new InbodyMetricContext("BMI", "bmi", BigDecimal.valueOf(24.0), "SCORE",
                                        "AVAILABLE", "VALID", 2L, "UNCLASSIFIED", 14, "AI_CONFIRMED", true, "Differs same day", null)
                        ),
                        List.of(new InbodyConflictNote("BMI", "MEASUREMENT_DIFFERS_SAME_DAY", measBmiId,
                                Instant.parse("2026-12-06T08:00:00Z"), BigDecimal.valueOf(22.5), BigDecimal.valueOf(24.0))),
                        List.of(), "OK", "inbody-wm"));

        WorkflowRangeContextBuilder builder = new WorkflowRangeContextBuilder(
                f02, providerOf(accountStatus), providerOf(mock(UserRoleQuery.class)),
                providerOf(mock(CoachingAuthorityQuery.class)), providerOf(profileUseCase),
                providerOf(goalUseCase), providerOf(inbodyQuery), providerOf(progressQuery),
                providerOf(planQuery), providerOf(calendarQuery), providerOf(null),
                Clock.fixed(now, ZoneOffset.UTC));
        builder.setMeasurementProgressQueryProvider(providerOf(measQuery));

        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 16), tc, "7 ngày từ ngày mai", "EXPLICIT_DAYS");

        // 1. allowBodyweight=true alone -> UNKNOWN (NOT BODYWEIGHT_ONLY)
        var allowBwOnly = builder.build(new BuildRangeContextRequest(
                studentId, "STUDENT", studentId, "PLAN_RANGE_CREATE", tc, period,
                Map.of("allowBodyweight", true), false));
        assertThat(allowBwOnly.readiness()).isEqualTo(ReadinessStatus.NEEDS_INPUT);
        assertThat(allowBwOnly.preferences().equipmentStatus()).isEqualTo(EquipmentStatus.UNKNOWN);
        assertThat(allowBwOnly.preferences().allowBodyweight()).isTrue();
        assertThat(allowBwOnly.bodyMetrics().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(allowBwOnly.bodyMetrics().usableMetrics()).hasSize(1);
        assertThat(allowBwOnly.bodyMetrics().usableMetrics().getFirst().metricCode()).isEqualTo("WEIGHT");
        assertThat(allowBwOnly.bodyMetrics().reviewNeededMetrics()).hasSize(1);
        assertThat(allowBwOnly.bodyMetrics().reviewNeededMetrics().getFirst().qualityStatus()).isEqualTo("CONFLICT");

        // 2. equipment + allowBodyweight=true -> EXPLICIT keeping equipment and allowBodyweight=true
        var explicitPlusBw = builder.build(new BuildRangeContextRequest(
                studentId, "STUDENT", studentId, "PLAN_RANGE_CREATE", tc, period,
                Map.of("equipment", List.of("Dumbbell"), "allowBodyweight", true), false));
        assertThat(explicitPlusBw.readiness()).isEqualTo(ReadinessStatus.READY);
        assertThat(explicitPlusBw.preferences().equipmentStatus()).isEqualTo(EquipmentStatus.EXPLICIT);
        assertThat(explicitPlusBw.preferences().equipment()).containsExactly("DUMBBELL");
        assertThat(explicitPlusBw.preferences().allowBodyweight()).isTrue();

        // 3. Conflicting bodyweightOnly=true + equipment=[DUMBBELL] -> CONFLICT
        var conflict = builder.build(new BuildRangeContextRequest(
                studentId, "STUDENT", studentId, "PLAN_RANGE_CREATE", tc, period,
                Map.of("equipment", List.of("DUMBBELL"), "bodyweightOnly", true), false));
        assertThat(conflict.readiness()).isEqualTo(ReadinessStatus.NEEDS_INPUT);
        assertThat(conflict.preferences().equipmentStatus()).isEqualTo(EquipmentStatus.CONFLICT);
        assertThat(conflict.clarifications()).anyMatch(c -> "EQUIPMENT_CONFLICT".equals(c.reasonCode()));
    }
}
