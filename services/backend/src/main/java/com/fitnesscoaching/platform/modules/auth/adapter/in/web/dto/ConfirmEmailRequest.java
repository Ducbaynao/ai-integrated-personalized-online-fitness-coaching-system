package com.fitnesscoaching.platform.modules.auth.adapter.in.web.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record ConfirmEmailRequest(
        @NotBlank @Email @Size(max = 320) String email,
        @NotBlank @Pattern(regexp = "[0-9]{6}") String otp
) {
    @Override
    public String toString() {
        return "ConfirmEmailRequest[otp=" + (otp == null ? "null" : "[REDACTED]") + "]";
    }
}
