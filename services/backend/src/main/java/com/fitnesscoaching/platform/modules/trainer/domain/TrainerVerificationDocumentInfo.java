package com.fitnesscoaching.platform.modules.trainer.domain;

import java.time.Instant;
import java.util.UUID;

public record TrainerVerificationDocumentInfo(
        UUID id,
        String originalFilename,
        String contentType,
        long sizeBytes,
        String scanStatus,
        String documentType,
        Instant createdAt
) {
    public TrainerVerificationDocumentInfo(
            UUID id,
            String originalFilename,
            String contentType,
            long sizeBytes,
            String scanStatus,
            Instant createdAt
    ) {
        this(id, originalFilename, contentType, sizeBytes, scanStatus, "VERIFICATION_DOCUMENT", createdAt);
    }
}
