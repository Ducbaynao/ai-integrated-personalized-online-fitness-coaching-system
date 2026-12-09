package com.fitnesscoaching.platform.modules.coaching.application.port.in;

import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.HistoricalAuthorityRequest;

public interface CoachingAuthorityQuery {
    // Acquires PostgreSQL row locks retained until the consuming transaction ends.
    // Consumers must use a read-write transaction, including authorized GET queries.
    // REQUIRES_NEW around only the check would release the revocation barrier too early.
    AuthorityDecision evaluateCurrent(AuthorityRequest request);

    AuthorityDecision evaluateHistorical(HistoricalAuthorityRequest request);
}
