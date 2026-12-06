package com.fitnesscoaching.platform.modules.trainer.application.port.in;

import com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationDocumentInfo;

import java.util.UUID;

public interface UploadTrainerVerificationDocumentUseCase {

    default TrainerVerificationDocumentInfo uploadDocument(UUID trainerId, String filename, String declaredContentType, byte[] bytes) {
        return uploadDocument(trainerId, filename, declaredContentType, bytes, "VERIFICATION_DOCUMENT");
    }

    default TrainerVerificationDocumentInfo uploadDocument(
            UUID trainerId,
            String filename,
            String declaredContentType,
            byte[] bytes,
            String documentType
    ) {
        return uploadDocument(trainerId, filename, declaredContentType, bytes, documentType, null);
    }

    TrainerVerificationDocumentInfo uploadDocument(
            UUID trainerId,
            String filename,
            String declaredContentType,
            byte[] bytes,
            String documentType,
            String collectionSessionId
    );
}
