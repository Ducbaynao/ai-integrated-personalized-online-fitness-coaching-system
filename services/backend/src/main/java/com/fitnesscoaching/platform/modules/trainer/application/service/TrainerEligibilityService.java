package com.fitnesscoaching.platform.modules.trainer.application.service;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerCoachingEligibilityQuery;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerAvailabilityQuery;
import com.fitnesscoaching.platform.modules.trainer.application.port.out.TrainerProfilePort;
import com.fitnesscoaching.platform.modules.trainer.domain.CoachingEligibility;
import com.fitnesscoaching.platform.modules.trainer.domain.TrainerProfile;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import com.fitnesscoaching.platform.modules.user.application.port.out.CoachingAuthorityQuery;
import org.springframework.stereotype.Service;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
public class TrainerEligibilityService implements TrainerCoachingEligibilityQuery, CoachingAuthorityQuery,
        TrainerAvailabilityQuery {

    private final TrainerProfilePort trainerProfilePort;
    private final UserAccountStatusQuery userAccountStatusQuery;
    private final UserRoleQuery userRoleQuery;

    public TrainerEligibilityService(
            TrainerProfilePort trainerProfilePort,
            UserAccountStatusQuery userAccountStatusQuery,
            UserRoleQuery userRoleQuery
    ) {
        this.trainerProfilePort = trainerProfilePort;
        this.userAccountStatusQuery = userAccountStatusQuery;
        this.userRoleQuery = userRoleQuery;
    }

    @Override
    public boolean isVerifiedTrainer(UUID userId) {
        // An application already creates the TRAINER role, before admin approval.
        return trainerProfilePort.findByUserId(userId)
                .map(profile -> profile.verificationStatus() == com.fitnesscoaching.platform.modules.trainer.domain.TrainerVerificationStatus.VERIFIED)
                .orElse(false);
    }

    @Override
    public boolean canCoach(UUID userId) {
        return getCoachingEligibility(userId).eligible();
    }

    @Override
    public Map<UUID, Boolean> canCoachAll(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Map.of();
        }
        List<UUID> distinct = userIds.stream().filter(Objects::nonNull).distinct().toList();
        if (distinct.isEmpty()) {
            return Map.of();
        }
        Map<UUID, AccountStatus> statuses = userAccountStatusQuery.getAccountStatuses(distinct);
        Set<UUID> trainerRoles = userRoleQuery.usersWithActiveRole(distinct, "TRAINER");
        Map<UUID, TrainerProfile> profiles = trainerProfilePort.findByUserIds(distinct);

        Map<UUID, Boolean> result = new LinkedHashMap<>();
        for (UUID id : distinct) {
            boolean eligible = CoachingEligibility.evaluate(
                    statuses.get(id),
                    trainerRoles.contains(id),
                    profiles.get(id)
            ).eligible();
            result.put(id, eligible);
        }
        return result;
    }

    @Override
    public CoachingEligibility getCoachingEligibility(UUID userId) {
        if (userId == null) {
            return CoachingEligibility.evaluate(null, false, null);
        }

        AccountStatus accountStatus = userAccountStatusQuery.getAccountStatus(userId).orElse(null);
        boolean hasActiveTrainerRole = userRoleQuery.hasActiveRole(userId, "TRAINER");
        TrainerProfile profile = trainerProfilePort.findByUserId(userId).orElse(null);

        return CoachingEligibility.evaluate(accountStatus, hasActiveTrainerRole, profile);
    }

    @Override
    public Set<UUID> acceptingTrainers(Collection<UUID> ids) {
        if (ids.isEmpty()) return Set.of();
        var eligible = canCoachAll(ids);
        var profiles = trainerProfilePort.findByUserIds(ids.stream().distinct().toList());
        return profiles.entrySet().stream().filter(e -> Boolean.TRUE.equals(eligible.get(e.getKey()))
                && e.getValue().isAcceptingStudents()).map(Map.Entry::getKey).collect(java.util.stream.Collectors.toSet());
    }

    @Override
    public boolean isAcceptingStudents(UUID userId) {
        return getCoachingEligibility(userId).eligible()
                && trainerProfilePort.findByUserId(userId)
                .map(TrainerProfile::isAcceptingStudents).orElse(false);
    }

    @Override
    public void lockForCoachingDecision(UUID trainerId) {
        // Caller holds the Student row first; all reads below occur after these locks.
        userRoleQuery.lockTrainerCapability(trainerId);
        trainerProfilePort.lockForCoachingDecision(trainerId);
    }
}
