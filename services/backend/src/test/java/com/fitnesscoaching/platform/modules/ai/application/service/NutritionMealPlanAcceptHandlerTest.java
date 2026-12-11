package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowAcceptHandler.AcceptContext;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.ResolvedDailyTargetContext;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.MealPlanReferenceDetail;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.SaveMealPlanReferenceCommand;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class NutritionMealPlanAcceptHandlerTest {

    @SuppressWarnings("unchecked")
    private static <T> ObjectProvider<T> providerOf(T bean) {
        ObjectProvider<T> p = mock(ObjectProvider.class);
        when(p.getIfAvailable()).thenReturn(bean);
        return p;
    }

    private static AcceptContext baseCtx(
            UUID actorId,
            String actorRole,
            UUID subjectId,
            int revision,
            Map<String, Object> payload
    ) {
        Instant now = Instant.parse("2026-12-09T09:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 9), "WEDNESDAY", now);
        return new AcceptContext(
                actorId,
                actorRole,
                subjectId,
                "SELF_DIRECTED",
                null,
                UUID.randomUUID(),
                revision,
                WorkflowType.NUTRITION_MEAL_PLAN,
                "cmd-1",
                "cmd-1:accept",
                null,
                "Thực đơn tham khảo 3 ngày",
                payload,
                Map.of(),
                Map.of(),
                AgentResolvedPeriod.resolved(LocalDate.of(2026, 12, 29), LocalDate.of(2027, 1, 1), tc, "3 ngày", "EXPLICIT"),
                tc
        );
    }

    private static Map<String, Object> mealPlanPayload(
            String validationStatus,
            boolean fullyValidated,
            boolean totalsComplete,
            boolean pending,
            int validatedRevision
    ) {
        Map<String, Object> targetComp = new LinkedHashMap<>();
        targetComp.put("goalId", UUID.randomUUID().toString());
        targetComp.put("targetVersionId", UUID.randomUUID().toString());
        targetComp.put("targetVersionNumber", 2);

        Map<String, Object> day = new LinkedHashMap<>();
        day.put("date", "2026-12-29");
        day.put("meals", List.of(Map.of("mealSlot", "BREAKFAST", "items", List.of())));
        day.put("targetComparison", targetComp);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("validationStatus", validationStatus);
        payload.put("fullyValidated", fullyValidated);
        payload.put("totalsComplete", totalsComplete);
        payload.put("mealPlanValidationPending", pending);
        payload.put("validatedRevision", validatedRevision);
        payload.put("unverifiedChecks", "UNVERIFIED".equals(validationStatus)
                ? List.of(Map.of("reasonCode", "INSUFFICIENT_EVIDENCE", "message", "Chưa có metadata dị ứng"))
                : List.of());
        payload.put("findings", List.of(Map.of("severity", "UNVERIFIED", "reasonCode", "INSUFFICIENT_EVIDENCE")));
        payload.put("days", Map.of("2026-12-29", day));
        return payload;
    }

    @Test
    void allowsSavingUnverifiedReferencePreservingWarningsAndFullyValidatedFalse() {
        UUID studentId = UUID.randomUUID();
        NutritionMealPlanReferencePort refPort = mock(NutritionMealPlanReferencePort.class);
        when(refPort.saveReference(any(SaveMealPlanReferenceCommand.class))).thenAnswer(inv -> {
            SaveMealPlanReferenceCommand cmd = inv.getArgument(0);
            assertThat(cmd.validationStatus()).isEqualTo("UNVERIFIED");
            assertThat(cmd.fullyValidated()).isFalse();
            assertThat(cmd.unverifiedChecks()).hasSize(1);
            assertThat(cmd.findings()).hasSize(1);
            return new MealPlanReferenceDetail(
                    UUID.randomUUID(), cmd.ownerId(), cmd.confirmedByActorId(), cmd.title(),
                    cmd.startDate(), cmd.endExclusive(), cmd.timezone(), cmd.totalsComplete(),
                    cmd.validationStatus(), cmd.fullyValidated(), cmd.unverifiedChecks(),
                    cmd.findings(), cmd.targetReferences(), cmd.provenance(), cmd.days(),
                    cmd.sourceDraftId(), cmd.sourceDraftRevision(), 1L, Instant.now(), Instant.now()
            );
        });

        NutritionMealPlanAcceptHandler handler = new NutritionMealPlanAcceptHandler(
                providerOf(refPort), providerOf(null), true, true);

        Map<String, Object> result = handler.accept(baseCtx(
                studentId, "STUDENT", studentId, 2,
                mealPlanPayload("UNVERIFIED", true /* spoofed in payload */, true, false, 2)));

        assertThat(result.get("validationStatus")).isEqualTo("UNVERIFIED");
        assertThat(result.get("fullyValidated")).isEqualTo(false);
        assertThat(result.get("referenceOnly")).isEqualTo(true);
    }

    @Test
    void blocksTrainerConfirmingOnBehalfOfStudentAndBlocksDisabledFlag() {
        UUID studentId = UUID.randomUUID();
        UUID trainerId = UUID.randomUUID();
        NutritionMealPlanReferencePort refPort = mock(NutritionMealPlanReferencePort.class);

        NutritionMealPlanAcceptHandler disabledHandler = new NutritionMealPlanAcceptHandler(
                providerOf(refPort), providerOf(null), true, false);
        assertThatThrownBy(() -> disabledHandler.accept(baseCtx(
                studentId, "STUDENT", studentId, 1,
                mealPlanPayload("VALIDATED", true, true, false, 1))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FEATURE_DISABLED"));

        NutritionMealPlanAcceptHandler enabledHandler = new NutritionMealPlanAcceptHandler(
                providerOf(refPort), providerOf(null), true, true);
        assertThatThrownBy(() -> enabledHandler.accept(baseCtx(
                trainerId, "TRAINER", studentId, 1,
                mealPlanPayload("VALIDATED", true, true, false, 1))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_FORBIDDEN"));

        verify(refPort, never()).saveReference(any());
    }

    @Test
    void blocksStaleValidationConflictDetectedAndTargetSourceDrift() {
        UUID studentId = UUID.randomUUID();
        NutritionMealPlanReferencePort refPort = mock(NutritionMealPlanReferencePort.class);
        NutritionCatalogMealPort catalogPort = mock(NutritionCatalogMealPort.class);
        NutritionMealPlanAcceptHandler handler = new NutritionMealPlanAcceptHandler(
                providerOf(refPort), providerOf(catalogPort), true, true);

        assertThatThrownBy(() -> handler.accept(baseCtx(
                studentId, "STUDENT", studentId, 2,
                mealPlanPayload("UNVERIFIED", false, true, true, 1))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_STALE"));

        assertThatThrownBy(() -> handler.accept(baseCtx(
                studentId, "STUDENT", studentId, 2,
                mealPlanPayload("CONFLICT_DETECTED", false, true, false, 2))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_CONFLICT_BLOCKED"));

        assertThatThrownBy(() -> handler.accept(baseCtx(
                studentId, "STUDENT", studentId, 2,
                mealPlanPayload("NOT_VALIDATED", false, false, false, 2))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_REQUIRED"));

        LocalDate d = LocalDate.of(2026, 12, 29);
        when(catalogPort.resolveDailyTargetsForRange(any(), any(), any(), any(), any()))
                .thenReturn(Optional.of(Map.of(d, new ResolvedDailyTargetContext(
                        d, true, UUID.randomUUID(), UUID.randomUUID(), 99,
                        d, null, "EFFECTIVE", "TRAINING_DAY", "SCHEDULE", true, List.of()
                ))));

        assertThatThrownBy(() -> handler.accept(baseCtx(
                studentId, "STUDENT", studentId, 2,
                mealPlanPayload("VALIDATED", true, true, false, 2))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_SOURCE_VERSION_DRIFT"));

        verify(refPort, never()).saveReference(any());
    }
}
