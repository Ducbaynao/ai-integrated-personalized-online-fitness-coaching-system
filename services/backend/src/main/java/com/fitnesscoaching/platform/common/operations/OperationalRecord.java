package com.fitnesscoaching.platform.common.operations;
import java.time.Instant;
import java.util.UUID;
/** Explicit operational metadata allowlist. Never includes recipient, content or storage references. */
public record OperationalRecord(UUID id, String kind, String status, Integer attemptCount,
        Integer maxAttempts, Instant nextAttemptAt, Instant createdAt, UUID relatedId, Long count) {}
