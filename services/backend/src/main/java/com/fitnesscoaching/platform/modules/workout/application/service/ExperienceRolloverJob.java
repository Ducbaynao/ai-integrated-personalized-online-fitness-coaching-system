package com.fitnesscoaching.platform.modules.workout.application.service;

import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.scheduling.support.CronTrigger;
import org.springframework.stereotype.Component;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;

@Component
public class ExperienceRolloverJob {
    private static final Logger log = LoggerFactory.getLogger(ExperienceRolloverJob.class);
    private static final int BATCH_SIZE = 250;
    private final ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
    private final ExperienceService experience;
    private final JdbcTemplate jdbc;
    private final Clock clock;
    @Value("${app.experience.scheduling.enabled:false}")
    private boolean enabled;

    public ExperienceRolloverJob(ExperienceService experience, JdbcTemplate jdbc, Clock clock) {
        this.experience = experience;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    // Preview can opt into rollover without starting unrelated @Scheduled jobs.
    @EventListener(ApplicationReadyEvent.class)
    public void start() {
        if (!enabled) return;
        scheduler.setThreadNamePrefix("experience-rollover-");
        scheduler.initialize();
        scheduler.execute(this::run);
        scheduler.schedule(this::run, new CronTrigger("0 * * * * *", ZoneOffset.UTC));
    }

    @PreDestroy
    public void stop() {
        if (enabled) scheduler.shutdown();
    }

    private record Candidate(UUID student, LocalDate day, String timezone) {}

    public void run() {
        var now = clock.instant();
        UUID cursor = null;
        while (true) {
            var candidates = jdbc.query("""
                    SELECT p.student_id, min(p.local_day), u.timezone
                    FROM fitness.experience_pending_days p
                    JOIN fitness.daily_workout_checkins c USING (student_id,local_day,revision)
                    JOIN fitness.users u ON u.id=p.student_id AND u.status='ACTIVE'
                    WHERE (?::uuid IS NULL OR p.student_id>?) AND (c.closes_at IS NULL OR c.closes_at<=?)
                    GROUP BY p.student_id,u.timezone ORDER BY p.student_id LIMIT ?
                    """, (rs, i) -> new Candidate(rs.getObject(1, UUID.class),
                    rs.getObject(2, LocalDate.class), rs.getString(3)), cursor, cursor, Timestamp.from(now), BATCH_SIZE);
            for (var candidate : candidates) {
                try {
                    if (candidate.day().isBefore(now.atZone(ZoneId.of(candidate.timezone())).toLocalDate())) {
                        // Separate transactions isolate failures. Revalidate after locking.
                        experience.summary(candidate.student());
                    }
                } catch (RuntimeException failure) {
                    log.error("Experience rollover failed for student {}, retrying next minute",
                            candidate.student(), failure);
                }
            }
            if (candidates.size() < BATCH_SIZE) return;
            cursor = candidates.getLast().student();
        }
    }
}
