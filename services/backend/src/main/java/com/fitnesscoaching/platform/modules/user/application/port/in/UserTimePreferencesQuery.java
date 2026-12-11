package com.fitnesscoaching.platform.modules.user.application.port.in;

import java.util.Optional;
import java.util.UUID;

/** Lightweight read port for resolving server-authoritative TimeContext without loading roles/capabilities. */
public interface UserTimePreferencesQuery {
    record TimePreferences(String timezone, int weekStartsOn) {}

    Optional<TimePreferences> findTimePreferencesById(UUID userId);
}
