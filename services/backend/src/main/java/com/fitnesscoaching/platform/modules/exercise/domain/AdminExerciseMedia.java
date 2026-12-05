package com.fitnesscoaching.platform.modules.exercise.domain;
import java.util.UUID;
public record AdminExerciseMedia(UUID mediaId, UUID variationId, String variationName,
        String filename, String contentType, Long sizeBytes, String scanStatus) {}
