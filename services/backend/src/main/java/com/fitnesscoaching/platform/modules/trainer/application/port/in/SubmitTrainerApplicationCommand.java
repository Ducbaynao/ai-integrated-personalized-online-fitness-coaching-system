package com.fitnesscoaching.platform.modules.trainer.application.port.in;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record SubmitTrainerApplicationCommand(
        UUID trainerId,
        List<UUID> certificateIds,
        List<UUID> documentMediaIds,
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
        UUID idCardFrontMediaId,
        UUID idCardBackMediaId,
        UUID faceCaptureMediaId,
        String collectionSessionId
) {
    public SubmitTrainerApplicationCommand {
        certificateIds = certificateIds != null ? List.copyOf(certificateIds) : List.of();
        documentMediaIds = documentMediaIds != null ? List.copyOf(documentMediaIds) : List.of();
    }

    public SubmitTrainerApplicationCommand(
            UUID trainerId,
            List<UUID> certificateIds,
            List<UUID> documentMediaIds,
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
            UUID idCardFrontMediaId,
            UUID idCardBackMediaId,
            UUID faceCaptureMediaId
    ) {
        this(
                trainerId,
                certificateIds,
                documentMediaIds,
                applicantNote,
                fullName,
                dateOfBirth,
                gender,
                contactEmail,
                contactPhone,
                yearsExperience,
                specialties,
                bio,
                achievements,
                certificateTitle,
                submissionKey,
                idCardFrontMediaId,
                idCardBackMediaId,
                faceCaptureMediaId,
                null
        );
    }

    public SubmitTrainerApplicationCommand(
            UUID trainerId,
            List<UUID> certificateIds,
            List<UUID> documentMediaIds,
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
            String submissionKey
    ) {
        this(
                trainerId,
                certificateIds,
                documentMediaIds,
                applicantNote,
                fullName,
                dateOfBirth,
                gender,
                contactEmail,
                contactPhone,
                yearsExperience,
                specialties,
                bio,
                achievements,
                certificateTitle,
                submissionKey,
                null,
                null,
                null
        );
    }

    public SubmitTrainerApplicationCommand(
            UUID trainerId,
            List<UUID> certificateIds,
            List<UUID> documentMediaIds,
            String applicantNote
    ) {
        this(
                trainerId,
                certificateIds,
                documentMediaIds,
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
                null,
                null,
                null
        );
    }
}
