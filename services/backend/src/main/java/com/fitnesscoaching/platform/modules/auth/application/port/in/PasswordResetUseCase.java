package com.fitnesscoaching.platform.modules.auth.application.port.in;

public interface PasswordResetUseCase {
    void requestPasswordReset(String email);
    String verifyResetCode(String email, String otp);
    void resetPassword(String email, String resetToken, String newPassword);
}
