package com.fitnesscoaching.platform.modules.exercise.application.port.out;

import java.util.Optional;
import java.util.UUID;

public interface ExerciseImageQuery {
    Optional<ImageLocation> find(UUID exerciseId, UUID mediaId);
    record ImageLocation(String bucket, String objectKey, String contentType) {}
}
