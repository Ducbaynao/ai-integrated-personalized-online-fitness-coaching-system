package com.fitnesscoaching.platform.modules.trainer.application.port.in;

import com.fitnesscoaching.platform.modules.trainer.domain.CoachingEligibility;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

public interface TrainerCoachingEligibilityQuery {

    CoachingEligibility getCoachingEligibility(UUID userId);

    default boolean isVerifiedTrainer(UUID userId) {
        return canCoach(userId);
    }

    default boolean canCoach(UUID userId) {
        return getCoachingEligibility(userId).eligible();
    }

    default Map<UUID, Boolean> canCoachAll(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, Boolean> map = new LinkedHashMap<>();
        for (UUID userId : userIds) {
            if (userId != null && !map.containsKey(userId)) {
                map.put(userId, canCoach(userId));
            }
        }
        return map;
    }
}
