package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceRolloverJob;
import com.fitnesscoaching.platform.modules.workout.application.service.ExperienceService;
import com.fitnesscoaching.platform.modules.workout.WorkoutAccountErasureService;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"account.erasure.worker-enabled=false", "app.scheduling.enabled=false",
        "app.experience.scheduling.enabled=false"})
@AutoConfigureMockMvc
@ActiveProfiles("test")
class ExperienceIntegrationTest {
    private static final String API = "/api/v1/me/experience";
    private static final String VN = "Asia/Ho_Chi_Minh";
    private static final LocalDate DAY = LocalDate.of(2026, 12, 31);
    private static final Instant MIDNIGHT = DAY.plusDays(1).atStartOfDay(ZoneId.of(VN)).toInstant();
    private static final UUID LEGACY = UUID.randomUUID();

    @SuppressWarnings("resource")
    private static final PostgreSQLContainer<?> PG = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("experience_it").withUsername("fitness_app").withPassword("testpass123");

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        PG.start();
        var source = new DriverManagerDataSource(PG.getJdbcUrl(), PG.getUsername(), PG.getPassword());
        Flyway.configure().dataSource(source).schemas("fitness").defaultSchema("fitness")
                .target(MigrationVersion.fromVersion("104")).load().migrate();
        var db = new JdbcTemplate(source);
        account(db, LEGACY, VN, true);
        db.update("""
                INSERT INTO fitness.daily_workout_checkins(student_id,local_day,revision,command_id,result)
                SELECT ?, date '2000-01-01'+i, 1, gen_random_uuid(), 'DONE' FROM generate_series(0,10) i
                """, LEGACY);
        db.update("""
                INSERT INTO fitness.daily_workout_checkins(student_id,local_day,revision,command_id,result)
                VALUES (?, '2000-01-01', 2, gen_random_uuid(), 'UNCONFIRMED'),
                       (?, '2000-01-02', 2, gen_random_uuid(), 'UNCONFIRMED'),
                       (?, '2000-01-02', 3, gen_random_uuid(), 'DONE'),
                       (?, '2099-12-31', 1, gen_random_uuid(), 'DONE')
                """, LEGACY, LEGACY, LEGACY, LEGACY);

        // Spring applies V105 and later migrations over the non-empty V104 database.
        registry.add("spring.datasource.url", PG::getJdbcUrl);
        registry.add("spring.datasource.username", PG::getUsername);
        registry.add("spring.datasource.password", PG::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @TestConfiguration
    static class TimeConfig {
        @Bean @Primary TestClock testClock() { return new TestClock(); }
    }

    static class TestClock extends Clock {
        volatile Instant now = MIDNIGHT;
        @Override public Instant instant() { return now; }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(now, zone); }
    }

    @Autowired TestClock clock;
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ExperienceService experience;
    @Autowired ExperienceRolloverJob job;
    @Autowired ObjectMapper mapper;
    @Autowired TransactionTemplate transactions;
    @Autowired WorkoutAccountErasureService erasure;

    @Test
    void upgradeCreditsOnlyLatestConfirmedClosedDaysOnceWithoutOldCelebrations() throws Exception {
        clock.now = MIDNIGHT;
        assertThat(jdbc.queryForList("""
                SELECT revision FROM fitness.experience_awards
                WHERE student_id=? AND backfill ORDER BY local_day
                """, Long.class, LEGACY)).containsExactly(3L, 1L, 1L, 1L, 1L, 1L, 1L, 1L, 1L, 1L);
        mvc.perform(get(API).with(as(LEGACY))).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalExp").value(100))
                .andExpect(jsonPath("$.currentRank.code").value("SILVER"))
                .andExpect(jsonPath("$.remainingExp").value(200));
        job.run();
        mvc.perform(get(API + "/rank-ups").with(as(LEGACY))).andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
        mvc.perform(get(API + "/history?limit=2").with(as(LEGACY))).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].day").value("2000-01-11"))
                .andExpect(jsonPath("$.items[0].backfill").value(true))
                .andExpect(jsonPath("$.nextBefore").value("2000-01-10"));
        mvc.perform(get(API + "/history?before=2000-01-10").with(as(LEGACY))).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(8))
                .andExpect(jsonPath("$.items[0].day").value("2000-01-09"))
                .andExpect(jsonPath("$.items[7].day").value("2000-01-02"))
                .andExpect(jsonPath("$.nextBefore").value(nullValue()));
    }

    @Test
    void localMidnightClosesTheDayOnceAndUndoCancelsPendingCredit() throws Exception {
        clock.now = MIDNIGHT.minusSeconds(1);
        var student = student(VN);
        var undone = student(VN);
        done(jdbc, student, DAY, 1);
        done(jdbc, undone, DAY, 1);
        mvc.perform(get(API).with(as(student))).andExpect(status().isOk())
                .andExpect(jsonPath("$.today").value(DAY.toString()))
                .andExpect(jsonPath("$.timezone").value(VN))
                .andExpect(jsonPath("$.nextRolloverAt").value(MIDNIGHT.toString()))
                .andExpect(jsonPath("$.totalExp").value(0))
                .andExpect(jsonPath("$.currentRank.code").value("BRONZE"))
                .andExpect(jsonPath("$.nextRank.code").value("SILVER"))
                .andExpect(jsonPath("$.expPerDay").value(10))
                .andExpect(jsonPath("$.pendingExp").value(10));
        jdbc.update("""
                INSERT INTO fitness.daily_workout_checkins(student_id,local_day,revision,command_id,result,closes_at)
                VALUES (?,?,2,gen_random_uuid(),'UNCONFIRMED',?)
                """, undone, DAY, MIDNIGHT.atOffset(ZoneOffset.UTC));
        assertThat(experience.summary(undone).pendingExp()).isZero();
        job.run();
        assertThat(awards(student)).isZero();

        clock.now = MIDNIGHT;
        job.run();
        job.run();
        assertThat(awards(student)).isOne();
        assertThat(awards(undone)).isZero();
        mvc.perform(get(API).with(as(student))).andExpect(status().isOk())
                .andExpect(jsonPath("$.today").value("2027-01-01"))
                .andExpect(jsonPath("$.totalExp").value(10))
                .andExpect(jsonPath("$.pendingExp").value(0));
        mvc.perform(get(API + "/history").with(as(student))).andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].exp").value(10))
                .andExpect(jsonPath("$.items[0].backfill").value(false));
    }

    @Test
    void changingTimezoneCannotAccelerateOrRepeatCreditAndDstUsesTheNextCivilDay() {
        var student = student(VN);
        done(jdbc, student, DAY, 1);
        clock.now = MIDNIGHT.minusSeconds(1);
        jdbc.update("UPDATE fitness.users SET timezone='Asia/Tokyo' WHERE id=?", student);
        var moved = experience.summary(student);
        assertThat(moved.today()).isEqualTo(DAY.plusDays(1));
        assertThat(moved.pendingExp()).isEqualTo(10);
        assertThat(moved.nextRolloverAt()).isEqualTo(MIDNIGHT);
        assertThat(awards(student)).isZero();
        clock.now = MIDNIGHT;
        assertThat(experience.summary(student).totalExp()).isEqualTo(10);
        jdbc.update("UPDATE fitness.users SET timezone='America/New_York' WHERE id=?", student);
        assertThat(experience.summary(student).pendingExp()).isZero();
        clock.now = Instant.parse("2027-03-14T05:00:00Z");
        var dst = experience.summary(student);
        assertThat(dst.totalExp()).isEqualTo(10);
        assertThat(dst.nextRolloverAt()).isEqualTo(Instant.parse("2027-03-15T04:00:00Z"));
    }

    @Test
    void accountErasureRemovesBothSettledAndPendingExperience() {
        clock.now = MIDNIGHT;
        var owner = student(VN);
        done(jdbc, owner, DAY.minusDays(9), 11);
        assertThat(experience.summary(owner).pendingExp()).isEqualTo(10);
        assertThat(experience.rankUps(owner)).hasSize(1);
        transactions.executeWithoutResult(tx -> erasure.minimizeAuthoredVersionSummaries(owner));
        assertThat(awards(owner)).isZero();
        assertThat(experience.summary(owner).pendingExp()).isZero();
        assertThat(experience.rankUps(owner)).isEmpty();
    }

    @Test
    void interruptedSettlementRestoresTheQueueAndTheNextSweepRecoversAllDays() {
        clock.now = MIDNIGHT;
        var owner = student(VN);
        done(jdbc, owner, DAY.minusDays(9), 10);
        transactions.executeWithoutResult(tx -> {
            assertThat(experience.summary(owner).totalExp()).isEqualTo(100);
            assertThat(experience.rankUps(owner)).hasSize(1);
            tx.setRollbackOnly();
        });
        assertThat(awards(owner)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.experience_rank_ups WHERE student_id=?",
                Integer.class, owner)).isZero();
        job.run();
        assertThat(awards(owner)).isEqualTo(10);
        assertThat(experience.rankUps(owner)).hasSize(1);
    }

    @Test
    void concurrentCatchUpAfterDowntimeEmitsEachRankOnceAndContinuesBeyondLegend() throws Exception {
        clock.now = MIDNIGHT;
        var owner = student(VN);
        var first = DAY.minusDays(240);
        done(jdbc, owner, first, 241);
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var read = pool.submit(() -> { start.await(); return experience.summary(owner); });
            var sweep = pool.submit(() -> { start.await(); job.run(); return null; });
            start.countDown();
            assertThat(read.get(30, TimeUnit.SECONDS).totalExp()).isEqualTo(2410);
            sweep.get(30, TimeUnit.SECONDS);
        }
        assertThat(awards(owner)).isEqualTo(241);
        assertThat(experience.rankUps(owner)).extracting(event -> event.rank().code())
                .containsExactly("SILVER", "GOLD", "PLATINUM", "DIAMOND", "LEGEND");
        assertThat(experience.rankUps(owner)).extracting(ExperienceService.RankUp::day)
                .containsExactly(first.plusDays(9), first.plusDays(29), first.plusDays(59),
                        first.plusDays(119), first.plusDays(239));
        clock.now = Instant.parse("2030-01-01T00:00:00Z");
        mvc.perform(get(API).with(as(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$.totalExp").value(2410))
                .andExpect(jsonPath("$.currentRank.code").value("LEGEND"))
                .andExpect(jsonPath("$.nextRank").value(nullValue()))
                .andExpect(jsonPath("$.remainingExp").value(nullValue()));
    }

    @Test
    void onlyOwnerCanAcknowledgeAndRetriesDoNotReopenEvents() throws Exception {
        clock.now = MIDNIGHT;
        var owner = student(VN);
        var other = student(VN);
        done(jdbc, owner, DAY.minusDays(9), 10);
        var response = mvc.perform(get(API + "/rank-ups").with(as(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].rank.code").value("SILVER"))
                .andExpect(jsonPath("$[0].day").value(DAY.toString()))
                .andReturn().getResponse().getContentAsString();
        var id = mapper.readTree(response).get(0).get("id").asString();
        var ack = API + "/rank-ups/{id}/acknowledgement";
        mvc.perform(get(API + "/history").param("studentId", owner.toString()).with(as(other)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items").isEmpty());
        mvc.perform(get(API + "/rank-ups").with(as(other))).andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
        mvc.perform(post(ack, id).with(as(other))).andExpect(status().isNotFound());
        mvc.perform(get(API + "/rank-ups").with(as(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(id));
        mvc.perform(post(ack, id).with(as(owner))).andExpect(status().isNoContent());
        mvc.perform(post(ack, id).with(as(owner))).andExpect(status().isNoContent());
        mvc.perform(get(API + "/rank-ups").with(as(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
        assertThat(experience.summary(owner).totalExp()).isEqualTo(100);
    }

    @Test
    void requiresStudentCapabilityAndEnforcesHistoryBounds() throws Exception {
        var accountOnly = UUID.randomUUID();
        account(jdbc, accountOnly, VN, false);
        var owner = student(VN);
        mvc.perform(get(API)).andExpect(status().isUnauthorized());
        mvc.perform(get(API).with(as(accountOnly))).andExpect(status().isForbidden());
        mvc.perform(get(API + "/ranks").with(as(owner))).andExpect(status().isOk())
                .andExpect(jsonPath("$[*].minExp").value(org.hamcrest.Matchers.contains(0, 100, 300, 600, 1200, 2400)))
                .andExpect(jsonPath("$[*].name").value(org.hamcrest.Matchers.contains(
                        "Đồng", "Bạc", "Vàng", "Bạch kim", "Kim cương", "Huyền thoại")));
        mvc.perform(get(API + "/history?limit=0").with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(get(API + "/history?limit=101").with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(get(API + "/history?before=invalid").with(as(owner))).andExpect(status().isBadRequest());
        mvc.perform(post(API + "/rank-ups/invalid/acknowledgement").with(as(owner))).andExpect(status().isBadRequest());
    }

    private UUID student(String zone) {
        var id = UUID.randomUUID();
        account(jdbc, id, zone, true);
        return id;
    }

    private static void account(JdbcTemplate db, UUID id, String zone, boolean student) {
        db.update("""
                INSERT INTO fitness.users (id,email,password_hash,display_name,status,preferred_locale,timezone)
                VALUES (?,?,'hash','Experience test','ACTIVE','vi-VN',?)
                """, id, id + "@example.com", zone);
        db.update("INSERT INTO fitness.user_settings (user_id,week_starts_on) VALUES (?,1)", id);
        if (!student) return;
        db.update("""
                INSERT INTO fitness.student_profiles
                    (user_id,training_experience_level,training_experience_months,available_days_per_week,
                     preferred_session_minutes,onboarding_completed_at,created_at,updated_at)
                VALUES (?,'INTERMEDIATE',12,3,45,now(),now(),now())
                """, id);
        db.update("""
                INSERT INTO fitness.user_roles (user_id,role_id,assigned_by,assigned_at)
                SELECT ?,id,?,now() FROM fitness.roles WHERE code='STUDENT'
                """, id, id);
    }

    private static void done(JdbcTemplate db, UUID student, LocalDate first, int days) {
        db.update("""
                INSERT INTO fitness.daily_workout_checkins(student_id,local_day,revision,command_id,result,closes_at)
                SELECT ?, ?::date+i, 1, gen_random_uuid(), 'DONE', (?::date+i+1)::timestamp AT TIME ZONE ?
                FROM generate_series(0,?-1) AS i
                """, student, first, first, VN, days);
    }

    private int awards(UUID owner) {
        return jdbc.queryForObject("SELECT count(*) FROM fitness.experience_awards WHERE student_id=?",
                Integer.class, owner);
    }

    private static RequestPostProcessor as(UUID id) {
        return jwt().jwt(token -> token.subject(id.toString()));
    }
}
