package com.fitnesscoaching.platform.modules.auth.application.port.out;

import com.fitnesscoaching.platform.modules.auth.domain.OneTimeTokenRecord;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface OneTimeTokenPort {

    OneTimeTokenRecord saveAndFlush(OneTimeTokenRecord token);

    Optional<OneTimeTokenRecord> findLatestUnused(UUID userId, String purpose);

    void invalidate(UUID userId, String purpose, Instant now);

    void recordFailure(UUID id, Instant now);

    long countIssuedSince(UUID userId, String purpose, Instant since);

    int consumeToken(UUID id, Instant currentTime);
}
