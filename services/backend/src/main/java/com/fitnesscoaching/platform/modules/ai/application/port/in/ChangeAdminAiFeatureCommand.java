package com.fitnesscoaching.platform.modules.ai.application.port.in;

public record ChangeAdminAiFeatureCommand(Boolean enabled, String reason, Boolean expectedEnabled, java.time.Instant expectedUpdatedAt, String stepUpPassword, java.util.UUID stepUpAuthenticationId) {
    @Override public String toString() { return "ChangeAdminAiFeatureCommand[REDACTED]"; }
}
