package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Canonical WF-07 workflow draft, immutable revision, and structured conversation context models. */
public final class AiWorkflowDraftModels {

    private AiWorkflowDraftModels() {}

    public enum WorkflowType {
        EXERCISE_IDENTIFY,
        PLAN_DAY_PATCH,
        PLAN_RANGE_CREATE,
        INBODY_EXTRACT,
        NUTRITION_MEAL_PLAN
    }

    public enum WorkflowDraftStatus {
        NEEDS_INPUT,
        DRAFT_READY,
        SAVED_TO_LIBRARY,
        INBODY_SAVED,
        MEAL_PLAN_SAVED,
        REJECTED,
        CANCELLED,
        FAILED;

        public boolean isTerminal() {
            return this == SAVED_TO_LIBRARY
                    || this == INBODY_SAVED
                    || this == MEAL_PLAN_SAVED
                    || this == REJECTED
                    || this == CANCELLED;
        }
    }

    public enum ConversationContextType {
        EXERCISE_RECOGNITION,
        INBODY_EXTRACTION,
        PLAN_SOURCE
    }

    public record WorkflowDraftView(
            UUID draftId,
            WorkflowType workflowType,
            UUID conversationId,
            UUID actorId,
            String actorRole,
            UUID subjectId,
            UUID coachingPeriodId,
            String coachingMode,
            int revision,
            int latestRevision,
            WorkflowDraftStatus status,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> sourceVersions,
            Map<String, Object> payload,
            String explanation,
            List<String> missingData,
            Map<String, Object> clarification,
            List<String> warnings,
            Map<String, Object> references,
            UUID sourceTurnId,
            UUID sourceAiRunId,
            Instant expiresAt,
            Instant createdAt,
            Instant updatedAt
    ) {}

    public record ConversationContextView(
            UUID contextId,
            UUID conversationId,
            UUID turnId,
            UUID actorId,
            UUID subjectId,
            UUID coachingPeriodId,
            ConversationContextType contextType,
            UUID mediaId,
            String mediaSha256,
            String sourceModelVersion,
            String sourcePromptVersion,
            String sourceSchemaVersion,
            Map<String, Object> context,
            Instant createdAt
    ) {}

    public record CreateWorkflowDraftCommand(
            UUID conversationId,
            WorkflowType workflowType,
            WorkflowDraftStatus initialStatus,
            String creationOperationKey,
            UUID sourceTurnId,
            UUID sourceAiRunId,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> sourceVersions,
            Map<String, Object> payload,
            String explanation,
            List<String> missingData,
            Map<String, Object> clarification,
            List<String> warnings,
            Map<String, Object> references,
            Instant expiresAt
    ) {}

    public record CommitRevisionCommand(
            UUID draftId,
            int expectedRevision,
            WorkflowDraftStatus expectedBaseStatus,
            WorkflowDraftStatus nextStatus,
            String operationKey,
            UUID aiRunId,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> sourceVersions,
            Map<String, Object> payload,
            String explanation,
            List<String> missingData,
            Map<String, Object> clarification,
            List<String> warnings,
            Map<String, Object> references
    ) {}

    public record RecordConversationContextCommand(
            UUID conversationId,
            UUID turnId,
            ConversationContextType contextType,
            UUID mediaId,
            String mediaSha256,
            String sourceModelVersion,
            String sourcePromptVersion,
            String sourceSchemaVersion,
            Map<String, Object> context
    ) {}
}
