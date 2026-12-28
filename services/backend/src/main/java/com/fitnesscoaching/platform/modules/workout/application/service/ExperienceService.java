package com.fitnesscoaching.platform.modules.workout.application.service;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

@Service
@Transactional
public class ExperienceService {
    public record Rank(String code, String name, int minExp) {}
    public record Summary(long totalExp, Rank currentRank, Rank nextRank, Long remainingExp, int expPerDay,
                          LocalDate today, String timezone, Instant nextRolloverAt, int pendingExp) {}
    public record Award(LocalDate day, int exp, Instant awardedAt, boolean backfill) {}
    public record History(List<Award> items, LocalDate nextBefore) {}
    public record RankUp(UUID id, Rank rank, LocalDate day, Instant earnedAt) {}

    private static final int EXP_PER_DAY = 10;
    private static final List<Rank> RANKS = List.of(
            new Rank("BRONZE", "Đồng", 0),
            new Rank("SILVER", "Bạc", 100),
            new Rank("GOLD", "Vàng", 300),
            new Rank("PLATINUM", "Bạch kim", 600),
            new Rank("DIAMOND", "Kim cương", 1200),
            new Rank("LEGEND", "Huyền thoại", 2400));

    private final MonthlyPlannerService planner;
    private final JdbcTemplate jdbc;
    private final Clock clock;

    public ExperienceService(MonthlyPlannerService planner, JdbcTemplate jdbc, Clock clock) {
        this.planner = planner;
        this.jdbc = jdbc;
        this.clock = clock;
    }

    public List<Rank> ranks(UUID actor) {
        planner.checkinZone(actor, actor);
        return RANKS;
    }

    public Summary summary(UUID actor) {
        // Serialize with check-ins, timezone edits and competing rollovers. Recheck
        // access and read the clock only after acquiring the student's locks.
        planner.lockForReplacement(actor);
        ZoneId zone = planner.checkinZone(actor, actor);
        Instant now = clock.instant();
        LocalDate today = now.atZone(zone).toLocalDate();
        long total = settle(actor, today, now);
        int index = 0;
        while (index + 1 < RANKS.size() && total >= RANKS.get(index + 1).minExp()) index++;
        Rank next = index + 1 < RANKS.size() ? RANKS.get(index + 1) : null;
        // A timezone change can leave yesterday's check-in open. Wake the
        // client at its original deadline if that comes before local midnight.
        Instant midnight = today.plusDays(1).atStartOfDay(zone).toInstant();
        var deadlines = jdbc.query("""
                SELECT CASE WHEN p.local_day < ? THEN least(c.closes_at, ?::timestamptz)
                            ELSE ?::timestamptz END AS deadline
                FROM fitness.experience_pending_days p
                JOIN fitness.daily_workout_checkins c USING (student_id,local_day,revision)
                WHERE p.student_id=? AND p.local_day<=? ORDER BY deadline LIMIT 1
                """, (rs, i) -> rs.getTimestamp(1).toInstant(), today, Timestamp.from(midnight),
                Timestamp.from(midnight), actor, today);
        return new Summary(total, RANKS.get(index), next, next == null ? null : next.minExp() - total,
                EXP_PER_DAY, today, zone.getId(), deadlines.isEmpty() ? midnight : deadlines.getFirst(),
                deadlines.isEmpty() ? 0 : EXP_PER_DAY);
    }

    private long settle(UUID actor, LocalDate today, Instant now) {
        long total = jdbc.queryForObject("""
                SELECT COALESCE(sum(exp),0) FROM fitness.experience_awards WHERE student_id=?
                """, Long.class, actor);
        var added = jdbc.query("""
                WITH closed AS (
                    DELETE FROM fitness.experience_pending_days p USING fitness.daily_workout_checkins c
                    WHERE p.student_id=? AND p.local_day<?
                      AND (p.student_id,p.local_day,p.revision)=(c.student_id,c.local_day,c.revision)
                      AND c.result='DONE' AND (c.closes_at IS NULL OR c.closes_at<=?)
                    RETURNING p.student_id,p.local_day,p.revision
                ), credited AS (
                    INSERT INTO fitness.experience_awards(student_id,local_day,revision,exp,awarded_at)
                    SELECT student_id,local_day,revision,?,? FROM closed
                    ON CONFLICT (student_id,local_day) DO NOTHING RETURNING local_day
                )
                SELECT local_day FROM credited ORDER BY local_day
                """, (rs, i) -> rs.getObject(1, LocalDate.class), actor, today, Timestamp.from(now),
                EXP_PER_DAY, Timestamp.from(now));

        long after = total + (long) added.size() * EXP_PER_DAY;
        for (Rank rank : RANKS) {
            if (rank.minExp() <= total || rank.minExp() > after) continue;
            int dayIndex = (int) ((rank.minExp() - total - 1) / EXP_PER_DAY);
            jdbc.update("""
                    INSERT INTO fitness.experience_rank_ups(student_id,rank_code,local_day,earned_at)
                    VALUES (?,?,?,?) ON CONFLICT (student_id,rank_code) DO NOTHING
                    """, actor, rank.code(), added.get(dayIndex), Timestamp.from(now));
        }
        return after;
    }

    public History history(UUID actor, LocalDate before, int limit) {
        if (limit < 1 || limit > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Số ngày cần lấy phải từ 1 đến 100.");
        }
        summary(actor);
        var rows = jdbc.query("""
                SELECT local_day,exp,awarded_at,backfill FROM fitness.experience_awards
                WHERE student_id=? AND local_day < COALESCE(?::date,'infinity'::date)
                ORDER BY local_day DESC LIMIT ?
                """, (rs, i) -> new Award(rs.getObject(1, LocalDate.class), rs.getInt(2),
                rs.getTimestamp(3).toInstant(), rs.getBoolean(4)), actor, before, limit + 1);
        if (rows.size() <= limit) return new History(rows, null);
        return new History(rows.subList(0, limit), rows.get(limit - 1).day());
    }

    public List<RankUp> rankUps(UUID actor) {
        summary(actor);
        return jdbc.query("""
                SELECT id,rank_code,local_day,earned_at FROM fitness.experience_rank_ups
                WHERE student_id=? AND acknowledged_at IS NULL ORDER BY earned_at,local_day
                """, (rs, i) -> {
            String code = rs.getString(2);
            var rank = RANKS.stream().filter(r -> r.code().equals(code)).findFirst().orElseThrow();
            return new RankUp(rs.getObject(1, UUID.class), rank, rs.getObject(3, LocalDate.class),
                    rs.getTimestamp(4).toInstant());
        }, actor);
    }

    public void acknowledge(UUID actor, UUID id) {
        planner.checkinZone(actor, actor);
        int count = jdbc.update("""
                UPDATE fitness.experience_rank_ups SET acknowledged_at=COALESCE(acknowledged_at,?)
                WHERE id=? AND student_id=?
                """, Timestamp.from(clock.instant()), id, actor);
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy lần lên hạng.");
    }
}
