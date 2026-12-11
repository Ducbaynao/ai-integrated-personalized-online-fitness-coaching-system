package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery.TimePreferences;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Optional;
import java.util.UUID;

/**
 * Resolves server-authoritative {@link AgentTimeContext} from an injectable {@link Clock}
 * and the user's persisted profile timezone/settings. Never falls back to host system timezone.
 */
@Component
public class AgentTimeContextResolver {

    public static final ZoneId DEFAULT_FALLBACK_TIMEZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    public static final String DEFAULT_WEEK_STARTS_ON = DayOfWeek.MONDAY.name();

    private final Clock clock;
    private final ObjectProvider<CurrentUserQuery> currentUserQueryProvider;
    private final ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider;

    public AgentTimeContextResolver(
            Clock clock,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider
    ) {
        this(clock, currentUserQueryProvider, null);
    }

    @Autowired
    public AgentTimeContextResolver(
            Clock clock,
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider
    ) {
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.currentUserQueryProvider = currentUserQueryProvider;
        this.timePreferencesQueryProvider = timePreferencesQueryProvider;
    }

    public AgentTimeContext resolveForActor(UUID actorId) {
        Instant now = Instant.now(clock);
        ZoneId zone = DEFAULT_FALLBACK_TIMEZONE;
        String weekStartsOn = DEFAULT_WEEK_STARTS_ON;

        UserTimePreferencesQuery timePrefsQuery = timePreferencesQueryProvider != null
                ? timePreferencesQueryProvider.getIfAvailable()
                : null;
        if (timePrefsQuery != null && actorId != null) {
            Optional<TimePreferences> prefsOpt = timePrefsQuery.findTimePreferencesById(actorId);
            if (prefsOpt.isPresent()) {
                TimePreferences prefs = prefsOpt.get();
                zone = resolveZone(prefs.timezone());
                weekStartsOn = resolveWeekStartsOn(prefs.weekStartsOn());
            }
        } else {
            CurrentUserQuery userQuery = currentUserQueryProvider != null ? currentUserQueryProvider.getIfAvailable() : null;
            if (userQuery != null && actorId != null) {
                Optional<CurrentUserView> userOpt = userQuery.findCurrentUserById(actorId);
                if (userOpt.isPresent()) {
                    CurrentUserView user = userOpt.get();
                    zone = resolveZone(user.timezone());
                    if (user.settings() != null) {
                        weekStartsOn = resolveWeekStartsOn(user.settings().weekStartsOn());
                    }
                }
            }
        }

        LocalDate localToday = LocalDate.ofInstant(now, zone);
        return new AgentTimeContext(now, zone.getId(), localToday, weekStartsOn, now);
    }

    static ZoneId resolveZone(String rawTimezone) {
        if (rawTimezone == null || rawTimezone.isBlank()) {
            return DEFAULT_FALLBACK_TIMEZONE;
        }
        try {
            return ZoneId.of(rawTimezone.trim());
        } catch (DateTimeException ignored) {
            return DEFAULT_FALLBACK_TIMEZONE;
        }
    }

    static String resolveWeekStartsOn(int dayOfWeekIso) {
        if (dayOfWeekIso >= 1 && dayOfWeekIso <= 7) {
            return DayOfWeek.of(dayOfWeekIso).name();
        }
        return DEFAULT_WEEK_STARTS_ON;
    }
}
