package com.fitnesscoaching.platform.modules.user.application.port.in;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.UUID;

/** Account-owned cutoff; callers never inspect Account persistence themselves. */
public interface AccountErasureFence {
    boolean isActiveWithoutErasure(UUID userId);
    /** Hold a shared Account row lock until the caller's domain transaction ends. */
    boolean lockActiveWithoutErasure(UUID userId);
    boolean lockCleanupAuthorized(UUID userId, UUID requestId);

    default Set<UUID> activeUserIdsWithoutErasure(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Set.of();
        }
        Set<UUID> active = new LinkedHashSet<>();
        for (UUID id : userIds) {
            if (id != null && isActiveWithoutErasure(id)) {
                active.add(id);
            }
        }
        return active;
    }
}
