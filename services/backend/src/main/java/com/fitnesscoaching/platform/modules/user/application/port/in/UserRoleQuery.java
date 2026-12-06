package com.fitnesscoaching.platform.modules.user.application.port.in;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public interface UserRoleQuery {

    boolean hasActiveRole(UUID userId, String roleCode);

    default Set<UUID> usersWithActiveRole(Collection<UUID> userIds, String roleCode) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        Set<UUID> result = new LinkedHashSet<>();
        for (UUID userId : userIds) {
            if (userId != null && hasActiveRole(userId, roleCode)) {
                result.add(userId);
            }
        }
        return result;
    }

    List<String> getActiveRoles(UUID userId);

    /**
     * Lock account then TRAINER role rows for a coaching decision in the caller's transaction.
     * Implementations must serialize non-key writers without blocking FK KEY SHARE checks.
     */
    void lockTrainerCapability(UUID userId);
}
