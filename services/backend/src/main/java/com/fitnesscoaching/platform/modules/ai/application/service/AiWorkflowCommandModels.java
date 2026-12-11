package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Canonical WF-08 workflow command, clarify, decision, receipt, and usage models. */
public final class AiWorkflowCommandModels {

    private AiWorkflowCommandModels() {}

    public enum CommandOperationType {
        PATCH,
        CLARIFY,
        ACCEPT,
        REJECT,
        CANCEL
    }

    public enum DecisionAction {
        ACCEPT,
        REJECT,
        CANCEL
    }

    public enum ReceiptStatus {
        IN_FLIGHT,
        COMPLETED,
        FAILED
    }

    public enum OperationCompletionOutcome {
        APPLIED,
        ALREADY_COMPLETED,
        DISCARDED_LATE
    }

    public record OperationCompletionResult(
            OperationCompletionOutcome outcome,
            UUID draftId,
            int revision,
            WorkflowDraftStatus status,
            String reasonCode
    ) {}

    public record PatchWorkflowDraftRequest(
            Integer expectedRevision,
            String commandKey,
            String patchType,
            Map<String, Object> changes
    ) {}

    public record ClarifyWorkflowDraftRequest(
            Integer expectedRevision,
            String commandKey,
            String clarificationType,
            Map<String, Object> selection
    ) {}

    public record WorkflowDecisionRequest(
            Integer expectedRevision,
            String commandKey,
            DecisionAction action,
            String saveMode,
            String templateName
    ) {
        public WorkflowDecisionRequest(
                Integer expectedRevision,
                String commandKey,
                DecisionAction action,
                String saveMode
        ) {
            this(expectedRevision, commandKey, action, saveMode, null);
        }
    }

    public record WorkflowStepUsage(
            int modelCalls,
            int visionCalls,
            int cacheHits,
            Integer inputTokens,
            Integer outputTokens,
            Integer totalTokens,
            long latencyMs,
            BigDecimal estimatedCostUsd
    ) {
        public static WorkflowStepUsage codeOnly(long latencyMs) {
            return new WorkflowStepUsage(0, 0, 0, null, null, null, Math.max(0L, latencyMs), null);
        }
    }

    public record WorkflowCommandResponse(
            UUID draftId,
            WorkflowType workflowType,
            int revision,
            WorkflowDraftStatus status,
            CommandOperationType operationType,
            String operationStatus,
            AgentTimeContext timeContext,
            AgentResolvedPeriod resolvedPeriod,
            Map<String, Object> sourceVersions,
            Map<String, Object> payload,
            String explanation,
            List<String> missingData,
            Map<String, Object> clarification,
            List<String> warnings,
            Map<String, Object> references,
            Map<String, Object> domainResult,
            UUID aiRunId,
            String message,
            WorkflowStepUsage usage
    ) {}
}
