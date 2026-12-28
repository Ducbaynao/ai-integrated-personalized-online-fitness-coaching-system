package com.fitnesscoaching.platform.modules.coaching.application.service;

import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.TrainerPromotionUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.out.CoachingStore;
import com.fitnesscoaching.platform.modules.coaching.domain.SharingDecision;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
public class TrainerPromotionService implements TrainerPromotionUseCase {
    private static final String REASON = "Học viên đã được duyệt trở thành HLV";
    private final CoachingStore store;
    private final CoachingLifecycleUseCase lifecycle;
    private final CoachingSharingUseCase sharing;

    public TrainerPromotionService(CoachingStore store, CoachingLifecycleUseCase lifecycle, CoachingSharingUseCase sharing) {
        this.store = store;
        this.lifecycle = lifecycle;
        this.sharing = sharing;
    }

    @Override
    @Transactional(readOnly = true)
    public Impact impact(UUID student) {
        return new Impact(store.currentRelationship(student).isPresent(),
                !store.pending(student, true, true, false, 1, 0).isEmpty()
                || !store.pending(student, false, true, false, 1, 0).isEmpty());
    }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void finishStudentCoaching(UUID student) {
        // Same serialization point as requests, acceptance and permission changes.
        store.lockStudent(student);
        store.currentRelationship(student).ifPresent(rel -> {
            revokeGrants(student, rel.id());
            lifecycle.relationshipAction(student, rel.id(), "END", rel.version(), REASON, UUID.randomUUID());
        });
        // Only close rows where the applicant is the learner. Each batch shrinks the pending set.
        for (boolean incoming : new boolean[]{true, false}) {
            while (true) {
                var batch = store.pending(student, incoming, true, false, 50, 0);
                if (batch.isEmpty()) break;
                for (var rel : batch) {
                    lifecycle.relationshipAction(student, rel.id(), incoming ? "REJECT" : "CANCEL",
                            rel.version(), REASON, UUID.randomUUID());
                }
            }
        }
    }

    private void revokeGrants(UUID student, UUID relationship) {
        var now = store.transitionTime();
        for (int page = 0; ; page++) {
            var grants = sharing.list(student, relationship, page, 50);
            for (var grant : grants) {
                if (grant.decision() == SharingDecision.ALLOW && grant.revokedAt() == null
                        && (grant.validUntil() == null || grant.validUntil().isAfter(now))) {
                    sharing.revoke(student, relationship, grant.id(), grant.version(), REASON, UUID.randomUUID());
                }
            }
            if (grants.size() < 50) return;
        }
    }
}
