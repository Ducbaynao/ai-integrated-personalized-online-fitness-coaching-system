package com.fitnesscoaching.platform.modules.trainer.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record TrainerApplication(
        UUID id,
        UUID trainerId,
        TrainerVerificationStatus status,
        Instant submittedAt,
        Instant reviewedAt,
        UUID reviewedBy,
        String rejectionReason,
        String reviewNotes,
        String applicantNote,
        String fullName,
        LocalDate dateOfBirth,
        String gender,
        String contactEmail,
        String contactPhone,
        BigDecimal yearsExperience,
        String specialties,
        String bio,
        String achievements,
        String certificateTitle,
        String submissionKey,
        List<UUID> certificateIds,
        List<UUID> documentMediaIds,
        List<TrainerVerificationDocumentInfo> documents,
        Instant createdAt,
        Instant updatedAt
) {
    public TrainerApplication {
        certificateIds = certificateIds != null ? List.copyOf(certificateIds) : List.of();
        documentMediaIds = documentMediaIds != null ? List.copyOf(documentMediaIds) : List.of();
        documents = documents != null ? List.copyOf(documents) : List.of();
    }

    public TrainerApplication(
            UUID id,
            UUID trainerId,
            TrainerVerificationStatus status,
            Instant submittedAt,
            Instant reviewedAt,
            UUID reviewedBy,
            String rejectionReason,
            String reviewNotes,
            String applicantNote,
            List<UUID> certificateIds,
            List<UUID> documentMediaIds,
            Instant createdAt,
            Instant updatedAt
    ) {
        this(
                id,
                trainerId,
                status,
                submittedAt,
                reviewedAt,
                reviewedBy,
                rejectionReason,
                reviewNotes,
                applicantNote,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                certificateIds,
                documentMediaIds,
                List.of(),
                createdAt,
                updatedAt
        );
    }

    public TrainerApplication(
            UUID id,
            UUID trainerId,
            TrainerVerificationStatus status,
            Instant submittedAt,
            Instant reviewedAt,
            UUID reviewedBy,
            String rejectionReason,
            String applicantNote,
            List<UUID> certificateIds,
            List<UUID> documentMediaIds,
            Instant createdAt,
            Instant updatedAt
    ) {
        this(id, trainerId, status, submittedAt, reviewedAt, reviewedBy, rejectionReason, null, applicantNote, certificateIds, documentMediaIds, createdAt, updatedAt);
    }
}
