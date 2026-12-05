package com.fitnesscoaching.platform.modules.trainer.adapter.in.web.dto;

import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplicationHistory;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus;
import java.time.Instant;
import java.util.UUID;

public record AdminTrainerApplicationHistoryResponse(UUID id, TrainerVerificationStatus fromStatus,
        TrainerVerificationStatus toStatus, UUID changedBy, String changedByName, String reason, Instant changedAt) {
    public static AdminTrainerApplicationHistoryResponse fromDomain(TrainerApplicationHistory history, String name) {
        return new AdminTrainerApplicationHistoryResponse(history.id(), history.fromStatus(), history.toStatus(),
                history.changedBy(), name, history.reason(), history.changedAt());
    }
}
