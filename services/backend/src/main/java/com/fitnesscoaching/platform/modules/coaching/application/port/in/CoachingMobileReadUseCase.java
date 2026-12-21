package com.fitnesscoaching.platform.modules.coaching.application.port.in;

import com.fitnesscoaching.platform.modules.coaching.domain.CoachingState.Relationship;
import com.fitnesscoaching.platform.modules.trainer.application.model.TrainerDirectoryPage;
import com.fitnesscoaching.platform.modules.user.application.model.UserDisplaySummary;

import java.util.List;
import java.util.UUID;

public interface CoachingMobileReadUseCase {
    record Access(UUID periodId, String workoutAccess, Long grantVersion, boolean canAccept) {}
    java.util.Map<UUID, Access> access(UUID actor, List<Relationship> rows);
    List<Relationship> contacts(UUID actor, int page, int size, String studentName);
    TrainerDirectoryPage discoverTrainers(UUID actorId, String displayNameQuery, int page, int size);

    UserDisplaySummary lookupStudent(UUID actorId, String email);

    List<Relationship> relationships(UUID actorId, int page, int size, String studentName);
}
