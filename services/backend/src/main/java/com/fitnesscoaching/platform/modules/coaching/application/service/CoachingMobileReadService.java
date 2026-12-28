package com.fitnesscoaching.platform.modules.coaching.application.service;

import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
import com.fitnesscoaching.platform.common.exception.StudentCapabilityUnavailableException;
import com.fitnesscoaching.platform.common.exception.TrainerCapabilityUnavailableException;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.CoachingFailure;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingMobileReadUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.out.CoachingStore;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingState.Relationship;
import com.fitnesscoaching.platform.modules.student.application.port.in.StudentCapabilityQuery;
import com.fitnesscoaching.platform.modules.trainer.application.model.TrainerDirectoryPage;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerAvailabilityQuery;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerCoachingEligibilityQuery;
import com.fitnesscoaching.platform.modules.trainer.application.port.in.TrainerDirectoryQuery;
import com.fitnesscoaching.platform.modules.user.application.model.UserDisplaySummary;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserDirectoryQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserRoleQuery;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fitnesscoaching.platform.modules.chat.FriendshipQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.out.CoachingSharingStore;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import java.util.Map;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@Service
public class CoachingMobileReadService implements CoachingMobileReadUseCase {
    private final CoachingStore store;
    private final CurrentCoachingContextQuery contexts;
    private final CoachingSharingStore sharing;
    private final FriendshipQuery friends;
    private final UserAccountStatusQuery accounts;
    private final UserRoleQuery roles;
    private final UserDirectoryQuery users;
    private final StudentCapabilityQuery students;
    private final TrainerCoachingEligibilityQuery trainers;
    private final TrainerAvailabilityQuery availability;
    private final TrainerDirectoryQuery directory;

    public CoachingMobileReadService(CoachingStore store, UserAccountStatusQuery accounts,
                                     UserRoleQuery roles, UserDirectoryQuery users,
                                     StudentCapabilityQuery students,
                                     TrainerCoachingEligibilityQuery trainers,
                                     TrainerAvailabilityQuery availability,
                                     TrainerDirectoryQuery directory, CurrentCoachingContextQuery contexts,
                                     CoachingSharingStore sharing, FriendshipQuery friends) {
        this.contexts = contexts;
        this.sharing = sharing;
        this.friends = friends;
        this.store = store;
        this.accounts = accounts;
        this.roles = roles;
        this.users = users;
        this.students = students;
        this.trainers = trainers;
        this.availability = availability;
        this.directory = directory;
    }

    @Override
    @Transactional(readOnly = true)
    public TrainerDirectoryPage discoverTrainers(UUID actorId, String displayNameQuery, int page, int size) {
        verifyStudent(actorId);
        return directory.searchDiscoverableTrainers(displayNameQuery, page, size);
    }

    @Override
    @Transactional(readOnly = true)
    public UserDisplaySummary lookupStudent(UUID actorId, String email) {
        verifyTrainer(actorId);
        if (!availability.isAcceptingStudents(actorId)) {
            throw failure(HttpStatus.FORBIDDEN, "TRAINER_NOT_ELIGIBLE");
        }
        String normalizedEmail = email == null ? "" : email.trim().toLowerCase(Locale.ROOT);
        UserDisplaySummary candidate = users.findActiveRoleMemberByEmail(normalizedEmail, "STUDENT")
                .filter(value -> students.hasProfile(value.userId()))
                .filter(value -> !value.userId().equals(actorId))
                .filter(value -> !store.currentPair(value.userId(), actorId))
                .orElseThrow(CoachingMobileReadService::counterpartyNotFound);
        return candidate;
    }

    @Override
    @Transactional(readOnly = true)
    public List<Relationship> relationships(UUID actorId, int page, int size, String studentName) {
        verifyAccount(actorId);
        boolean studentCapability = roles.hasActiveRole(actorId, "STUDENT") && students.hasProfile(actorId);
        boolean trainerCapability = roles.hasActiveRole(actorId, "TRAINER");
        boolean trainerEligible = trainerCapability && trainers.canCoach(actorId);
        if (!studentCapability && !trainerCapability) {
            throw failure(HttpStatus.FORBIDDEN, "ACCESS_DENIED");
        }
        String search = studentName == null ? null : studentName.strip();
        if (search != null && search.isEmpty()) search = null;
        if (search != null) verifyTrainer(actorId);
        return store.relationships(actorId, studentCapability && search == null, trainerCapability, trainerEligible,
                size, page * size, search);
    }

    @Override
    @Transactional(readOnly = true)
    public List<Relationship> contacts(UUID actor, int page, int size, String studentName) {
        verifyAccount(actor);
        boolean trainer = roles.hasActiveRole(actor, "TRAINER") && trainers.canCoach(actor);
        boolean student = roles.hasActiveRole(actor, "STUDENT") && students.hasProfile(actor);
        if (!student && !trainer) throw failure(HttpStatus.FORBIDDEN, "ACCESS_DENIED");
        UUID[] matches = null;
        if (studentName != null && !studentName.isBlank()) {
            verifyTrainer(actor);
            String term = fold(studentName);
            matches = users.findDisplaySummaries(store.activeStudents(actor)).values().stream()
                    .filter(person -> fold(person.displayName()).contains(term))
                    .map(UserDisplaySummary::userId).toArray(UUID[]::new);
        }
        return store.contacts(actor, student && matches == null, trainer, matches, size, page * size);
    }

    private static String fold(String name) {
        return java.text.Normalizer.normalize(name.strip().toLowerCase(Locale.ROOT), java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}", "").replace('đ', 'd');
    }

    // Rows come only from the participant-scoped list/pending queries. No detail reads per peer.
    @Override
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Map<UUID, Access> access(UUID actor, List<Relationship> rows) {
        if (rows.isEmpty()) return Map.of();
        var studentIds = rows.stream().map(Relationship::studentId).distinct().toList();
        var trainerIds = rows.stream().map(Relationship::trainerId).distinct().toList();
        var profiles = students.usersWithProfiles(studentIds);
        var status = accounts.getAccountStatuses(studentIds);
        Map<UUID, Access> result = new java.util.HashMap<>();
        if (rows.stream().anyMatch(r -> "PENDING".equals(r.status()))) {
            var assigned = store.assignedStudents(studentIds);
            var dual = roles.usersWithActiveRole(studentIds, "TRAINER");
            var learners = roles.usersWithActiveRole(studentIds, "STUDENT");
            var accepting = availability.acceptingTrainers(trainerIds);
            var blocked = friends.blockedPeers(actor, rows.stream().map(r -> r.counterparty(actor)).toList());
            for (var r : rows) {
                if (!"PENDING".equals(r.status())) continue;
                UUID id = r.studentId();
                boolean allowed = !actor.equals(r.requestedBy()) && profiles.contains(id)
                        && status.get(id) == AccountStatus.ACTIVE && learners.contains(id) && !dual.contains(id)
                        && !assigned.contains(id) && accepting.contains(r.trainerId()) && !blocked.contains(r.counterparty(actor));
                result.put(r.id(), new Access(null, null, null, allowed));
            }
        }
        if (rows.stream().noneMatch(r -> "ACTIVE".equals(r.status()))) return result;
        var effective = contexts.findEffectiveContexts(studentIds);
        var eligible = trainers.canCoachAll(trainerIds);
        var plans = sharing.planAccess(rows.stream().filter(r -> actor.equals(r.trainerId())).map(Relationship::id).toList(),
                sharing.transitionTime()).stream().collect(java.util.stream.Collectors.toMap(
                        CoachingSharingStore.PlanAccess::relationshipId, java.util.function.Function.identity()));
        for (var r : rows) {
            var period = effective.get(r.studentId());
            if (!"ACTIVE".equals(r.status()) || period == null || period.mode() != CurrentCoachingContextQuery.Mode.HUMAN_COACH
                    || !r.id().equals(period.relationshipId()) || !r.trainerId().equals(period.trainerId())
                    || status.get(r.studentId()) != AccountStatus.ACTIVE || !profiles.contains(r.studentId())
                    || !Boolean.TRUE.equals(eligible.get(r.trainerId()))) continue;
            var plan = plans.get(r.id());
            String level = plan == null ? null : "ALLOW".equals(plan.decision()) ? plan.level()
                    : !plan.history() ? DataScope.WORKOUT_PLAN.defaultCoachingAccess().name() : null;
            result.put(r.id(), new Access(period.periodId(), level, level == null ? null : plan.version(), false));
        }
        return result;
    }

    private void verifyAccount(UUID actorId) {
        if (accounts.getAccountStatus(actorId).orElse(null) != AccountStatus.ACTIVE) {
            throw new AccountUnavailableException("Account unavailable");
        }
    }

    private void verifyStudent(UUID actorId) {
        verifyAccount(actorId);
        if (!roles.hasActiveRole(actorId, "STUDENT") || !students.hasProfile(actorId)) {
            throw new StudentCapabilityUnavailableException("Student capability unavailable");
        }
    }

    private void verifyTrainer(UUID actorId) {
        verifyAccount(actorId);
        if (!roles.hasActiveRole(actorId, "TRAINER")) {
            throw new TrainerCapabilityUnavailableException("Trainer capability unavailable");
        }
        if (!trainers.canCoach(actorId)) {
            throw failure(HttpStatus.FORBIDDEN, "TRAINER_NOT_ELIGIBLE");
        }
    }

    private static CoachingFailure counterpartyNotFound() {
        return failure(HttpStatus.NOT_FOUND, "COACHING_COUNTERPARTY_NOT_FOUND");
    }

    private static CoachingFailure failure(HttpStatus status, String code) {
        return new CoachingFailure(status, code);
    }
}
