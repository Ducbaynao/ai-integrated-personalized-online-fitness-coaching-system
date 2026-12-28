package com.fitnesscoaching.platform.modules.auth.application.port.in;

public record ConfirmEmailCommand(String email, String otp) {
    @Override
    public String toString() {
        return "ConfirmEmailCommand[otp=" + (otp == null ? "null" : "[REDACTED]") + "]";
    }
}
