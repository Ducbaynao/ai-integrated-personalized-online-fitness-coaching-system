package com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.UUID;
public record ToggleAiFeatureApiRequest(
 @NotNull Boolean enabled,
 @NotBlank @Size(max = 1000) String reason,
 @NotNull Boolean expectedEnabled,
 Instant expectedUpdatedAt,
 @Size(max = 200) String stepUpPassword,
 UUID stepUpAuthenticationId
) {
 public ToggleAiFeatureApiRequest(Boolean enabled, String reason) { this(enabled, reason, null, null, null, null); }
    public com.fitnesscoaching.platform.modules.ai.application.port.in.ChangeAdminAiFeatureCommand toCommand() {
        return new com.fitnesscoaching.platform.modules.ai.application.port.in.ChangeAdminAiFeatureCommand(enabled(), reason(), expectedEnabled(), expectedUpdatedAt(), stepUpPassword(), stepUpAuthenticationId());
    }
    @Override public String toString() { return "ToggleAiFeatureApiRequest[REDACTED]"; }
}
