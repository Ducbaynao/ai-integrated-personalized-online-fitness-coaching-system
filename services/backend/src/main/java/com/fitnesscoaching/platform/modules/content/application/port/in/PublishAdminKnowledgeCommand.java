package com.fitnesscoaching.platform.modules.content.application.port.in;

public record PublishAdminKnowledgeCommand(String reason, String expectedContentHash, String stepUpPassword, java.util.UUID stepUpAuthenticationId) {
    @Override public String toString() { return "PublishAdminKnowledgeCommand[REDACTED]"; }
}
