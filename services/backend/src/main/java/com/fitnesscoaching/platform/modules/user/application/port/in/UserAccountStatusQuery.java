package com.fitnesscoaching.platform.modules.user.application.port.in;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;

import java.time.Instant;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

public interface UserAccountStatusQuery {

    Optional<AccountStatus> getAccountStatus(UUID userId);

    default boolean isAccountSessionValid(UUID userId, Instant tokenIssuedAt) {
        return getAccountStatus(userId).orElse(null) == AccountStatus.ACTIVE;
    }

    default Map<UUID, AccountStatus> getAccountStatuses(Collection<UUID> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, AccountStatus> result = new LinkedHashMap<>();
        for (UUID userId : userIds) {
            if (userId != null) {
                getAccountStatus(userId).ifPresent(status -> result.put(userId, status));
            }
        }
        return result;
    }
}
