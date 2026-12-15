package com.fitnesscoaching.platform.modules.coaching.application.port.in;

import com.fitnesscoaching.platform.modules.coaching.domain.CoachingQrState.*;

import java.util.Optional;
import java.util.UUID;

public interface CoachingQrUseCase {
    UUID identify(UUID actor, String code);
    Optional<UUID> currentPairId(UUID studentId, UUID trainerId);
    QrIdentity getMyQr(UUID actorId, QrRole role);

    IssueResult issueMyQr(UUID actorId, QrRole role);

    QrIdentity rotateMyQr(UUID actorId, QrRole role, long expectedVersion, UUID commandKey);

    QrProfilePreview resolveQr(UUID actorId, String publicCode, QrRole expectedTargetRole, int payloadVersion);
}
