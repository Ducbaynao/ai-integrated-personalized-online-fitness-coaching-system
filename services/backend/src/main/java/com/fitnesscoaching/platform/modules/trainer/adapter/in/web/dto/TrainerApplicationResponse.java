package com.fitnesscoaching.platform.modules.trainer.adapter.in.web.dto;

import com.fitnesscoaching.platform.modules.trainer.domain.TrainerApplication;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record TrainerApplicationResponse(
        UUID id,
        UUID trainerId,
        TrainerVerificationStatus status,
        Instant submittedAt,
        Instant reviewedAt,
        String rejectionReason,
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
        List<UUID> documentMediaIds,
        List<TrainerDocumentUploadResponse> documents,
        Instant updatedAt
) {
    public static TrainerApplicationResponse fromDomain(TrainerApplication app) {
        if (app == null) {
            return null;
        }
        List<TrainerDocumentUploadResponse> docs = app.documents().stream()
                .map(d -> new TrainerDocumentUploadResponse(
                        d.id(),
                        d.originalFilename(),
                        d.contentType(),
                        d.sizeBytes(),
                        d.scanStatus(),
                        d.documentType(),
                        d.createdAt()
                ))
                .toList();
        return new TrainerApplicationResponse(
                app.id(),
                app.trainerId(),
                app.status(),
                app.submittedAt(),
                app.reviewedAt(),
                app.rejectionReason(),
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
                app.documentMediaIds(),
                docs,
                app.updatedAt()
        );
    }
}
