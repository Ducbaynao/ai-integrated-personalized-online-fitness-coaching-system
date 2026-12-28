package com.fitnesscoaching.platform.modules.auth.domain;

import java.time.Instant;
import java.util.UUID;

public record OneTimeTokenRecord(
        UUID id,
        UUID userId,
        String tokenType,
        String tokenHash,
        Instant expiresAt,
        Instant consumedAt,
        Instant createdAt
) {
    public static final String PURPOSE_EMAIL_VERIFICATION = "EMAIL_VERIFICATION";

    public static final String PURPOSE_RESET_GRANT = "PASSWORD_RESET_GRANT";
    public static final String PURPOSE_PASSWORD_RESET = "PASSWORD_RESET";

    public static OneTimeTokenRecord newCode(
            String purpose,
            UUID userId,
            String tokenHash,
            Instant expiresAt,
            Instant now
    ) {
        return new OneTimeTokenRecord(
                null,
                userId,
                purpose,
                tokenHash,
                expiresAt,
                null,
                now
        );
    }
}
