package com.fitnesscoaching.platform.modules.trainer.domain;

import java.time.Instant;
import java.util.UUID;

public record TrainerApplicationHistory(UUID id, TrainerVerificationStatus fromStatus,
        TrainerVerificationStatus toStatus, UUID changedBy, String reason, Instant changedAt) {}
