package com.fitnesscoaching.platform.modules.auth.application.port.in;

public interface ConfirmEmailUseCase {

    void resendVerification(String email);

    void confirmEmail(ConfirmEmailCommand command);
}
