package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.model.UserCapabilitiesView;
import com.fitnesscoaching.platform.modules.user.application.model.UserSettingsView;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AgentTimeContextTest {

    private static CurrentUserView userWith(UUID id, String timezone, int weekStartsOn) {
        return new CurrentUserView(
                id,
                "user@example.com",
                "User",
                AccountStatus.ACTIVE,
                "vi",
                timezone,
                Instant.parse("2026-01-01T00:00:00Z"),
                Instant.parse("2026-01-01T00:00:00Z"),
                null,
                List.of("STUDENT"),
                List.of(),
                new UserCapabilitiesView(true, false, false),
                new UserSettingsView(weekStartsOn, "METRIC", Map.of(), Map.of())
        );
    }

    @SuppressWarnings("unchecked")
    private static ObjectProvider<CurrentUserQuery> providerOf(CurrentUserQuery query) {
        ObjectProvider<CurrentUserQuery> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(query);
        return provider;
    }

    @Test
    void resolvesLocalTodayForFixedClockAndExplicitTimezone() {
        Instant fixed = Instant.parse("2026-12-07T16:30:00Z"); // 23:30 UTC+7
        UUID actorId = UUID.randomUUID();
        CurrentUserQuery userQuery = mock(CurrentUserQuery.class);
        when(userQuery.findCurrentUserById(actorId))
                .thenReturn(Optional.of(userWith(actorId, "Asia/Ho_Chi_Minh", 1)));

        AgentTimeContextResolver resolver = new AgentTimeContextResolver(
                Clock.fixed(fixed, ZoneOffset.UTC),
                providerOf(userQuery)
        );
        AgentTimeContext ctx = resolver.resolveForActor(actorId);

        assertEquals(fixed, ctx.serverNow());
        assertEquals(fixed, ctx.frozenAt());
        assertEquals("Asia/Ho_Chi_Minh", ctx.timezone());
        assertEquals(LocalDate.of(2026, 12, 7), ctx.localToday());
        assertEquals("MONDAY", ctx.weekStartsOn());
    }

    @Test
    void twoTimezonesYieldDifferentLocalDatesAtSameInstant() {
        Instant sameInstant = Instant.parse("2026-12-07T18:00:00Z");
        UUID hcmUser = UUID.randomUUID();
        UUID nycUser = UUID.randomUUID();

        CurrentUserQuery userQuery = mock(CurrentUserQuery.class);
        when(userQuery.findCurrentUserById(hcmUser))
                .thenReturn(Optional.of(userWith(hcmUser, "Asia/Ho_Chi_Minh", 1)));
        when(userQuery.findCurrentUserById(nycUser))
                .thenReturn(Optional.of(userWith(nycUser, "America/New_York", 7)));

        AgentTimeContextResolver resolver = new AgentTimeContextResolver(
                Clock.fixed(sameInstant, ZoneOffset.UTC),
                providerOf(userQuery)
        );

        AgentTimeContext hcm = resolver.resolveForActor(hcmUser);
        AgentTimeContext nyc = resolver.resolveForActor(nycUser);

        assertEquals(LocalDate.of(2026, 12, 8), hcm.localToday());
        assertEquals(LocalDate.of(2026, 12, 7), nyc.localToday());
        assertEquals("SUNDAY", nyc.weekStartsOn());
    }

    @Test
    void invalidOrMissingTimezoneFallsBackToHoChiMinhInsteadOfSystemTimezone() {
        Instant fixed = Instant.parse("2026-12-07T18:00:00Z");
        UUID actorId = UUID.randomUUID();
        CurrentUserQuery userQuery = mock(CurrentUserQuery.class);
        when(userQuery.findCurrentUserById(actorId))
                .thenReturn(Optional.of(userWith(actorId, "Invalid/Zone", 99)));

        AgentTimeContextResolver resolver = new AgentTimeContextResolver(
                Clock.fixed(fixed, ZoneOffset.UTC),
                providerOf(userQuery)
        );
        AgentTimeContext ctx = resolver.resolveForActor(actorId);

        assertEquals("Asia/Ho_Chi_Minh", ctx.timezone());
        assertEquals(LocalDate.of(2026, 12, 8), ctx.localToday());
        assertEquals("MONDAY", ctx.weekStartsOn());
    }

    @Test
    void agentTimeContextRejectsInconsistentFieldsAndInvalidValues() {
        Instant t1 = Instant.parse("2026-12-07T16:30:00Z"); // 2026-12-07 in Asia/Ho_Chi_Minh

        assertThrows(IllegalArgumentException.class, () ->
                new AgentTimeContext(t1, "Mars/Olympus", LocalDate.of(2026, 12, 7), "MONDAY", t1));
        assertThrows(IllegalArgumentException.class, () ->
                new AgentTimeContext(t1, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY", t1));
        assertThrows(IllegalArgumentException.class, () ->
                new AgentTimeContext(t1, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "FUNDAY", t1));
        assertThrows(IllegalArgumentException.class, () ->
                new AgentTimeContext(t1, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 7), "MONDAY",
                        Instant.parse("2026-12-07T16:35:00Z")));
    }
}
