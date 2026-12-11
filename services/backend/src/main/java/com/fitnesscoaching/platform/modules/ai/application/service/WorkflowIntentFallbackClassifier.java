package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;

/**
 * Controlled fallback intent classifier boundary (WF-09).
 * Only invoked when deterministic code routing returns UNKNOWN and operation budget allows.
 * Output is strictly untrusted until validated against route and tool allowlists by {@link AgentWorkflowRouter}.
 */
public interface WorkflowIntentFallbackClassifier {

    FallbackClassification classify(String message, boolean hasAttachedMedia, long remainingDeadlineMs);

    record FallbackClassification(
            String intent,
            List<String> requestedTools,
            Integer inputTokens,
            Integer outputTokens,
            Integer totalTokens,
            int providerAttempts,
            int retryCount,
            String errorCode
    ) {}
}
