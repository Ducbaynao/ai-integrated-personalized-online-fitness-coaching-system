package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.ClarifyWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.CommandOperationType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.PatchWorkflowDraftRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.WorkflowDecisionRequest;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AiWorkflowCommandServiceTest {

    @SuppressWarnings("unchecked")
    private static <T> ObjectProvider<T> providerOf(T value) {
        ObjectProvider<T> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(value);
        return provider;
    }

    private AiWorkflowCommandService createService(JdbcTemplate jdbc) {
        return new AiWorkflowCommandService(
                jdbc,
                mock(PlatformTransactionManager.class),
                new ObjectMapper(),
                Clock.fixed(Instant.parse("2026-12-08T01:00:00Z"), ZoneOffset.UTC),
                mock(AiWorkflowDraftService.class),
                providerOf(null),
                List.of()
        );
    }

    @Test
    void rejectsForbiddenKeysInvalidCommandKeyAndEmbeddedBytesBeforeDb() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        AiWorkflowCommandService service = createService(jdbc);
        UUID actorId = UUID.randomUUID();
        UUID draftId = UUID.randomUUID();

        for (String forbidden : List.of("actorId", "subjectId", "ownerId", "status", "revision", "timeContext")) {
            AiWorkflowException ex = assertThrows(AiWorkflowException.class, () -> service.patchDraft(
                    actorId, draftId,
                    new PatchWorkflowDraftRequest(1, "cmd-1", "EDIT", Map.of(forbidden, "tamper"))
            ));
            assertEquals("WF_VALIDATION_FAILED", ex.getErrorCode());
            assertEquals(HttpStatus.UNPROCESSABLE_ENTITY, ex.getStatus());
        }

        AiWorkflowException badKey = assertThrows(AiWorkflowException.class, () -> service.patchDraft(
                actorId, draftId,
                new PatchWorkflowDraftRequest(1, "bad key with spaces!", "EDIT", Map.of("targetDayKey", "8"))
        ));
        assertEquals("WF_VALIDATION_FAILED", badKey.getErrorCode());

        AiWorkflowException badRev = assertThrows(AiWorkflowException.class, () -> service.decideDraft(
                actorId, draftId,
                new WorkflowDecisionRequest(0, "cmd-2", DecisionAction.CANCEL, null)
        ));
        assertEquals("WF_VALIDATION_FAILED", badRev.getErrorCode());

        AiWorkflowException imgBytes = assertThrows(AiWorkflowException.class, () -> service.clarifyDraft(
                actorId, draftId,
                new ClarifyWorkflowDraftRequest(1, "cmd-3", "SELECT_PERIOD",
                        Map.of("optionId", "NEXT_MONTH", "blob", "data:image/png;base64,abc"))
        ));
        assertEquals("WF_VALIDATION_FAILED", imgBytes.getErrorCode());

        verifyNoInteractions(jdbc);
    }

    @Test
    void rejectsUnsupportedClarificationTypeWithoutDb() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        AiWorkflowCommandService service = createService(jdbc);

        AiWorkflowException ex = assertThrows(AiWorkflowException.class, () -> service.clarifyDraft(
                UUID.randomUUID(), UUID.randomUUID(),
                new ClarifyWorkflowDraftRequest(1, "cmd-4", "FREE_FORM_GUESS", Map.of("optionId", "X"))
        ));
        assertEquals("WF_VALIDATION_FAILED", ex.getErrorCode());
        verifyNoInteractions(jdbc);
    }

    @Test
    void rejectsInFlightForDecisionOrClarifyWithoutAiRunAndDisallowedCompletionStatusesBeforeDb() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        AiWorkflowCommandService service = createService(jdbc);
        UUID actorId = UUID.randomUUID();
        UUID draftId = UUID.randomUUID();

        for (CommandOperationType decisionOp : List.of(
                CommandOperationType.ACCEPT, CommandOperationType.REJECT, CommandOperationType.CANCEL)) {
            AiWorkflowException ex = assertThrows(AiWorkflowException.class, () -> service.startInFlightOperation(
                    actorId, draftId, "op-" + decisionOp.name(), 1, decisionOp, Map.of(), null));
            assertEquals("WF_VALIDATION_FAILED", ex.getErrorCode());
        }

        AiWorkflowException clarifyNoRun = assertThrows(AiWorkflowException.class, () -> service.startInFlightOperation(
                actorId, draftId, "clarify-no-run", 1, CommandOperationType.CLARIFY, Map.of(), null));
        assertEquals("WF_VALIDATION_FAILED", clarifyNoRun.getErrorCode());

        for (WorkflowDraftStatus forbiddenStatus : List.of(
                WorkflowDraftStatus.SAVED_TO_LIBRARY,
                WorkflowDraftStatus.INBODY_SAVED,
                WorkflowDraftStatus.REJECTED,
                WorkflowDraftStatus.CANCELLED,
                WorkflowDraftStatus.FAILED)) {
            AiWorkflowException ex = assertThrows(AiWorkflowException.class, () -> service.completeInFlightOperation(
                    actorId, draftId, "comp-bad-status", CommandOperationType.CLARIFY, 1,
                    UUID.randomUUID(), forbiddenStatus, null, Map.of("x", 1),
                    null, List.of(), null, List.of()));
            assertEquals("WF_VALIDATION_FAILED", ex.getErrorCode());
        }

        verifyNoInteractions(jdbc);
    }
}
