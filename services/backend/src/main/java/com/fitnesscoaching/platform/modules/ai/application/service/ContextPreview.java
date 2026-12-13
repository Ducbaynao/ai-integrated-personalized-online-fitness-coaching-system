package com.fitnesscoaching.platform.modules.ai.application.service;
import java.util.UUID;
import java.util.function.BooleanSupplier;

/** Optional test-classpath port. Has no workflow command or application result type. */
public interface ContextPreview {
    default int previewSeconds(){return 3;}
    boolean enabled(UUID actor, UUID subject);
    String reply(UUID actor, UUID subject, UUID conversation, int turn, AgentTimeContext time,
                 PlanIntent parsed, String text, BooleanSupplier authorized);
}
