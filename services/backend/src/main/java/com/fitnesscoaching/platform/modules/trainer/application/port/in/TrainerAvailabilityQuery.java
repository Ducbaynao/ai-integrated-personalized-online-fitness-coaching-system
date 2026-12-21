package com.fitnesscoaching.platform.modules.trainer.application.port.in;

import java.util.UUID;

public interface TrainerAvailabilityQuery {
    java.util.Set<UUID> acceptingTrainers(java.util.Collection<UUID> ids);
    void lockForCoachingDecision(UUID trainerId);
    boolean isAcceptingStudents(UUID trainerId);
}
