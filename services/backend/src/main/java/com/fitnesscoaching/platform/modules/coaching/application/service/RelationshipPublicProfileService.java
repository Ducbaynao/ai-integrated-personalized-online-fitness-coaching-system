package com.fitnesscoaching.platform.modules.coaching.application.service;

import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase;
import com.fitnesscoaching.platform.modules.trainer.application.model.TrainerPublicPreview;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerPublicPreviewQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserDirectoryQuery;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;
import java.util.UUID;

/** Reuses existing public projections; relationship access never unlocks private account fields. */
@Service
public class RelationshipPublicProfileService {
    private final CoachingLifecycleUseCase lifecycle;
    private final UserDirectoryQuery users;
    private final TrainerPublicPreviewQuery trainers;

    public RelationshipPublicProfileService(CoachingLifecycleUseCase lifecycle, UserDirectoryQuery users,
                                            TrainerPublicPreviewQuery trainers) {
        this.lifecycle = lifecycle; this.users = users; this.trainers = trainers;
    }

    public record PublicProfile(String displayName, String role, TrainerPublicPreview trainerSummary) {}

    @Transactional(readOnly = true)
    public PublicProfile get(UUID actor, UUID relationshipId) {
        var relationship = lifecycle.detail(actor, relationshipId).relationship();
        var counterparty = relationship.counterparty(actor);
        var display = users.findDisplaySummaries(List.of(counterparty)).get(counterparty);
        boolean trainer = counterparty.equals(relationship.trainerId());
        return new PublicProfile(display == null ? null : display.displayName(), trainer ? "TRAINER" : "STUDENT",
                trainer ? trainers.findPublicPreview(counterparty).orElse(null) : null);
    }
}
