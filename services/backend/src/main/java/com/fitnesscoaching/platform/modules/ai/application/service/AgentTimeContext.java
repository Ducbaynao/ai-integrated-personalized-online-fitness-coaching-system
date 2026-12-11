package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;

/**
 * Server-authoritative time snapshot bound to an AI turn/operation.
 * Frozen at creation time so retries across midnight preserve the original anchor.
 */
public record AgentTimeContext(
        Instant serverNow,
        String timezone,
        LocalDate localToday,
        String weekStartsOn,
        Instant frozenAt
) {
    public AgentTimeContext {
        Objects.requireNonNull(serverNow, "serverNow must not be null");
        Objects.requireNonNull(timezone, "timezone must not be null");
        Objects.requireNonNull(localToday, "localToday must not be null");
        Objects.requireNonNull(weekStartsOn, "weekStartsOn must not be null");
        Objects.requireNonNull(frozenAt, "frozenAt must not be null");

        String trimmedZone = timezone.trim();
        if (trimmedZone.isEmpty()) {
            throw new IllegalArgumentException("CORRUPT_TIME_CONTEXT: timezone must not be blank");
        }
        ZoneId zone;
        try {
            zone = ZoneId.of(trimmedZone);
        } catch (DateTimeException ex) {
            throw new IllegalArgumentException("CORRUPT_TIME_CONTEXT: invalid IANA timezone", ex);
        }
        timezone = zone.getId();

        DayOfWeek dow;
        try {
            dow = DayOfWeek.valueOf(weekStartsOn.trim());
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("CORRUPT_TIME_CONTEXT: invalid weekStartsOn", ex);
        }
        weekStartsOn = dow.name();

        if (frozenAt.isAfter(serverNow)) {
            throw new IllegalArgumentException("CORRUPT_TIME_CONTEXT: frozenAt cannot be after serverNow");
        }
        LocalDate expectedLocalToday = LocalDate.ofInstant(frozenAt, zone);
        if (!localToday.equals(expectedLocalToday)) {
            throw new IllegalArgumentException(
                    "CORRUPT_TIME_CONTEXT: localToday does not match frozenAt in timezone");
        }
    }

    public Map<String, Object> toBindingMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("serverNow", serverNow.toString());
        map.put("timezone", timezone);
        map.put("localToday", localToday.toString());
        map.put("weekStartsOn", weekStartsOn);
        map.put("frozenAt", frozenAt.toString());
        return map;
    }
}
