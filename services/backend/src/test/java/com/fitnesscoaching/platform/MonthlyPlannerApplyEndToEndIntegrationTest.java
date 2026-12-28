package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutExecutionPersistencePort;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@TestPropertySource(properties = {
        "account.erasure.worker-enabled=false",
        "app.scheduling.enabled=false",
        "ai.workflow.dated-planner-apply-enabled=true"
})
class MonthlyPlannerApplyEndToEndIntegrationTest {
    @org.springframework.test.context.bean.override.convention.TestBean
    private java.time.Clock clock;

    static java.time.Clock clock() {
        return java.time.Clock.fixed(Instant.parse("2026-12-12T05:00:00Z"), java.time.ZoneOffset.UTC);
    }

    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> pg = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("planner_apply_e2e_it")
            .withUsername("fitness_app")
            .withPassword("testpass123");

    static {
        pg.start();
    }

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", pg::getJdbcUrl);
        registry.add("spring.datasource.username", pg::getUsername);
        registry.add("spring.datasource.password", pg::getPassword);
        registry.add("spring.datasource.driver-class-name", () -> "org.postgresql.Driver");
        registry.add("spring.flyway.enabled", () -> "true");
        registry.add("spring.flyway.schemas", () -> "fitness");
        registry.add("spring.flyway.default-schema", () -> "fitness");
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "validate");
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper mapper;

    private static final ZoneId VN = ZoneId.of("Asia/Ho_Chi_Minh");

    @Test
    void checkinHttpRoundTripIsOwnerOnlyRetryableAndIndependentOfDetailedLogs() throws Exception {
        var owner = seedStudent("checkin");
        var other = seedStudent("other-checkin");
        var today = LocalDate.now(clock.withZone(VN));
        var localDay = today.toString();
        var plan = Map.of("title","Morning","workoutTime","07:00","meals",List.of(),
                "exercises",List.of(Map.of("name","Plank","time","07:00","kind","seconds","count","30","source","CUSTOM")));
        mvc.perform(put("/api/v1/planner/months/" + YearMonth.from(today))
                        .with(jwt().jwt(j -> j.subject(owner.toString()))).contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of("expectedVersion",0,"commandKey","checkin-seed",
                                "days", Map.of(String.valueOf(today.getDayOfMonth()),plan)))))
                .andExpect(status().isOk());
        String url = "/api/v1/planner/daily-checkins";
        var response = mvc.perform(get(url).param("from",localDay).param("days","1")
                        .with(jwt().jwt(j -> j.subject(owner.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].editable").value(true))
                .andExpect(jsonPath("$[0].result").value("UNCONFIRMED")).andReturn();
        var session = mapper.readTree(response.getResponse().getContentAsByteArray()).get(0);
        var command = new LinkedHashMap<String,Object>();
        command.put("day",localDay);
        command.put("revision",0);
        command.put("result","DONE");
        command.put("commandId",UUID.randomUUID());
        var body = mapper.writeValueAsString(command);
        mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(body)
                        .with(jwt().jwt(j -> j.subject(other.toString()))))
                .andExpect(status().isConflict());
        for (int attempt=0;attempt<2;attempt++)
            mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(body)
                            .with(jwt().jwt(j -> j.subject(owner.toString()))))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(1));
        mvc.perform(get(url).param("from",localDay).param("days","1").with(jwt().jwt(j -> j.subject(owner.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].result").value("DONE"));
        command.put("commandId",UUID.randomUUID());
        command.put("result","UNCONFIRMED");
        command.put("revision",1);
        mvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(command))
                        .with(jwt().jwt(j -> j.subject(owner.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.revision").value(2));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.daily_workout_checkins WHERE student_id=?",Integer.class,owner)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.workout_session_logs WHERE student_id=?",Integer.class,owner)).isZero();
    }

    @Test
    void oneOffExceptionsProtectExistingDaysAndBothMonthVersions() throws Exception {
        UUID student=seedStudent("v4-months");
        UUID template=UUID.randomUUID();
        var empty=Map.of("title","Nghỉ theo yêu cầu","workoutTime","","exercises",List.of(),"meals",List.of());
        var existing=Map.of("title","Lịch riêng","workoutTime","08:00","exercises",List.of(),"meals",List.of());
        var save=Map.of("name","Ngoại lệ qua năm","expectedVersion",0,"commandKey","save-"+student,
                "schemaVersion",2,"templateKind","DATED_RANGE","startDate","2030-12-31","endExclusive","2031-01-02",
                "timezone","Asia/Ho_Chi_Minh","days",Map.of("2030-12-31",existing,"2031-01-01",empty));
        mvc.perform(put("/api/v1/planner/templates/"+template).with(jwt().jwt(j->j.subject(student.toString())))
                .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(save))).andExpect(status().isOk());
        // Simulate the provenance recorded by PlanRangeAcceptHandler. Client data cannot grant this flag.
        jdbc.update("UPDATE fitness.monthly_planner_templates SET source_metadata=CAST(? AS jsonb) WHERE id=?",
                mapper.writeValueAsString(Map.of("protectedDates",List.of("2031-01-01"),"origin","AI_WORKFLOW")),template);
        mvc.perform(put("/api/v1/planner/months/2031-01").with(jwt().jwt(j->j.subject(student.toString())))
                .contentType(MediaType.APPLICATION_JSON).content(mapper.writeValueAsString(
                        Map.of("expectedVersion",0,"commandKey","seed-"+student,"days",Map.of("1",existing)))))
                .andExpect(status().isOk());
        for(int phase=0;phase<3;phase++) {
            Map<String,Object> cmd=new LinkedHashMap<>();
            cmd.put("month","2030-12");
            cmd.put("expectedVersion",0);
            cmd.put("expectedSelectionVersion",0);
            cmd.put("templateVersion",1);
            cmd.put("commandKey","apply-protected-"+phase+"-"+student);
            cmd.put("replaceConfirmed",true);
            if (phase>0) cmd.put("expectedMonthVersions",Map.of("2030-12",0,"2031-01",phase-1));
            var response=mvc.perform(post("/api/v1/planner/templates/"+template+"/apply")
                    .with(jwt().jwt(j->j.subject(student.toString()))).contentType(MediaType.APPLICATION_JSON)
                    .content(mapper.writeValueAsString(cmd)));
            if (phase==0) response.andExpect(status().is4xxClientError());
            else response.andExpect(status().isConflict());
        }
        mvc.perform(get("/api/v1/planner/months/2031-01").with(jwt().jwt(j->j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.days['1'].title").value("Lịch riêng"))
                .andExpect(jsonPath("$.version").value(1));
        mvc.perform(get("/api/v1/planner/months/2030-12").with(jwt().jwt(j->j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(0));
    }

    private UUID seedStudent(String tag) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
                VALUES (?, ?, 'hash', ?, 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now())
                """, id, tag + "-" + id + "@fit.local", "Student " + tag);
        jdbc.update("INSERT INTO fitness.user_settings (user_id, week_starts_on) VALUES (?, 1)", id);
        jdbc.update("""
                INSERT INTO fitness.student_profiles
                  (user_id, training_experience_level, training_experience_months, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
                VALUES (?, 'INTERMEDIATE', 12.0, 3, 45, clock_timestamp(), clock_timestamp(), clock_timestamp())
                """, id);
        jdbc.update("""
                INSERT INTO fitness.user_roles (user_id, role_id, assigned_by, assigned_at)
                SELECT ?, id, ?, clock_timestamp() FROM fitness.roles WHERE code = 'STUDENT'
                """, id, id);
        return id;
    }

    private UUID seedPublishedExercise() {
        UUID id = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.exercises (id, code, name, difficulty, admin_status, created_at, updated_at)
                VALUES (?, ?, 'Bench Press E2E', 'BEGINNER', 'ACTIVE', now(), now())
                """, id, "e2e-bench-" + id);
        jdbc.update("""
                INSERT INTO fitness.exercise_variations (id, exercise_id, code, name, difficulty, is_default, is_active, created_at)
                VALUES (?, ?, ?, 'Barbell Bench Press', 'BEGINNER', true, true, now())
                """, varId, id, "e2e-bb-bench-" + varId);
        return id;
    }

    @Test
    void fullHttpLifecycleSwitchesAtoBPermitsCustomAndMealsProtectsActualAndNutritionAndWritesAudit() throws Exception {
        UUID student = seedStudent("e2e-main");
        UUID catalogEx = seedPublishedExercise();

        // Apply LEGACY_30_DAY to currentMonth (required by domain invariant), then DATED_RANGE B [today+1, today+5)
        LocalDate today = LocalDate.now(clock.withZone(VN));
        YearMonth currentMonth = YearMonth.from(today);
        LocalDate start = today.plusDays(1);
        LocalDate endExclusive = today.plusDays(5); // 4-day range starting tomorrow
        YearMonth targetMonth = YearMonth.from(start);
        int dayB1 = start.getDayOfMonth();
        LocalDate dayB2Date = start.plusDays(1);
        int dayB2 = dayB2Date.getDayOfMonth();
        YearMonth dayB2Month = YearMonth.from(dayB2Date);
        // Find a day (1..28) in currentMonth guaranteed outside [start, endExclusive)
        int outsideDay = 1;
        while (outsideDay <= 28) {
            LocalDate cand = currentMonth.atDay(outsideDay);
            if (cand.isBefore(start) || !cand.isBefore(endExclusive)) break;
            outsideDay++;
        }
        String dayB1Str = String.valueOf(dayB1);
        String dayB2Str = String.valueOf(dayB2);
        String outsideDayStr = String.valueOf(outsideDay);

        // Seed completed workout log from 2 days ago (not in nextMonth scope), plus actual entities that must survive
        Instant pastAt = Instant.now(clock).minusSeconds(86400L * 2);
        UUID actualPlannedId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by)
                VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.planned_workout_status, 1, ?)
                """, actualPlannedId, student, Timestamp.from(pastAt), Timestamp.from(pastAt.plusSeconds(3600)), Timestamp.from(pastAt), student);
        UUID actualLogId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.workout_session_logs
                (id, student_id, planned_workout_id, performed_start_at, performed_end_at, status, logged_by)
                VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.actual_workout_status, ?)
                """, actualLogId, student, actualPlannedId, Timestamp.from(pastAt), Timestamp.from(pastAt.plusSeconds(3000)), student);

        UUID mealLogId = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.meals(id, student_id, meal_type, consumed_at, created_by) VALUES (?, ?, 'LUNCH', ?, ?)",
                mealLogId, student, Timestamp.from(pastAt), student);
        jdbc.update("INSERT INTO fitness.food_log_items(meal_id, food_name_snapshot, entry_source, entry_kind) VALUES (?, 'Pho bo thit', 'MANUAL', 'DESCRIPTION_ONLY')",
                mealLogId);

        UUID nutritionGoalId = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.nutrition_goals(id, student_id, title, created_by) VALUES (?, ?, 'Cut target', ?)",
                nutritionGoalId, student, student);

        String tag = student.toString().substring(0, 8);
        jdbc.update("INSERT INTO fitness.measurement_units(code, symbol, dimension) VALUES (?, 'kg', 'MASS')", "U_" + tag);
        jdbc.update("INSERT INTO fitness.metric_definitions(code, display_name, collection_type, default_unit_id) VALUES (?, 'Weight', 'DIRECT', (SELECT id FROM fitness.measurement_units WHERE code=?))",
                "M_" + tag, "U_" + tag);
        jdbc.update("INSERT INTO fitness.measurement_sources(code, name, source_kind) VALUES (?, 'Manual E2E', 'MANUAL')", "S_" + tag);
        UUID measId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.measurements (id, student_id, metric_definition_id, numeric_value, unit_id, measured_at, source_id)
                VALUES (?, ?, (SELECT id FROM fitness.metric_definitions WHERE code=?), 70.5,
                        (SELECT id FROM fitness.measurement_units WHERE code=?), ?, (SELECT id FROM fitness.measurement_sources WHERE code=?))
                """, measId, student, "M_" + tag, "U_" + tag, Timestamp.from(pastAt), "S_" + tag);

        UUID inbodyId = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.inbody_reports(id, owner_id, version, fields, history, saved_at) VALUES (?, ?, 1, '{\"weightKg\":\"70.5\"}'::jsonb, '[]'::jsonb, now())",
                inbodyId, student);

        // Seed day 31 (manual day outside 1..30) and a manual plan inside B's first day via PUT /months/{targetMonth}
        mvc.perform(put("/api/v1/planner/months/" + currentMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "expectedVersion", 0,
                                "commandKey", "seed-day31-" + student,
                                "days", Map.of(
                                        "31", Map.of("title", "Ngày 31 thủ công", "workoutTime", "", "exercises", List.of(), "meals", List.of())
                                )
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1));

        // 0) Initial GET /active-selection is NONE
        mvc.perform(get("/api/v1/planner/active-selection").with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(false))
                .andExpect(jsonPath("$.syncStatus").value("NONE"));

        // 1) Save Template A (LEGACY_30_DAY) & Template B (DATED_RANGE) into library -> neither is active yet
        UUID templateA = UUID.randomUUID();
        UUID templateB = UUID.randomUUID();
        Map<String, Object> aDays = new LinkedHashMap<>();
        aDays.put(dayB1Str, Map.of("title", "A Day B1", "workoutTime", "08:00", "exercises", List.of(), "meals", List.of()));
        aDays.put(dayB2Str, Map.of("title", "A Day B2 bị B xóa", "workoutTime", "08:00", "exercises", List.of(
                Map.of("id", "", "name", "Burpees A", "sets", "3", "kind", "reps", "count", "15", "load", "", "time", "08:00", "source", "CUSTOM")
        ), "meals", List.of()));
        aDays.put(outsideDayStr, Map.of("title", "A Day outside B", "workoutTime", "09:00", "exercises", List.of(), "meals", List.of()));
        mvc.perform(put("/api/v1/planner/templates/" + templateA)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "name", "Giáo án A 30 ngày",
                                "expectedVersion", 0,
                                "commandKey", "save-a-" + student,
                                "days", aDays
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(1));

        Map<String, Object> latPulldownCustom = new LinkedHashMap<>();
        latPulldownCustom.put("id", "");
        latPulldownCustom.put("name", "Lat pulldown (Wide Grip)");
        latPulldownCustom.put("sets", "4");
        latPulldownCustom.put("kind", "reps");
        latPulldownCustom.put("count", "12");
        latPulldownCustom.put("load", "45");
        latPulldownCustom.put("loadUnit", "kg");
        latPulldownCustom.put("loadGuidance", "RIR 2");
        latPulldownCustom.put("restSeconds", 90);
        latPulldownCustom.put("notes", "Kiểm soát nhịp xuống 2s");
        latPulldownCustom.put("parameterSources", Map.of("sets", "AI_DEFAULT", "load", "USER_CUSTOM"));
        latPulldownCustom.put("time", "18:00");
        latPulldownCustom.put("source", "CUSTOM");
        latPulldownCustom.put("itemId", "custom-lat-1");
        latPulldownCustom.put("order", 0);

        Map<String, Object> benchCatalog = new LinkedHashMap<>();
        benchCatalog.put("id", catalogEx.toString());
        benchCatalog.put("name", "Bench Press E2E");
        benchCatalog.put("sets", "3");
        benchCatalog.put("kind", "reps");
        benchCatalog.put("count", "8");
        benchCatalog.put("load", "60");
        benchCatalog.put("loadUnit", "kg");
        benchCatalog.put("restSeconds", 120);
        benchCatalog.put("time", "18:30");
        benchCatalog.put("source", "CATALOG");
        benchCatalog.put("itemId", "cat-bench-1");
        benchCatalog.put("order", 1);

        Map<String, Object> saveBBody = new LinkedHashMap<>();
        saveBBody.put("name", "Giáo án B theo ngày");
        saveBBody.put("expectedVersion", 0);
        saveBBody.put("commandKey", "save-b-" + student);
        saveBBody.put("schemaVersion", 2);
        saveBBody.put("templateKind", "DATED_RANGE");
        saveBBody.put("startDate", start.toString());
        saveBBody.put("endExclusive", endExclusive.toString());
        saveBBody.put("timezone", "Asia/Ho_Chi_Minh");
        saveBBody.put("days", Map.of(
                start.toString(), Map.of(
                        "title", "Pull + Upper B",
                        "workoutTime", "18:00",
                        "exercises", List.of(latPulldownCustom, benchCatalog),
                        "meals", List.of(Map.of("name", "Bữa sau tập", "food", "Cơm ức gà", "time", "20:00", "kcal", "550", "itemId", "meal-b1", "order", 2))
                )
                // dayB2Date intentionally empty (rest day inside [start, endExclusive) -> must clear A's Burpees if same month!)
        ));

        mvc.perform(put("/api/v1/planner/templates/" + templateB)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(saveBBody)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.templateKind").value("DATED_RANGE"));

        // Saving into library did NOT auto-apply
        mvc.perform(get("/api/v1/planner/active-selection").with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(false));

        // 2) Apply A -> A becomes active
        mvc.perform(post("/api/v1/planner/templates/" + templateA + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", currentMonth.toString(),
                                "expectedVersion", 1,
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-a-" + student,
                                "expectedSelectionVersion", 0,
                                "expectedMonthVersions", Map.of(currentMonth.toString(), 1)
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(2))
                .andExpect(jsonPath("$.activeSelection.templateId").value(templateA.toString()))
                .andExpect(jsonPath("$.activeSelection.syncStatus").value("IN_SYNC"));

        // Seed a SCHEDULED unstarted planned_workout inside B's range and one outside B's range
        UUID scheduledInside = UUID.randomUUID();
        Instant insideAt = start.plusDays(2).atTime(18, 0).atZone(VN).toInstant();
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by)
                VALUES (?, ?, ?, ?, ?, 'SCHEDULED'::fitness.planned_workout_status, 1, ?)
                """, scheduledInside, student, Timestamp.from(insideAt), Timestamp.from(insideAt.plusSeconds(3600)), Timestamp.from(insideAt), student);

        UUID scheduledOutside = UUID.randomUUID();
        Instant outsideAt = endExclusive.plusDays(3).atTime(18, 0).atZone(VN).toInstant();
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by)
                VALUES (?, ?, ?, ?, ?, 'SCHEDULED'::fitness.planned_workout_status, 1, ?)
                """, scheduledOutside, student, Timestamp.from(outsideAt), Timestamp.from(outsideAt.plusSeconds(3600)), Timestamp.from(outsideAt), student);

        Map<String, Long> bExpectedMonthVersions = new LinkedHashMap<>();
        for (LocalDate d = start; d.isBefore(endExclusive); d = d.plusDays(1)) {
            YearMonth ym = YearMonth.from(d);
            bExpectedMonthVersions.putIfAbsent(ym.toString(), ym.equals(currentMonth) ? 2L : 0L);
        }

        // 3) Apply B (DATED_RANGE) -> supersedes A, replaces [start, endExclusive), clears A inside and outside B while keeping the manual day 31
        String applyBBody = mapper.writeValueAsString(Map.of(
                "month", targetMonth.toString(),
                "expectedVersion", bExpectedMonthVersions.get(targetMonth.toString()),
                "templateVersion", 1,
                "timezone", "Asia/Ho_Chi_Minh",
                "commandKey", "apply-b-" + student,
                "expectedSelectionVersion", 1,
                "expectedMonthVersions", bExpectedMonthVersions
        ));
        long expectedTargetVerAfterB = bExpectedMonthVersions.get(targetMonth.toString()) + 1L;
        mvc.perform(post("/api/v1/planner/templates/" + templateB + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(applyBBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(expectedTargetVerAfterB))
                .andExpect(jsonPath("$.sourceTemplateId").value(templateB.toString()))
                .andExpect(jsonPath("$.activeSelection.active").value(true))
                .andExpect(jsonPath("$.activeSelection.selectionVersion").value(2))
                .andExpect(jsonPath("$.activeSelection.templateId").value(templateB.toString()))
                .andExpect(jsonPath("$.activeSelection.syncStatus").value("IN_SYNC"));

        // Replay / double-tap exact same Apply B returns same result without advancing versions or duplicating rows
        mvc.perform(post("/api/v1/planner/templates/" + templateB + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(applyBBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").value(expectedTargetVerAfterB))
                .andExpect(jsonPath("$.activeSelection.selectionVersion").value(2));

        // Verify PostgreSQL single active invariant & preserved history
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                Integer.class, student)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='SUPERSEDED'",
                Integer.class, student)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT template_id FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                UUID.class, student)).isEqualTo(templateB);

        // Verify real audit_logs entry written
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM fitness.audit_logs WHERE actor_user_id=? AND action='MONTHLY_PLANNER_TEMPLATE_APPLIED'",
                Integer.class, student)).isEqualTo(2);

        // Verify GET /months/{targetMonth}, /months/{dayB2Month}, /months/{currentMonth}
        MvcResult targetMonthRes = mvc.perform(get("/api/v1/planner/months/" + targetMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode targetMonthJson = mapper.readTree(targetMonthRes.getResponse().getContentAsString());
        JsonNode b1Node = targetMonthJson.path("days").path(dayB1Str);
        assertThat(b1Node.path("title").asText()).isEqualTo("Pull + Upper B");
        assertThat(b1Node.path("exercises")).hasSize(2);
        JsonNode customNode = b1Node.path("exercises").get(0);
        assertThat(customNode.path("source").asText()).isEqualTo("CUSTOM");
        assertThat(customNode.path("name").asText()).isEqualTo("Lat pulldown (Wide Grip)");
        assertThat(customNode.path("load").asText()).isEqualTo("45");
        assertThat(customNode.path("loadUnit").asText()).isEqualTo("kg");
        assertThat(customNode.path("loadGuidance").asText()).isEqualTo("RIR 2");
        assertThat(customNode.path("restSeconds").asInt()).isEqualTo(90);
        assertThat(customNode.path("notes").asText()).isEqualTo("Kiểm soát nhịp xuống 2s");
        assertThat(customNode.path("parameterSources").path("load").asText()).isEqualTo("USER_CUSTOM");
        assertThat(b1Node.path("meals").get(0).path("food").asText()).isEqualTo("Cơm ức gà");

        MvcResult dayB2MonthRes = mvc.perform(get("/api/v1/planner/months/" + dayB2Month)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andReturn();
        assertThat(mapper.readTree(dayB2MonthRes.getResponse().getContentAsString()).path("days").has(dayB2Str)).isFalse();

        MvcResult curMonthRes = mvc.perform(get("/api/v1/planner/months/" + currentMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode curMonthJson = mapper.readTree(curMonthRes.getResponse().getContentAsString());
        assertThat(curMonthJson.path("days").has(outsideDayStr)).isFalse();
        assertThat(curMonthJson.path("days").path("31").path("title").asText()).isEqualTo("Ngày 31 thủ công");

        // Verify scheduled inside range was cancelled while outside range remained SCHEDULED, and preserved tables untouched
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?", String.class, scheduledInside))
                .isEqualTo("CANCELLED");
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=?", String.class, scheduledOutside))
                .isEqualTo("SCHEDULED");
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.workout_session_logs WHERE id=?", String.class, actualLogId))
                .isEqualTo("COMPLETED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.food_log_items WHERE meal_id=?", Integer.class, mealLogId))
                .isEqualTo(1); // Only the manual item, planned meals did NOT become Food Log items
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.nutrition_goals WHERE id=?", Integer.class, nutritionGoalId))
                .isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.measurements WHERE id=?", Integer.class, measId))
                .isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.inbody_reports WHERE id=?", Integer.class, inbodyId))
                .isEqualTo(1);

        // 4) Switching back preserves the completed occurrence and its start.
        UUID completedFutureId = UUID.randomUUID();
        Instant b1Start = start.atTime(9, 0).atZone(VN).toInstant();
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id, student_id, planned_start_at, planned_end_at, original_planned_start_at, status, execution_started_at, version, created_by)
                VALUES (?, ?, ?, ?, ?, 'COMPLETED'::fitness.planned_workout_status, clock_timestamp(), 1, ?)
                """, completedFutureId, student, Timestamp.from(b1Start), Timestamp.from(b1Start.plusSeconds(3600)), Timestamp.from(b1Start), student);

        long curVerAfterB = jdbc.queryForObject("SELECT r.version FROM fitness.monthly_planner_months m JOIN fitness.monthly_planner_revisions r ON r.id=m.revision_id WHERE m.student_id=? AND m.month=?",
                Long.class, student, currentMonth.atDay(1));
        mvc.perform(post("/api/v1/planner/templates/" + templateA + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", currentMonth.toString(),
                                "expectedVersion", curVerAfterB,
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-preserve-completed-" + student,
                                "expectedSelectionVersion", 2,
                                "expectedMonthVersions", Map.of(currentMonth.toString(), curVerAfterB)
                        ))))
                .andExpect(status().isOk());

        assertThat(jdbc.queryForObject("SELECT template_id FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                UUID.class, student)).isEqualTo(templateA);
        assertThat(jdbc.queryForObject("SELECT status::text FROM fitness.planned_workouts WHERE id=? AND execution_started_at IS NOT NULL",
                String.class, completedFutureId)).isEqualTo("COMPLETED");
        assertThat(jdbc.queryForObject("SELECT planner_replaced_at IS NOT NULL FROM fitness.planned_workouts WHERE id=?",
                Boolean.class, completedFutureId)).isFalse();

        // 5) Cross-user & disabled-user security checks via HTTP
        UUID stranger = seedStudent("stranger");
        mvc.perform(post("/api/v1/planner/templates/" + templateB + "/apply")
                        .with(jwt().jwt(j -> j.subject(stranger.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", targetMonth.toString(),
                                "expectedVersion", 0,
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "cross-user-" + stranger,
                                "expectedSelectionVersion", 0,
                                "expectedMonthVersions", Map.of(targetMonth.toString(), 0)
                        ))))
                .andExpect(status().isNotFound());

        jdbc.update("UPDATE fitness.users SET status = 'DISABLED' WHERE id = ?", stranger);
        mvc.perform(get("/api/v1/planner/active-selection").with(jwt().jwt(j -> j.subject(stranger.toString()))))
                .andExpect(status().isForbidden());
    }

    @Test
    void crossMonthAndLeapYearFeb29AndConcurrentHttpApplyMaintainSingleActiveAndBoundaries() throws Exception {
        UUID student = seedStudent("e2e-boundary");
        // Leap year 2028 boundary: 2028-02-28 .. 2028-03-03 (covers Feb 28, Feb 29 leap day, Mar 1, Mar 2; preserves Jan 31 / Feb 27 / Mar 3)
        // Also span a Jan 31 boundary: 2027-01-31 .. 2027-03-01 (30 days? Let's test 2027-01-30 .. 2027-03-02 = 31 days -> covers Jan 31 & non-leap Feb 28!)
        UUID tplNonLeap = UUID.randomUUID();
        Map<String, Object> saveNonLeap = new LinkedHashMap<>();
        saveNonLeap.put("name", "Qua tháng 1-2 không nhuận");
        saveNonLeap.put("expectedVersion", 0);
        saveNonLeap.put("commandKey", "save-nl-" + student);
        saveNonLeap.put("schemaVersion", 2);
        saveNonLeap.put("templateKind", "DATED_RANGE");
        saveNonLeap.put("startDate", "2027-01-30");
        saveNonLeap.put("endExclusive", "2027-03-02");
        saveNonLeap.put("timezone", "Asia/Ho_Chi_Minh");
        saveNonLeap.put("days", Map.of(
                "2027-01-31", Map.of("title", "Ngày 31 tháng 1", "workoutTime", "07:00", "exercises", List.of(), "meals", List.of()),
                "2027-02-28", Map.of("title", "Ngày 28 tháng 2", "workoutTime", "07:00", "exercises", List.of(), "meals", List.of()),
                "2027-03-01", Map.of("title", "Ngày 1 tháng 3", "workoutTime", "07:00", "exercises", List.of(), "meals", List.of())
        ));
        mvc.perform(put("/api/v1/planner/templates/" + tplNonLeap)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(saveNonLeap)))
                .andExpect(status().isOk());

        UUID tplLeap = UUID.randomUUID();
        Map<String, Object> saveLeap = new LinkedHashMap<>();
        saveLeap.put("name", "Năm nhuận 2028");
        saveLeap.put("expectedVersion", 0);
        saveLeap.put("commandKey", "save-leap-" + student);
        saveLeap.put("schemaVersion", 2);
        saveLeap.put("templateKind", "DATED_RANGE");
        saveLeap.put("startDate", "2028-02-28");
        saveLeap.put("endExclusive", "2028-03-02");
        saveLeap.put("timezone", "Asia/Ho_Chi_Minh");
        saveLeap.put("days", Map.of(
                "2028-02-29", Map.of("title", "Ngày nhuận 29/02", "workoutTime", "07:30", "exercises", List.of(), "meals", List.of())
        ));
        mvc.perform(put("/api/v1/planner/templates/" + tplLeap)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(saveLeap)))
                .andExpect(status().isOk());

        // Apply non-leap Jan 30 .. Mar 1 via HTTP
        mvc.perform(post("/api/v1/planner/templates/" + tplNonLeap + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", "2027-01",
                                "expectedVersion", 0,
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-nl-" + student,
                                "expectedSelectionVersion", 0,
                                "expectedMonthVersions", Map.of("2027-01", 0, "2027-02", 0, "2027-03", 0)
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.appliedMonths.length()").value(3));

        mvc.perform(get("/api/v1/planner/months/2027-01").with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days['31'].title").value("Ngày 31 tháng 1"));
        mvc.perform(get("/api/v1/planner/months/2027-02").with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days['28'].title").value("Ngày 28 tháng 2"));
        mvc.perform(get("/api/v1/planner/months/2027-03").with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.days['1'].title").value("Ngày 1 tháng 3"));

        // Concurrent HTTP race: apply tplLeap vs apply tplNonLeap simultaneously with same expected versions
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch go = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> f1 = pool.submit(() -> {
                ready.countDown();
                go.await(5, TimeUnit.SECONDS);
                return mvc.perform(post("/api/v1/planner/templates/" + tplLeap + "/apply")
                                .with(jwt().jwt(j -> j.subject(student.toString())))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(mapper.writeValueAsString(Map.of(
                                        "month", "2028-02",
                                        "expectedVersion", 0,
                                        "templateVersion", 1,
                                        "timezone", "Asia/Ho_Chi_Minh",
                                        "commandKey", "race-leap-" + student,
                                        "expectedSelectionVersion", 1,
                                        "expectedMonthVersions", Map.of("2028-02", 0, "2028-03", 0)
                                ))))
                        .andReturn().getResponse().getStatus();
            });
            Future<Integer> f2 = pool.submit(() -> {
                ready.countDown();
                go.await(5, TimeUnit.SECONDS);
                return mvc.perform(post("/api/v1/planner/templates/" + tplNonLeap + "/apply")
                                .with(jwt().jwt(j -> j.subject(student.toString())))
                                .contentType(MediaType.APPLICATION_JSON)
                                .content(mapper.writeValueAsString(Map.of(
                                        "month", "2027-01",
                                        "expectedVersion", 1,
                                        "templateVersion", 1,
                                        "timezone", "Asia/Ho_Chi_Minh",
                                        "commandKey", "race-nl-" + student,
                                        "expectedSelectionVersion", 1,
                                        "expectedMonthVersions", Map.of("2027-01", 1, "2027-02", 1, "2027-03", 1)
                                ))))
                        .andReturn().getResponse().getStatus();
            });
            assertThat(ready.await(5, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            List<Integer> statuses = List.of(f1.get(15, TimeUnit.SECONDS), f2.get(15, TimeUnit.SECONDS));
            assertThat(statuses).containsExactlyInAnyOrder(200, 409);
            assertThat(jdbc.queryForObject(
                    "SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                    Integer.class, student)).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void midMonthAgentTemplateWithPastStartRejectsFullRangeAndSupportsExplicitFromTodayScope() throws Exception {
        UUID student = seedStudent("e2e-from-today");
        LocalDate today = LocalDate.now(clock.withZone(VN));
        YearMonth currentMonth = YearMonth.from(today);
        LocalDate pastStart = today.getDayOfMonth() > 1 ? currentMonth.atDay(1) : today.minusDays(5);
        LocalDate tomorrow = today.plusDays(1);
        LocalDate endExclusive = tomorrow.plusDays(3);
        YearMonth pastMonth = YearMonth.from(pastStart);

        Map<String, Object> curDaysSeed = new LinkedHashMap<>();
        if (pastMonth.equals(currentMonth)) {
            curDaysSeed.put(String.valueOf(pastStart.getDayOfMonth()), Map.of(
                    "title", "Lịch quá khứ giữ nguyên", "workoutTime", "07:00", "exercises", List.of(), "meals", List.of()));
        } else {
            mvc.perform(put("/api/v1/planner/months/" + pastMonth)
                            .with(jwt().jwt(j -> j.subject(student.toString())))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(mapper.writeValueAsString(Map.of(
                                    "expectedVersion", 0,
                                    "commandKey", "seed-past-" + student,
                                    "days", Map.of(
                                            String.valueOf(pastStart.getDayOfMonth()), Map.of(
                                                    "title", "Lịch quá khứ giữ nguyên", "workoutTime", "07:00", "exercises", List.of(), "meals", List.of())
                                    )
                            ))))
                    .andExpect(status().isOk());
        }
        curDaysSeed.put(String.valueOf(today.getDayOfMonth()), Map.of(
                "title", "Giữ bài A hôm nay", "workoutTime", "07:00", "exercises", List.of(
                        Map.of("id", "", "name", "Old Exercise A", "sets", "3", "kind", "reps", "count", "10", "load", "", "time", "07:00", "source", "CUSTOM")
                ), "meals", List.of()));

        mvc.perform(put("/api/v1/planner/months/" + currentMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "expectedVersion", 0,
                                "commandKey", "seed-today-" + student,
                                "days", curDaysSeed
                        ))))
                .andExpect(status().isOk());
        long currentVerBefore = 0L;

        UUID tplMonth = UUID.randomUUID();
        Map<String, Object> saveBody = new LinkedHashMap<>();
        saveBody.put("name", "Giáo án tháng có ngày quá khứ");
        saveBody.put("expectedVersion", 0);
        saveBody.put("commandKey", "save-from-today-" + student);
        saveBody.put("schemaVersion", 2);
        saveBody.put("templateKind", "DATED_RANGE");
        saveBody.put("startDate", pastStart.toString());
        saveBody.put("endExclusive", endExclusive.toString());
        saveBody.put("timezone", "Asia/Ho_Chi_Minh");
        saveBody.put("days", Map.of(
                pastStart.toString(), Map.of("title", "Ngày quá khứ trong template", "workoutTime", "08:00", "exercises", List.of(), "meals", List.of()),
                tomorrow.toString(), Map.of(
                        "title", "Ngày mai tập Lat pulldown",
                        "workoutTime", "18:00",
                        "exercises", List.of(Map.of(
                                "id", "", "name", "Lat pulldown", "sets", "4", "kind", "reps", "count", "12",
                                "load", "40", "loadUnit", "kg", "restSeconds", 90, "time", "18:00", "source", "CUSTOM"
                        )),
                        "meals", List.of()
                )
        ));
        mvc.perform(put("/api/v1/planner/templates/" + tplMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(saveBody)))
                .andExpect(status().isOk());

        Map<String, Long> effectiveMonthVersions = new LinkedHashMap<>();
        for (LocalDate d = today; d.isBefore(endExclusive); d = d.plusDays(1)) {
            YearMonth ym = YearMonth.from(d);
            effectiveMonthVersions.putIfAbsent(ym.toString(), ym.equals(currentMonth) ? currentVerBefore + 1L : 0L);
        }

        // 1) Default FULL_RANGE rejects startDate < localToday with 409 (no silent partial apply)
        mvc.perform(post("/api/v1/planner/templates/" + tplMonth + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", currentMonth.toString(),
                                "expectedVersion", effectiveMonthVersions.get(currentMonth.toString()),
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-full-blocked-" + student,
                                "expectedSelectionVersion", 0,
                                "expectedMonthVersions", effectiveMonthVersions
                        ))))
                .andExpect(status().isConflict());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                Integer.class, student)).isZero();

        // 2) Today's workout is protected. The caller must explicitly confirm a later boundary.
        mvc.perform(post("/api/v1/planner/templates/" + tplMonth + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", currentMonth.toString(),
                                "expectedVersion", effectiveMonthVersions.get(currentMonth.toString()),
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-from-today-" + student,
                                "expectedSelectionVersion", 0,
                                "expectedMonthVersions", effectiveMonthVersions,
                                "scopeMode", "FROM_TODAY"
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Hôm nay đã có lịch")));

        mvc.perform(post("/api/v1/planner/templates/" + tplMonth + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", YearMonth.from(tomorrow).toString(),
                                "expectedVersion", effectiveMonthVersions.get(YearMonth.from(tomorrow).toString()),
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-remaining-" + student,
                                "expectedSelectionVersion", 0,
                                "expectedMonthVersions", effectiveMonthVersions,
                                "startDate", tomorrow.toString(),
                                "replaceConfirmed", true,
                                "scopeMode", "FROM_TODAY"
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activeSelection.active").value(true))
                .andExpect(jsonPath("$.activeSelection.appliedStartDate").value(tomorrow.toString()))
                .andExpect(jsonPath("$.activeSelection.appliedEndExclusive").value(endExclusive.toString()))
                .andExpect(jsonPath("$.activeSelection.syncStatus").value("IN_SYNC"));

        mvc.perform(get("/api/v1/planner/active-selection").with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.appliedStartDate").value(tomorrow.toString()))
                .andExpect(jsonPath("$.appliedEndExclusive").value(endExclusive.toString()))
                .andExpect(jsonPath("$.syncStatus").value("IN_SYNC"));

        // Original template range is NOT mutated
        assertThat(jdbc.queryForObject("SELECT start_date FROM fitness.monthly_planner_templates WHERE id=?",
                LocalDate.class, tplMonth)).isEqualTo(pastStart);

        // Both past and today survive. Tomorrow has Lat pulldown.
        MvcResult pastMonthRes = mvc.perform(get("/api/v1/planner/months/" + pastMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andReturn();
        assertThat(mapper.readTree(pastMonthRes.getResponse().getContentAsString())
                .path("days").path(String.valueOf(pastStart.getDayOfMonth())).path("title").asText())
                .isEqualTo("Lịch quá khứ giữ nguyên");

        MvcResult curMonthRes = mvc.perform(get("/api/v1/planner/months/" + currentMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andReturn();
        assertThat(mapper.readTree(curMonthRes.getResponse().getContentAsString())
                .path("days").path(String.valueOf(today.getDayOfMonth())).path("title").asText()).isEqualTo("Giữ bài A hôm nay");

        YearMonth tomorrowMonth = YearMonth.from(tomorrow);
        MvcResult tomMonthRes = mvc.perform(get("/api/v1/planner/months/" + tomorrowMonth)
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andReturn();
        assertThat(mapper.readTree(tomMonthRes.getResponse().getContentAsString())
                .path("days").path(String.valueOf(tomorrow.getDayOfMonth())).path("exercises").get(0).path("name").asText())
                .isEqualTo("Lat pulldown");

        // 3) Expired template (endExclusive <= today) blocked clearly even with FROM_TODAY
        UUID tplExpired = UUID.randomUUID();
        Map<String, Object> expiredBody = new LinkedHashMap<>();
        expiredBody.put("name", "Giáo án đã hết hạn");
        expiredBody.put("expectedVersion", 0);
        expiredBody.put("commandKey", "save-exp-" + student);
        expiredBody.put("schemaVersion", 2);
        expiredBody.put("templateKind", "DATED_RANGE");
        expiredBody.put("startDate", today.minusDays(5).toString());
        expiredBody.put("endExclusive", today.toString());
        expiredBody.put("timezone", "Asia/Ho_Chi_Minh");
        expiredBody.put("days", Map.of());
        mvc.perform(put("/api/v1/planner/templates/" + tplExpired)
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(expiredBody)))
                .andExpect(status().isOk());

        mvc.perform(post("/api/v1/planner/templates/" + tplExpired + "/apply")
                        .with(jwt().jwt(j -> j.subject(student.toString())))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(mapper.writeValueAsString(Map.of(
                                "month", currentMonth.toString(),
                                "expectedVersion", 0,
                                "templateVersion", 1,
                                "timezone", "Asia/Ho_Chi_Minh",
                                "commandKey", "apply-exp-" + student,
                                "expectedSelectionVersion", 1,
                                "expectedMonthVersions", Map.of(),
                                "scopeMode", "FROM_TODAY"
                        ))))
                .andExpect(status().isConflict());
    }
    private void actual(UUID actor, LocalDate date) {
        var start = date.atStartOfDay(VN).toInstant();
        jdbc.update("""
                INSERT INTO fitness.workout_session_logs
                (id,student_id,planned_workout_id,performed_start_at,performed_end_at,status,logged_by)
                VALUES (?,?,NULL,?,?,'COMPLETED',?)
                """, UUID.randomUUID(), actor, Timestamp.from(start), Timestamp.from(start.plusSeconds(60)), actor);
    }

    private String request(LocalDate date, boolean batch, int version, String key) throws Exception {
        var days = Map.of(String.valueOf(date.getDayOfMonth()), Map.of("title","Plan","workoutTime","",
                "exercises",List.of(Map.of("id","","name","Plank","sets","","kind","seconds","count","45",
                        "load","","time","08:00","source","CUSTOM","itemId","row","order",0)), "meals",List.of()));
        return mapper.writeValueAsString(batch
                ? Map.of("commandKey",key,"calendars",List.of(Map.of("month",YearMonth.from(date).toString(),
                    "expectedVersion",version,"days",days)))
                : Map.of("commandKey",key,"expectedVersion",version,"days",days));
    }

    private org.springframework.test.web.servlet.ResultActions save(UUID actor, String path, String body) throws Exception {
        return mvc.perform(put("/api/v1/planner/" + path).with(jwt().jwt(j -> j.subject(actor.toString())))
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {true,false})
    void actualDayStillAcceptsPersonalPlanHttp(boolean batch) throws Exception {
        UUID actor = seedStudent("locked");
        LocalDate today = LocalDate.now(clock.withZone(VN));
        String month = YearMonth.from(today).toString();
        String path = batch ? "calendars" : "months/" + month;
        for (int v=0; v<2; v++) {
            save(actor,"months/" + month,mapper.writeValueAsString(Map.of("expectedVersion",v,
                    "commandKey","initial-version-" + v,"days",Map.of()))).andExpect(status().isOk());
        }
        actual(actor,today);
        var before = jdbc.queryForList("select * from fitness.workout_session_logs where student_id=?",actor);
        String body = request(today,batch,2,"same-day-command");
        save(actor,path,body).andExpect(status().isOk());
        save(actor,path,body).andExpect(status().isOk());
        mvc.perform(get("/api/v1/planner/months/" + month).with(jwt().jwt(j->j.subject(actor.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(3))
                .andExpect(jsonPath("$.days['" + today.getDayOfMonth() + "'].exercises[0].name").value("Plank"));
        assertThat(jdbc.queryForList("select * from fitness.workout_session_logs where student_id=?",actor)).isEqualTo(before);
        assertThat(jdbc.queryForObject("select count(*) from fitness.monthly_planner_receipts where actor_id=?",Integer.class,actor)).isEqualTo(batch ? 4 : 3);
        assertThat(jdbc.queryForObject("select count(*) from fitness.monthly_planner_revisions where student_id=?",Integer.class,actor)).isEqualTo(3);
    }

    @Autowired org.springframework.transaction.PlatformTransactionManager transactionManager;
    @Autowired WorkoutExecutionPersistencePort executionStore;

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings = {"actual-first", "calendar-first", "actual-rollback"})
    void actualAndPlannerSerialize(String order) throws Exception {
        UUID actor = seedStudent("race");
        LocalDate date = LocalDate.now(clock.withZone(VN));
        var tx = new org.springframework.transaction.support.TransactionTemplate(transactionManager);
        tx.setTimeout(25);
        boolean plannerFirst = order.equals("calendar-first");
        boolean rollback = order.equals("actual-rollback");
        String body = request(date,true,0,"planner-race");
        // The writers still serialize even though a prior execution no longer prevents a calendar edit.
        Runnable recordActual = () -> tx.executeWithoutResult(status -> {
            executionStore.lockStudent(actor);
            actual(actor, date);
        });
        var ready = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var pid = new java.util.concurrent.atomic.AtomicInteger();
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(() -> tx.executeWithoutResult(status -> {
                pid.set(jdbc.queryForObject("select pg_backend_pid()", Integer.class));
                try {
                    if (plannerFirst) save(actor,"calendars",body).andExpect(status().isOk());
                    else recordActual.run();
                    ready.countDown();
                    assertThat(release.await(15,TimeUnit.SECONDS)).isTrue();
                    if (rollback) status.setRollbackOnly();
                } catch (Exception ex) { throw new AssertionError(ex); }
            }));
            assertThat(ready.await(15,TimeUnit.SECONDS)).isTrue();
            var second = pool.submit(() -> {
                if (plannerFirst) recordActual.run();
                else save(actor,"calendars",body).andExpect(status().isOk());
                return true;
            });
            try {
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
                boolean blocked = false;
                while (!second.isDone() && System.nanoTime()<deadline) {
                    blocked = Boolean.TRUE.equals(jdbc.queryForObject(
                            "select exists(select 1 from pg_stat_activity where ?=any(pg_blocking_pids(pid)))",
                            Boolean.class, pid.get()));
                    if (blocked) break;
                }
                assertThat(blocked).isTrue();
            } finally { release.countDown(); }
            first.get(15,TimeUnit.SECONDS);
            assertThat(second.get(15,TimeUnit.SECONDS)).isTrue();
        }
        int saved = 1;
        assertThat(jdbc.queryForObject("select count(*) from fitness.monthly_planner_revisions where student_id=?",Integer.class,actor)).isEqualTo(saved);
        assertThat(jdbc.queryForObject("select count(*) from fitness.monthly_planner_receipts where actor_id=?",Integer.class,actor)).isEqualTo(saved*2);
        assertThat(jdbc.queryForObject("select count(*) from fitness.workout_session_logs where student_id=?",Integer.class,actor)).isEqualTo(rollback?0:1);
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(booleans = {true,false})
    void changingTwoMonthsKeepsIndependentScheduledAndCompletedWorkouts(boolean reverse) throws Exception {
        UUID actor = seedStudent("atomic");
        LocalDate first = LocalDate.now(clock.withZone(VN)).plusMonths(1).withDayOfMonth(1);
        LocalDate second = first.plusMonths(1);
        Instant slot = first.atTime(9,0).atZone(VN).toInstant();
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.planned_workouts
                (id,student_id,planned_start_at,planned_end_at,original_planned_start_at,status,version,created_by)
                VALUES (?,?,?,?,?,'SCHEDULED',1,?)
                """,id,actor,Timestamp.from(slot),Timestamp.from(slot.plusSeconds(1800)),Timestamp.from(slot),actor);
        actual(actor,second);
        var a = mapper.readTree(request(first,true,0,"first-calendar")).get("calendars").get(0);
        var b = mapper.readTree(request(second,true,0,"second-calendar")).get("calendars").get(0);
        String body = mapper.writeValueAsString(Map.of("commandKey","both-calendars","calendars",reverse?List.of(b,a):List.of(a,b)));
        save(actor,"calendars",body).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select status::text from fitness.planned_workouts where id=?",String.class,id)).isEqualTo("SCHEDULED");
        assertThat(jdbc.queryForObject("select count(*) from fitness.monthly_planner_receipts where actor_id=?",Integer.class,actor)).isEqualTo(3);
        assertThat(jdbc.queryForObject("select count(*) from fitness.monthly_planner_revisions where student_id=?",Integer.class,actor)).isEqualTo(2);
        assertThat(jdbc.queryForObject("select count(*) from fitness.workout_session_logs where student_id=?",Integer.class,actor)).isOne();
    }

    @Test void linkedOvernightOnlyBlocksOverlapAndLeavesWorkoutAndFoodLogsAlone() throws Exception {
        UUID actor = seedStudent("overnight");
        var date = LocalDate.now(clock.withZone(VN)).plusMonths(1).withDayOfMonth(10);
        var start = Timestamp.from(date.atTime(23,55).atZone(VN).toInstant());
        var end = Timestamp.from(date.plusDays(1).atTime(0,15).atZone(VN).toInstant());
        UUID slot = UUID.randomUUID();
        jdbc.update("""
                insert into fitness.planned_workouts
                (id,student_id,planned_start_at,planned_end_at,original_planned_start_at,status,version,created_by)
                values (?,?,?,?,?,'COMPLETED',1,?)
                """,slot,actor,start,end,start,actor);
        jdbc.update("""
                insert into fitness.workout_session_logs
                (id,student_id,planned_workout_id,performed_start_at,performed_end_at,status,logged_by)
                values (?,?,?,?,?,'COMPLETED',?)
                """,UUID.randomUUID(),actor,slot,start,end,actor);
        UUID meal = UUID.randomUUID();
        jdbc.update("insert into fitness.meals(id,student_id,meal_type,consumed_at,created_by) values (?,?,'LUNCH',?,?)",
                meal,actor,start,actor);
        save(actor,"calendars",request(date,true,0,"overlap").replace("08:00","23:56"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("23:55")));
        save(actor,"calendars",request(date,true,0,"linked-day")).andExpect(status().isOk());
        save(actor,"calendars",request(date.plusDays(1),true,1,"next-day")).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("select performed_end_at from fitness.workout_session_logs where planned_workout_id=?",Timestamp.class,slot)).isEqualTo(end);
        assertThat(jdbc.queryForObject("select consumed_at from fitness.meals where id=?",Timestamp.class,meal)).isEqualTo(start);
    }

}
