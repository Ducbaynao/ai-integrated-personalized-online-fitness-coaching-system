package com.fitnesscoaching.platform.modules.media.application.port.in;

import java.util.Optional;
import java.util.UUID;

public interface ExerciseImageMediaPort {

    String PURPOSE_AI_EXERCISE_IMAGE = "AI_EXERCISE_IMAGE";
    String PURPOSE_AI_INBODY_IMAGE = "AI_INBODY_IMAGE";

    record UploadedExerciseImage(
            UUID mediaId,
            String sha256,
            String contentType,
            long sizeBytes
    ) {}

    record AuthorizedMediaBytes(
            UUID mediaId,
            byte[] bytes,
            String contentType,
            String sha256
    ) {}

    UploadedExerciseImage uploadExerciseImage(UUID actorId, byte[] fileBytes, String filename);

    default UploadedExerciseImage uploadInbodyImage(UUID actorId, byte[] fileBytes, String filename) {
        throw new UnsupportedOperationException("InBody image upload is not supported.");
    }

    boolean isOwnedCleanMediaWithPurpose(UUID mediaId, UUID ownerUserId, String expectedPurpose);

    default boolean isOwnedCleanMedia(UUID mediaId, UUID ownerUserId) {
        return isOwnedCleanMediaWithPurpose(mediaId, ownerUserId, PURPOSE_AI_EXERCISE_IMAGE);
    }

    default Optional<UploadedExerciseImage> findOwnedCleanMediaMetadata(
            UUID mediaId,
            UUID expectedOwnerId,
            String expectedPurpose
    ) {
        return Optional.empty();
    }

    AuthorizedMediaBytes loadCleanOwnedMediaBytes(
            UUID mediaId,
            UUID expectedOwnerId,
            String expectedPurpose,
            int maxBytes
    );
}
