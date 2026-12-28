package com.fitnesscoaching.platform.modules.trainer.adapter.in.web.dto;

import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplication;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record AdminTrainerApplicationResponse(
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
        List<UUID> certificateIds,
        List<UUID> documentMediaIds,
        List<AdminTrainerDocumentResponse> documents,
        Instant createdAt,
        Instant updatedAt,
        String trainerName,
        List<AdminTrainerApplicationHistoryResponse> statusHistory,
        Boolean hasCurrentCoach
) {
    public static AdminTrainerApplicationResponse fromDomain(TrainerApplication app) {
        return fromDomain(app, null);
    }

    public static AdminTrainerApplicationResponse fromDomain(TrainerApplication app, String trainerName) {
        return fromDomain(app, trainerName, null);
    }

    public static AdminTrainerApplicationResponse fromDomain(TrainerApplication app, String trainerName,
            List<AdminTrainerApplicationHistoryResponse> statusHistory) {
        return fromDomain(app, trainerName, statusHistory, null);
    }

    public static AdminTrainerApplicationResponse fromDomain(TrainerApplication app, String trainerName,
            List<AdminTrainerApplicationHistoryResponse> statusHistory, Boolean hasCurrentCoach) {
        if (app == null) {
            return null;
        }
        List<AdminTrainerDocumentResponse> docs = app.documents().stream()
                .map(d -> AdminTrainerDocumentResponse.fromDomain(app.id(), d))
                .toList();
        return new AdminTrainerApplicationResponse(
                app.id(),
                app.trainerId(),
                app.status(),
                app.submittedAt(),
                app.reviewedAt(),
                app.reviewedBy(),
                app.rejectionReason(),
                app.reviewNotes(),
                app.applicantNote(),
                app.fullName(),
                app.dateOfBirth(),
                app.gender(),
                app.contactEmail(),
                app.contactPhone(),
                app.yearsExperience(),
                app.specialties(),
                app.bio(),
                app.achievements(),
                app.certificateTitle(),
                app.certificateIds(),
                app.documentMediaIds(),
                docs,
                app.createdAt(),
                app.updatedAt(),
                trainerName,
                statusHistory, hasCurrentCoach
        );
    }
}
