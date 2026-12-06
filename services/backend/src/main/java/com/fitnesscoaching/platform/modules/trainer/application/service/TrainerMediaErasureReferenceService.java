package com.fitnesscoaching.platform.modules.trainer.application.service;

import com.fitnesscoaching.platform.modules.media.application.port.out.NonChatMediaReferencePort;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerApplicationPort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.Set;
import java.util.UUID;

/**
 * Exposes Trainer-module media references (identity collection upload sessions,
 * submitted verification documents, and certificates) across the Media boundary
 * without leaking Trainer persistence details.
 */
@Service
public class TrainerMediaErasureReferenceService implements NonChatMediaReferencePort {

    private static final Set<MediaForeignKey> COVERED_FKS = Set.of(
            new MediaForeignKey("fitness", "trainer_identity_upload_sessions", "media_id"),
            new MediaForeignKey("fitness", "trainer_verification_documents", "media_id"),
            new MediaForeignKey("fitness", "trainer_certificates", "document_media_id")
    );

    private final TrainerApplicationPort trainerApplicationPort;

    public TrainerMediaErasureReferenceService(TrainerApplicationPort trainerApplicationPort) {
        this.trainerApplicationPort = trainerApplicationPort;
    }

    @Override
    public Set<MediaForeignKey> coveredForeignKeys() {
        return COVERED_FKS;
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY, readOnly = true)
    public boolean isReferenced(UUID mediaId) {
        return mediaId != null && trainerApplicationPort.hasAnyTrainerMediaReference(mediaId);
    }
}
