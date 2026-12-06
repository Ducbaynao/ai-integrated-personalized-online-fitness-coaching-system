package com.fitnesscoaching.platform.modules.coaching.application.port.in;

import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface CurrentCoachingContextQuery {
    Optional<CurrentCoachingContext> findEffectiveContext(UUID studentId, boolean lock);

    default Map<UUID, CurrentCoachingContext> findEffectiveContexts(Collection<UUID> studentIds) {
        if (studentIds == null || studentIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, CurrentCoachingContext> map = new LinkedHashMap<>();
        for (UUID studentId : studentIds) {
            if (studentId != null && !map.containsKey(studentId)) {
                findEffectiveContext(studentId, false).ifPresent(ctx -> map.put(studentId, ctx));
            }
        }
        return map;
    }

    default List<UUID> findCurrentHumanCoachPeriodIdsForTrainer(UUID trainerId) {
        return List.of();
    }

    record CurrentCoachingContext(UUID periodId, Mode mode, UUID relationshipId, UUID trainerId,
                                  Instant startedAt, Instant scheduledEndAt) {}
    enum Mode { HUMAN_COACH, SELF_DIRECTED }
}
