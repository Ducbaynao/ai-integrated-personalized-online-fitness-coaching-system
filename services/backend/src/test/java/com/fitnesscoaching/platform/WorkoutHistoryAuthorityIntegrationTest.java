package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.coaching.application.CoachingFailure;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingLifecycleUseCase;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingSharingUseCase;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityReason;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.HistoricalAuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.Permission;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingState.Outcome;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.coaching.domain.SharingDecision;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;

@SpringBootTest
@org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
@ActiveProfiles("test")
class WorkoutHistoryAuthorityIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("workout_history_authority").withUsername("fitness_app").withPassword("testpass123");
    static { postgres.start(); }

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", postgres::getJdbcUrl);
        registry.add("spring.datasource.username", postgres::getUsername);
        registry.add("spring.datasource.password", postgres::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired CoachingLifecycleUseCase lifecycle;
    @Autowired CoachingSharingUseCase sharing;
    @Autowired CoachingAuthorityQuery authority;
    @Autowired JdbcTemplate jdbc;
    @Autowired org.springframework.test.web.servlet.MockMvc mvc;
    @Autowired PlatformTransactionManager transactions;
    @Autowired com.fitnesscoaching.platform.modules.nutrition.NutritionTargetDayService nutritionTargets;
    @Autowired com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionQueryUseCase executions;
    @MockitoSpyBean com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionReadPort reads;
    @MockitoSpyBean java.time.Clock clock;

    @Test
    void postgresHistoryAndDetailRespectScopeWindowRevocationAndRelationship() throws Exception {
        UUID student=person("STUDENT"),coach=person("TRAINER"),outsider=person("TRAINER");
        Outcome active=accepted(student,coach);
        Instant from=Instant.now().minus(10,ChronoUnit.DAYS).truncatedTo(ChronoUnit.MICROS),until=from.plus(5,ChronoUnit.DAYS);
        UUID outside=execution(student,from.minusSeconds(1)),first=execution(student,from),last=execution(student,until.minusSeconds(1)),atUntil=execution(student,until);
        assertThat(executions.history(student,student,0,30).totalItems()).isEqualTo(4);
        assertThat(executions.history(coach,student,0,30).items()).isEmpty();
        var grant=sharing.grantOrReplace(student,active.relationship().id(),DataScope.WORKOUT_HISTORY,SharingDecision.ALLOW,DataAccessLevel.VIEW,from,until,null,null,UUID.randomUUID());
        assertThat(executions.history(coach,student,0,1).items()).extracting("executionId").containsExactly(last);
        assertThat(executions.history(coach,student,1,1).items()).extracting("executionId").containsExactly(first);
        assertThat(executions.history(coach,student,0,1).totalItems()).isEqualTo(2);
        var coachJwt=org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt()
            .jwt(j->j.subject(coach.toString())).authorities(new org.springframework.security.core.authority.SimpleGrantedAuthority("ROLE_TRAINER"));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/workout-executions")
            .param("studentId",student.toString()).param("size","30").with(coachJwt))
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.totalItems").value(2));
        assertThat(executions.detail(coach,first).executionId()).isEqualTo(first);
        for(UUID id:new UUID[]{outside,atUntil}) assertThatThrownBy(()->executions.detail(coach,id)).isInstanceOf(com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure.class);
        assertThat(executions.history(outsider,student,0,30).items()).isEmpty();
        assertThatThrownBy(()->executions.detail(outsider,first)).isInstanceOf(com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure.class);
        sharing.revoke(student,active.relationship().id(),grant.id(),grant.version(),"withdraw",UUID.randomUUID());
        assertThat(executions.history(coach,student,0,30).items()).isEmpty();
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/workout-executions")
            .param("studentId",student.toString()).param("size","30").with(coachJwt))
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isOk())
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath("$.totalItems").value(0));
        mvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get("/api/v1/workout-executions/{id}",first).with(coachJwt))
            .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.status().isNotFound());
        assertThatThrownBy(()->executions.detail(coach,first)).isInstanceOf(com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure.class);
        sharing.grantOrReplace(student,active.relationship().id(),DataScope.WORKOUT_HISTORY,SharingDecision.ALLOW,DataAccessLevel.VIEW,from,until,null,null,UUID.randomUUID());
        lifecycle.relationshipAction(student,active.relationship().id(),"END",1,"finished",UUID.randomUUID());
        assertThat(executions.history(coach,student,0,30).items()).isEmpty();
        assertThatThrownBy(()->executions.detail(coach,first)).isInstanceOf(com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure.class);
        assertThat(executions.history(student,student,0,30).totalItems()).isEqualTo(4);
    }

    @Test
    void revocationWaitsForEntireReadAndNextRequestIsDenied() throws Exception {
        UUID student=person("STUDENT"),coach=person("TRAINER");
        Outcome active=accepted(student,coach);
        Instant time=Instant.now().minus(1,ChronoUnit.DAYS);
        execution(student,time);
        var grant=sharing.grantOrReplace(student,active.relationship().id(),DataScope.WORKOUT_HISTORY,SharingDecision.ALLOW,DataAccessLevel.VIEW,time.minusSeconds(1),null,null,null,UUID.randomUUID());
        CountDownLatch reading=new CountDownLatch(1),release=new CountDownLatch(1),revoking=new CountDownLatch(1);
        org.mockito.Mockito.doAnswer(call->{reading.countDown();if(!release.await(10,TimeUnit.SECONDS)) throw new IllegalStateException("latch timed out");return call.callRealMethod();})
            .when(reads).findHistory(org.mockito.ArgumentMatchers.eq(student),any(),any(),org.mockito.ArgumentMatchers.eq(0),org.mockito.ArgumentMatchers.eq(30));
        try(var pool=Executors.newFixedThreadPool(2)) {
            var read=pool.submit(()->executions.history(coach,student,0,30));
            try {
                assertThat(reading.await(10,TimeUnit.SECONDS)).isTrue();
                var revoke=pool.submit(()->{revoking.countDown();return sharing.revoke(student,active.relationship().id(),grant.id(),grant.version(),"withdraw",UUID.randomUUID());});
                assertThat(revoking.await(5,TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(()->revoke.get(300,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                release.countDown();
                assertThat(read.get(10,TimeUnit.SECONDS).totalItems()).isEqualTo(1);
                revoke.get(10,TimeUnit.SECONDS);
            } finally {release.countDown();org.mockito.Mockito.reset(reads);}
        }
        assertThat(executions.history(coach,student,0,30).items()).isEmpty();
    }

    @Test
    void expiredScopeCannotReadHistoryOrDetail() {
        UUID student=person("STUDENT"),coach=person("TRAINER");
        Outcome active=accepted(student,coach);
        Instant now=Instant.now(),time=now.minus(1,ChronoUnit.DAYS);
        UUID id=execution(student,time);
        sharing.grantOrReplace(student,active.relationship().id(),DataScope.WORKOUT_HISTORY,SharingDecision.ALLOW,DataAccessLevel.VIEW,time.minusSeconds(1),null,now.plus(1,ChronoUnit.HOURS),null,UUID.randomUUID());
        org.mockito.Mockito.doReturn(now.plus(2,ChronoUnit.HOURS)).when(clock).instant();
        try {
            assertThat(executions.history(coach,student,0,30).items()).isEmpty();
            assertThatThrownBy(()->executions.detail(coach,id)).isInstanceOf(com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionFailure.class);
        } finally {org.mockito.Mockito.reset(clock);}
    }

    @Test
    void relatedNutritionCorrectionHistoryKeepsTheSameAuthorityTransactionBoundary() {
        UUID student=person("STUDENT"),coach=person("TRAINER");
        Outcome active=accepted(student,coach);
        sharing.grantOrReplace(student,active.relationship().id(),DataScope.NUTRITION_GOAL,SharingDecision.ALLOW,DataAccessLevel.VIEW,null,null,null,null,UUID.randomUUID());
        assertThat(nutritionTargets.correctionHistory(coach,student,java.time.LocalDate.now())).isEmpty();
    }

    private UUID execution(UUID student,Instant time) {
        UUID id=UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.workout_session_logs(id,student_id,performed_start_at,performed_end_at,status,logged_by,snapshot_mode) VALUES (?,?,?,?,'COMPLETED',?,'LEGACY_REFERENCE_ONLY')",id,student,java.sql.Timestamp.from(time),java.sql.Timestamp.from(time.plusSeconds(1)),student);
        return id;
    }

    private Outcome accepted(UUID student, UUID trainer) {
        Outcome pending = lifecycle.initiate(student, student, trainer, UUID.randomUUID());
        return lifecycle.relationshipAction(trainer, pending.relationship().id(), "ACCEPT",
                0, null, UUID.randomUUID());
    }

    private UUID person(String role) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone)
                VALUES (?,?,'test-hash','Test Person','ACTIVE','vi-VN','Asia/Ho_Chi_Minh')
                """, id, id + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at)
                SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code=?
                """, id, id, role);
        if (role.equals("STUDENT")) {
            jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        } else {
            jdbc.update("""
                    INSERT INTO fitness.trainer_profiles
                    (user_id,verification_status,verified_at,is_accepting_students,is_active)
                    VALUES (?,'VERIFIED',clock_timestamp(),true,true)
                    """, id);
        }
        return id;
    }
}
