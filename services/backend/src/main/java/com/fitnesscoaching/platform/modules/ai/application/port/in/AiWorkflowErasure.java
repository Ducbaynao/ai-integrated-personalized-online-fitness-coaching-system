package com.fitnesscoaching.platform.modules.ai.application.port.in;

import java.util.UUID;

/** Account erasure port for WF-07 workflow drafts, revisions, and conversation contexts. */
public interface AiWorkflowErasure {
    void minimizeWorkflowData(UUID userId, UUID erasureRequestId);
}
