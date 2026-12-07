package com.fitnesscoaching.platform.modules.student.application.port.in;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;

/** Published Student-module query for cross-module capability checks. */
public interface StudentCapabilityQuery {
    boolean hasProfile(UUID userId);

    default Set<UUID> usersWithProfiles(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        Set<UUID> result = new LinkedHashSet<>();
        for (UUID userId : userIds) {
            if (userId != null && hasProfile(userId)) {
                result.add(userId);
            }
        }
        return result;
    }
}
