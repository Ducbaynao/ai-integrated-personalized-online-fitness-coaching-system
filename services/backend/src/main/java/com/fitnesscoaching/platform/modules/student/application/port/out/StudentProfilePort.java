package com.fitnesscoaching.platform.modules.student.application.port.out;

import com.fitnesscoaching.platform.modules.student.domain.StudentProfile;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface StudentProfilePort {

    Optional<StudentProfile> findByUserId(UUID userId);

    boolean existsByUserId(UUID userId);

    default Set<UUID> findExistingUserIds(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        Set<UUID> existing = new LinkedHashSet<>();
        for (UUID userId : userIds) {
            if (userId != null && existsByUserId(userId)) {
                existing.add(userId);
            }
        }
        return existing;
    }

    StudentProfile save(StudentProfile profile);

    StudentProfile update(StudentProfile profile);
}
