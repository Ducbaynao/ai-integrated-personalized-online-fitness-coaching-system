package com.fitnesscoaching.platform.modules.content.adapter.in.web.dto;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.UUID;
public record PublishKnowledgeVersionRequest(@NotBlank @Size(max=1000) String reason,
        @NotBlank String expectedContentHash, String stepUpPassword, UUID stepUpAuthenticationId) {
    public com.fitnesscoaching.platform.modules.content.application.port.in.PublishAdminKnowledgeCommand toCommand() {
        return new com.fitnesscoaching.platform.modules.content.application.port.in.PublishAdminKnowledgeCommand(reason(), expectedContentHash(), stepUpPassword(), stepUpAuthenticationId());
    }
    @Override public String toString() { return "PublishKnowledgeVersionRequest[REDACTED]"; }
}
