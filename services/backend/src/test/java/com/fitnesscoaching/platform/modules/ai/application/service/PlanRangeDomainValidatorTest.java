package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeGenerationService.ImageExerciseConstraintInput;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.PlanRangeValidationReport;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BodyMetricsSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.CurrentPlanSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.FutureScheduleSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.LimitationsStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.PreferencesSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionError;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.TrainingContinuitySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.CatalogOption;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseEquipment;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseMuscle;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import org.springframework.dao.DataAccessResourceFailureException;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PlanRangeDomainValidatorTest {
    @Test
    void v24DecemberReplayAndUncertainTimes() {
        var old = java.time.LocalTime.of(7, 0);
        for (var times : List.of("06:00 06:14 06:20 06:27 06:33 06:39",
                "06:00 06:14 06:20 06:26 06:33 06:39", "06:00 06:14 06:21 06:27 06:33 06:40")) {
            var items = java.util.Arrays.stream(times.split(" ")).map(t -> Map.of("time",t)).toList();
            var day = Map.of("estimatedDurationMinutes",times.endsWith("40") ? 51 : 50);
            assertThat(PlanRangeDomainValidator.endsBeforeExisting(day,items,old)).isTrue();
            assertThat(PlanRangeDomainValidator.endsBeforeExisting(day,items,null)).isFalse();
            assertThat(PlanRangeDomainValidator.endsBeforeExisting(day,items,old.minusMinutes(15))).isFalse();
            assertThat(PlanRangeDomainValidator.endsBeforeExisting(day,List.of(Map.of()),old)).isFalse();
            assertThat(PlanRangeDomainValidator.endsBeforeExisting(Map.of("estimatedDurationMinutes",60),items,old)).isTrue();
        }
    }


    private static final Instant FIXED_NOW = Instant.parse("2026-12-08T10:00:00Z");
    private static final Clock FIXED_CLOCK = Clock.fixed(FIXED_NOW, ZoneOffset.UTC);

    private static <T> ObjectProvider<T> providerOf(T bean) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (bean != null) {
            bf.addBean("bean", bean);
        }
        @SuppressWarnings("unchecked")
        Class<T> clazz = bean != null ? (Class<T>) bean.getClass() : (Class<T>) Object.class;
        return bf.getBeanProvider(clazz);
    }

    private static WorkflowRangeContextEnvelope envelope(
            LocalDate startDate,
            LocalDate endExclusive,
            String coachingMode,
            boolean authorized,
            String experienceLevel,
            Integer daysPerWeek,
            Integer sessionMinutes,
            List<String> equipment,
            EquipmentStatus equipmentStatus,
            Boolean bodyweightOnly,
            Boolean allowBodyweight,
            List<String> limitations,
            LimitationsStatus limitationsStatus,
            String continuityState,
            List<LocalDate> scheduledDates,
            Map<String, Object> sourceVersions
    ) {
        AgentTimeContext tc = new AgentTimeContext(
                FIXED_NOW, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY", FIXED_NOW);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                startDate, endExclusive, tc, "range", "EXPLICIT_DAYS");
        return new WorkflowRangeContextEnvelope(
                UUID.randomUUID(), "STUDENT", UUID.randomUUID(), null, coachingMode, null, authorized,
                "PLAN_RANGE_CREATE", tc, period, ReadinessStatus.READY,
                new BodyMetricsSection(SectionAvailability.UNAVAILABLE, null, null, List.of(), null, "UNCLASSIFIED", null,
                        List.of(), List.of(), List.of(), List.of(), null, "NONE"),
                new TrainingContinuitySection(SectionAvailability.AVAILABLE, continuityState, 2,
                        BigDecimal.valueOf(0.8), BigDecimal.valueOf(0.8), 4, 5, 1, 0,
                        BigDecimal.valueOf(1200), List.of(), "wm-1", "OK"),
                new CurrentPlanSection(SectionAvailability.UNAVAILABLE, null, null, null, null, "NONE"),
                new FutureScheduleSection(SectionAvailability.AVAILABLE, startDate, endExclusive,
                        scheduledDates.size(), scheduledDates, 0, "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS", "OK"),
                new PreferencesSection(experienceLevel, ValueSource.DOMAIN_PROFILE,
                        daysPerWeek, ValueSource.DOMAIN_PROFILE,
                        sessionMinutes, ValueSource.DOMAIN_PROFILE,
                        equipment, equipmentStatus, ValueSource.REQUEST_PROVIDED,
                        bodyweightOnly, allowBodyweight,
                        limitations, limitationsStatus, ValueSource.REQUEST_PROVIDED),
                new NutritionSection(SectionAvailability.NOT_REQUESTED, null, null, null, null, null, null,
                        List.of(), "NOT_REQUESTED", null, null, null, "NOT_REQUESTED"),
                List.of(), List.of(), List.of(), List.of(),
                sourceVersions, Map.of(), WorkflowRangeContextBuilder.CONSISTENCY_NOTE, FIXED_NOW
        );
    }

    private static ExerciseCatalogDetail catalogDetail(
            UUID exId, UUID varId, String name, String difficulty,
            List<ExerciseEquipment> equipment, List<ExerciseMuscle> muscles
    ) {
        return new ExerciseCatalogDetail(
                exId, "code-" + exId, name, new CatalogOption("STRENGTH", "Strength"),
                "Desc", "Instr", difficulty, "SQUAT", false,
                List.of(new ExerciseVariation(varId, "var-" + varId, "Default Var", null, null,
                        difficulty, true, muscles, equipment, List.of())),
                List.of(), List.of(), false
        );
    }

    private static Map<String, Object> validDay(String date, boolean rest, Integer durationMin, List<Map<String, Object>> exercises) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("date", date);
        m.put("isRestDay", rest);
        if (durationMin != null) {
            m.put("estimatedDurationMinutes", durationMin);
        }
        m.put("exercises", exercises);
        return m;
    }

    private static Map<String, Object> catalogExercise(UUID exId, UUID varId, int seq, int sets, String kind, int count, int rest) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("sequenceNumber", seq);
        m.put("source", "CATALOG");
        m.put("catalogExerciseId", exId.toString());
        m.put("catalogVariationId", varId.toString());
        m.put("sets", sets);
        m.put("kind", kind);
        m.put("count", count);
        m.put("restSeconds", rest);
        return m;
    }

    @Test
    void checksPhaseDurationWhenEditingSets() {
        UUID id = UUID.randomUUID(), variation = UUID.randomUUID();
        var catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(id)).thenReturn(catalogDetail(id, variation, "Squat", "BEGINNER",
                List.of(new ExerciseEquipment("DUMBBELL","Dumbbell","REQUIRED")),
                List.of(new ExerciseMuscle("QUADS", "Quads", "PRIMARY"))));
        var validator = new PlanRangeDomainValidator(providerOf(catalog), FIXED_CLOCK);
        var date = LocalDate.of(2026,12,25);
        var env = envelope(date,date.plusDays(1),"SELF_DIRECTED",true,"BEGINNER",1,60,
                List.of("DUMBBELL"), EquipmentStatus.EXPLICIT,false,true,List.of(),
                LimitationsStatus.NONE_REPORTED,"RECENT_ACTIVITY_OBSERVED",List.of(),Map.of("activePlanVersion",1));
        List<Map<String,Object>> rows = new java.util.ArrayList<>();
        for (int i=1;i<=6;i++) rows.add(new LinkedHashMap<>(catalogExercise(id, variation, i, 3, "REPS", 12, 105)));
        rows.getFirst().put("notes", "Trước bài đầu, khởi động 8 phút: đi bộ nhẹ 5 phút, vận động khớp nhẹ trong tầm thoải mái 3 phút.");
        rows.getLast().put("notes", "Sau bài cuối, thả lỏng 5 phút: đi bộ chậm 3 phút, thở đều 2 phút.");
        Map<String,Object> days = Map.of(date.toString(),validDay(date.toString(),false,50,rows));
        assertThat(validator.validate(env,days,List.of(),Map.of(),Map.of("activePlanVersion",1)).findings())
                .noneMatch(f -> "WF22_PHASE_DURATION_INVALID".equals(f.reasonCode()));
        rows.getFirst().put("sets", 2);
        assertThat(validator.validate(env,days,List.of(),Map.of(),Map.of("activePlanVersion",1)).findings())
                .anyMatch(f -> "WF22_PHASE_DURATION_INVALID".equals(f.reasonCode()));
    }

    @Test
    void validatesRange10DaysAndCrossYearAndFebLeapYearWithoutRoundingToFullWeeks() {
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(exId)).thenReturn(catalogDetail(
                exId, varId, "Goblet Squat", "BEGINNER",
                List.of(
                        new ExerciseEquipment("DUMBBELL", "Dumbbell", "REQUIRED"),
                        new ExerciseEquipment("BENCH", "Bench", "OPTIONAL")
                ),
                List.of(new ExerciseMuscle("QUADS", "Quads", "PRIMARY"))
        ));

        PlanRangeDomainValidator validator = new PlanRangeDomainValidator(providerOf(catalog), FIXED_CLOCK);

        // 10 days cross-year: 2026-12-25 to 2027-01-04 (includes 2026-12-31)
        LocalDate start = LocalDate.of(2026, 12, 25);
        LocalDate endExcl = LocalDate.of(2027, 1, 4);
        Map<String, Object> days = new LinkedHashMap<>();
        for (int i = 0; i < 10; i++) {
            LocalDate d = start.plusDays(i);
            boolean workout = (i == 0 || i == 2 || i == 4 || i == 7); // 3 in week 1, 1 in 3-day remainder
            days.put(d.toString(), validDay(d.toString(), !workout, workout ? 40 : null,
                    workout ? List.of(catalogExercise(exId, varId, 1, 3, "REPS", 10, 60)) : List.of()));
        }

        var env = envelope(start, endExcl, "SELF_DIRECTED", true, "BEGINNER", 3, 45,
                List.of("DUMBBELL"), EquipmentStatus.EXPLICIT, false, true,
                List.of(), LimitationsStatus.NONE_REPORTED, "RECENT_ACTIVITY_OBSERVED", List.of(), Map.of("activePlanVersion", 1));

        PlanRangeValidationReport report = validator.validate(env, days, List.of(), Map.of(), Map.of("activePlanVersion", 1));
        assertThat(report.status()).isEqualTo(ValidationOutcomeStatus.PASSED);
        assertThat(report.passed()).isTrue();
        assertThat(report.medicalClearanceDisclaimer()).contains("NOT medical clearance");
        assertThat(report.findings()).anyMatch(f -> "WF22_PARTIAL_WEEK_PROPORTIONAL_CHECK".equals(f.reasonCode()));

        // Feb leap year 2028-02-01..2028-03-01 (29 days)
        LocalDate febStart = LocalDate.of(2028, 2, 1);
        LocalDate febEnd = LocalDate.of(2028, 3, 1);
        Map<String, Object> febDays = new LinkedHashMap<>();
        for (LocalDate d = febStart; d.isBefore(febEnd); d = d.plusDays(1)) {
            boolean workout = d.getDayOfMonth() % 3 == 1;
            febDays.put(d.toString(), validDay(d.toString(), !workout, workout ? 35 : null,
                    workout ? List.of(catalogExercise(exId, varId, 1, 3, "REPS", 10, 60)) : List.of()));
        }
        var febEnv = envelope(febStart, febEnd, "SELF_DIRECTED", true, "BEGINNER", 3, 45,
                List.of("DUMBBELL"), EquipmentStatus.EXPLICIT, false, true,
                List.of(), LimitationsStatus.NONE_REPORTED, "RECENT_ACTIVITY_OBSERVED", List.of(), Map.of());
        var febReport = validator.validate(febEnv, febDays, List.of(), Map.of(), null);
        assertThat(febReport.status()).isEqualTo(ValidationOutcomeStatus.PASSED);
    }

    @Test
    void blocksMissingOutOfRangeRestWithExercisesAndEmptyWorkoutDays() {
        PlanRangeDomainValidator validator = new PlanRangeDomainValidator(providerOf(null), FIXED_CLOCK);
        LocalDate start = LocalDate.of(2026, 12, 9);
        LocalDate endExcl = LocalDate.of(2026, 12, 12); // 3 days

        Map<String, Object> days = new LinkedHashMap<>();
        days.put("2026-12-09", validDay("2026-12-09", true, null, List.of(Map.of("sets", 3)))); // rest with ex
        days.put("2026-12-10", validDay("2026-12-10", false, 30, List.of())); // workout empty
        days.put("2026-12-15", validDay("2026-12-15", true, null, List.of())); // out of range (missing 12-11)

        var env = envelope(start, endExcl, "SELF_DIRECTED", true, "BEGINNER", 3, 45,
                List.of(), EquipmentStatus.BODYWEIGHT_ONLY, true, true,
                List.of(), LimitationsStatus.NONE_REPORTED, "RECENT_ACTIVITY_OBSERVED", List.of(), Map.of());

        var report = validator.validate(env, days, List.of(), Map.of(), null);
        assertThat(report.status()).isEqualTo(ValidationOutcomeStatus.BLOCKED);
        assertThat(report.passed()).isFalse();
        assertThat(report.findings()).extracting("reasonCode").contains(
                "WF22_REST_DAY_HAS_EXERCISES",
                "WF22_WORKOUT_DAY_EMPTY",
                "WF22_OUT_OF_RANGE_DAY",
                "WF22_MISSING_DAY"
        );
    }

    @Test
    void enforcesEquipmentRequiredOptionalAlternativeAndDifficultyAndSupervision() {
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(exId)).thenReturn(catalogDetail(
                exId, varId, "Barbell Squat", "ADVANCED",
                List.of(
                        new ExerciseEquipment("BARBELL", "Barbell", "REQUIRED"),
                        new ExerciseEquipment("SQUAT_RACK", "Rack", "ALTERNATIVE"),
                        new ExerciseEquipment("BELT", "Belt", "OPTIONAL")
                ),
                List.of(new ExerciseMuscle("QUADS", "Quads", "PRIMARY"))
        ));

        PlanRangeDomainValidator validator = new PlanRangeDomainValidator(providerOf(catalog), FIXED_CLOCK);
        LocalDate start = LocalDate.of(2026, 12, 9);
        LocalDate endExcl = LocalDate.of(2026, 12, 10);
        Map<String, Object> ex = catalogExercise(exId, varId, 1, 3, "REPS", 8, 90);
        ex.put("supervision", "COACH_REQUIRED");
        Map<String, Object> days = Map.of("2026-12-09", validDay("2026-12-09", false, 40, List.of(ex)));

        var env = envelope(start, endExcl, "SELF_DIRECTED", true, "BEGINNER", 3, 45,
                List.of("DUMBBELL"), EquipmentStatus.EXPLICIT, false, true,
                List.of(), LimitationsStatus.NONE_REPORTED, "RECENT_ACTIVITY_OBSERVED", List.of(), Map.of());

        var report = validator.validate(env, days, List.of(), Map.of(), null);
        assertThat(report.status()).isEqualTo(ValidationOutcomeStatus.BLOCKED);
        assertThat(report.findings()).extracting("reasonCode").contains(
                "WF22_COACH_REQUIRED_IN_SELF_DIRECTED",
                "WF22_MISSING_REQUIRED_EQUIPMENT",
                "WF22_MISSING_ALTERNATIVE_EQUIPMENT",
                "WF22_DIFFICULTY_EXCEEDS_BEGINNER"
        );
    }

    @Test
    void distinguishesCatalogInactiveVsQueryErrorAndCustomUnverifiedMetadata() {
        UUID inactiveExId = UUID.randomUUID();
        UUID errorExId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(inactiveExId)).thenThrow(new ExerciseNotFoundException("Not found"));
        when(catalog.getDetail(errorExId)).thenThrow(new DataAccessResourceFailureException("DB down"));

        PlanRangeDomainValidator validator = new PlanRangeDomainValidator(providerOf(catalog), FIXED_CLOCK);
        LocalDate start = LocalDate.of(2026, 12, 9);
        LocalDate endExcl = LocalDate.of(2026, 12, 10);

        // 1. Inactive catalog -> BLOCKED
        var env = envelope(start, endExcl, "SELF_DIRECTED", true, "BEGINNER", 3, 45,
                List.of(), EquipmentStatus.BODYWEIGHT_ONLY, true, true,
                List.of(), LimitationsStatus.NONE_REPORTED, "RECENT_ACTIVITY_OBSERVED", List.of(), Map.of());
        var inactiveReport = validator.validate(env,
                Map.of("2026-12-09", validDay("2026-12-09", false, 30,
                        List.of(catalogExercise(inactiveExId, varId, 1, 3, "REPS", 10, 60)))),
                List.of(), Map.of(), null);
        assertThat(inactiveReport.status()).isEqualTo(ValidationOutcomeStatus.BLOCKED);
        assertThat(inactiveReport.findings()).extracting("reasonCode").contains("WF22_EXERCISE_INACTIVE_OR_NOT_FOUND");

        // 2. Catalog query failure -> ERROR (never PASS)
        var errorReport = validator.validate(env,
                Map.of("2026-12-09", validDay("2026-12-09", false, 30,
                        List.of(catalogExercise(errorExId, varId, 1, 3, "REPS", 10, 60)))),
                List.of(), Map.of(), null);
        assertThat(errorReport.status()).isEqualTo(ValidationOutcomeStatus.ERROR);
        assertThat(errorReport.findings()).extracting("reasonCode").contains("WF22_CATALOG_QUERY_FAILED");

        // 3. Confirmed CUSTOM without metadata -> NEEDS_INPUT + unverifiedChecks
        Map<String, Object> customEx = new LinkedHashMap<>();
        customEx.put("sequenceNumber", 1);
        customEx.put("source", "CUSTOM");
        customEx.put("displayName", "Custom Band Pull");
        customEx.put("confirmationState", "USER_CONFIRMED_CUSTOM");
        customEx.put("sets", 3);
        customEx.put("kind", "REPS");
        customEx.put("count", 15);
        customEx.put("restSeconds", 45);
        var customReport = validator.validate(env,
                Map.of("2026-12-09", validDay("2026-12-09", false, 25, List.of(customEx))),
                List.of(), Map.of(), null);
        assertThat(customReport.status()).isEqualTo(ValidationOutcomeStatus.NEEDS_INPUT);
        assertThat(customReport.unverifiedChecks()).contains("CUSTOM_EXERCISE_EQUIPMENT_DIFFICULTY");
        assertThat(customReport.findings()).extracting("reasonCode").contains("WF22_CUSTOM_METADATA_UNVERIFIED");
    }

    @Test
    void enforcesRepsVsDurationThresholdsLoadUnitsMissingDurationProlongedInactivityAndImageConstraints() {
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        UUID otherVarId = UUID.randomUUID();
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(exId)).thenReturn(catalogDetail(
                exId, varId, "Plank", "BEGINNER",
                List.of(), List.of(new ExerciseMuscle("CORE", "Core", "PRIMARY"))
        ));

        PlanRangeDomainValidator validator = new PlanRangeDomainValidator(providerOf(catalog), FIXED_CLOCK);
        LocalDate start = LocalDate.of(2026, 12, 9);
        LocalDate endExcl = LocalDate.of(2026, 12, 16); // 7 days

        // Prolonged inactivity with 4 workout days (>3), 4 sets (>3), reps=250 (>200), bare load "20", missing duration, dropped image constraint
        Map<String, Object> badEx = catalogExercise(exId, varId, 1, 4, "REPS", 250, 60);
        badEx.put("load", "20");

        Map<String, Object> days = new LinkedHashMap<>();
        for (int i = 0; i < 7; i++) {
            LocalDate d = start.plusDays(i);
            boolean workout = i < 4;
            days.put(d.toString(), validDay(d.toString(), !workout, null, workout ? List.of(badEx) : List.of()));
        }

        var env = envelope(start, endExcl, "SELF_DIRECTED", true, "BEGINNER", 4, 45,
                List.of(), EquipmentStatus.BODYWEIGHT_ONLY, true, true,
                List.of("Đau lưng nhẹ"), LimitationsStatus.EXPLICIT,
                "PROLONGED_INACTIVITY", List.of(LocalDate.of(2026, 12, 9)), Map.of("activePlanVersion", 1));

        List<ImageExerciseConstraintInput> imgConstraints = List.of(
                new ImageExerciseConstraintInput("Plank", "CATALOG", exId, otherVarId, true,
                        "MATCHED", LocalDate.of(2026, 12, 10), null, null, List.of(), null)
        );

        var report = validator.validate(env, days, imgConstraints, Map.of(), Map.of("activePlanVersion", 2));
        assertThat(report.status()).isEqualTo(ValidationOutcomeStatus.BLOCKED);
        assertThat(report.findings()).extracting("reasonCode").contains(
                "WF22_SOURCE_VERSION_DRIFT",
                "WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN",
                "WF22_INVALID_REPS_COUNT",
                "WF22_LOAD_UNIT_AMBIGUOUS",
                "WF22_MISSING_DURATION_EVIDENCE",
                "WF22_PROLONGED_INACTIVITY_FREQUENCY_EXCEEDED",
                "WF22_PROLONGED_INACTIVITY_VOLUME_EXCEEDED",
                "WF22_PROLONGED_INACTIVITY_GUIDANCE_REQUIRED",
                "WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW",
                "WF22_IMAGE_CONSTRAINT_NOT_SATISFIED"
        );
    }
}
