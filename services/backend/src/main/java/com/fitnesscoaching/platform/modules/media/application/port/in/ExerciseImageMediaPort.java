package com.fitnesscoaching.platform.modules.media.application.port.in;

import java.util.UUID;

public interface ExerciseImageMediaPort {

    String PURPOSE_AI_EXERCISE_IMAGE = "AI_EXERCISE_IMAGE";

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

    boolean isOwnedCleanMediaWithPurpose(UUID mediaId, UUID ownerUserId, String expectedPurpose);

    AuthorizedMediaBytes loadCleanOwnedMediaBytes(
            UUID mediaId,
            UUID expectedOwnerId,
            String expectedPurpose,
            int maxBytes
    );
}
