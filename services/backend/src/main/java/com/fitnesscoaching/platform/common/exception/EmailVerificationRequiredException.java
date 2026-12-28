package com.fitnesscoaching.platform.common.exception;

public final class EmailVerificationRequiredException extends AccountUnavailableException {
    public EmailVerificationRequiredException() {
        super("Confirm your email address before signing in.");
    }
}
