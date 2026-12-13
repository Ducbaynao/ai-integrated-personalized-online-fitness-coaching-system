package com.fitnesscoaching.platform.modules.exercise.application.service;

import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.common.storage.BinaryMediaStorage;
import com.fitnesscoaching.platform.modules.exercise.application.port.out.ExerciseImageQuery;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.Objects;
import java.util.UUID;

@Service
public class ExerciseImageService {
    private final ExerciseImageQuery query;
    private final BinaryMediaStorage storage;
    public ExerciseImageService(ExerciseImageQuery query,
            @Qualifier("binaryMediaStorage") BinaryMediaStorage storage) {
        this.query = query;
        this.storage = storage;
    }

    @Transactional(readOnly = true)
    public ImageContent read(UUID exerciseId, UUID mediaId) {
        var location = query.find(exerciseId, mediaId)
                .filter(item -> Objects.equals(item.bucket(), storage.bucket()))
                .orElseThrow(() -> new ExerciseNotFoundException("Exercise image is unavailable"));
        return new ImageContent(storage.loadFile(location.objectKey()), location.contentType());
    }
    public record ImageContent(byte[] bytes, String contentType) {}
}
