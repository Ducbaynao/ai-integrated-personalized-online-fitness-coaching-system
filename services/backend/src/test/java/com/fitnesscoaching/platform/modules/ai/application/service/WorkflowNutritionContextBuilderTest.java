package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.AllergyStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.DietaryPreferenceStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.ActualIntakeCompletenessSummary;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.EffectiveTargetItem;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionAvailability;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery.NutritionContextSnapshot;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class WorkflowNutritionContextBuilderTest {

    private static <T> ObjectProvider<T> providerOf(Class<T> type, T bean) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (bean != null) {
            bf.addBean("bean", bean);
        }
        return bf.getBeanProvider(type);
    }

    private static AgentTimeContext timeContext() {
        Instant now = Instant.parse("2026-12-09T07:00:00Z");
        return new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 9), "WEDNESDAY", now);
    }

    @Test
    void ownerReadsValidTargetAndKeepsWfO02OpenWithNoPiiInModelContext() {
        UUID studentId = UUID.randomUUID();
        UUID nutritionGoalId = UUID.randomUUID();
        UUID targetVersionId = UUID.randomUUID();

        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        F02ContextBuilder f02 = mock(F02ContextBuilder.class);
        when(f02.resolveCoachingContext(studentId))
                .thenReturn(new F02ContextBuilder.CoachingContextDetails(null, "SELF_DIRECTED", null));

        NutritionContextQuery nutritionQuery = mock(NutritionContextQuery.class);
        when(nutritionQuery.queryContext(any(), any(), any(), any(), anyBoolean()))
                .thenReturn(new NutritionContextSnapshot(
                        NutritionAvailability.AVAILABLE, "OK",
                        nutritionGoalId, 2L, "ACTIVE", "FAT_LOSS", "Fat Loss",
                        targetVersionId, 3, LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31),
                        List.of(new EffectiveTargetItem(1, "CALORIES", "Calories", "kcal", "kcal", "DEFAULT", new BigDecimal("2100"))),
                        new ActualIntakeCompletenessSummary(
                                NutritionAvailability.AVAILABLE, LocalDate.of(2026, 12, 3), LocalDate.of(2026, 12, 9),
                                4, 3, 1, 3, "COMPLETE", "OK"),
                        "nutrition-goal:" + nutritionGoalId + ":v2:tv3",
                        timeContext().serverNow()
                ));

        WorkflowNutritionContextBuilder builder = new WorkflowNutritionContextBuilder(
                providerOf(NutritionContextQuery.class, nutritionQuery),
                providerOf(UserAccountStatusQuery.class, accountStatus),
                providerOf(F02ContextBuilder.class, f02),
                providerOf(WorkflowRangeContextBuilder.class, null)
        );

        var env = builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, true,
                Map.of("allergies", List.of("PEANUT"), "dietaryPreferences", List.of("HIGH_PROTEIN"))
        ));

        assertThat(env.readiness()).isEqualTo(ReadinessStatus.READY);
        assertThat(env.scopeCapabilities().wfO02DecisionStatus()).isEqualTo("DECIDED_L2");
        assertThat(env.scopeCapabilities().targetBasedSuggestionsEnabled()).isFalse();
        assertThat(env.scopeCapabilities().dailyMealPlanEnabled()).isFalse();
        assertThat(env.scopeCapabilities().newTargetProposalEnabled()).isFalse();

        assertThat(env.nutritionTarget().availability()).isEqualTo(SectionAvailability.AVAILABLE);
        assertThat(env.nutritionTarget().targetVersionNumber()).isEqualTo(3);
        assertThat(env.nutritionTarget().effectiveTargets()).hasSize(1);
        assertThat(env.dietaryProfile().allergyStatus()).isEqualTo(AllergyStatus.DECLARED);
        assertThat(env.dietaryProfile().allergySource()).isEqualTo(ValueSource.REQUEST_PROVIDED);
        assertThat(env.dietaryProfile().preferenceStatus()).isEqualTo(DietaryPreferenceStatus.DECLARED);

        String modelJson = env.toModelContext().toString();
        assertThat(modelJson).doesNotContain(studentId.toString());
        assertThat(modelJson).doesNotContain(nutritionGoalId.toString());
        assertThat(modelJson).doesNotContain(targetVersionId.toString());
    }

    @Test
    void missingTargetAndUnknownAllergiesStayUnavailableAndUnknownNeverZeroOrNoAllergy() {
        UUID studentId = UUID.randomUUID();
        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        F02ContextBuilder f02 = mock(F02ContextBuilder.class);
        when(f02.resolveCoachingContext(studentId))
                .thenReturn(new F02ContextBuilder.CoachingContextDetails(null, "SELF_DIRECTED", null));

        NutritionContextQuery nutritionQuery = mock(NutritionContextQuery.class);
        when(nutritionQuery.queryContext(any(), any(), any(), any(), anyBoolean()))
                .thenReturn(new NutritionContextSnapshot(
                        NutritionAvailability.UNAVAILABLE, "NO_ACTIVE_NUTRITION_GOAL",
                        null, null, null, null, null, null, null, null, null,
                        List.of(),
                        new ActualIntakeCompletenessSummary(
                                NutritionAvailability.UNAVAILABLE, LocalDate.of(2026, 12, 3), LocalDate.of(2026, 12, 9),
                                0, 0, 0, 7, "NOT_LOGGED", "NO_RECENT_FOOD_LOGS"),
                        null, timeContext().serverNow()
                ));

        WorkflowNutritionContextBuilder builder = new WorkflowNutritionContextBuilder(
                providerOf(NutritionContextQuery.class, nutritionQuery),
                providerOf(UserAccountStatusQuery.class, accountStatus),
                providerOf(F02ContextBuilder.class, f02),
                providerOf(WorkflowRangeContextBuilder.class, null)
        );

        var env = builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, true, Map.of()
        ));

        assertThat(env.readiness()).isEqualTo(ReadinessStatus.NEEDS_INPUT);
        assertThat(env.nutritionTarget().availability()).isEqualTo(SectionAvailability.UNAVAILABLE);
        assertThat(env.nutritionTarget().effectiveTargets()).isEmpty();
        assertThat(env.dietaryProfile().allergyStatus()).isEqualTo(AllergyStatus.UNKNOWN);
        assertThat(env.dietaryProfile().allergySource()).isEqualTo(ValueSource.UNKNOWN);
        assertThat(env.warnings()).contains("MISSING_EFFECTIVE_NUTRITION_TARGET", "ALLERGIES_UNKNOWN_DO_NOT_ASSUME_NONE");
    }

    @Test
    void blocksCrossStudentInactiveAccountSelfDirectedTrainerAndDistinguishesQueryError() {
        UUID studentId = UUID.randomUUID();
        UUID otherStudent = UUID.randomUUID();
        UUID trainerId = UUID.randomUUID();

        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(accountStatus.getAccountStatus(otherStudent)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        when(accountStatus.getAccountStatus(trainerId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        F02ContextBuilder f02 = mock(F02ContextBuilder.class);
        when(f02.resolveCoachingContext(studentId))
                .thenReturn(new F02ContextBuilder.CoachingContextDetails(null, "SELF_DIRECTED", null));

        NutritionContextQuery nutritionQuery = mock(NutritionContextQuery.class);
        when(nutritionQuery.queryContext(any(), any(), any(), any(), anyBoolean()))
                .thenThrow(new RuntimeException("DB timeout"));

        WorkflowNutritionContextBuilder builder = new WorkflowNutritionContextBuilder(
                providerOf(NutritionContextQuery.class, nutritionQuery),
                providerOf(UserAccountStatusQuery.class, accountStatus),
                providerOf(F02ContextBuilder.class, f02),
                providerOf(WorkflowRangeContextBuilder.class, null)
        );

        var cross = builder.build(new BuildNutritionContextRequest(
                otherStudent, "STUDENT", studentId, timeContext(), null, true, Map.of()));
        assertThat(cross.readiness()).isEqualTo(ReadinessStatus.RESTRICTED);
        assertThat(cross.nutritionTarget().availabilityReason()).isEqualTo("CROSS_STUDENT_DENIED");

        var selfDirectedTrainer = builder.build(new BuildNutritionContextRequest(
                trainerId, "TRAINER", studentId, timeContext(), null, true, Map.of()));
        assertThat(selfDirectedTrainer.readiness()).isEqualTo(ReadinessStatus.RESTRICTED);
        assertThat(selfDirectedTrainer.nutritionTarget().availabilityReason()).isEqualTo("NOT_IN_HUMAN_COACH_PERIOD");

        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.DELETED));
        var erased = builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, true, Map.of()));
        assertThat(erased.readiness()).isEqualTo(ReadinessStatus.RESTRICTED);
        assertThat(erased.nutritionTarget().availabilityReason()).isEqualTo("ACCOUNT_INACTIVE_OR_UNAVAILABLE");

        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));
        var err = builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, true, Map.of()));
        assertThat(err.readiness()).isEqualTo(ReadinessStatus.ERROR);
        assertThat(err.nutritionTarget().availability()).isEqualTo(SectionAvailability.ERROR);
    }

    @Test
    void enforcesStrictDietaryValidationSizeLimitsNormalizationAndConflictGuards() {
        UUID studentId = UUID.randomUUID();
        UserAccountStatusQuery accountStatus = mock(UserAccountStatusQuery.class);
        when(accountStatus.getAccountStatus(studentId)).thenReturn(Optional.of(AccountStatus.ACTIVE));

        F02ContextBuilder f02 = mock(F02ContextBuilder.class);
        when(f02.resolveCoachingContext(studentId))
                .thenReturn(new F02ContextBuilder.CoachingContextDetails(null, "SELF_DIRECTED", null));

        NutritionContextQuery nutritionQuery = mock(NutritionContextQuery.class);
        when(nutritionQuery.queryContext(any(), any(), any(), any(), anyBoolean()))
                .thenReturn(new NutritionContextSnapshot(
                        NutritionAvailability.UNAVAILABLE, "NO_ACTIVE_NUTRITION_GOAL",
                        null, null, null, null, null, null, null, null, null,
                        List.of(), null, null, timeContext().serverNow()));

        WorkflowNutritionContextBuilder builder = new WorkflowNutritionContextBuilder(
                providerOf(NutritionContextQuery.class, nutritionQuery),
                providerOf(UserAccountStatusQuery.class, accountStatus),
                providerOf(F02ContextBuilder.class, f02),
                providerOf(WorkflowRangeContextBuilder.class, null)
        );

        // 1. Wrong container type (string instead of list)
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("allergies", "PEANUT"))))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("list of strings");

        // 2. Non-string element (number / map / null / blank)
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("allergies", List.of(123)))))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("dietaryPreferences", List.of(Map.of("k", "v"))))))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("foodRestrictions", Arrays.asList("PORK", null)))))
                .isInstanceOf(AiWorkflowException.class);
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("allergies", List.of("   ")))))
                .isInstanceOf(AiWorkflowException.class);

        // 3. Wrong type for noAllergiesReported ("true" string instead of boolean)
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("noAllergiesReported", "true"))))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("boolean");

        // 4. Contradictory allergies + noAllergiesReported=true
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false,
                Map.of("allergies", List.of("PEANUT"), "noAllergiesReported", true))))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("Conflicting");

        // 5. Empty list [] without noAllergiesReported=true stays UNKNOWN
        var emptyArr = builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("allergies", List.of())));
        assertThat(emptyArr.dietaryProfile().allergyStatus()).isEqualTo(AllergyStatus.UNKNOWN);

        // 6. Exceeds item count / item length / total char budget -> fail closed (never silently drop)
        List<String> tooMany = new ArrayList<>();
        for (int i = 0; i < 21; i++) {
            tooMany.add("Item " + i);
        }
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("allergies", tooMany))))
                .isInstanceOf(AiWorkflowException.class);

        String tooLongItem = "A".repeat(81);
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("foodRestrictions", List.of(tooLongItem)))))
                .isInstanceOf(AiWorkflowException.class);

        // 20 items * 80 chars = 1600 > MAX_DIETARY_TOTAL_CHARS (1500) across lists
        List<String> bulkA = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            bulkA.add(("Allergy" + i + "_" + "X".repeat(70)).substring(0, 76));
        }
        assertThatThrownBy(() -> builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false, Map.of("allergies", bulkA))))
                .isInstanceOf(AiWorkflowException.class);

        // 7. Valid normalization + case-insensitive dedup preserves REQUEST_PROVIDED
        var normalized = builder.build(new BuildNutritionContextRequest(
                studentId, "STUDENT", studentId, timeContext(), null, false,
                Map.of("allergies", List.of("  Peanut   Butter ", "peanut butter", "Shellfish"))));
        assertThat(normalized.dietaryProfile().allergyStatus()).isEqualTo(AllergyStatus.DECLARED);
        assertThat(normalized.dietaryProfile().allergySource()).isEqualTo(ValueSource.REQUEST_PROVIDED);
        assertThat(normalized.dietaryProfile().allergies()).containsExactly("Peanut Butter", "Shellfish");
    }
}
