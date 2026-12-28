package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.audit.AuditRecord;
import com.fitnesscoaching.platform.modules.audit.AuditService;
import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.user.application.model.CurrentUserView;
import com.fitnesscoaching.platform.modules.user.application.model.UserCapabilitiesView;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleChangeUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutPlanPersistencePort;
import com.fitnesscoaching.platform.modules.workout.application.port.out.WorkoutScheduleCalendarReadPort;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService;
import com.fitnesscoaching.platform.modules.workout.application.service.WorkoutCheckinService;
import com.fitnesscoaching.platform.modules.workout.application.service.WorkoutCheckinService.*;
import com.fitnesscoaching.platform.modules.workout.application.service.WorkoutExecutionAccessPolicy;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.MealItem;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerDaySnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMealSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort.SaveDatedTemplateCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.WorkoutSession;
import com.fitnesscoaching.platform.modules.workout.WorkoutAccountErasureService;
import com.fitnesscoaching.platform.modules.workout.adapter.in.web.MonthlyPlannerController;
import com.fitnesscoaching.platform.modules.workout.adapter.in.web.MonthlyPlannerErrorAdvice;
import com.fitnesscoaching.platform.modules.workout.application.service.MonthlyPlannerService.*;
import org.junit.jupiter.api.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.DeserializationFeature;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.core.MethodParameter;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class MonthlyPlannerIntegrationTest {
    static PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"));
    static DriverManagerDataSource source;
    JdbcTemplate jdbc;
    TransactionTemplate tx;
    CurrentUserQuery users;
    CurrentCoachingContextQuery contexts;
    WorkoutScheduleChangeUseCase changes;
    WorkoutScheduleCalendarReadPort calendar;
    ExerciseCatalogUseCase exerciseCatalog;
    AuditService audit;
    MonthlyPlannerService service;
    UUID actor;
    @Test void dailyCheckinCoversTwoSessionsAndProtectsHistory() {
        var checkins = new WorkoutCheckinService(service, calendar, jdbc,
                Clock.fixed(Instant.parse("2026-12-04T08:00:00Z"), ZoneOffset.UTC),mock(WorkoutExecutionAccessPolicy.class));
        var date = LocalDate.of(2026,12,4);
        var training = new Day("","",List.of(
                new Exercise("","A","3","reps","10","","07:00","CUSTOM","a",0),
                new Exercise("","B","2","reps","12","","17:00","CUSTOM","b",1)),List.of());
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("4",training,"3",training,"5",training),"seed")));
        var laterClock = new WorkoutCheckinService(service, calendar, jdbc,
                Clock.fixed(Instant.parse("2026-12-11T08:00:00Z"), ZoneOffset.UTC),mock(WorkoutExecutionAccessPolicy.class));
        var window = laterClock.list(actor,actor,date.minusDays(1),2);
        assertThat(window).extracting(TrainingDay::editable).containsExactly(false,false);
        assertConflict(()->laterClock.change(actor,new Change(date.minusDays(1),0L,Result.DONE,UUID.randomUUID())));
        assertConflict(()->checkins.change(actor,new Change(date.plusDays(1),0L,Result.DONE,UUID.randomUUID())));
        assertConflict(()->checkins.change(actor,new Change(date.minusDays(1),0L,Result.DONE,UUID.randomUUID())));
        var sessions = checkins.list(actor,actor,date,1);
        assertThat(sessions).hasSize(1);
        assertThat(sessions.getFirst().sessions()).hasSize(2);
        var command = new Change(date,0L,Result.DONE,UUID.randomUUID());
        var mark = write(()->checkins.change(actor,command));
        assertThat(write(()->checkins.change(actor,command))).isEqualTo(mark);
        var midnight = new WorkoutCheckinService(service, calendar, jdbc,
                Clock.fixed(Instant.parse("2026-12-04T17:00:00Z"), ZoneOffset.UTC),mock(WorkoutExecutionAccessPolicy.class));
        assertThat(midnight.list(actor,actor,date,2)).extracting(TrainingDay::editable).containsExactly(false,true);
        assertConflict(()->midnight.change(actor,new Change(date,1L,Result.UNCONFIRMED,UUID.randomUUID())));
        assertThat(write(()->midnight.change(actor,command))).isEqualTo(mark);
        assertConflict(()->checkins.change(actor,new Change(date,0L,Result.DONE,UUID.randomUUID())));
        assertConflict(()->service.saveMonth(actor,"2026-12",new SaveMonth(1,Map.of(),"remove")));
        assertThat(checkins.list(actor,actor,date.minusDays(1),2)).extracting(TrainingDay::result)
                .containsExactly(Result.UNCONFIRMED,Result.DONE);
        write(()->checkins.change(actor,new Change(date,1L,Result.UNCONFIRMED,UUID.randomUUID())));
        assertThat(checkins.list(actor,actor,date,1).getFirst().revision()).isEqualTo(2);
    }

    @Test void groupedDaySurvivesMonthTemplateAndApplyWithAllPortions() {
        var rows = List.of(
                new Exercise("", "A", "3", "reps", "10", "", "07:00", "CUSTOM", "a", 0, null,null,null,null,45,"slow",null,"am"),
                new Exercise("", "B", "3", "seconds", "30", "", "07:00", "CUSTOM", "b", 1, null,null,null,null,null,null,null,"am"),
                new Exercise("", "C", "2", "reps", "10", "", "07:45", "CUSTOM", "c", 2, null,null,null,null,null,null,null,"pm"));
        var food = new Meal("Trưa", "Cơm 1 bát, Táo 0.5 quả", "12:00", "", "l", 3, null, List.of(
                new MealItem("m1","Cơm","1","bát"), new MealItem("m2","Táo","0.5","quả")), "LUNCH");
        var sessions = List.of(new WorkoutSession("am","07:00",45), new WorkoutSession("pm","07:45",30));
        var plan = new Day("", "", rows, List.of(food), null, sessions);
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("1",plan),"groups")));
        var saved = service.month(actor,"2026-12").days().get("1");
        assertThat(saved).isEqualTo(plan);
        var template = template(Map.of("1", saved));
        assertThat(service.findOwnedTemplate(actor,template.id()).orElseThrow().days().get("1").workoutSessions()).isEqualTo(sessions);
        write(() -> service.apply(actor,template.id(),new Apply(1,template.version(),"2026-12","Asia/Ho_Chi_Minh","groups-apply")));
        assertThat(service.month(actor,"2026-12").days().get("1")).isEqualTo(plan);
        for (var bad : List.of(new WorkoutSession("am","07:00",46), new WorkoutSession("am","07:01",30),
                new WorkoutSession("unknown","07:00",45), new WorkoutSession("am","23:59",30))) {
            assertThatThrownBy(() -> template(Map.of("1",new Day("","",rows,List.of(food), null,
                    List.of(bad,sessions.getLast()))))).isInstanceOf(ResponseStatusException.class);
        }
    }

    @Test void datedSnapshotKeepsManualPortionsNextToAnAiMeal() {
        var date = LocalDate.of(2026, 12, 31);
        var id = UUID.randomUUID();
        var manual = new PlannerMealSnapshot("Trưa", "Cơm", "12:00", "", "own", 1,
                List.of(new MealItem("rice", "Cơm", "1,5", "bát")), "LUNCH");
        Map<String,Object> nutrition = Map.of("meals", List.of(Map.of(
                "mealId", "ai", "title", "Sáng", "time", "07:00", "items", List.of(Map.of("foodName", "Sữa")))));
        var snapshot = new PlannerDaySnapshot("", "", List.of(),
                List.of(manual, new PlannerMealSnapshot("Sáng","Sữa","07:00","","ai",0)), nutrition);
        write(() -> service.saveDatedTemplate(new SaveDatedTemplateCommand(actor, id, "Bữa ăn", 0, date,
                date.plusDays(1), "Asia/Ho_Chi_Minh", Map.of(date.toString(), snapshot), null, "save-mixed")));
        var result = service.findOwnedTemplate(actor, id).orElseThrow().days().get(date.toString());
        assertThat(result.meals()).containsExactly(new PlannerMealSnapshot("Sáng","Sữa","07:00","","ai",0), manual);
        assertThat(result.nutritionDay()).isEqualTo(nutrition);
    }

    static Day day(String title) { return new Day(title,"",List.of(),List.of(new Meal("Bữa sáng","","07:00",""))); }
    @BeforeAll static void schema() throws Exception {
        postgres.start();
        source = new DriverManagerDataSource(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword());
        var jdbc = new JdbcTemplate(source);
        jdbc.execute("CREATE SCHEMA fitness");
        jdbc.execute("CREATE TABLE fitness.planned_workouts(id uuid primary key,student_id uuid,version bigint,planner_replaced_at timestamptz)");
        jdbc.execute("CREATE TABLE fitness.workout_session_logs(student_id uuid, performed_start_at timestamptz, status text)");
        jdbc.execute("CREATE TABLE fitness.users(id uuid PRIMARY KEY)");
        jdbc.execute("CREATE TABLE fitness.student_profiles(user_id uuid PRIMARY KEY REFERENCES fitness.users(id))");
        jdbc.execute("CREATE TABLE fitness.workout_plan_versions(created_by uuid,locked_at timestamptz,change_summary text)");
        try (var connection = source.getConnection()) {
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V78__monthly_planner_library.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V87__monthly_planner_dated_range.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V91__monthly_planner_active_selection.sql"));
            jdbc.execute("CREATE TABLE fitness.nutrition_meal_plans(id uuid PRIMARY KEY)");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V92__planner_nutrition_selection.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V102__workout_checkins.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V103__daily_workout_checkins.sql"));
            jdbc.execute("ALTER TABLE fitness.daily_workout_checkins ADD COLUMN closes_at timestamptz");
            jdbc.execute("CREATE TABLE fitness.experience_awards(student_id uuid,local_day date)");
        }
    }
    @AfterAll static void stop() { postgres.stop(); }
    @BeforeEach void setup() {
        jdbc = new JdbcTemplate(source); tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        users = mock(CurrentUserQuery.class); contexts = mock(CurrentCoachingContextQuery.class);
        changes = mock(WorkoutScheduleChangeUseCase.class); calendar = mock(WorkoutScheduleCalendarReadPort.class);
        exerciseCatalog = mock(ExerciseCatalogUseCase.class);
        audit = mock(AuditService.class);
        when(contexts.findEffectiveContext(any(),anyBoolean())).thenReturn(Optional.empty());
        when(calendar.findStudentWindow(any(),any(),any(),anyInt(),anyInt())).thenReturn(new WorkoutScheduleCalendarReadPort.Page(List.of(),0));
        service = new MonthlyPlannerService(jdbc,new ObjectMapper(),users,contexts,Clock.fixed(Instant.parse("2026-12-04T08:00:00Z"),ZoneOffset.UTC),mock(WorkoutPlanPersistencePort.class),calendar,changes,exerciseCatalog,90,audit);
        actor = account();
    }
    @Test void futureSaveRetainsPastNutritionAcrossMobileNumberRoundTrip() {
        java.util.function.Function<Number, Day> history = quantity -> new Day("Lunch", "", List.of(), List.of(),
                Map.of("meals", List.of(Map.of("items", List.of(Map.of("quantity", quantity))))));
        write(() -> service.saveMonth(actor, "2026-12", new SaveMonth(0, Map.of("3", history.apply(100.0)), "seed-history")));
        var tomorrow = day("Tomorrow");
        var edit = new SaveCalendars(List.of(new CalendarChange("2026-12", 1,
                Map.of("3", history.apply(100), "5", tomorrow))), "save-tomorrow");
        var saved = write(() -> service.saveCalendars(actor, edit)).calendars().getFirst();
        assertThat(saved.days()).containsEntry("3", history.apply(100.0)).containsEntry("5", tomorrow);
        var changePast = new SaveCalendars(List.of(new CalendarChange("2026-12", 2,
                Map.of("3", history.apply(101), "5", tomorrow))), "edit-past");
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, changePast)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("ngày đã qua");
    }

    @Test void crossMonthMoveAndReplayAreAtomicAndKeepDay31AndItemData() {
        Day plan = new Day("", "", List.of(new Exercise("", "Plank", "", "seconds", "45", "", "08:00", "CUSTOM", "ex-row", 0)),
                List.of(new Meal("Snack", "Apple", "10:00", "", "meal-row", 1)));
        Day empty = new Day("", "", List.of(), List.of());
        write(() -> service.saveMonth(actor, "2026-12", new SaveMonth(0, Map.of("31", plan), "seed-cross")));
        SaveCalendars command = new SaveCalendars(List.of(
                new CalendarChange("2026-12", 1, Map.of("31", empty)),
                new CalendarChange("2027-01", 0, Map.of("1", plan))), "cross-move");
        Calendars result = write(() -> service.saveCalendars(actor, command));
        assertThat(result.calendars()).hasSize(2);
        assertThat(service.month(actor, "2026-12").days().get("31")).isEqualTo(empty);
        assertThat(service.month(actor, "2027-01").days().get("1")).isEqualTo(plan);
        assertThat(write(() -> service.saveCalendars(actor, command))).isEqualTo(result);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.monthly_planner_revisions WHERE student_id=?", Integer.class, actor)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT days::text FROM fitness.monthly_planner_revisions WHERE student_id=? AND version=1 AND month='2026-12-01'", String.class, actor)).contains("ex-row");
    }
    @Test void mvcSavesBothMonthsWithTheMobileBatchContract() throws Exception {
        String body = """
            {"commandKey":"mobile-calendar-batch","calendars":[
              {"month":"2026-12","expectedVersion":0,"days":{"31":{"title":"","workoutTime":"","exercises":[],"meals":[]}}},
              {"month":"2027-01","expectedVersion":0,"days":{"1":{"title":"","workoutTime":"","exercises":[
                {"id":"","name":"Custom","sets":"","kind":"reps","count":"","load":"","time":"08:00","source":"CUSTOM","itemId":"mobile-ex","order":0}],"meals":[]}}}
            ]}
            """;
        var mvc = mvc();
        tx.executeWithoutResult(ignored -> {
            try {
                mvc.perform(put("/api/v1/planner/calendars").contentType("application/json").content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.calendars[0].version").value(1))
                    .andExpect(jsonPath("$.calendars[1].days.1.exercises[0].itemId").value("mobile-ex"));
            } catch (Exception failure) { throw new RuntimeException(failure); }
        });
        assertThat(service.month(actor, "2027-01").days().get("1").exercises().getFirst().name()).isEqualTo("Custom");
    }
    @Test void batchRejectsStaleTargetPastDatesAndDuplicateMonthsWithoutWritingSource() {
        var first = new CalendarChange("2026-12", 0, Map.of("31", day("source")));
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(first,
                new CalendarChange("2027-01", 1, Map.of("1", day("target")))), "stale-batch")))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.month(actor, "2026-12").version()).isZero();
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(
                new CalendarChange("2027-02", 0, Map.of("31", day("invalid day")))), "feb-batch")))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(
                new CalendarChange("2026-12", 0, Map.of("1", day("past")))), "past-batch")))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(first, first), "dup-batch")))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.month(actor, "2026-12").version()).isZero();
    }
    @Test void failureWhileWritingSecondMonthRollsBackFirstMonthAndReceipts() {
        UUID invalidExercise = UUID.randomUUID();
        doThrow(new ResponseStatusException(org.springframework.http.HttpStatus.NOT_FOUND, "missing exercise")).when(exerciseCatalog).getDetail(invalidExercise);
        Day invalid = new Day("", "", List.of(new Exercise(invalidExercise.toString(), "Missing", "", "reps", "", "", "08:00", "CATALOG")), List.of());
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(
                new CalendarChange("2026-12", 0, Map.of("31", day("first"))),
                new CalendarChange("2027-01", 0, Map.of("1", invalid))), "rollback-batch")))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.month(actor, "2026-12").version()).isZero();
        assertThat(service.month(actor, "2027-01").version()).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.monthly_planner_receipts WHERE actor_id=?", Integer.class, actor)).isZero();
    }
    UUID account() {
        UUID id = UUID.randomUUID(); jdbc.update("INSERT INTO fitness.users VALUES (?)",id); jdbc.update("INSERT INTO fitness.student_profiles VALUES (?)",id);
        when(users.findCurrentUserById(id)).thenReturn(Optional.of(new CurrentUserView(id,"test@example.com","Test",AccountStatus.ACTIVE,"vi-VN","Asia/Ho_Chi_Minh",Instant.EPOCH,Instant.EPOCH,null,List.of("STUDENT"),new UserCapabilitiesView(true,false,false),null)));
        return id;
    }
    <T> T write(Supplier<T> action) { return tx.execute(status -> action.get()); }
    Template template(Map<String,Day> days) { return write(() -> service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Giáo án tháng",0,days,UUID.randomUUID().toString()))); }
    MockMvc mvc() {
        // Authentication is resolved to this isolated fixture; production authorization still runs in the service.
        return MockMvcBuilders.standaloneSetup(new MonthlyPlannerController(service))
            .setControllerAdvice(new MonthlyPlannerErrorAdvice())
            .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build()))
            .setCustomArgumentResolvers(new HandlerMethodArgumentResolver() {
                public boolean supportsParameter(MethodParameter parameter) { return parameter.getParameterType() == Jwt.class; }
                public Object resolveArgument(MethodParameter parameter, ModelAndViewContainer container, NativeWebRequest request, WebDataBinderFactory factory) {
                    return Jwt.withTokenValue("isolated-test").header("alg","none").subject(actor.toString()).build();
                }
            }).build();
    }
    @Test void mvcSavesAndReadsTheCurrentMobilePayloadWithItemIdsAndOrders() throws Exception {
        var mvc = mvc(); UUID id = UUID.randomUUID(); UUID catalogId = UUID.randomUUID();
        String body = """
            {"name":"API regression","expectedVersion":0,"commandKey":"mobile-payload","days":{"1":{
              "title":"","workoutTime":"","exercises":[
                {"id":"%s","name":"Catalog exercise","sets":"","kind":"reps","count":"","load":"","time":"06:00","source":"CATALOG","itemId":"catalog-row","order":0},
                {"id":"","name":"Custom exercise","sets":"","kind":"seconds","count":"","load":"","time":"07:00","source":"CUSTOM","itemId":"custom-row","order":1}],
              "meals":[{"name":"Snack","food":"Apple","time":"10:00","kcal":"","itemId":"meal-row","order":2}]}}}
            """.formatted(catalogId);
        tx.executeWithoutResult(ignored -> {
            try {
                mvc.perform(put("/api/v1/planner/templates/"+id).contentType("application/json").content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                    .andExpect(jsonPath("$.days.1.exercises[1].itemId").value("custom-row"))
                    .andExpect(jsonPath("$.days.1.exercises[1].source").value("CUSTOM"));
                mvc.perform(put("/api/v1/planner/templates/"+id).contentType("application/json").content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
            } catch (Exception failure) { throw new RuntimeException(failure); }
        });
        mvc.perform(get("/api/v1/planner/templates"))
            .andExpect(status().isOk()).andExpect(jsonPath("$[0].days.1.exercises[0].id").value(catalogId.toString()))
            .andExpect(jsonPath("$[0].days.1.exercises[1].sets").value(""))
            .andExpect(jsonPath("$[0].days.1.meals[0].order").value(2));
        verify(exerciseCatalog).getDetail(catalogId);
    }
    @Test void mvcReportsDayAndValidationReasonWithoutSavingInvalidTemplates() throws Exception {
        var mvc = mvc();
        String body = """
            {"name":"Invalid hours","expectedVersion":0,"commandKey":"invalid-hours","days":{"3":{
              "title":"","workoutTime":"","exercises":[
                {"id":"","name":"Plank","sets":"","kind":"seconds","count":"","load":"","time":"","source":"CUSTOM","itemId":"plank-row","order":0}],"meals":[]}}}
            """;
        tx.executeWithoutResult(ignored -> {
            try {
                mvc.perform(put("/api/v1/planner/templates/"+UUID.randomUUID()).contentType("application/json").content(body))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.errorCode").value("MONTHLY_PLANNER_400"))
                    .andExpect(jsonPath("$.message").value("Ngày 3: Chọn giờ cho bài tập \"Plank\"."))
                    .andExpect(jsonPath("$.trace").doesNotExist());
            } catch (Exception failure) { throw new RuntimeException(failure); }
        });
        assertThat(service.templates(actor)).isEmpty();
    }
    @Test void legacyApplyKeepsEarlierDatesPreserves31AndStoresHistoryAndReceipt() {
        var template = template(Map.of("1",day("Mới 1"),"30",day("Mới 30")));
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("2",day("Cũ 2"),"31",day("Giữ 31")),"seed")));
        var command = new Apply(1,template.version(),"2026-12","Asia/Ho_Chi_Minh","apply");
        var applied = write(() -> service.apply(actor,template.id(),command));
        assertThat(applied.days().keySet()).containsExactlyInAnyOrder("2","30","31");
        assertThat(applied.days().get("31").title()).isEqualTo("Giữ 31");
        assertThat(applied.replacesMonth()).isFalse();
        assertThat(applied.sourceTemplateId()).isEqualTo(template.id());
        assertThat(service.month(actor,"2026-12").sourceTemplateId()).isEqualTo(template.id());
        assertThat(service.month(actor,"2027-01").sourceTemplateId()).isNull();
        assertThat(write(() -> service.apply(actor,template.id(),command))).isEqualTo(applied);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM fitness.monthly_planner_revisions WHERE student_id=?",Integer.class,actor)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT days::text FROM fitness.monthly_planner_revisions WHERE student_id=? AND version=1",String.class,actor)).contains("Cũ 2");
        var manuallyEdited = write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(applied.version(),applied.days(),"manual-edit")));
        assertThat(manuallyEdited.sourceTemplateId()).isNull();
        assertThat(service.month(actor,"2026-12").sourceTemplateId()).isNull();
    }
    @Test void differentAccountsCannotApplyOrOverwriteEachOthersTemplates() {
        Template template = template(Map.of("1",day("A"))); UUID other = account();
        assertThat(service.templates(other)).isEmpty();
        assertThatThrownBy(() -> write(() -> service.apply(other,template.id(),new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","other")))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(other,template.id(),new SaveTemplate("B",0,Map.of(),"overwrite")))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.templates(actor).getFirst().name()).isEqualTo("Giáo án tháng");
    }
    @Test void staleVersionAndChangedCommandBodyCannotOverwriteCurrentMonth() {
        Template template = template(Map.of("1",day("A")));
        write(() -> service.apply(actor,template.id(),new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","apply")));
        assertThatThrownBy(() -> write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of(),"stale")))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.apply(actor,template.id(),new Apply(1,1,"2026-12","Asia/Ho_Chi_Minh","apply")))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.month(actor,"2026-12").version()).isEqualTo(1);
    }
    @Test void februaryDoesNotShiftDays29And30IntoMarch() {
        var source = Map.of("1",day("1"),"28",day("28"),"29",day("29"),"30",day("30"));
        assertThat(MonthlyPlannerService.replaceDays(Map.of(),source,28).keySet()).containsExactlyInAnyOrder("1","28");
        assertThat(MonthlyPlannerService.replaceDays(Map.of(),source,29).keySet()).containsExactlyInAnyOrder("1","28","29");
    }
    @Test void accountErasureRemovesPrivatePlannerContentWithoutTouchingAnotherOwner() {
        var saved = template(Map.of("1",day("Private")));
        write(() -> service.apply(actor,saved.id(),new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","erase-apply")));
        UUID other = account();
        write(() -> service.saveTemplate(other,UUID.randomUUID(),new SaveTemplate("Other",0,Map.of(),"other-save")));
        write(() -> { new WorkoutAccountErasureService(jdbc).minimizeAuthoredVersionSummaries(actor); return null; });
        assertThat(service.templates(actor)).isEmpty();
        assertThat(service.month(actor,"2026-12").version()).isZero();
        assertThat(service.templates(other)).hasSize(1);
    }
    @Test void coachCanOnlyReadResultsInsideTheGrantedHistoryWindow() {
        var trainer = account();
        var policy = mock(com.fitnesscoaching.platform.modules.workout.application.service.WorkoutPlanAccessPolicy.class);
        org.springframework.test.util.ReflectionTestUtils.setField(service,"plannerAccess",policy);
        var access = mock(WorkoutExecutionAccessPolicy.class);
        var checkins = new WorkoutCheckinService(service,calendar,jdbc,
                Clock.fixed(Instant.parse("2026-12-04T08:00:00Z"),ZoneOffset.UTC),access);
        var training = new Day("Private note","",List.of(
                new Exercise("","Plank","3","reps","10","","09:00","CUSTOM","a",0)),List.of());
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("3",training,"4",training),"seed")));
        var from = LocalDate.of(2026,12,3);
        assertThatThrownBy(() -> checkins.list(trainer,actor,from,2)).isInstanceOf(ResponseStatusException.class);
        when(access.historyWindow(trainer,actor)).thenReturn(Optional.of(new WorkoutExecutionAccessPolicy.HistoryWindow(
                Instant.parse("2026-12-04T00:00:00Z"),Instant.parse("2026-12-05T00:00:00Z"))));
        var rows = checkins.list(trainer,actor,from,2);
        assertThat(rows).hasSize(1);
        assertThat(rows.getFirst().day()).isEqualTo(from.plusDays(1));
        assertThat(rows.getFirst().editable()).isFalse();
        assertThat(rows.getFirst().sessions().getFirst().name()).isEqualTo("Plank");
        assertConflict(()->checkins.change(trainer,new Change(rows.getFirst().day(),0L,Result.DONE,UUID.randomUUID())));
        when(access.historyWindow(trainer,actor)).thenReturn(Optional.empty());
        assertThatThrownBy(() -> checkins.list(trainer,actor,from,2)).isInstanceOf(ResponseStatusException.class);
    }

    @Test void coachProjectionRequiresViewAndOnlyReturnsExercises() {
        UUID trainer = account();
        var policy = mock(com.fitnesscoaching.platform.modules.workout.application.service.WorkoutPlanAccessPolicy.class);
        org.springframework.test.util.ReflectionTestUtils.setField(service, "plannerAccess", policy);
        var mixed = new Day("Private title", "08:00", List.of(new Exercise("", "Plank", "", "seconds", "45", "", "08:00", "CUSTOM")),
                List.of(new Meal("Snack", "Apple", "10:00", "")));
        write(() -> service.saveMonth(actor, "2026-12", new SaveMonth(0, Map.of("29", mixed, "30", day("Meals")), "coach-view")));
        var projected = service.studentWorkouts(trainer,actor,"2026-12");
        var view = com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel.VIEW;
        verify(policy).verifyCurrentTrainer(trainer,actor,view);
        assertThat(projected.days()).containsOnlyKeys("29");
        assertThat(projected.days().get("29").exercises()).isEqualTo(mixed.exercises());
        assertThat(projected.days().get("29").meals()).isEmpty();
        assertThat(projected.days().get("29").title()).isEmpty();
        doThrow(new IllegalStateException("revoked")).when(policy).verifyCurrentTrainer(trainer, actor, view);
        assertThatThrownBy(() -> service.studentWorkouts(trainer, actor,"2026-12")).hasMessage("revoked");
    }

    @Test void humanCoachCanApplyOwnCalendarAndEditItWithoutChangingPeriod() {
        Template template = template(Map.of("1",day("A")));
        when(contexts.findEffectiveContext(eq(actor),eq(true))).thenReturn(Optional.of(new CurrentCoachingContextQuery.CurrentCoachingContext(UUID.randomUUID(),CurrentCoachingContextQuery.Mode.HUMAN_COACH,UUID.randomUUID(),UUID.randomUUID(),Instant.EPOCH,null)));
        var command = new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","own-calendar",0L,
                Map.of("2026-12",0L,"2027-01",0L),"REPLACE_ALL",LocalDate.parse("2026-12-29"),true);
        var applied = write(() -> service.applyRange(actor,template.id(),command));
        assertThat(applied.days().get("29").title()).isEqualTo("A");
        assertThat(write(() -> service.applyRange(actor,template.id(),command)).version()).isEqualTo(1);
        write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(
                new CalendarChange("2026-12", 1, Map.of("31", day("Edited")))), "batch-own")));
        assertThat(service.month(actor,"2026-12").version()).isEqualTo(2);
        assertThat(contexts.findEffectiveContext(actor,true).orElseThrow().mode()).isEqualTo(CurrentCoachingContextQuery.Mode.HUMAN_COACH);
    }

    @Test void linkedAppointmentSurvivesPersonalApplyAndRejectsOverlappingStart() {
        UUID occId = UUID.randomUUID();
        when(calendar.findStudentWindow(eq(actor), any(), any(), anyInt(), anyInt())).thenReturn(
                new WorkoutScheduleCalendarReadPort.Page(List.of(new WorkoutScheduleCalendarReadPort.Row(
                        occId, 1L, actor, "SCHEDULED",
                        Instant.parse("2026-12-28T03:00:00Z"), Instant.parse("2026-12-28T03:00:00Z"),
                        null, null, Instant.parse("2026-12-28T04:00:00Z"),
                        "Asia/Ho_Chi_Minh", "2026-12-28T10:00", "2026-12-28T11:00", "+07:00", "+07:00",
                        null, null, null, "SELF_ALLOWED", false
                )), 1L));
        when(calendar.isAppointmentLinked(occId)).thenReturn(true);
        var workout = new Day("Training","10:15",List.of(new Exercise("","Squat","3","reps","10","","10:15","CUSTOM")),List.of());
        var plan = write(() -> service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("December",0,
                Map.of("2026-12-28",workout),"save-coached",2,"DATED_RANGE",
                LocalDate.parse("2026-12-01"),LocalDate.parse("2026-12-31"),"Asia/Ho_Chi_Minh",null)));
        var keep = new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","keep-remaining",0L,
                Map.of("2026-12",0L),"FROM_TODAY",LocalDate.parse("2026-12-04"),true);
        assertThatThrownBy(() -> write(() -> service.applyRange(actor, plan.id(), keep)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("10:00 28/12/2026");
        assertThat(service.month(actor,"2026-12").version()).isZero();
        var later = new Day("Training","11:00",List.of(new Exercise("","Squat","3","reps","10","","11:00","CUSTOM")),List.of());
        var next = write(() -> service.saveTemplate(actor,plan.id(),new SaveTemplate("December",1,
                Map.of("2026-12-28",later),"edit-coached",2,"DATED_RANGE",
                LocalDate.parse("2026-12-01"),LocalDate.parse("2027-01-01"),"Asia/Ho_Chi_Minh",null)));
        var retry = new Apply(0,2,"2026-12","Asia/Ho_Chi_Minh","keep-later",0L,
                Map.of("2026-12",0L),"FROM_TODAY",LocalDate.parse("2026-12-04"),true);
        var saved = write(() -> service.applyRange(actor, next.id(), retry));
        assertThat(saved.days()).containsOnlyKeys("28");
        assertThat(saved.days().get("28").workoutTime()).isEqualTo("11:00");
        Instant at = Instant.parse("2026-12-28T04:00:00Z");
        assertThat(service.hasPersonalWorkoutStart(actor, at.minusSeconds(1200), at)).isFalse();
        assertThat(service.hasPersonalWorkoutStart(actor, at, at.plusSeconds(1800))).isTrue();
        verifyNoInteractions(changes);
    }
    @Test void concurrentAppliesWithSameObservedVersionHaveOnlyOneWinner() throws Exception {
        Template template = template(Map.of("1",day("A")));
        var executor = Executors.newFixedThreadPool(2);
        try {
            var jobs = new ArrayList<Future<Boolean>>();
            for(int i=0;i<2;i++) { String key = "race-"+i; jobs.add(executor.submit(() -> { try { write(() -> service.apply(actor,template.id(),new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh",key))); return true; } catch(ResponseStatusException error) { return false; } })); }
            int winners = 0; for(var job:jobs) if(job.get(20,TimeUnit.SECONDS)) winners++;
            assertThat(winners).isEqualTo(1);
            assertThat(service.month(actor,"2026-12").version()).isEqualTo(1);
        } finally { executor.shutdownNow(); }
    }

    @Test void savesCatalogAndCustomExercisesWithOptionalSpecsUniqueRequiredTimesAndFlexibleMeals() {
        UUID catalogId = UUID.randomUUID();
        var catalogEx = new Exercise(catalogId.toString(), "Squat", "4", "reps", "8", "60", "07:30", "CATALOG", "item-ex-1", 1);
        var nameOnlyCustomEx = new Exercise("", "Nhảy dây khởi động", "", "reps", "", "", "18:00", "CUSTOM", "item-ex-2", 2);
        var flexibleMeals = List.of(
                new Meal("Bữa phụ", "Chuối và sữa chua", "08:15", "220", "item-meal-1", 0),
                new Meal("Bữa tối nhẹ", "Salad ức gà", "19:00", "", "item-meal-2", 3)
        );
        var saved = template(Map.of("1", new Day("", "", List.of(catalogEx, nameOnlyCustomEx), flexibleMeals)));
        verify(exerciseCatalog, times(1)).getDetail(catalogId);
        verifyNoMoreInteractions(exerciseCatalog);

        var loaded = service.templates(actor).stream().filter(t -> t.id().equals(saved.id())).findFirst().orElseThrow();
        var day1 = loaded.days().get("1");
        assertThat(day1.exercises()).hasSize(2);
        assertThat(day1.exercises().get(0).source()).isEqualTo("CATALOG");
        assertThat(day1.exercises().get(0).time()).isEqualTo("07:30");
        assertThat(day1.exercises().get(0).itemId()).isEqualTo("item-ex-1");
        assertThat(day1.exercises().get(0).order()).isEqualTo(1);
        assertThat(day1.exercises().get(1).source()).isEqualTo("CUSTOM");
        assertThat(day1.exercises().get(1).id()).isEmpty();
        assertThat(day1.exercises().get(1).sets()).isEmpty();
        assertThat(day1.exercises().get(1).count()).isEmpty();
        assertThat(day1.exercises().get(1).load()).isEmpty();
        assertThat(day1.exercises().get(1).time()).isEqualTo("18:00");
        assertThat(day1.exercises().get(1).itemId()).isEqualTo("item-ex-2");
        assertThat(day1.exercises().get(1).order()).isEqualTo(2);
        assertThat(day1.meals()).hasSize(2);
        assertThat(day1.meals().get(0).name()).isEqualTo("Bữa phụ");
        assertThat(day1.meals().get(0).itemId()).isEqualTo("item-meal-1");
        assertThat(day1.meals().get(0).order()).isEqualTo(0);

        // Rejects CUSTOM exercise with a catalog UUID, invalid entered sets/count/load/time, missing template times, duplicate times, blank meal name, or negative order
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Bad custom", 0, Map.of("1", new Day("", "", List.of(new Exercise(catalogId.toString(), "Fake", "", "reps", "", "", "09:00", "CUSTOM")), List.of())), "bad-custom"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Missing ex time", 0, Map.of("1", new Day("", "", List.of(new Exercise("", "Plank", "", "seconds", "", "", "", "CUSTOM")), List.of())), "missing-ex-time"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Missing meal time", 0, Map.of("1", new Day("", "", List.of(), List.of(new Meal("Bữa phụ", "Chuối", "", "")))), "missing-meal-time"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Bad zero sets", 0, Map.of("1", new Day("", "", List.of(new Exercise("", "Plank", "0", "seconds", "", "", "09:00", "CUSTOM")), List.of())), "bad-sets"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Bad negative load", 0, Map.of("1", new Day("", "", List.of(new Exercise("", "Squat", "", "reps", "", "-5", "09:00", "CUSTOM")), List.of())), "bad-load"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Bad time", 0, Map.of("1", new Day("", "", List.of(new Exercise("", "Run", "", "seconds", "60", "", "25:00", "CUSTOM")), List.of())), "bad-time"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Dup ex-ex", 0, Map.of("1", new Day("", "", List.of(
                        new Exercise("", "Run", "", "seconds", "", "", "07:00", "CUSTOM"),
                        new Exercise("", "Stretch", "", "seconds", "", "", "07:00", "CUSTOM")
                ), List.of())), "dup-ex-ex"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Dup ex-meal", 0, Map.of("1", new Day("", "", List.of(
                        new Exercise("", "Run", "", "seconds", "", "", "07:00", "CUSTOM")
                ), List.of(new Meal("Bữa sáng", "Phở", "07:00", "")))), "dup-ex-meal"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Dup meal-meal", 0, Map.of("1", new Day("", "", List.of(), List.of(
                        new Meal("Bữa sáng", "Phở", "12:00", ""),
                        new Meal("Bữa trưa", "Cơm", "12:00", "")
                ))), "dup-meal-meal"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Bad meal", 0, Map.of("1", new Day("", "", List.of(), List.of(new Meal("", "Cơm", "12:00", "")))), "bad-meal"))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(),
                new SaveTemplate("Bad order", 0, Map.of("1", new Day("", "", List.of(), List.of(new Meal("Bữa phụ", "Chuối", "12:00", "", "item-x", -1)))), "bad-order"))))
                .isInstanceOf(ResponseStatusException.class);
    }

    @Test void readsLegacyJsonbDaysWithMissingAndDuplicateTimesWithoutCrashingOrMutatingData() {
        UUID legacyId = UUID.randomUUID();
        UUID catalogId = UUID.randomUUID();
        String legacyJson = String.format("""
            {"days":{"1":{"title":"Ngày cũ","workoutTime":"06:45","exercises":[{"id":"%s","name":"Push-up","sets":"3","kind":"reps","count":"12","load":""},{"id":"","name":"Plank","sets":"","kind":"seconds","count":"","load":"","time":"07:30","source":"CUSTOM"}],"meals":[{"name":"Bữa sáng","food":"Phở","time":"07:30","kcal":"450"},{"name":"Bữa trưa","food":"","time":"","kcal":""},{"name":"Bữa tối","food":"","time":"","kcal":""}]}}}
            """, catalogId);
        jdbc.update("INSERT INTO fitness.monthly_planner_templates(id,owner_id,name,version,days) VALUES (?,?,?,?,?::jsonb)",
                legacyId, actor, "Giáo án cũ", 2, legacyJson);
        var loaded = service.templates(actor).stream().filter(t -> t.id().equals(legacyId)).findFirst().orElseThrow();
        var day1 = loaded.days().get("1");
        assertThat(day1.title()).isEqualTo("Ngày cũ");
        assertThat(day1.workoutTime()).isEqualTo("06:45");
        assertThat(day1.exercises().get(0).source()).isEqualTo("CATALOG");
        assertThat(day1.exercises().get(0).time()).isEmpty();
        assertThat(day1.exercises().get(1).time()).isEqualTo("07:30");
        assertThat(day1.meals()).hasSize(3);
        assertThat(day1.meals().getFirst().food()).isEqualTo("Phở");
        assertThat(day1.meals().getFirst().time()).isEqualTo("07:30");
    }

    @Test void datedRangeStorageSupportsDay31CrossYearAndBlocksLegacyDowngradeAndApply() throws Exception {
        UUID datedId = UUID.randomUUID();
        UUID catalogId = UUID.randomUUID();
        when(exerciseCatalog.getDetail(catalogId)).thenReturn(null);

        Map<String, Day> datedDays = Map.of(
                "2026-12-31", new Day("Cuối năm", "", List.of(
                        new Exercise(catalogId.toString(), "Squat", "4", "reps", "8", "60", "18:00", "CATALOG", "item-1", 0)
                ), List.of()),
                "2027-01-01", new Day("Đầu năm", "", List.of(
                        new Exercise("", "Plank", "3", "seconds", "45", "", "08:00", "CUSTOM", "item-2", 0)
                ), List.of())
        );

        Template saved = write(() -> service.saveTemplate(actor, datedId, new SaveTemplate(
                "Giáo án qua năm",
                0,
                datedDays,
                "dated-save-1",
                2,
                "DATED_RANGE",
                LocalDate.of(2026, 12, 25),
                LocalDate.of(2027, 1, 5),
                "Asia/Ho_Chi_Minh",
                Map.of("origin", "AI_WORKFLOW")
        )));
        assertThat(saved.schemaVersion()).isEqualTo(2);
        assertThat(saved.templateKind()).isEqualTo("DATED_RANGE");
        assertThat(saved.startDate()).isEqualTo(LocalDate.of(2026, 12, 25));
        assertThat(saved.endExclusive()).isEqualTo(LocalDate.of(2027, 1, 5));
        assertThat(saved.days()).containsKeys("2026-12-31", "2027-01-01");

        // Legacy GET /templates (includeDated=false) excludes DATED_RANGE
        assertThat(service.templates(actor)).noneMatch(t -> t.id().equals(datedId));
        assertThat(service.templates(actor, true)).anyMatch(t -> t.id().equals(datedId));

        // Legacy client PUT cannot overwrite/downgrade DATED_RANGE
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, datedId, new SaveTemplate(
                "Legacy overwrite", 1, Map.of("1", day("A")), "legacy-downgrade"))))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(409));

        // DATED_RANGE editor update (omitting sourceMetadata) renames/moves days & preserves existing sourceMetadata
        Template editedDated = write(() -> service.saveTemplate(actor, datedId, new SaveTemplate(
                "Giáo án qua năm (đã sửa)",
                1,
                Map.of(
                        "2026-12-31", new Day("", "", List.of(), List.of()),
                        "2027-01-01", new Day("Ngày 01/01", "", List.of(
                                new Exercise(catalogId.toString(), "Goblet Squat", "4", "reps", "10", "16", "18:30", "CATALOG",
                                        "ex-move-1", 0, null, "Dumbbell", "KG", null, 90, null, Map.of("sets", "USER_DECLARED"))),
                                List.of())
                ),
                "dated-edit-1",
                2,
                "DATED_RANGE",
                LocalDate.of(2026, 12, 25),
                LocalDate.of(2027, 1, 5),
                "Asia/Ho_Chi_Minh",
                null
        )));
        assertThat(editedDated.version()).isEqualTo(2);
        assertThat(editedDated.name()).isEqualTo("Giáo án qua năm (đã sửa)");
        assertThat(editedDated.sourceMetadata()).containsEntry("origin", "AI_WORKFLOW");
        assertThat(editedDated.days().get("2027-01-01").exercises().getFirst().restSeconds()).isEqualTo(90);

        // Apply on DATED_RANGE succeeds across year boundary (2026-12-25..2027-01-04) and records single active selection
        assertThat(service.activeSelection(actor).active()).isFalse();
        var applyDated = write(() -> service.apply(actor, datedId,
                new Apply(0, editedDated.version(), "2026-12", "Asia/Ho_Chi_Minh", "apply-dated-1",
                        0L, Map.of("2026-12", 0L, "2027-01", 0L))));
        assertThat(applyDated.activeSelection()).isNotNull();
        assertThat(applyDated.activeSelection().active()).isTrue();
        assertThat(applyDated.activeSelection().templateId()).isEqualTo(datedId);
        assertThat(applyDated.activeSelection().syncStatus()).isEqualTo("IN_SYNC");
        assertThat(applyDated.appliedMonths()).hasSize(2);
        assertThat(service.month(actor, "2026-12").days()).doesNotContainKey("31");
        assertThat(service.month(actor, "2027-01").days().get("1").exercises().getFirst().restSeconds()).isEqualTo(90);
        assertThat(service.activeSelection(actor).templateId()).isEqualTo(datedId);
        verify(audit).recordAudit(any(AuditRecord.class));

        // Out-of-range key and exceeding max days cap are rejected
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Out of range", 0,
                Map.of("2027-01-10", day("Outside")),
                "dated-oor", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 5), "Asia/Ho_Chi_Minh", null))))
                .isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Too long", 0,
                Map.of(),
                "dated-cap", 2, "DATED_RANGE",
                LocalDate.of(2026, 1, 1), LocalDate.of(2026, 6, 1), "Asia/Ho_Chi_Minh", null))))
                .isInstanceOf(ResponseStatusException.class);

        // MVC endpoint compatibility: default excludes DATED_RANGE, includeDated=true includes it
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new MonthlyPlannerController(service))
                .setControllerAdvice(new MonthlyPlannerErrorAdvice())
                .setMessageConverters(new JacksonJsonHttpMessageConverter(JsonMapper.builder()
                        .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build()))
                .setCustomArgumentResolvers(new HandlerMethodArgumentResolver() {
                    @Override public boolean supportsParameter(MethodParameter p) { return p.getParameterType().equals(Jwt.class); }
                    @Override public Object resolveArgument(MethodParameter p, ModelAndViewContainer m, NativeWebRequest w, WebDataBinderFactory f) {
                        return Jwt.withTokenValue("test").header("alg", "none").subject(actor.toString()).build();
                    }
                }).build();
        mvc.perform(get("/api/v1/planner/templates"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());
        mvc.perform(get("/api/v1/planner/templates").param("includeDated", "true"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id", org.hamcrest.Matchers.is(datedId.toString())))
                .andExpect(jsonPath("$[0].templateKind", org.hamcrest.Matchers.is("DATED_RANGE")));

        // LEGACY_30_DAY cannot be overwritten into DATED_RANGE (409 CONFLICT)
        Template legacyTpl = template(Map.of("1", day("Push up")));
        assertThatThrownBy(() -> write(() -> service.saveTemplate(actor, legacyTpl.id(), new SaveTemplate(
                "Upgrade fail", legacyTpl.version(), Map.of("2026-12-25", day("Push up")),
                "legacy-upgrade-fail", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 5), "Asia/Ho_Chi_Minh", null))))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(409));
    }

    @Test void futureCutoverPreservesTheEarlierProgramAcrossMonths() {
        var start = LocalDate.parse("2026-12-25");
        var original = day("Old breakfast");
        var tpl = write(()->service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Original",0,
                Map.of(start.toString(),original),"orig",2,"DATED_RANGE",start,start.plusDays(1),"Asia/Ho_Chi_Minh",null)));
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("15",day("Personal")),"mine")));
        write(()->service.applyRange(actor,tpl.id(),new Apply(1,1,"2026-12","Asia/Ho_Chi_Minh","first",0L,Map.of("2026-12",1L),"REPLACE_ALL",start,true)));
        write(()->service.applyRange(actor,tpl.id(),new Apply(0,1,"2027-01","Asia/Ho_Chi_Minh","second",1L,Map.of("2027-01",0L),"REPLACE_ALL",start.plusDays(15),true)));
        assertThat(service.month(actor,"2026-12").days()).containsOnlyKeys("15","25");
        assertThat(service.month(actor,"2027-01").days()).containsOnlyKeys("9");
    }

    @Test void cancellingAnUpcomingSwitchKeepsOnlyTheOriginalPrefixAndIndependentChanges() {
        var today = LocalDate.parse("2026-12-04");
        var start = today.plusDays(2);
        var tpl = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate("Original", 0,
                Map.of(today.toString(), day("A"), start.toString(), day("B"), start.plusDays(2).toString(), day("C")),
                "original", 2, "DATED_RANGE", today, start.plusDays(3), "Asia/Ho_Chi_Minh", null)));
        write(() -> service.applyRange(actor, tpl.id(), new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","first",0L,
                Map.of("2026-12",0L),"REPLACE_ALL",today,true)));
        var first = service.activeSelection(actor);
        assertConflict(() -> service.cancelSelection(actor, new CancelSelection(first.selectionId(),1,"started")));
        var shorter = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate("Next", 0,
                Map.of(start.toString(), day("Next")), "next", 2, "DATED_RANGE", start, start.plusDays(1), "Asia/Ho_Chi_Minh", null)));
        write(() -> service.applyRange(actor, shorter.id(), new Apply(1,1,"2026-12","Asia/Ho_Chi_Minh","second",1L,
                Map.of("2026-12",1L),"REPLACE_ALL",start,true)));
        var current = service.activeSelection(actor);
        assertThat(current.periods()).hasSize(2);
        assertThat(current.periods().getFirst().endExclusive()).isEqualTo(start);
        assertThat(service.month(actor,"2026-12").days()).containsOnlyKeys("4","6");
        assertConflict(() -> service.cancelSelection(actor, new CancelSelection(current.selectionId(),1,"stale")));
        var days = new java.util.TreeMap<>(service.month(actor,"2026-12").days());
        days.put("7",day("Manual"));
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(2,days,"manual")));
        var command = new CancelSelection(current.selectionId(),2,"cancel");
        var cancelled = write(() -> service.cancelSelection(actor,command));
        assertThat(cancelled.active()).isFalse();
        assertThat(cancelled.periods()).containsExactly(current.periods().getFirst());
        assertThat(write(() -> service.cancelSelection(actor,command))).isEqualTo(cancelled);
        assertThat(service.month(actor,"2026-12").days()).containsOnlyKeys("4","7");
    }

    @Test void replacingProgramKeepsAnIndependentMealAddedToItsDay() {
        var start = LocalDate.parse("2026-12-25");
        var old = new Meal("Morning","Milk","07:00","", "a", 0);
        var personal = new Meal("Lunch","Rice","12:00","", "b", 1);
        var tpl = write(()->service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Original",0,
                Map.of(start.toString(),new Day("Morning","",List.of(),List.of(old))),
                "orig",2,"DATED_RANGE",start,start.plusDays(1),"Asia/Ho_Chi_Minh",null)));
        write(()->service.applyRange(actor,tpl.id(),new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","first",0L,Map.of("2026-12",0L),"REPLACE_ALL",start,true)));
        var mixed = new Day("Morning","",List.of(),List.of(old,personal));
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(1,Map.of("25",mixed),"mix")));
        write(()->service.applyRange(actor,tpl.id(),new Apply(2,1,"2026-12","Asia/Ho_Chi_Minh","second",1L,Map.of("2026-12",2L),"REPLACE_ALL",start.plusDays(1),true)));
        var result = service.month(actor,"2026-12").days();
        assertThat(result.get("25").meals()).containsExactly(old,personal);
        assertThat(result.get("26").meals()).containsExactly(old);
    }

    @Test void switchingDatedTemplatesReplacesRangeClearsRestDaysPreservesOutsideAndSupersedesOnlyOnce() throws Exception {
        UUID catId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        when(exerciseCatalog.getDetail(catId)).thenReturn(null);

        // Seed days outside [2026-12-25, 2027-01-04) that MUST survive Apply A and Apply B
        write(() -> service.saveMonth(actor, "2026-12", new SaveMonth(0, Map.of("10", day("Ngoài phạm vi trước")), "seed-dec-10")));
        write(() -> service.saveMonth(actor, "2027-01", new SaveMonth(0, Map.of("10", day("Ngoài phạm vi sau")), "seed-jan-10")));

        // Save template A & template B in library (saving does NOT apply)
        Template tplA = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Giáo án A", 0,
                Map.of(
                        "2026-12-25", new Day("Ngày 25 A", "", List.of(
                                new Exercise(catId.toString(), "Squat", "4", "reps", "8", "80", "07:00", "CATALOG", "a-1", 0)
                        ), List.of()),
                        "2026-12-31", new Day("Ngày 31 A", "", List.of(
                                new Exercise("", "Burpee", "3", "reps", "15", "", "08:00", "CUSTOM", "a-2", 0)
                        ), List.of()),
                        "2027-01-01", new Day("Ngày 01 A", "", List.of(
                                new Exercise("", "Plank cũ A", "3", "seconds", "60", "", "09:00", "CUSTOM", "a-3", 0)
                        ), List.of())
                ),
                "save-a", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 4), "Asia/Ho_Chi_Minh", null)));

        Template tplB = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Giáo án B", 0,
                Map.of(
                        "2026-12-25", new Day("Ngày 25 B", "", List.of(
                                new Exercise("", "Lat pulldown", "4", "reps", "12", "45", "18:00", "CUSTOM", "b-custom", 0,
                                        null, "Wide Grip", "kg", "RIR 2", 90, "Giữ lưng thẳng", Map.of("sets", "USER_DECLARED")),
                                new Exercise(catId.toString(), "Bulgarian Split Squat", "3", "reps", "10", "20", "18:30", "CATALOG", "b-cat", 1,
                                        varId.toString(), "DB Rear-Foot Elevated", "kg", null, 75, "Chậm nhịp hạ", Map.of("load", "RECENT_HISTORY"))
                        ), List.of(new Meal("Bữa tối", "Cơm ức gà", "19:30", "620", "b-meal", 2)))
                        // 2026-12-31 and 2027-01-01 are intentional rest/empty days in B!
                ),
                "save-b", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 4), "Asia/Ho_Chi_Minh", null)));

        assertThat(service.activeSelection(actor).active()).isFalse();
        assertThat(service.month(actor, "2026-12").days()).containsOnlyKeys("10");

        // Apply A -> active selection is A, calendar matches A
        MonthlyPlannerService.Month appliedA = write(() -> service.apply(actor, tplA.id(),
                new Apply(1, tplA.version(), "2026-12", "Asia/Ho_Chi_Minh", "cmd-apply-a",
                        0L, Map.of("2026-12", 1L, "2027-01", 1L))));
        assertThat(appliedA.activeSelection().templateId()).isEqualTo(tplA.id());
        assertThat(service.month(actor, "2026-12").days()).containsKeys("10", "25", "31");
        assertThat(service.month(actor, "2027-01").days()).containsKeys("1", "10");

        // Apply B -> ONLY B is ACTIVE, A is SUPERSEDED, rest days (Dec 31 & Jan 01) cleared, outside (Dec 10 & Jan 10) intact
        MonthlyPlannerService.Month appliedB = write(() -> service.apply(actor, tplB.id(),
                new Apply(2, tplB.version(), "2026-12", "Asia/Ho_Chi_Minh", "cmd-apply-b",
                        1L, Map.of("2026-12", 2L, "2027-01", 2L))));
        assertThat(appliedB.activeSelection().templateId()).isEqualTo(tplB.id());
        assertThat(appliedB.activeSelection().selectionVersion()).isEqualTo(2L);
        assertThat(appliedB.activeSelection().syncStatus()).isEqualTo("IN_SYNC");

        Integer activeCount = jdbc.queryForObject(
                "SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                Integer.class, actor);
        Integer supersededCount = jdbc.queryForObject(
                "SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='SUPERSEDED'",
                Integer.class, actor);
        assertThat(activeCount).isEqualTo(1);
        assertThat(supersededCount).isEqualTo(1);

        // Verify full parameter preservation on 2026-12-25 & rest day cleanup & outside range preservation
        MonthlyPlannerService.Month decRead = service.month(actor, "2026-12");
        assertThat(decRead.days()).containsOnlyKeys("10", "25");
        assertThat(decRead.days().get("10").title()).isEqualTo("Ngoài phạm vi trước");
        assertThat(decRead.replacedDays()).containsExactly("25", "26", "27", "28", "29", "30", "31");
        Day dec25 = decRead.days().get("25");
        assertThat(dec25.exercises()).hasSize(2);
        Exercise customEx = dec25.exercises().get(0);
        assertThat(customEx.source()).isEqualTo("CUSTOM");
        assertThat(customEx.name()).isEqualTo("Lat pulldown");
        assertThat(customEx.variantLabel()).isEqualTo("Wide Grip");
        assertThat(customEx.sets()).isEqualTo("4");
        assertThat(customEx.count()).isEqualTo("12");
        assertThat(customEx.load()).isEqualTo("45");
        assertThat(customEx.loadUnit()).isEqualTo("kg");
        assertThat(customEx.loadGuidance()).isEqualTo("RIR 2");
        assertThat(customEx.restSeconds()).isEqualTo(90);
        assertThat(customEx.notes()).isEqualTo("Giữ lưng thẳng");
        assertThat(customEx.time()).isEqualTo("18:00");
        assertThat(customEx.parameterSources()).containsEntry("sets", "USER_DECLARED");
        Exercise catEx = dec25.exercises().get(1);
        assertThat(catEx.source()).isEqualTo("CATALOG");
        assertThat(catEx.catalogVariationId()).isEqualTo(varId.toString());
        assertThat(catEx.variantLabel()).isEqualTo("DB Rear-Foot Elevated");
        assertThat(dec25.meals()).hasSize(1);
        assertThat(dec25.meals().getFirst().food()).isEqualTo("Cơm ức gà");
        assertThat(dec25.meals().getFirst().kcal()).isEqualTo("620");

        MonthlyPlannerService.Month janRead = service.month(actor, "2027-01");
        assertThat(janRead.days()).containsOnlyKeys("10");
        assertThat(janRead.days().get("10").title()).isEqualTo("Ngoài phạm vi sau");
        assertThat(janRead.replacedDays()).containsExactly("1", "2", "3");

        // Replay / double-tap returns identical result without creating selection v3
        MonthlyPlannerService.Month replayedB = write(() -> service.apply(actor, tplB.id(),
                new Apply(2, tplB.version(), "2026-12", "Asia/Ho_Chi_Minh", "cmd-apply-b",
                        1L, Map.of("2026-12", 2L, "2027-01", 2L))));
        assertThat(replayedB).isEqualTo(appliedB);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=?",
                Integer.class, actor)).isEqualTo(2);

        // Editing template B in library does NOT alter current calendar; activeSelection reports TEMPLATE_UPDATED
        Template editedB = write(() -> service.saveTemplate(actor, tplB.id(), new SaveTemplate(
                "Giáo án B v2", tplB.version(),
                Map.of("2026-12-26", day("Ngày 26 mới")),
                "edit-b-v2", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 4), "Asia/Ho_Chi_Minh", null)));
        assertThat(editedB.version()).isEqualTo(2L);
        assertThat(service.month(actor, "2026-12").days()).containsOnlyKeys("10", "25");
        var afterTplEdit = service.activeSelection(actor);
        assertThat(afterTplEdit.templateVersion()).isEqualTo(1L);
        assertThat(afterTplEdit.currentTemplateVersion()).isEqualTo(2L);
        assertThat(afterTplEdit.templateModifiedAfterApply()).isTrue();
        assertThat(afterTplEdit.calendarModifiedAfterApply()).isFalse();
        assertThat(afterTplEdit.syncStatus()).isEqualTo("TEMPLATE_UPDATED");

        // Editing calendar OUTSIDE range (Dec 10) keeps calendarModifiedAfterApply=false; editing INSIDE range (Dec 27) sets OUT_OF_SYNC
        MonthlyPlannerService.Month decAfterOutsideEdit = write(() -> service.saveMonth(actor, "2026-12",
                new SaveMonth(decRead.version(), Map.of("10", day("Ngoài phạm vi sửa"), "25", dec25), "edit-outside")));
        assertThat(service.activeSelection(actor).calendarModifiedAfterApply()).isFalse();
        assertThat(service.activeSelection(actor).syncStatus()).isEqualTo("TEMPLATE_UPDATED");

        write(() -> service.saveMonth(actor, "2026-12",
                new SaveMonth(decAfterOutsideEdit.version(), Map.of("10", day("Ngoài phạm vi sửa"), "25", dec25, "27", day("Sửa tay trong range")), "edit-inside")));
        var afterCalEdit = service.activeSelection(actor);
        assertThat(afterCalEdit.calendarModifiedAfterApply()).isTrue();
        assertThat(afterCalEdit.syncStatus()).isEqualTo("OUT_OF_SYNC");

        // MVC GET /active-selection & POST /apply endpoint
        MockMvc mvc = mvc();
        mvc.perform(get("/api/v1/planner/active-selection"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(true))
                .andExpect(jsonPath("$.templateId").value(tplB.id().toString()))
                .andExpect(jsonPath("$.syncStatus").value("OUT_OF_SYNC"));
    }

    @Test void datedRangeApplySupportsLeapFeb29NonLeapFeb28AndDay31WithoutShifting() {
        // 1) Non-leap Feb 28 + Jan 31 (with clock fixed at 2026-12-04, Jan 31..Mar 03 2027 is in future)
        Template nonLeap = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Jan31 & Feb28 2027", 0,
                Map.of(
                        "2027-01-31", day("Ngày 31/01"),
                        "2027-02-28", day("Ngày 28/02")
                ),
                "save-non-leap", 2, "DATED_RANGE",
                LocalDate.of(2027, 1, 31), LocalDate.of(2027, 3, 1), "Asia/Ho_Chi_Minh", null)));
        MonthlyPlannerService.Month appliedNonLeap = write(() -> service.apply(actor, nonLeap.id(),
                new Apply(0, nonLeap.version(), "2027-01", "Asia/Ho_Chi_Minh", "apply-non-leap",
                        0L, Map.of("2027-01", 0L, "2027-02", 0L))));
        assertThat(appliedNonLeap.appliedMonths()).hasSize(2);
        assertThat(service.month(actor, "2027-01").days()).containsOnlyKeys("31");
        assertThat(service.month(actor, "2027-02").days()).containsOnlyKeys("28");
        assertThat(service.month(actor, "2027-03").days()).isEmpty();

        // 2) Leap year Feb 29 (2028-02-26..2028-03-03)
        Template leap = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Leap Feb29 2028", 0,
                Map.of(
                        "2028-02-29", day("Ngày nhuận 29/02"),
                        "2028-03-01", day("Ngày 01/03")
                ),
                "save-leap", 2, "DATED_RANGE",
                LocalDate.of(2028, 2, 26), LocalDate.of(2028, 3, 3), "Asia/Ho_Chi_Minh", null)));
        MonthlyPlannerService.Month appliedLeap = write(() -> service.apply(actor, leap.id(),
                new Apply(0, leap.version(), "2028-02", "Asia/Ho_Chi_Minh", "apply-leap",
                        1L, Map.of("2028-02", 0L, "2028-03", 0L))));
        assertThat(appliedLeap.appliedMonths()).hasSize(2);
        assertThat(service.month(actor, "2028-02").days()).containsOnlyKeys("29");
        assertThat(service.month(actor, "2028-03").days()).containsOnlyKeys("1");
    }

    @Test void concurrentDatedAppliesAndMidTransactionFailureNeverLeaveSplitActiveOrPartialCalendar() throws Exception {
        Template tplA = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Race A", 0, Map.of("2026-12-25", day("A25"), "2027-01-02", day("A02")),
                "race-save-a", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 4), "Asia/Ho_Chi_Minh", null)));
        Template tplB = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Race B", 0, Map.of("2026-12-26", day("B26"), "2027-01-03", day("B03")),
                "race-save-b", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 25), LocalDate.of(2027, 1, 4), "Asia/Ho_Chi_Minh", null)));

        // Concurrent race between A and B at same expectedSelectionVersion=0
        var executor = Executors.newFixedThreadPool(2);
        CyclicBarrier barrier = new CyclicBarrier(2);
        try {
            Future<UUID> f1 = executor.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                try {
                    return write(() -> service.apply(actor, tplA.id(),
                            new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "race-a",
                                    0L, Map.of("2026-12", 0L, "2027-01", 0L)))).activeSelection().templateId();
                } catch (ResponseStatusException conflict) { return null; }
            });
            Future<UUID> f2 = executor.submit(() -> {
                barrier.await(5, TimeUnit.SECONDS);
                try {
                    return write(() -> service.apply(actor, tplB.id(),
                            new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "race-b",
                                    0L, Map.of("2026-12", 0L, "2027-01", 0L)))).activeSelection().templateId();
                } catch (ResponseStatusException conflict) { return null; }
            });
            UUID w1 = f1.get(20, TimeUnit.SECONDS);
            UUID w2 = f2.get(20, TimeUnit.SECONDS);
            assertThat(List.of(w1 == null ? "" : w1.toString(), w2 == null ? "" : w2.toString())
                    .stream().filter(s -> !s.isEmpty()).count()).isEqualTo(1);
        } finally {
            executor.shutdownNow();
        }
        var activeAfterRace = service.activeSelection(actor);
        assertThat(activeAfterRace.active()).isTrue();
        assertThat(activeAfterRace.calendarModifiedAfterApply()).isFalse();
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM fitness.monthly_planner_selections WHERE student_id=? AND status='ACTIVE'",
                Integer.class, actor)).isEqualTo(1);

        // Mid-transaction failure when cancelling an occurrence rolls back selection and month writes
        UUID priorWinner = activeAfterRace.templateId();
        UUID occId = UUID.randomUUID();
        when(calendar.findStudentWindow(eq(actor), any(), any(), anyInt(), anyInt())).thenReturn(
                new WorkoutScheduleCalendarReadPort.Page(List.of(new WorkoutScheduleCalendarReadPort.Row(
                        occId, 1L, actor, "SCHEDULED",
                        Instant.parse("2026-12-28T03:00:00Z"), Instant.parse("2026-12-28T03:00:00Z"),
                        null, null, Instant.parse("2026-12-28T04:00:00Z"),
                        "Asia/Ho_Chi_Minh", "2026-12-28T10:00", "2026-12-28T11:00", "+07:00", "+07:00",
                        null, null, null, "SELF_ALLOWED", false
                )), 1L));
        doThrow(new com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure("WORKOUT_SCHEDULE_APPOINTMENT_LINKED", 409))
                .when(changes).cancel(any());

        UUID loser = priorWinner.equals(tplA.id()) ? tplB.id() : tplA.id();
        long decVersionBefore = service.month(actor, "2026-12").version();
        long janVersionBefore = service.month(actor, "2027-01").version();
        assertThatThrownBy(() -> write(() -> service.apply(actor, loser,
                new Apply(decVersionBefore, 1, "2026-12", "Asia/Ho_Chi_Minh", "fail-mid-tx",
                        activeAfterRace.selectionVersion(),
                        Map.of("2026-12", decVersionBefore, "2027-01", janVersionBefore)))))
                .isInstanceOf(com.fitnesscoaching.platform.modules.workout.domain.WorkoutScheduleFailure.class);

        // State must remain 100% priorWinner & untouched months & no receipt for failed command
        assertThat(service.activeSelection(actor).templateId()).isEqualTo(priorWinner);
        assertThat(service.month(actor, "2026-12").version()).isEqualTo(decVersionBefore);
        assertThat(service.month(actor, "2027-01").version()).isEqualTo(janVersionBefore);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM fitness.monthly_planner_receipts WHERE actor_id=? AND command_key=?",
                Integer.class, actor, "fail-mid-tx")).isZero();
    }

    @Test void rejectsDuplicateFoodIdentityOrInvalidAmountWithinOneMeal() {
        var item = Map.of("itemId","one","foodNameQuery","Rice","quantity",1);
        for (var items : List.of(List.of(item,item),List.of(Map.of("itemId","two","quantity",-1)))) {
            var day = new Day("","",List.of(),List.of(new Meal("Lunch","Rice","12:00","","m",0)),
                    Map.of("meals",List.of(Map.of("mealId","m","items",items))));
            assertThatThrownBy(() -> MonthlyPlannerService.validateDays(Map.of("1",day),30))
                    .isInstanceOf(ResponseStatusException.class);
        }
    }

    @Test void multipleFoodsKeepIdsAndUnitsThroughTemplateAndShiftedMonth() {
        var items = List.of(Map.of("itemId","a","foodNameQuery","Oats","quantity",100,"portionLabel","g"),
                Map.of("itemId","c","foodNameQuery","Banana","quantity",1,"portionLabel","fruit"),
                Map.of("itemId","d","foodNameQuery","Egg","quantity",2,"portionLabel","egg","resolutionStatus","CUSTOM_REFERENCE"));
        var day = new Day("Mixed","18:00",List.of(new Exercise("", "Squat","3","reps","10","","18:00","CUSTOM")),
                List.of(new Meal("Breakfast","Oats, Banana, Egg","07:00","","breakfast",0)),
                Map.of("date","2026-01-01","meals",List.of(Map.of("mealId","breakfast","mealSlot","BREAKFAST","time","07:00","items",items))));
        var id = UUID.randomUUID();
        var request = new SaveTemplate("Mixed",0,Map.of("2026-01-01",day),"multi-save",2,"DATED_RANGE",
                LocalDate.parse("2026-01-01"),LocalDate.parse("2026-01-03"),"Asia/Ho_Chi_Minh",null);
        write(()->service.saveTemplate(actor,id,request));
        write(()->service.saveTemplate(actor,id,request));
        var stored = service.templates(actor,true).stream().filter(row -> row.id().equals(id)).findFirst().orElseThrow();
        var command = new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","multi-apply",0L,Map.of("2026-12",0L,"2027-01",0L),
                "REPLACE_ALL",LocalDate.parse("2026-12-31"),true,true);
        write(()->service.apply(actor,id,command));
        write(()->service.apply(actor,id,command));
        for (var read : List.of(stored.days().get("2026-01-01"),service.month(actor,"2026-12").days().get("31"))) {
            assertThat(read.exercises()).hasSize(1);
            assertThat(read.meals()).extracting(Meal::time).containsExactly("07:00");
            var meals = (List<?>) read.nutritionDay().get("meals");
            assertThat(meals).hasSize(1);
            assertThat(((Map<?,?>) meals.getFirst()).get("items")).isEqualTo(items);
        }
    }

    @Test void qa516AppliesSparseDaysWithRestStartAndReadsExactDates() throws Exception {
        for (String mode : List.of("original", "shifted", "legacy")) {
            actor = account();
            boolean legacy = mode.equals("legacy");
            var original = LocalDate.parse(legacy ? "2026-12-04" : "2026-12-28");
            var start = mode.equals("shifted") ? LocalDate.parse("2027-01-04") : original;
            var days = new java.util.TreeMap<String, Day>();
            var offsets = legacy ? List.of(28, 29) : List.of(1, 2, 4);
            for (int offset : offsets) {
                var title = switch (offset) { case 1, 28 -> "Tập ngực"; case 2, 29 -> "Tập chân"; default -> "Tập lưng"; };
                days.put(legacy ? Integer.toString(offset + 1) : original.plusDays(offset).toString(),
                    new Day(title, "18:00", List.of(new Exercise("", title, "3", "reps", "10", "", "18:00", "CUSTOM")), List.of()));
            }
            var title = "QA516 — Kiểm tra áp dụng giáo án";
            var save = legacy ? new SaveTemplate(title, 0, days, "save-" + mode)
                : new SaveTemplate(title, 0, days, "save-" + mode, 2, "DATED_RANGE", original, original.plusDays(7), "Asia/Ho_Chi_Minh", null);
            var plan = write(() -> service.saveTemplate(actor, UUID.randomUUID(), save));
            var source = service.templates(actor, true).getFirst();
            assertThat(source.days().keySet()).isEqualTo(days.keySet());
            var versions = mode.equals("shifted") ? Map.of("2027-01", 0L) : Map.of("2026-12", 0L, "2027-01", 0L);
            var cmd = new Apply(0, 1, start.toString().substring(0, 7), "Asia/Ho_Chi_Minh", "apply-" + mode,
                0L, versions, "REPLACE_ALL", start, true);
            var mapper = new ObjectMapper();
            var api = mvc();
            var path = "/api/v1/planner/templates/" + plan.id() + "/apply-range";
            for (int attempt = 0; attempt < 2; attempt++) {
                api.perform(post(path).contentType("application/json").content(mapper.writeValueAsBytes(cmd)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.activeSelection.appliedStartDate").value(start.toString()));
            }
            for (var month : versions.keySet()) {
                var read = api.perform(get("/api/v1/planner/months/" + month)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.version").value(1)).andReturn();
                var actual = mapper.readTree(read.getResponse().getContentAsByteArray()).get("days");
                var db = mapper.readTree(jdbc.queryForObject("select days->>'days' from fitness.monthly_planner_revisions where student_id=? and month=? and version=1",
                    String.class, actor, LocalDate.parse(month + "-01")));
                for (int n = 0; n < (legacy ? 30 : 7); n++) {
                    var date = start.plusDays(n);
                    if (!date.toString().startsWith(month)) continue;
                    var key = Integer.toString(date.getDayOfMonth());
                    var expected = days.get(legacy ? Integer.toString(n + 1) : original.plusDays(n).toString());
                    for (var result : List.of(db, actual)) {
                        var exercises = result.path(key).path("exercises");
                        assertThat(exercises.size()).as("%s %s", mode, date).isEqualTo(expected == null ? 0 : 1);
                        if (expected != null) assertThat(exercises.get(0).get("name").asText()).isEqualTo(expected.title());
                    }
                }
            }
            assertThat(service.templates(actor, true).getFirst()).isEqualTo(source);
        }
    }

    @Test void chosenStartShiftsMixedPlanAndWritesAllMonthsAtomicallyWithConflictGuard() {
        var mixed = new Day("Training and food", "18:00", List.of(new Exercise("", "Squat", "3", "reps", "10", "", "18:00", "CUSTOM")),
                List.of(new Meal("Lunch", "Rice", "", "")));
        var template = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Mixed",0,Map.of("2026-01-01",mixed,"2026-01-03",mixed),"save-shift",2,"DATED_RANGE",
                LocalDate.parse("2026-01-01"),LocalDate.parse("2026-01-04"),"Asia/Ho_Chi_Minh",null)));
        var start=LocalDate.parse("2026-12-31");
        var stale=new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","shift-stale",0L,Map.of("2026-12",0L,"2027-01",5L),"REPLACE_ALL",start,true);
        assertThatThrownBy(()->write(()->service.apply(actor,template.id(),stale))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.month(actor,"2026-12").version()).isZero();
        assertThat(service.activeSelection(actor).active()).isFalse();
        var command=new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","shift-mixed",0L,Map.of("2026-12",0L,"2027-01",0L),"REPLACE_ALL",start,true,true);
        var confirmed = new Day(mixed.title(), mixed.workoutTime(), mixed.exercises(), List.of(new Meal("Lunch", "Rice", "12:00", "")));
        doThrow(new IllegalStateException("audit failed")).when(audit).recordAudit(any());
        assertThatThrownBy(()->write(()->service.apply(actor,template.id(),command))).isInstanceOf(IllegalStateException.class);
        assertThat(service.month(actor,"2026-12").version()).isZero();
        assertThat(service.month(actor,"2027-01").version()).isZero();
        assertThat(service.activeSelection(actor).active()).isFalse();
        reset(audit);
        var result=write(()->service.apply(actor,template.id(),command));
        assertThat(result.appliedMonths()).hasSize(2);
        assertThat(service.month(actor,"2026-12").days().get("31")).isEqualTo(confirmed);
        assertThat(service.month(actor,"2027-01").days().get("2")).isEqualTo(confirmed);
        assertThat(service.month(actor,"2027-01").days()).doesNotContainKey("1");
        assertThat(write(()->service.apply(actor,template.id(),command)).selectionId()).isEqualTo(result.selectionId());
        assertThat(service.activeSelection(actor).syncStatus()).isEqualTo("IN_SYNC");
    }

    @Test void deletingLastTemplateMealClearsScheduledBreakfast() {
        var existingMeal=new Meal("Breakfast","Eggs","07:00","");
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("10",new Day("","",List.of(),List.of(existingMeal))),"existing-meal")));
        var workout=new Day("Training","18:00",List.of(new Exercise("","Squat","3","reps","10","","18:00","CUSTOM")),List.of(),Map.of("date","2026-12-05","meals",List.of(),"totalsComplete",false,"fullyValidated",false,"validationStatus","UNVERIFIED"));
        var template=write(()->service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Workout",0,Map.of("2026-12-05",workout),"save-workout",2,"DATED_RANGE",LocalDate.parse("2026-12-05"),LocalDate.parse("2026-12-06"),"Asia/Ho_Chi_Minh",null)));
        var command=new Apply(1,1,"2026-12","Asia/Ho_Chi_Minh","chosen-workout",0L,Map.of("2026-12",1L),"REPLACE_ALL",LocalDate.parse("2026-12-10"),true);
        write(()->service.apply(actor,template.id(),command));
        var result=service.month(actor,"2026-12").days().get("10");
        assertThat(result.exercises()).isEqualTo(workout.exercises());
        assertThat(result.meals()).isEmpty();
    }

    @Test void workoutOnlyClearsMealsAndExplicitMealReplacementIncludesRestDays() {
        var existingMeal=new Meal("Breakfast","Eggs","07:00","");
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("10",new Day("","",List.of(),List.of(existingMeal))),"existing-meal")));
        var workout=new Day("Training","18:00",List.of(new Exercise("","Squat","3","reps","10","","18:00","CUSTOM")),List.of());
        var template=write(()->service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Workout",0,Map.of("2026-12-05",workout),"save-workout",2,"DATED_RANGE",LocalDate.parse("2026-12-05"),LocalDate.parse("2026-12-06"),"Asia/Ho_Chi_Minh",null)));
        var command=new Apply(1,1,"2026-12","Asia/Ho_Chi_Minh","chosen-workout",0L,Map.of("2026-12",1L),"REPLACE_ALL",LocalDate.parse("2026-12-10"),true);
        write(()->service.apply(actor,template.id(),command));
        var result=service.month(actor,"2026-12").days().get("10");
        assertThat(result.exercises()).isEqualTo(workout.exercises());
        assertThat(result.meals()).isEmpty();
        assertThat(service.month(actor,"2026-12").replacedWorkoutDays()).containsExactly("10");
        var food = new Day("", "", List.of(), List.of(new Meal("Dinner", "Rice", "", "")));
        var dinner = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Meals", 0, Map.of("2026-12-05", food), "save-dinner", 2, "DATED_RANGE",
                LocalDate.parse("2026-12-05"), LocalDate.parse("2026-12-07"), "Asia/Ho_Chi_Minh", null)));
        var preview = service.templates(actor, true).stream().filter(row -> row.id().equals(dinner.id())).findFirst().orElseThrow();
        assertThat(preview.days().get("2026-12-05").meals().getFirst().suggestedTime()).isEqualTo("19:30");
        var next = new Apply(2, 1, "2026-12", "Asia/Ho_Chi_Minh", "add-food", 1L,
                Map.of("2026-12", 2L), "REPLACE_ALL", LocalDate.parse("2026-12-10"), true, true);
        write(() -> service.apply(actor, dinner.id(), next));
        var reloaded = service.month(actor, "2026-12");
        assertThat(reloaded.replacedWorkoutDays()).containsExactlyInAnyOrder("10", "11");
        assertThat(reloaded.days().get("10").exercises()).isEmpty();
        assertThat(reloaded.days().get("10").meals().getFirst().time()).isEqualTo("19:30");
        assertThat(service.templates(actor,true)).hasSize(2);
    }

    @Test void mealOnlyPlannerAlsoReplacesWorkouts() {
        var workout=new Day("Keep training","18:00",List.of(new Exercise("","Squat","3","reps","10","","18:00","CUSTOM")),List.of());
        write(()->service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("10",workout),"workout-first")));
        var meals=new Day("Menu day","",List.of(),List.of(new Meal("Lunch","Rice","12:00","")));
        var template=write(()->service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Menu",0,Map.of("2026-12-05",meals),"save-menu",2,"DATED_RANGE",LocalDate.parse("2026-12-05"),LocalDate.parse("2026-12-06"),"Asia/Ho_Chi_Minh",null)));
        write(()->service.apply(actor,template.id(),new Apply(1,1,"2026-12","Asia/Ho_Chi_Minh","chosen-menu",0L,Map.of("2026-12",1L),"REPLACE_ALL",LocalDate.parse("2026-12-10"),true)));
        var day=service.month(actor,"2026-12").days().get("10");
        assertThat(day.exercises()).isEmpty();
        assertThat(day.title()).isEqualTo(meals.title());
        assertThat(day.meals()).isEqualTo(meals.meals());
        verifyNoInteractions(changes);
    }

    @Test void datedRangePreservesExecutedOccurrencesAndRejectsPastDatesOrInvalidAuthority() {
        // Past startDate (2026-12-01 < clock 2026-12-04) rejected cleanly
        Template pastTpl = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Past Range", 0, Map.of("2026-12-01", day("Quá khứ")),
                "save-past", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 10), "Asia/Ho_Chi_Minh", null)));
        assertThatThrownBy(() -> write(() -> service.apply(actor, pastTpl.id(),
                new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "apply-past", 0L, Map.of("2026-12", 0L)))))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(409));

        // A recorded occurrence cannot disappear when applying another program.
        var done = UUID.randomUUID();
        jdbc.update("INSERT INTO fitness.planned_workouts(id,student_id,version) VALUES (?,?,1)",done,actor);
        Template futureTpl = write(() -> service.saveTemplate(actor, UUID.randomUUID(), new SaveTemplate(
                "Future Range", 0, Map.of("2026-12-20", day("Ngày 20")),
                "save-future", 2, "DATED_RANGE",
                LocalDate.of(2026, 12, 18), LocalDate.of(2026, 12, 22), "Asia/Ho_Chi_Minh", null)));
        when(calendar.findStudentWindow(eq(actor), any(), any(), anyInt(), anyInt())).thenReturn(
                new WorkoutScheduleCalendarReadPort.Page(List.of(new WorkoutScheduleCalendarReadPort.Row(
                        done, 1L, actor, "COMPLETED",
                        Instant.parse("2026-12-20T03:00:00Z"), Instant.parse("2026-12-20T03:00:00Z"),
                        null, null, Instant.parse("2026-12-20T04:00:00Z"),
                        "Asia/Ho_Chi_Minh", "2026-12-20T10:00", "2026-12-20T11:00", "+07:00", "+07:00",
                        null, null, Instant.parse("2026-12-20T03:05:00Z"), "SELF_ALLOWED", false
                )), 1L));
        assertConflict(() -> service.apply(actor, futureTpl.id(),
                new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "apply-executed", 0L, Map.of("2026-12", 0L))));
        assertThat(service.activeSelection(actor).active()).isFalse();
        verifyNoInteractions(changes);

        assertThat(jdbc.queryForObject("SELECT planner_replaced_at IS NULL FROM fitness.planned_workouts WHERE id=?",Boolean.class,done)).isTrue();

        // Cross-user blocked (404), stale selection blocked (409), revoked capability blocked (403).
        UUID other = account();
        assertThatThrownBy(() -> write(() -> service.apply(other, futureTpl.id(),
                new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "apply-cross", 0L, Map.of("2026-12", 0L)))))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(404));

        when(contexts.findEffectiveContext(eq(actor), eq(true))).thenReturn(Optional.of(
                new CurrentCoachingContextQuery.CurrentCoachingContext(UUID.randomUUID(), CurrentCoachingContextQuery.Mode.HUMAN_COACH, UUID.randomUUID(), UUID.randomUUID(), Instant.EPOCH, null)));
        assertThatThrownBy(() -> write(() -> service.apply(actor, futureTpl.id(),
                new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "apply-hc", 0L, Map.of("2026-12", 0L)))))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(409));

        when(contexts.findEffectiveContext(eq(actor), eq(true))).thenReturn(Optional.empty());
        when(users.findCurrentUserById(actor)).thenReturn(Optional.of(new CurrentUserView(
                actor, "test@example.com", "Test", AccountStatus.SUSPENDED, "vi-VN", "Asia/Ho_Chi_Minh",
                Instant.EPOCH, Instant.EPOCH, null, List.of("STUDENT"), new UserCapabilitiesView(true, false, false), null)));
        assertThatThrownBy(() -> write(() -> service.apply(actor, futureTpl.id(),
                new Apply(0, 1, "2026-12", "Asia/Ho_Chi_Minh", "apply-suspended", 0L, Map.of("2026-12", 0L)))))
                .isInstanceOf(ResponseStatusException.class)
                .satisfies(ex -> assertThat(((ResponseStatusException) ex).getStatusCode().value()).isEqualTo(403));
    }
    private void logAt(String instant, String status) {
        jdbc.update("insert into fitness.workout_session_logs values (?,?,?)",
                actor, java.sql.Timestamp.from(Instant.parse(instant)), status);
    }

    private void assertConflict(Supplier<?> command) {
        assertThatThrownBy(() -> write(command)).isInstanceOfSatisfying(ResponseStatusException.class,
                ex -> assertThat(ex.getStatusCode().value()).isEqualTo(409));
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"IN_PROGRESS","COMPLETED","PARTIALLY_COMPLETED","ABORTED"})
    void editsMealsMovesAndClearsPlansIndependentlyOfHistory(String status) {
        Day old = day("A");
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("17",old),"base")));
        logAt("2026-12-16T17:00:00Z",status);
        Day meal = new Day("A","",List.of(),List.of(new Meal("Snack","Apple","09:00","")));
        var edited = write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(1,Map.of("17",meal),"meal")));
        assertThat(edited.days()).containsEntry("17",meal);
        write(() -> service.saveCalendars(actor,new SaveCalendars(List.of(
                new CalendarChange("2026-12",2,Map.of("18",meal))),"move")));
        assertThat(service.month(actor,"2026-12").days()).containsOnlyKeys("18");
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(3,Map.of("17",old),"back")));
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(4,Map.of(),"omit")));
        assertThat(service.month(actor,"2026-12").days()).isEmpty();
        assertThat(jdbc.queryForObject("select status from fitness.workout_session_logs where student_id=?",String.class,actor)).isEqualTo(status);
        verifyNoInteractions(changes);
    }

    @Test void historyAcrossYearBoundaryDoesNotPreventPersonalEdits() {
        logAt("2026-12-31T16:59:59.999999Z","COMPLETED");
        logAt("2026-12-31T17:00:00Z","COMPLETED");
        write(() -> service.saveCalendars(actor,new SaveCalendars(List.of(
                new CalendarChange("2026-12",0,Map.of("31",day("A"))),
                new CalendarChange("2027-01",0,Map.of("1",day("B")))),"year")));
        assertThat(service.month(actor,"2027-01").days()).containsOnlyKeys("1");
        assertThat(jdbc.queryForObject("select count(*) from fitness.workout_session_logs where student_id=?",Integer.class,actor)).isEqualTo(2);
    }

    @Test void springForwardKeepsActualsSeparateFromPlans() {
        when(users.findCurrentUserById(actor)).thenReturn(Optional.of(new CurrentUserView(actor,"test@example.com","Test",
                AccountStatus.ACTIVE,"vi-VN","America/New_York",Instant.EPOCH,Instant.EPOCH,null,
                List.of("STUDENT"),new UserCapabilitiesView(true,false,false),null)));
        logAt("2027-03-15T04:00:00Z","COMPLETED");
        write(() -> service.saveMonth(actor,"2027-03",new SaveMonth(0,Map.of("14",day("A")),"dst")));
        logAt("2027-03-15T03:59:59.999999Z","COMPLETED");
        var result = write(() -> service.saveMonth(actor,"2027-03",new SaveMonth(1,Map.of("14",day("B")),"dst-end")));
        assertThat(result.days().get("14").title()).isEqualTo("B");
    }

    @Test void workoutEditsAndBothTemplateKindsPreserveEarlierHistory() {
        logAt("2026-12-10T00:00:00Z","COMPLETED");
        var evening = new Day("A","",List.of(new Exercise("","Squat","3","reps","10","","18:00","CUSTOM")),List.of());
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("10",evening),"base")));
        var edited = new Day("B","",List.of(new Exercise("","Press","4","reps","10","","19:00","CUSTOM")),List.of());
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(1,Map.of("10",edited),"changed")));
        Template tpl = template(Map.of("10",day("new")));
        write(() -> service.apply(actor,tpl.id(),new Apply(2,1,"2026-12","Asia/Ho_Chi_Minh","legacy")));
        var dated = write(() -> service.saveTemplate(actor,UUID.randomUUID(),new SaveTemplate("Menu",0,
                Map.of("2026-12-10",day("Menu")),"save-menu",2,"DATED_RANGE",LocalDate.parse("2026-12-10"),
                LocalDate.parse("2026-12-11"),"Asia/Ho_Chi_Minh",null)));
        write(() -> service.apply(actor,dated.id(),new Apply(3,1,"2026-12","Asia/Ho_Chi_Minh","dated",1L,
                Map.of("2026-12",3L),"REPLACE_ALL",LocalDate.parse("2026-12-10"),true)));
        assertThat(service.month(actor,"2026-12").version()).isEqualTo(4);
        assertThat(jdbc.queryForObject("select status from fitness.workout_session_logs where student_id=?",String.class,actor)).isEqualTo("COMPLETED");
        verifyNoInteractions(changes);
    }

    @Test void singleAndTwoMonthReplaySurviveLaterExecution() {
        var single = new SaveMonth(0,Map.of("31",day("A")),"single");
        var original = write(() -> service.saveMonth(actor,"2026-12",single));
        write(() -> service.saveMonth(actor,"2027-01",new SaveMonth(0,Map.of("1",day("B")),"jan")));
        var swap = new SaveCalendars(List.of(new CalendarChange("2026-12",1,Map.of("31",day("B"))),
                new CalendarChange("2027-01",1,Map.of("1",day("A")))),"swap");
        var result = write(() -> service.saveCalendars(actor,swap));
        logAt("2026-12-31T16:59:00Z","COMPLETED");
        assertThat(write(() -> service.saveMonth(actor,"2026-12",single))).isEqualTo(original);
        assertThat(write(() -> service.saveCalendars(actor,swap))).isEqualTo(result);
        assertConflict(() -> service.saveMonth(actor,"2026-12",new SaveMonth(2,Map.of(),"single")));
        assertConflict(() -> service.saveCalendars(actor,new SaveCalendars(List.of(
                new CalendarChange("2026-12",2,Map.of()),new CalendarChange("2027-01",2,Map.of())),"swap")));
        assertThat(service.month(actor,"2026-12").version()).isEqualTo(2);
        assertThat(service.month(actor,"2027-01").version()).isEqualTo(2);
        write(() -> service.saveCalendars(actor,new SaveCalendars(List.of(
                new CalendarChange("2026-12",2,Map.of()),new CalendarChange("2027-01",2,Map.of())),"fresh")));
        assertThat(service.month(actor,"2026-12").version()).isEqualTo(3);
        assertThat(service.month(actor,"2027-01").version()).isEqualTo(3);
    }

    @Test void titleAndMealOnlyWritesNeverCancelAppointments() {
        UUID occId = UUID.randomUUID();
        when(calendar.findStudentWindow(eq(actor), any(), any(), anyInt(), anyInt())).thenReturn(
                new WorkoutScheduleCalendarReadPort.Page(List.of(new WorkoutScheduleCalendarReadPort.Row(
                        occId, 1L, actor, "SCHEDULED",
                        Instant.parse("2026-12-28T03:00:00Z"), Instant.parse("2026-12-28T03:00:00Z"),
                        null, null, Instant.parse("2026-12-28T04:00:00Z"),
                        "Asia/Ho_Chi_Minh", "2026-12-28T10:00", "2026-12-28T11:00", "+07:00", "+07:00",
                        null, null, null, "SELF_ALLOWED", false
                )), 1L));

        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("28",day("A")),"meal-only")));
        write(() -> service.saveCalendars(actor,new SaveCalendars(List.of(
                new CalendarChange("2026-12",1,Map.of("28",day("B")))),"title-only")));
        verifyNoInteractions(changes);
    }


    @Test void trainerWithoutStudentProfileCannotProbeActualDays() {
        logAt("2026-12-16T17:00:00Z","COMPLETED");
        when(users.findCurrentUserById(actor)).thenReturn(Optional.of(new CurrentUserView(actor,"test@example.com","Coach",
                AccountStatus.ACTIVE,"vi-VN","Asia/Ho_Chi_Minh",Instant.EPOCH,Instant.EPOCH,null,
                List.of("TRAINER"),new UserCapabilitiesView(false,true,true),null)));
        assertThatThrownBy(() -> write(() -> service.saveMonth(actor,"2026-12",
                new SaveMonth(0,Map.of("17",day("A")),"no-authority"))))
                .isInstanceOfSatisfying(ResponseStatusException.class, ex -> {
                    assertThat(ex.getStatusCode().value()).isEqualTo(403);
                    assertThat(ex.getReason()).doesNotContain("17/12");
                });
        verifyNoInteractions(calendar,changes);
    }

}
