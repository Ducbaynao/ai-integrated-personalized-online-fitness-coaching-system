package com.fitnesscoaching.platform.modules.exercise.application.port.out;
import com.fitnesscoaching.platform.modules.exercise.domain.AdminExerciseMedia;
import java.util.List;
import java.util.UUID;
public interface ExerciseMediaRepository {
    List<AdminExerciseMedia> list(UUID exerciseId);
    void replace(UUID exerciseId, UUID variationId, UUID mediaId, long expectedVersion);
    void remove(UUID exerciseId, UUID variationId, long expectedVersion);
    String objectKey(UUID exerciseId, UUID mediaId);
}
