package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;

import java.util.Map;
import java.util.UUID;

/**
 * Minimal domain handler boundary for ACCEPT commands on workflow drafts.
 * Concrete implementations for PLAN_DAY_PATCH / PLAN_RANGE_CREATE (WF-14) and INBODY_EXTRACT (WF-18)
 * are deferred to their respective milestones; absent a registered handler, ACCEPT fails explicitly
 * with WF_DOMAIN_HANDLER_NOT_IMPLEMENTED without modifying draft status or domain tables.
 */
public interface WorkflowAcceptHandler {

    WorkflowType supportedType();

    Map<String, Object> accept(AcceptContext context);

    record AcceptContext(
            UUID actorId,
            String actorRole,
            UUID subjectId,
            String coachingMode,
            UUID coachingPeriodId,
            UUID draftId,
            int revision,
            WorkflowType workflowType,
            String commandKey,
            String childCommandKey,
            String saveMode,
            String templateName,
            Map<String, Object> payload,
            Map<String, Object> sourceVersions,
            Map<String, Object> references,
            AgentResolvedPeriod resolvedPeriod,
            AgentTimeContext timeContext
    ) {
        public AcceptContext(
                UUID actorId,
                String actorRole,
                UUID subjectId,
                String coachingMode,
                UUID coachingPeriodId,
                UUID draftId,
                int revision,
                WorkflowType workflowType,
                String commandKey,
                String childCommandKey,
                String saveMode,
                Map<String, Object> payload,
                Map<String, Object> sourceVersions,
                Map<String, Object> references,
                AgentResolvedPeriod resolvedPeriod,
                AgentTimeContext timeContext
        ) {
            this(actorId, actorRole, subjectId, coachingMode, coachingPeriodId, draftId, revision,
                    workflowType, commandKey, childCommandKey, saveMode, null, payload,
                    sourceVersions, references, resolvedPeriod, timeContext);
        }
    }
}
