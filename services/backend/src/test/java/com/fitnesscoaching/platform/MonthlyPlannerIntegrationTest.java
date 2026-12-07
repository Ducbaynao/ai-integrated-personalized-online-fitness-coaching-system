package com.fitnesscoaching.platform;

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
    MonthlyPlannerService service;
    UUID actor;
    static Day day(String title) { return new Day(title,"",List.of(),List.of(new Meal("Bữa sáng","","07:00",""))); }
    @BeforeAll static void schema() throws Exception {
        postgres.start();
        source = new DriverManagerDataSource(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword());
        var jdbc = new JdbcTemplate(source);
        jdbc.execute("CREATE SCHEMA fitness");
        jdbc.execute("CREATE TABLE fitness.users(id uuid PRIMARY KEY)");
        jdbc.execute("CREATE TABLE fitness.student_profiles(user_id uuid PRIMARY KEY REFERENCES fitness.users(id))");
        jdbc.execute("CREATE TABLE fitness.workout_plan_versions(created_by uuid,locked_at timestamptz,change_summary text)");
        try (var connection = source.getConnection()) { ScriptUtils.executeSqlScript(connection,new ClassPathResource("db/migration/V78__monthly_planner_library.sql")); }
    }
    @AfterAll static void stop() { postgres.stop(); }
    @BeforeEach void setup() {
        jdbc = new JdbcTemplate(source); tx = new TransactionTemplate(new DataSourceTransactionManager(source));
        users = mock(CurrentUserQuery.class); contexts = mock(CurrentCoachingContextQuery.class);
        changes = mock(WorkoutScheduleChangeUseCase.class); calendar = mock(WorkoutScheduleCalendarReadPort.class);
        exerciseCatalog = mock(ExerciseCatalogUseCase.class);
        when(contexts.findEffectiveContext(any(),anyBoolean())).thenReturn(Optional.empty());
        when(calendar.findStudentWindow(any(),any(),any(),anyInt(),anyInt())).thenReturn(new WorkoutScheduleCalendarReadPort.Page(List.of(),0));
        service = new MonthlyPlannerService(jdbc,new ObjectMapper(),users,contexts,Clock.fixed(Instant.parse("2026-12-04T08:00:00Z"),ZoneOffset.UTC),mock(WorkoutPlanPersistencePort.class),calendar,changes,exerciseCatalog);
        actor = account();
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
    @Test void applyReplacesAllThirtyDaysPreserves31AndStoresHistoryAndReceipt() {
        var template = template(Map.of("1",day("Mới 1"),"30",day("Mới 30")));
        write(() -> service.saveMonth(actor,"2026-12",new SaveMonth(0,Map.of("2",day("Cũ 2"),"31",day("Giữ 31")),"seed")));
        var command = new Apply(1,template.version(),"2026-12","Asia/Ho_Chi_Minh","apply");
        var applied = write(() -> service.apply(actor,template.id(),command));
        assertThat(applied.days().keySet()).containsExactlyInAnyOrder("1","30","31");
        assertThat(applied.days().get("31").title()).isEqualTo("Giữ 31");
        assertThat(applied.replacesMonth()).isTrue();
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
    @Test void humanCoachMonthCannotBeReplacedByStudent() {
        Template template = template(Map.of("1",day("A")));
        when(contexts.findEffectiveContext(eq(actor),eq(true))).thenReturn(Optional.of(new CurrentCoachingContextQuery.CurrentCoachingContext(UUID.randomUUID(),CurrentCoachingContextQuery.Mode.HUMAN_COACH,UUID.randomUUID(),UUID.randomUUID(),Instant.EPOCH,null)));
        assertThatThrownBy(() -> write(() -> service.apply(actor,template.id(),new Apply(0,1,"2026-12","Asia/Ho_Chi_Minh","denied")))).isInstanceOf(ResponseStatusException.class);
        assertThatThrownBy(() -> write(() -> service.saveCalendars(actor, new SaveCalendars(List.of(
                new CalendarChange("2026-12", 0, Map.of("31", day("denied")))), "batch-denied")))).isInstanceOf(ResponseStatusException.class);
        assertThat(service.month(actor,"2026-12").version()).isZero();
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
}
