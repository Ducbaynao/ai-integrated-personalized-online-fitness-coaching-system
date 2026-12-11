package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowAcceptHandler.AcceptContext;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMonthSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerTemplateSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort.SaveDatedTemplateCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort.SavedTemplateResult;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class PlanDayPatchAcceptHandlerTest {

    private static <T> ObjectProvider<T> providerOf(T instance) {
        return new ObjectProvider<>() {
            @Override public T getObject(Object... args) { return instance; }
            @Override public T getIfAvailable() { return instance; }
            @Override public T getIfUnique() { return instance; }
            @Override public T getObject() { return instance; }
        };
    }

    private static AcceptContext baseContext(
            String saveMode,
            String templateName,
            Map<String, Object> payload,
            Map<String, Object> sourceVersions
    ) {
        UUID actorId = UUID.randomUUID();
        UUID draftId = UUID.randomUUID();
        AgentTimeContext timeCtx = new AgentTimeContext(
                Instant.parse("2026-12-08T10:00:00Z"),
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 12, 8),
                "MONDAY",
                Instant.parse("2026-12-08T10:00:00Z")
        );
        return new AcceptContext(
                actorId, "STUDENT", actorId, "SELF_DIRECTED", null,
                draftId, 2, WorkflowType.PLAN_DAY_PATCH,
                "cmd-1", "cmd-1:accept:" + draftId + ":rev:2",
                saveMode, templateName, payload, sourceVersions, Map.of(),
                AgentResolvedPeriod.resolved(
                        LocalDate.of(2026, 12, 9),
                        LocalDate.of(2026, 12, 10),
                        timeCtx, "ngày mai", "RELATIVE_TOMORROW"
                ),
                timeCtx
        );
    }

    private static Map<String, Object> validPayload(String time, boolean noOp) {
        Map<String, Object> ex = Map.of(
                "id", "",
                "name", "Bulgarian Split Squat",
                "sets", "3",
                "kind", "reps",
                "count", "10",
                "load", "",
                "time", time,
                "source", "CUSTOM",
                "itemId", "wf12-item-1",
                "order", 0
        );
        return Map.of(
                "templateKind", "DATED_RANGE",
                "schemaVersion", 2,
                "startDate", "2026-12-09",
                "endExclusive", "2026-12-10",
                "targetDate", "2026-12-09",
                "noOp", noOp,
                "addedItemId", "wf12-item-1",
                "resolvedExerciseRef", Map.of(
                        "source", "CUSTOM",
                        "displayName", "Bulgarian Split Squat",
                        "confirmationState", "USER_CONFIRMED_CUSTOM"
                ),
                "days", Map.of(
                        "2026-12-09", Map.of(
                                "title", "",
                                "workoutTime", "",
                                "exercises", List.of(ex),
                                "meals", List.of()
                        )
                ),
                "diff", Map.of("action", noOp ? "NO_OP" : "ADDED")
        );
    }

    @Test
    void disabledFeatureFlagBlocksAcceptWith503AndWritesNothing() {
        MonthlyPlannerTemplateCommandPort cmdPort = mock(MonthlyPlannerTemplateCommandPort.class);
        MonthlyPlannerReadPort readPort = mock(MonthlyPlannerReadPort.class);
        PlanDayPatchAcceptHandler handler = new PlanDayPatchAcceptHandler(
                providerOf(cmdPort), providerOf(readPort), providerOf(null), false, 90);

        assertThatThrownBy(() -> handler.accept(baseContext(
                "SAVE_AS_NEW_TEMPLATE", "Giáo án mới", validPayload("18:00", false),
                Map.of("sourceKind", "NEW_TEMPLATE"))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> {
                    AiWorkflowException wf = (AiWorkflowException) ex;
                    assertThat(wf.getStatus().value()).isEqualTo(503);
                    assertThat(wf.getErrorCode()).isEqualTo("WF_FEATURE_DISABLED");
                });
        verifyNoInteractions(cmdPort, readPort);
    }

    @Test
    void rejectsNoOpMissingTemplateNameAndMissingTimePerWfO06b() {
        MonthlyPlannerTemplateCommandPort cmdPort = mock(MonthlyPlannerTemplateCommandPort.class);
        MonthlyPlannerReadPort readPort = mock(MonthlyPlannerReadPort.class);
        PlanDayPatchAcceptHandler handler = new PlanDayPatchAcceptHandler(
                providerOf(cmdPort), providerOf(readPort), providerOf(null), true, 90);

        assertThatThrownBy(() -> handler.accept(baseContext(
                "SAVE_AS_NEW_TEMPLATE", "Giáo án mới", validPayload("18:00", true),
                Map.of("sourceKind", "NEW_TEMPLATE"))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_FAILED"));

        assertThatThrownBy(() -> handler.accept(baseContext(
                "SAVE_AS_NEW_TEMPLATE", "Giáo án mới", validPayload("", false),
                Map.of("sourceKind", "NEW_TEMPLATE"))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_FAILED"));

        verifyNoInteractions(cmdPort);
    }

    @Test
    void autoGeneratesTemplateNameWhenBlankAndAcceptsAgentProposedCustomOnFinalConfirm() {
        MonthlyPlannerTemplateCommandPort cmdPort = mock(MonthlyPlannerTemplateCommandPort.class);
        MonthlyPlannerReadPort readPort = mock(MonthlyPlannerReadPort.class);
        when(cmdPort.saveDatedTemplate(any())).thenAnswer(inv -> {
            SaveDatedTemplateCommand c = inv.getArgument(0);
            return new SavedTemplateResult(
                    c.templateId(), c.name(), 1L, 2, "DATED_RANGE",
                    c.startDate(), c.endExclusive(), c.timezone());
        });

        PlanDayPatchAcceptHandler handler = new PlanDayPatchAcceptHandler(
                providerOf(cmdPort), providerOf(readPort), providerOf(null), true, 90);

        Map<String, Object> customPayload = new java.util.LinkedHashMap<>();
        customPayload.put("startDate", "2026-12-11");
        customPayload.put("endExclusive", "2026-12-12");
        customPayload.put("targetDate", "2026-12-11");
        customPayload.put("addedItemId", "wf12-lat-pulldown");
        customPayload.put("noOp", false);
        customPayload.put("resolvedExerciseRef", Map.of(
                "source", "CUSTOM",
                "displayName", "Lat pulldown",
                "confirmationState", "PENDING_CUSTOM_CONFIRMATION"
        ));
        customPayload.put("days", Map.of(
                "2026-12-11", Map.of(
                        "title", "",
                        "workoutTime", "",
                        "exercises", List.of(Map.of(
                                "id", "",
                                "name", "Lat pulldown",
                                "sets", "3",
                                "kind", "reps",
                                "count", "10",
                                "load", "",
                                "time", "18:00",
                                "source", "CUSTOM",
                                "itemId", "wf12-lat-pulldown",
                                "order", 0
                        )),
                        "meals", List.of()
                )
        ));

        Map<String, Object> res = handler.accept(baseContext(
                "SAVE_AS_NEW_TEMPLATE", "   ", customPayload, Map.of("sourceKind", "NEW_TEMPLATE")));
        assertThat(res.get("templateName")).isEqualTo("Bổ sung Lat pulldown (2026-12-11)");
        assertThat(res.get("templateVersion")).isEqualTo(1L);
    }

    @Test
    void preservesRestSecondsLoadUnitLoadGuidanceAndParameterSourcesInSavedCommand() {
        MonthlyPlannerTemplateCommandPort cmdPort = mock(MonthlyPlannerTemplateCommandPort.class);
        MonthlyPlannerReadPort readPort = mock(MonthlyPlannerReadPort.class);
        org.mockito.ArgumentCaptor<SaveDatedTemplateCommand> cmdCaptor =
                org.mockito.ArgumentCaptor.forClass(SaveDatedTemplateCommand.class);
        when(cmdPort.saveDatedTemplate(cmdCaptor.capture())).thenAnswer(inv -> {
            SaveDatedTemplateCommand c = inv.getArgument(0);
            return new SavedTemplateResult(
                    c.templateId(), c.name(), 1L, 2, "DATED_RANGE",
                    c.startDate(), c.endExclusive(), c.timezone());
        });

        PlanDayPatchAcceptHandler handler = new PlanDayPatchAcceptHandler(
                providerOf(cmdPort), providerOf(readPort), providerOf(null), true, 90);

        Map<String, Object> exWithNewFields = new java.util.LinkedHashMap<>();
        exWithNewFields.put("id", "");
        exWithNewFields.put("name", "Lat pulldown");
        exWithNewFields.put("variantLabel", "Wide Grip");
        exWithNewFields.put("sets", "4");
        exWithNewFields.put("kind", "reps");
        exWithNewFields.put("count", "12");
        exWithNewFields.put("load", "");
        exWithNewFields.put("loadGuidance", "Chọn mức tạ vừa sức (RIR 2–3)");
        exWithNewFields.put("restSeconds", 90);
        exWithNewFields.put("time", "18:00");
        exWithNewFields.put("source", "CUSTOM");
        exWithNewFields.put("itemId", "wf12-lat-pulldown");
        exWithNewFields.put("order", 0);
        exWithNewFields.put("parameterSources", Map.of("sets", "RECENT_HISTORY", "load", "GUIDANCE_ONLY"));

        Map<String, Object> legacyEx = Map.of(
                "id", "",
                "name", "Push up",
                "sets", "3",
                "kind", "reps",
                "count", "15",
                "load", "",
                "time", "07:00",
                "source", "CUSTOM",
                "itemId", "legacy-1",
                "order", 1
        );

        Map<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("startDate", "2026-12-11");
        payload.put("endExclusive", "2026-12-12");
        payload.put("targetDate", "2026-12-11");
        payload.put("addedItemId", "wf12-lat-pulldown");
        payload.put("noOp", false);
        payload.put("resolvedExerciseRef", Map.of(
                "source", "CUSTOM",
                "displayName", "Lat pulldown",
                "variantLabel", "Wide Grip",
                "confirmationState", "PENDING_CUSTOM_CONFIRMATION"
        ));
        payload.put("days", Map.of(
                "2026-12-11", Map.of(
                        "title", "",
                        "workoutTime", "",
                        "exercises", List.of(exWithNewFields, legacyEx),
                        "meals", List.of()
                )
        ));

        handler.accept(baseContext("SAVE_AS_NEW_TEMPLATE", "Giáo án bảo toàn", payload, Map.of("sourceKind", "NEW_TEMPLATE")));

        SaveDatedTemplateCommand captured = cmdCaptor.getValue();
        var savedExercises = captured.days().get("2026-12-11").exercises();
        assertThat(savedExercises).hasSize(2);

        var first = savedExercises.get(0);
        assertThat(first.restSeconds()).isEqualTo(90);
        assertThat(first.loadGuidance()).isEqualTo("Chọn mức tạ vừa sức (RIR 2–3)");
        assertThat(first.loadUnit()).isNull();
        assertThat(first.variantLabel()).isEqualTo("Wide Grip");
        assertThat(first.parameterSources()).containsEntry("sets", "RECENT_HISTORY").containsEntry("load", "GUIDANCE_ONLY");

        var legacy = savedExercises.get(1);
        assertThat(legacy.restSeconds()).isNull();
        assertThat(legacy.loadUnit()).isNull();
        assertThat(legacy.loadGuidance()).isNull();
        assertThat(legacy.parameterSources()).isNull();
    }

    @Test
    void rejectsUpdateSourceOnLegacyOrCurrentMonthAndSavesNewTemplateByDefault() {
        MonthlyPlannerTemplateCommandPort cmdPort = mock(MonthlyPlannerTemplateCommandPort.class);
        MonthlyPlannerReadPort readPort = mock(MonthlyPlannerReadPort.class);
        PlanDayPatchAcceptHandler handler = new PlanDayPatchAcceptHandler(
                providerOf(cmdPort), providerOf(readPort), providerOf(null), true, 90);

        UUID legacyTemplateId = UUID.randomUUID();
        when(readPort.findOwnedTemplate(any(), any())).thenReturn(Optional.of(
                new PlannerTemplateSnapshot(legacyTemplateId, "Mẫu cũ", 3L, Map.of(), 1, "LEGACY_30_DAY", null, null, null)
        ));

        assertThatThrownBy(() -> handler.accept(baseContext(
                "UPDATE_SOURCE_TEMPLATE", "Mẫu cũ", validPayload("18:00", false),
                Map.of("sourceKind", "TEMPLATE", "sourceTemplateId", legacyTemplateId.toString(), "sourceTemplateVersion", 3))))
                .isInstanceOf(AiWorkflowException.class)
                .satisfies(ex -> assertThat(((AiWorkflowException) ex).getErrorCode()).isEqualTo("WF_VALIDATION_FAILED"));

        when(readPort.readOwnedMonth(any(), any(YearMonth.class)))
                .thenReturn(new PlannerMonthSnapshot("2026-12", 2L, Map.of(), false, null));
        when(cmdPort.saveDatedTemplate(any(SaveDatedTemplateCommand.class))).thenAnswer(inv -> {
            SaveDatedTemplateCommand cmd = inv.getArgument(0);
            return new SavedTemplateResult(
                    cmd.templateId(), cmd.name(), 1L, 2, "DATED_RANGE",
                    cmd.startDate(), cmd.endExclusive(), cmd.timezone());
        });

        Map<String, Object> result = handler.accept(baseContext(
                null, "Giáo án tháng 12", validPayload("18:00", false),
                Map.of("sourceKind", "CURRENT_MONTH", "sourceMonth", "2026-12", "sourceMonthVersion", 2)));

        assertThat(result.get("saveMode")).isEqualTo("SAVE_AS_NEW_TEMPLATE");
        assertThat(result.get("templateName")).isEqualTo("Giáo án tháng 12");
        assertThat(result.get("templateVersion")).isEqualTo(1L);
        assertThat(result.get("templateKind")).isEqualTo("DATED_RANGE");
        verify(cmdPort).saveDatedTemplate(any(SaveDatedTemplateCommand.class));
    }
}
