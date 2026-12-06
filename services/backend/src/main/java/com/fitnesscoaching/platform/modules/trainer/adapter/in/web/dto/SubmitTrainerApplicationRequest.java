package com.fitnesscoaching.platform.modules.trainer.adapter.in.web.dto;

import com.fitnesscoaching.platform.modules.trainer.application.port.in.SubmitTrainerApplicationCommand;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record SubmitTrainerApplicationRequest(
        List<@NotNull(message = "Certificate ID cannot be null") UUID> certificateIds,
        List<@NotNull(message = "Document media ID cannot be null") UUID> documentMediaIds,
        @Size(max = 2000, message = "Applicant note cannot exceed 2000 characters")
        String applicantNote,
        @Size(max = 80, message = "Full name cannot exceed 80 characters")
        String fullName,
        LocalDate dateOfBirth,
        @Size(max = 32, message = "Gender cannot exceed 32 characters")
        String gender,
        @Size(max = 160, message = "Contact email cannot exceed 160 characters")
        String contactEmail,
        @Size(max = 32, message = "Contact phone cannot exceed 32 characters")
        String contactPhone,
        @DecimalMin(value = "0.0", message = "Years of experience cannot be negative")
        @DecimalMax(value = "70.0", message = "Years of experience cannot exceed 70")
        @Digits(integer = 2, fraction = 2, message = "Years of experience format is invalid")
        BigDecimal yearsExperience,
        @Size(max = 300, message = "Specialties cannot exceed 300 characters")
        String specialties,
        @Size(max = 2000, message = "Bio cannot exceed 2000 characters")
        String bio,
        @Size(max = 2000, message = "Achievements cannot exceed 2000 characters")
        String achievements,
        @Size(max = 300, message = "Certificate title cannot exceed 300 characters")
        String certificateTitle,
        @Size(max = 64, message = "Submission key cannot exceed 64 characters")
        String submissionKey,
        UUID idCardFrontMediaId,
        UUID idCardBackMediaId,
        UUID faceCaptureMediaId,
        @Size(max = 64, message = "Collection session ID cannot exceed 64 characters")
        String collectionSessionId
) {
    public SubmitTrainerApplicationCommand toCommand(UUID trainerId) {
        return new SubmitTrainerApplicationCommand(
                trainerId,
                certificateIds != null ? certificateIds : List.of(),
                documentMediaIds != null ? documentMediaIds : List.of(),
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
                collectionSessionId
        );
    }
}
