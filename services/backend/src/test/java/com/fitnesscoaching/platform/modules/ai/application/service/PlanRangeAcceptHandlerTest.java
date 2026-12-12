package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowAcceptHandler.AcceptContext;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.CatalogOption;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseEquipment;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort.SavedTemplateResult;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;

import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class PlanRangeAcceptHandlerTest {

    private static <T> ObjectProvider<T> providerOf(T bean) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (bean != null) {
            bf.addBean("bean", bean);
        }
        @SuppressWarnings("unchecked")
        Class<T> clazz = bean != null ? (Class<T>) bean.getClass() : (Class<T>) Object.class;
        return bf.getBeanProvider(clazz);
    }

    private static AcceptContext baseContext(
            int revision,
            int validatedRevision,
            String validationStatus,
            boolean pending,
            String time,
            UUID exId,
            UUID varId,
            ExerciseCatalogUseCase catalog
    ) {
        Instant now = Instant.parse("2026-12-09T01:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 9), "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 12), tc, "2 ngày", "EXPLICIT_DAYS");
        Map<String, Object> ex = new LinkedHashMap<>();
        ex.put("itemId", "item-1");
        ex.put("sequenceNumber", 1);
        ex.put("source", "CATALOG");
        ex.put("catalogExerciseId", exId.toString());
        ex.put("catalogVariationId", varId.toString());
        ex.put("displayName", "Goblet Squat");
        ex.put("sets", 3);
        ex.put("kind", "REPS");
        ex.put("count", 10);
        if (time != null) {
            ex.put("time", time);
        }

        Map<String, Object> days = new LinkedHashMap<>();
        days.put("2026-12-10", Map.of("date", "2026-12-10", "isRestDay", false, "focus", "Lower", "exercises", List.of(ex)));
        days.put("2026-12-11", Map.of("date", "2026-12-11", "isRestDay", true, "exercises", List.of()));

        String planDigest = PlanRangeDomainValidator.computePlanDigest(period.startDate(), period.endExclusive(), days);
        String catDigest = PlanRangeDomainValidator.computeCatalogMetadataDigest(days, catalog);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("validationLevel", "WF22_DOMAIN_VALIDATED");
        payload.put("validationStatus", validationStatus);
        payload.put("wf22ValidationPending", pending);
        payload.put("validatedRevision", validatedRevision);
        payload.put("validationReport", Map.of(
                "status", validationStatus,
                "passed", "PASSED".equals(validationStatus),
                "ruleVersion", PlanRangeValidationModels.RULE_VERSION,
                "planDigest", planDigest,
                "catalogMetadataDigest", catDigest
        ));
        payload.put("days", days);

        return new AcceptContext(
                UUID.randomUUID(), "STUDENT", UUID.randomUUID(), "SELF_DIRECTED", null,
                UUID.randomUUID(), revision, WorkflowType.PLAN_RANGE_CREATE,
                "cmd-1", "cmd-1:accept", "SAVE_AS_NEW_TEMPLATE", "Giáo án 2 ngày",
                payload, Map.of("goalVersion", 1), Map.of(), period, tc
        );
    }

    @Test
    void enforcesFeatureFlagsRevisionBindingTimePolicyAndCatalogRevalidation() {
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        MonthlyPlannerTemplateCommandPort cmdPort = mock(MonthlyPlannerTemplateCommandPort.class);
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(exId)).thenReturn(new ExerciseCatalogDetail(
                exId, "goblet", "Goblet Squat", new CatalogOption("STRENGTH", "Strength"),
                "desc", "instr", "BEGINNER", "SQUAT", false,
                List.of(new ExerciseVariation(varId, "var", "DB Goblet", null, null, "BEGINNER", true,
                        List.of(), List.of(), List.of())),
                List.of(), List.of(), false
        ));

        // 1. Disabled flag -> 503 WF_FEATURE_DISABLED
        PlanRangeAcceptHandler disabled = new PlanRangeAcceptHandler(
                providerOf(cmdPort), providerOf(catalog), false, true, 90);
        assertThatThrownBy(() -> disabled.accept(baseContext(2, 2, "PASSED", false, "18:00", exId, varId, catalog)))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("hiện đang tắt");

        PlanRangeAcceptHandler handler = new PlanRangeAcceptHandler(
                providerOf(cmdPort), providerOf(catalog), true, true, 90);

        // 2. Old validatedRevision != current revision -> rejected
        assertThatThrownBy(() -> handler.accept(baseContext(3, 2, "PASSED", false, "18:00", exId, varId, catalog)))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("không khớp phiên bản nháp hiện tại");

        // 3. NEEDS_INPUT / pending -> rejected
        assertThatThrownBy(() -> handler.accept(baseContext(2, 2, "NEEDS_INPUT", true, "18:00", exId, varId, catalog)))
                .isInstanceOf(AiWorkflowException.class);

        // 4. Missing HH:mm time (WF-O06b) -> rejected
        assertThatThrownBy(() -> handler.accept(baseContext(2, 2, "PASSED", false, null, exId, varId, catalog)))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("HH:mm");

        // 5. Catalog metadata (equipment/difficulty) changed after validation -> 409 WF_SOURCE_VERSION_DRIFT
        AcceptContext ctxWithOriginalDigest = baseContext(2, 2, "PASSED", false, "18:00", exId, varId, catalog);
        doReturn(new ExerciseCatalogDetail(
                exId, "goblet", "Goblet Squat", new CatalogOption("STRENGTH", "Strength"),
                "desc", "instr", "ADVANCED", "SQUAT", false,
                List.of(new ExerciseVariation(varId, "var", "DB Goblet", null, null, "ADVANCED", true,
                        List.of(), List.of(new ExerciseEquipment("BARBELL", "Barbell", "REQUIRED")), List.of())),
                List.of(), List.of(), false
        )).when(catalog).getDetail(exId);
        assertThatThrownBy(() -> handler.accept(ctxWithOriginalDigest))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("Metadata bài tập");

        verify(cmdPort, never()).saveDatedTemplate(any());

        // 6. Inactive catalog -> 409 WF_SOURCE_VERSION_CONFLICT
        doReturn(new ExerciseCatalogDetail(
                exId, "goblet", "Goblet Squat", new CatalogOption("STRENGTH", "Strength"),
                "desc", "instr", "BEGINNER", "SQUAT", false,
                List.of(new ExerciseVariation(varId, "var", "DB Goblet", null, null, "BEGINNER", true,
                        List.of(), List.of(), List.of())),
                List.of(), List.of(), false
        )).when(catalog).getDetail(exId);
        AcceptContext validCtx = baseContext(2, 2, "PASSED", false, "18:00", exId, varId, catalog);
        when(catalog.getDetail(exId)).thenThrow(new ExerciseNotFoundException("Inactive"));
        assertThatThrownBy(() -> handler.accept(validCtx))
                .isInstanceOf(AiWorkflowException.class)
                .hasMessageContaining("ngừng kích hoạt");

        // 7. Valid -> saves DATED_RANGE template
        doReturn(new ExerciseCatalogDetail(
                exId, "goblet", "Goblet Squat", new CatalogOption("STRENGTH", "Strength"),
                "desc", "instr", "BEGINNER", "SQUAT", false,
                List.of(new ExerciseVariation(varId, "var", "DB Goblet", null, null, "BEGINNER", true,
                        List.of(), List.of(), List.of())),
                List.of(), List.of(), false
        )).when(catalog).getDetail(exId);
        when(cmdPort.saveDatedTemplate(any())).thenAnswer(inv -> {
            var c = inv.getArgument(0, MonthlyPlannerTemplateCommandPort.SaveDatedTemplateCommand.class);
            return new SavedTemplateResult(c.templateId(), c.name(), 1L, 2, "DATED_RANGE",
                    c.startDate(), c.endExclusive(), c.timezone());
        });

        var result = handler.accept(baseContext(2, 2, "PASSED", false, "18:00", exId, varId, catalog));
        assertThat(result.get("templateKind")).isEqualTo("DATED_RANGE");
        assertThat(result.get("schemaVersion")).isEqualTo(2);
        assertThat(result.get("templateName")).isEqualTo("Giáo án 2 ngày");

        var base = baseContext(2, 2, "PASSED", false, "18:00", exId, varId, catalog);
        var combined = new AcceptContext(base.actorId(), "STUDENT", base.actorId(), "SELF_DIRECTED", null,
                base.draftId(), 2, WorkflowType.PLAN_RANGE_CREATE, "combined", "combined:accept", base.saveMode(),
                base.templateName(), base.payload(), base.sourceVersions(), base.references(), base.resolvedPeriod(), base.timeContext());
        combined.payload().put("combinedRequested", true);
        assertThatThrownBy(() -> handler.accept(combined)).isInstanceOf(AiWorkflowException.class);
        var food = Map.of("mealId","lunch","mealSlot","LUNCH","items",List.of(Map.of("foodNameQuery","Rice","quantity",1)));
        var day = Map.of("meals",List.of(food));
        combined.payload().put("nutritionPlan",Map.of("validationStatus","UNVERIFIED","validatedRevision",2,
                "mealPlanValidationPending",false,"days",Map.of("2026-12-10",day,"2026-12-11",day)));
        org.springframework.test.util.ReflectionTestUtils.setField(handler, "nutritionHandler",
                new NutritionMealPlanAcceptHandler(null,null,true,true));
        handler.accept(combined);
        var captor = org.mockito.ArgumentCaptor.forClass(MonthlyPlannerTemplateCommandPort.SaveDatedTemplateCommand.class);
        verify(cmdPort, org.mockito.Mockito.times(2)).saveDatedTemplate(captor.capture());
        var combinedDays = captor.getValue().days();
        assertThat(combinedDays.get("2026-12-10").exercises()).hasSize(1);
        assertThat(combinedDays.get("2026-12-11").exercises()).isEmpty();
        assertThat(combinedDays.get("2026-12-11").nutritionDay()).containsEntry("meals", List.of(food))
                .containsEntry("fullyValidated",false);
    }
}
