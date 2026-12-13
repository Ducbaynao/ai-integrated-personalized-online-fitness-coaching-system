package com.fitnesscoaching.platform.modules.user.application.port.out;

import java.util.UUID;

/**
 * Consumer-owned outbound query port for checking coaching authority.
 * Implemented by the trainer module to evaluate coaching eligibility
 * without coupling the user module to trainer internals.
 */
public interface CoachingAuthorityQuery {

    boolean canCoach(UUID userId);

    /** Implementations batch capability projection; no coaching authority is granted by the result. */
    default java.util.Map<UUID, Boolean> canCoachAll(java.util.Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) return java.util.Map.of();
        java.util.Map<UUID, Boolean> result = new java.util.LinkedHashMap<>();
        for (UUID id : userIds) if (id != null) result.computeIfAbsent(id, this::canCoach);
        return result;
    }
}
