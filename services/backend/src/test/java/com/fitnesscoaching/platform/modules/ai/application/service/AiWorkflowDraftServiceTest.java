package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CommitRevisionCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextType;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.CreateWorkflowDraftCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.RecordConversationContextCommand;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery.CurrentCoachingContext;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery.Mode;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityReason;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.model.UserCapabilitiesView;
import com.fitnesscoaching.platform.modules.user.application.model.UserSettingsView;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutPlanQueryUseCase;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.SimpleTransactionStatus;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AiWorkflowDraftServiceTest {

    @SuppressWarnings("unchecked")
    private static <T> ObjectProvider<T> providerOf(T value) {
        ObjectProvider<T> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(value);
        return provider;
    }

    private static CurrentUserView activeUser(UUID id, List<String> roles, boolean hasStudent, boolean hasTrainer) {
        return new CurrentUserView(
                id, id + "@fit.local", "User", AccountStatus.ACTIVE, "vi", "Asia/Ho_Chi_Minh",
                Instant.parse("2026-01-01T00:00:00Z"), Instant.parse("2026-01-01T00:00:00Z"),
                null, roles, List.of(),
                new UserCapabilitiesView(hasStudent, hasTrainer, hasTrainer),
                new UserSettingsView(1, "METRIC", Map.of(), Map.of())
        );
    }

    @Test
    void rejectsEmbeddedImageBytesInPayloadAndContextWithoutTouchDb() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
        AiWorkflowDraftService service = new AiWorkflowDraftService(
                jdbc, tx, new ObjectMapper(),
                Clock.fixed(Instant.parse("2026-12-08T00:00:00Z"), ZoneOffset.UTC),
                mock(AiRunRepository.class),
                providerOf(null), providerOf(null), providerOf(null),
                providerOf(null), providerOf(null), providerOf(null), providerOf(null), 0L
        );

        UUID actorId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();

        assertThrows(AiRunValidationException.class, () -> service.createDraft(
                actorId,
                new CreateWorkflowDraftCommand(
                        convId, WorkflowType.EXERCISE_IDENTIFY, WorkflowDraftStatus.DRAFT_READY,
                        "op-1", null, null, null, null, Map.of(),
                        Map.of("image", "data:image/png;base64,iVBORw0KGgo="),
                        null, List.of(), null, List.of(), Map.of(), null
                )
        ));

        assertThrows(AiRunValidationException.class, () -> service.recordConversationContext(
                actorId,
                new RecordConversationContextCommand(
                        convId, null, ConversationContextType.EXERCISE_RECOGNITION,
                        null, null, "v1", "p1", "1.0.0",
                        Map.of("nested", List.of("data:image/jpeg;base64,/9j/4AAQ"))
                )
        ));

        verifyNoInteractions(jdbc);
    }

    @Test
    void rejectsInvalidMediaSha256AndTerminalInitialStatus() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
        AiWorkflowDraftService service = new AiWorkflowDraftService(
                jdbc, tx, new ObjectMapper(),
                Clock.fixed(Instant.parse("2026-12-08T00:00:00Z"), ZoneOffset.UTC),
                mock(AiRunRepository.class),
                providerOf(null), providerOf(null), providerOf(null),
                providerOf(null), providerOf(null), providerOf(null), providerOf(null), 0L
        );

        UUID actorId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();

        assertThrows(AiRunValidationException.class, () -> service.createDraft(
                actorId,
                new CreateWorkflowDraftCommand(
                        convId, WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.SAVED_TO_LIBRARY,
                        "op-term", null, null, null, null, Map.of(),
                        Map.of("day", "2026-12-08"), null, List.of(), null, List.of(), Map.of(), null
                )
        ));

        assertThrows(AiRunValidationException.class, () -> service.recordConversationContext(
                actorId,
                new RecordConversationContextCommand(
                        convId, null, ConversationContextType.EXERCISE_RECOGNITION,
                        UUID.randomUUID(), "not-a-sha256", "v1", "p1", "1.0.0",
                        Map.of("predictedLabel", "Squat")
                )
        ));

        verifyNoInteractions(jdbc);
    }

    @Test
    void deniesTrainerInbodyAndLegacyBodySourcesAndRevokedStudentCapability() {
        UUID trainerId = UUID.randomUUID();
        UUID studentId = UUID.randomUUID();
        UUID convId = UUID.randomUUID();
        UUID periodId = UUID.randomUUID();

        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
        when(tx.getTransaction(any())).thenReturn(new SimpleTransactionStatus());

        AccountErasureFence fence = mock(AccountErasureFence.class);
        when(fence.lockActiveWithoutErasure(any())).thenReturn(true);

        CurrentUserQuery userQuery = mock(CurrentUserQuery.class);
        when(userQuery.findCurrentUserById(trainerId))
                .thenReturn(Optional.of(activeUser(trainerId, List.of("TRAINER"), false, true)));
        when(userQuery.findCurrentUserById(studentId))
                .thenReturn(Optional.of(activeUser(studentId, List.of(), true, false))); // STUDENT role revoked

        CoachingAuthorityQuery authorityQuery = mock(CoachingAuthorityQuery.class);
        when(authorityQuery.evaluateCurrent(any())).thenReturn(new AuthorityDecision(
                true, AuthorityReason.ALLOWED, UUID.randomUUID(), 1L, periodId,
                UUID.randomUUID(), 1L, DataAccessLevel.VIEW, null, null
        ));
        CurrentCoachingContextQuery contextQuery = mock(CurrentCoachingContextQuery.class);
        when(contextQuery.findEffectiveContext(studentId, false)).thenReturn(Optional.of(
                new CurrentCoachingContext(periodId, Mode.HUMAN_COACH, UUID.randomUUID(), trainerId,
                        Instant.parse("2026-12-01T00:00:00Z"), null)
        ));

        when(jdbc.query(anyString(), any(RowMapper.class), eq(convId))).thenAnswer(inv -> {
            String sql = inv.getArgument(0);
            if (sql.contains("FROM fitness.ai_conversations")) {
                // Return Trainer-owned conversation about Student
                java.sql.ResultSet rs = mock(java.sql.ResultSet.class);
                when(rs.getObject("id")).thenReturn(convId);
                when(rs.getObject("owner_user_id")).thenReturn(trainerId);
                when(rs.getString("actor_role")).thenReturn("TRAINER");
                when(rs.getObject("subject_id")).thenReturn(studentId);
                when(rs.getObject("coaching_period_id")).thenReturn(periodId);
                when(rs.getString("status")).thenReturn("ACTIVE");
                RowMapper<?> mapper = inv.getArgument(1);
                return List.of(mapper.mapRow(rs, 0));
            }
            return List.of();
        });

        AiWorkflowDraftService service = new AiWorkflowDraftService(
                jdbc, tx, new ObjectMapper(),
                Clock.fixed(Instant.parse("2026-12-08T00:00:00Z"), ZoneOffset.UTC),
                mock(AiRunRepository.class),
                providerOf(fence), providerOf(userQuery), providerOf(contextQuery),
                providerOf(authorityQuery), providerOf(mock(ExerciseImageMediaPort.class)),
                providerOf(mock(WorkoutPlanQueryUseCase.class)), providerOf(null), 0L
        );

        // Even an otherwise authorized coach cannot read private metrics through AI.
        assertThrows(AiRunAccessDeniedException.class, () -> service.recordConversationContext(
                trainerId,
                new RecordConversationContextCommand(
                        convId, null, ConversationContextType.INBODY_EXTRACTION,
                        null, null, "v1", "p1", "1.0.0", Map.of("weightKg", "72.4")
                )
        ));
        for (var sources : List.<Map<String, Object>>of(
                Map.of("inbodyReportId", UUID.randomUUID()),
                Map.of("measurementObservationIds", List.of(UUID.randomUUID())),
                Map.of("nutritionSources", Map.of("measurementWatermark", "legacy")))) {
            assertThrows(AiRunAccessDeniedException.class, () -> service.resolveAndVerifyAuthority(
                    trainerId, "TRAINER", studentId, periodId, WorkflowType.PLAN_RANGE_CREATE,
                    convId, Map.of(), sources, Map.of()));
        }
        verifyNoInteractions(authorityQuery);

        // Revoked STUDENT role (even though student_profiles row exists) is denied
        when(jdbc.query(anyString(), any(RowMapper.class), eq(convId))).thenAnswer(inv -> {
            java.sql.ResultSet rs = mock(java.sql.ResultSet.class);
            when(rs.getObject("id")).thenReturn(convId);
            when(rs.getObject("owner_user_id")).thenReturn(studentId);
            when(rs.getString("actor_role")).thenReturn("STUDENT");
            when(rs.getObject("subject_id")).thenReturn(studentId);
            when(rs.getObject("coaching_period_id")).thenReturn(null);
            when(rs.getString("status")).thenReturn("ACTIVE");
            RowMapper<?> mapper = inv.getArgument(1);
            return List.of(mapper.mapRow(rs, 0));
        });

        AiRunAccessDeniedException denied = assertThrows(AiRunAccessDeniedException.class, () -> service.createDraft(
                studentId,
                new CreateWorkflowDraftCommand(
                        convId, WorkflowType.PLAN_DAY_PATCH, WorkflowDraftStatus.DRAFT_READY,
                        "op-revoked", null, null, null, null, Map.of(),
                        Map.of("targetDay", "2026-12-08"), null, List.of(), null, List.of(), Map.of(), null
                )
        ));
        assertTrue(denied.getMessage().contains("STUDENT"));
    }

    @Test
    void commitRevisionRequiresPositiveExpectedRevisionAndDraftId() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        PlatformTransactionManager tx = mock(PlatformTransactionManager.class);
        AiWorkflowDraftService service = new AiWorkflowDraftService(
                jdbc, tx, new ObjectMapper(),
                Clock.fixed(Instant.parse("2026-12-08T00:00:00Z"), ZoneOffset.UTC),
                mock(AiRunRepository.class),
                providerOf(null), providerOf(null), providerOf(null),
                providerOf(null), providerOf(null), providerOf(null), providerOf(null), 0L
        );

        assertThrows(AiRunValidationException.class, () -> service.commitRevision(
                UUID.randomUUID(),
                new CommitRevisionCommand(
                        UUID.randomUUID(), 0, WorkflowDraftStatus.DRAFT_READY,
                        WorkflowDraftStatus.DRAFT_READY, "op-bad-rev", null, null, null,
                        Map.of(), Map.of("x", 1), null, List.of(), null, List.of(), Map.of()
                )
        ));
        assertEquals(0, org.mockito.Mockito.mockingDetails(jdbc).getInvocations().size());
    }
}
