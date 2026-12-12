package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanRangeGenerationService.ImageExerciseConstraintInput;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BodyMetricsSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.CurrentPlanSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.FutureScheduleSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.GoalSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.LimitationsStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.PreferencesSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.TrainingContinuitySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.exercise.application.model.ExerciseCatalogPage;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.CatalogOption;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseEquipment;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseMuscle;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PlanRangeGenerationServiceTest {

    private static <T> ObjectProvider<T> providerOf(T bean) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (bean != null) {
            bf.addBean("bean", bean);
        }
        @SuppressWarnings("unchecked")
        Class<T> clazz = bean != null ? (Class<T>) bean.getClass() : (Class<T>) Object.class;
        return bf.getBeanProvider(clazz);
    }

    private int length = 7;

    private WorkflowRangeContextEnvelope sampleEnvelope(ReadinessStatus readiness) {
        Instant now = Instant.parse("2026-12-08T10:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 8), "MONDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                LocalDate.of(2026, 12, 9), LocalDate.of(2026, 12, 9).plusDays(length), tc, length+" ngày", "EXPLICIT_DAYS");
        return new WorkflowRangeContextEnvelope(
                UUID.randomUUID(), "STUDENT", UUID.randomUUID(), null, "SELF_DIRECTED", null, true,
                "PLAN_RANGE_CREATE", tc, period, readiness,
                new GoalSection(SectionAvailability.AVAILABLE, UUID.randomUUID(), 1, "ACTIVE", "Fat loss", "OK"),
                new BodyMetricsSection(SectionAvailability.UNAVAILABLE, null, null, List.of(), null, "UNCLASSIFIED", null,
                        List.of(), List.of(), List.of(), List.of(), null, "NONE"),
                new TrainingContinuitySection(SectionAvailability.AVAILABLE, "UNKNOWN_HISTORY", null, null, null,
                        0, 0, 0, 0, null, List.of(), null, "OK"),
                new CurrentPlanSection(SectionAvailability.UNAVAILABLE, null, null, null, null, "NO_ACTIVE_PLAN"),
                new FutureScheduleSection(SectionAvailability.AVAILABLE, period.startDate(), period.endExclusive(),
                        0, List.of(), 0, "PLANNED_WORKOUTS_SEPARATE_FROM_APPOINTMENTS", "OK"),
                new PreferencesSection("INTERMEDIATE", ValueSource.DOMAIN_PROFILE, 3, ValueSource.DOMAIN_PROFILE,
                        45, ValueSource.DOMAIN_PROFILE, List.of("DUMBBELL", "BARBELL", "BENCH", "CABLE_MACHINE", "RESISTANCE_BAND"), EquipmentStatus.EXPLICIT, ValueSource.REQUEST_PROVIDED,
                        false, true, List.of(), LimitationsStatus.NONE_REPORTED, ValueSource.REQUEST_PROVIDED),
                new NutritionSection(SectionAvailability.NOT_REQUESTED, null, null, null, null, null, null,
                        List.of(), "NOT_REQUESTED", null, null, null, "NOT_REQUESTED"),
                List.of(), List.of(), List.of(), List.of(), Map.of("goalVersion", 1), Map.of(),
                WorkflowRangeContextBuilder.CONSISTENCY_NOTE, now
        );
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={7,14,28})
    void classifiesTransportErrorsAndRejectsWrongCoverage(int daysCount) {
        length=daysCount;
        assertThat(PlanGenerationGuard.providerFailure(new java.net.SocketTimeoutException())).isEqualTo("PROVIDER_TIMEOUT");
        assertThat(PlanGenerationGuard.providerFailure(new org.springframework.web.client.HttpClientErrorException(
                org.springframework.http.HttpStatus.TOO_MANY_REQUESTS))).isEqualTo("RATE_LIMITED");
        var period=sampleEnvelope(ReadinessStatus.READY).requestedPeriod();
        Map<String,Object> days=new java.util.LinkedHashMap<>();
        period.startDate().datesUntil(period.endExclusive()).forEach(date->days.put(date.toString(),
                Map.of("date",date.toString(),"meals",List.of(Map.of("items",List.of(Map.of("itemId","a")))))));
        assertThat(PlanGenerationGuard.completeMeals(days,period)).isTrue();
        String first=period.startDate().toString();
        var original=days.remove(first);
        assertThat(PlanGenerationGuard.completeMeals(days,period)).isFalse();
        days.put(first,Map.of("date",first,"meals",List.of(Map.of("items",List.of()))));
        assertThat(PlanGenerationGuard.completeMeals(days,period)).isFalse();
        days.put(first,original);
        assertThat(PlanGenerationGuard.completeMeals(days,period)).isTrue();
        days.put(first,Map.of("date",first,"meals",List.of(Map.of("time","25:10","items",List.of(Map.of("itemId","a"))))));
        assertThat(PlanGenerationGuard.completeMeals(days,period)).isFalse();
        days.put(period.endExclusive().toString(),days.remove(first));
        assertThat(PlanGenerationGuard.completeMeals(days,period)).isFalse();
    }

    @Test
    void disabledFlagAndIncompleteContextNeverCallProvider() {
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        AiServiceProperties props = new AiServiceProperties(true, "simulated", "http://127.0.0.1:9", "k", 1000, 1000);

        PlanRangeGenerationService disabled = new PlanRangeGenerationService(providerOf(catalog), props, false);
        var res1 = disabled.generateAndValidate(sampleEnvelope(ReadinessStatus.READY), List.of(),
                new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
        assertThat(res1.status()).isEqualTo("FEATURE_DISABLED");
        assertThat(res1.providerAttempts()).isZero();

        PlanRangeGenerationService enabled = new PlanRangeGenerationService(providerOf(catalog), props, true);
        var res2 = enabled.generateAndValidate(sampleEnvelope(ReadinessStatus.NEEDS_INPUT), List.of(),
                new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
        assertThat(res2.status()).isEqualTo("NEEDS_INPUT");
        assertThat(res2.providerAttempts()).isZero();
    }

    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(ints={7,14,28})
    void projectsCandidatesWithoutUuidsMaterializesCatalogAndRejectsInvalidOrForbiddenOutputs(int daysCount) throws Exception {
        length=daysCount;
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(List.of(
                new ExerciseCatalogItem(exId, "goblet_squat", "Goblet Squat", new CatalogOption("STRENGTH", "Strength"),
                        "Squat", "BEGINNER", "SQUAT", false, List.of(), List.of(), List.of(), 1, false)
        ), 0, 15, 1, 1));
        when(catalog.getDetail(exId)).thenReturn(new ExerciseCatalogDetail(
                exId, "goblet_squat", "Goblet Squat", new CatalogOption("STRENGTH", "Strength"),
                "Squat", "Hold DB", "BEGINNER", "SQUAT", false,
                List.of(new ExerciseVariation(varId, "db_goblet", "DB Goblet", null, null, "BEGINNER", true,
                        List.of(new ExerciseMuscle("QUADS", "Quads", "PRIMARY")),
                        List.of(new ExerciseEquipment("DUMBBELL", "Dumbbell", "REQUIRED")),
                        List.of()),
                        new ExerciseVariation(UUID.randomUUID(), "requires_unavailable", "Unavailable kettlebell variant", null, null, "BEGINNER", false,
                                List.of(), List.of(new ExerciseEquipment("KETTLEBELL", "Kettlebell", "REQUIRED")), List.of()),
                        new ExerciseVariation(UUID.randomUUID(), "beginner_db_advanced", "Advanced dumbbell variant", null, null, "ADVANCED", false,
                                List.of(), List.of(new ExerciseEquipment("DUMBBELL", "Dumbbell", "REQUIRED")), List.of()),
                        new ExerciseVariation(UUID.randomUUID(), "bench_db", "Bench and dumbbell variant", null, null, "BEGINNER", false,
                                List.of(), List.of(new ExerciseEquipment("BENCH", "Bench", "REQUIRED"), new ExerciseEquipment("DUMBBELL", "Dumbbell", "REQUIRED")), List.of())),
                List.of(), List.of(), false
        ));

        AtomicInteger calls = new AtomicInteger();
        AtomicReference<String> capturedRequestBody = new AtomicReference<>();
        AtomicReference<String> mode = new AtomicReference<>("VALID");

        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/internal/v1/workflows/plan-range/generate", ex -> {
            calls.incrementAndGet();
            capturedRequestBody.set(new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            Map<String, Object> resp;
            if ("VALID".equals(mode.get()) || mode.get().startsWith("BAD_")) {
                List<Map<String, Object>> days = new java.util.ArrayList<>();
                for (int i = 0; i < length; i++) {
                    String iso = LocalDate.of(2026, 12, 9).plusDays(i).toString();
                    boolean rest = i % 7 >= 3;
                    List<Map<String, Object>> exs = rest ? List.of() : List.of(
                            Map.of("sequenceNumber", 1, "candidateKey", "cand-1", "sets", 3, "kind", "REPS", "count", 10, "restSeconds", 60),
                            Map.of("sequenceNumber", 2, "customDisplayName", "Custom Band Pull", "sets", 3, "kind", "REPS", "count", 12, "restSeconds", 45)
                    );
                    days.add(Map.of("date", iso, "isRestDay", rest, "exercises", exs));
                }
                switch (mode.get()) {
                    case "BAD_ORDER" -> java.util.Collections.swap(days,0,1);
                    case "BAD_TIME" -> days.set(0,Map.of("date","2026-12-09","isRestDay",false,"exercises",List.of(
                            Map.of("sequenceNumber",1,"candidateKey","cand-1","sets",3,"kind","REPS","count",10,
                                    "restSeconds",60,"time","25:61"))));
                    case "BAD_EMPTY" -> days.clear();
                    case "BAD_COUNT" -> days.removeLast();
                    case "BAD_DUPLICATE" -> days.set(1, days.getFirst());
                    case "BAD_OUTSIDE" -> days.set(0, Map.of("date","2027-02-01"));
                    case "BAD_DATE" -> days.set(0, Map.of());
                    case "BAD_TRAINING" -> days.set(0, Map.of("date","2026-12-09"));
                    case "BAD_REST" -> days.set(0, Map.of("date","2026-12-09","isRestDay",true,"exercises",List.of(1)));
                    case "BAD_TYPE" -> days.set(0, Map.of("date","2026-12-09","exercises",List.of(1)));
                    case "BAD_PARAMS" -> days.set(0, Map.of("date","2026-12-09","exercises",List.of(Map.of())));
                    case "BAD_REF" -> days.set(0, Map.of("date","2026-12-09","exercises",List.of(Map.of("sets",1,"count",1))));
                }
                resp = Map.ofEntries(
                        Map.entry("status", "GENERATED"),
                        Map.entry("providerSource", "SIMULATED"),
                        Map.entry("model", "sim-v1"),
                        Map.entry("promptVersion", "wf21-v1"),
                        Map.entry("days", days),
                        Map.entry("summary", length+"-day plan"),
                        Map.entry("reasoning", List.of("RPE 7")),
                        Map.entry("usedData", List.of("period")),
                        Map.entry("missingData", List.of()),
                        Map.entry("assumptions", List.of()),
                        Map.entry("limitations", List.of()),
                        Map.entry("usage", Map.of("modelCalls", 0, "providerAttempts", 0, "retryCount", 0, "tokensComplete", true))
                );
            } else if ("UNKNOWN_CANDIDATE".equals(mode.get())) {
                List<Map<String, Object>> days = new java.util.ArrayList<>();
                for (int i = 0; i < length; i++) {
                    String iso = LocalDate.of(2026, 12, 9).plusDays(i).toString();
                    days.add(Map.of("date", iso, "isRestDay", false, "exercises", List.of(
                            Map.of("sequenceNumber", 1, "candidateKey", "cand-999", "sets", 3, "kind", "REPS", "count", 10, "restSeconds", 60)
                    )));
                }
                resp = Map.of("status", "GENERATED", "providerSource", "OPENAI", "days", days, "summary", "Bad",
                        "usage", Map.of("modelCalls", 1, "providerAttempts", 1, "retryCount", 0, "tokensComplete", true));
            } else {
                resp = Map.of("status", "GENERATED", "providerSource", "OPENAI", "accepted", true, "days", List.of(), "summary", "Forbidden",
                        "usage", Map.of("modelCalls", 1, "providerAttempts", 1, "retryCount", 0, "tokensComplete", true));
            }
            if ("BAD_MISSING".equals(mode.get())) resp = Map.of("status","GENERATED");
            if ("BAD_DAY".equals(mode.get())) resp = Map.of("status","GENERATED","days",java.util.Collections.nCopies(length,1));
            if ("BAD_LIST".equals(mode.get())) resp = Map.of("status","GENERATED","days","invalid");
            byte[] bytes = new ObjectMapper().writeValueAsBytes(resp);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = ex.getResponseBody()) {
                os.write(bytes);
            }
        });
        server.start();
        try {
            AiServiceProperties props = new AiServiceProperties(
                    true, "simulated", "http://127.0.0.1:" + server.getAddress().getPort(), "test-key", 2000, 5000);
            PlanRangeGenerationService service = new PlanRangeGenerationService(providerOf(catalog), props, true);

            var budget = new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime());
            var ok = service.generateAndValidate(
                    sampleEnvelope(ReadinessStatus.READY),
                    List.of(new ImageExerciseConstraintInput("Custom Band Pull", "CUSTOM", null, null, true)),
                    budget
            );
            assertThat(ok.status()).isEqualTo("GENERATED");
            assertThat(ok.daysByIsoDate()).hasSize(length);
            assertThat(capturedRequestBody.get()).doesNotContain(exId.toString());
            assertThat(capturedRequestBody.get()).doesNotContain(varId.toString());
            assertThat(capturedRequestBody.get()).contains("cand-1");
            assertThat(capturedRequestBody.get()).contains("Bench and dumbbell variant");
            assertThat(capturedRequestBody.get()).doesNotContain("Unavailable kettlebell variant", "Advanced dumbbell variant");

            // Unknown candidateKey rejected
            mode.set("UNKNOWN_CANDIDATE");
            var badCand = service.generateAndValidate(sampleEnvelope(ReadinessStatus.READY), List.of(),
                    new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            assertThat(badCand.status()).isEqualTo("VALIDATION_FAILED");

            // Forbidden key rejected
            mode.set("FORBIDDEN");
            var badForbidden = service.generateAndValidate(sampleEnvelope(ReadinessStatus.READY), List.of(),
                    new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            assertThat(badForbidden.status()).isEqualTo("VALIDATION_FAILED");

            for (String fault : List.of("MISSING","EMPTY","COUNT","DUPLICATE","OUTSIDE","DATE",
                    "ORDER","TIME","TRAINING","REST","TYPE","PARAMS","REF","CUSTOM","DAY","LIST")) {
                mode.set("BAD_" + fault);
                var outcome = service.generateAndValidate(sampleEnvelope(ReadinessStatus.READY),
                        fault.equals("CUSTOM") ? List.of() : List.of(new ImageExerciseConstraintInput(
                                "Custom Band Pull", "CUSTOM", null, null, true)),
                        new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
                assertThat(outcome.reasonCode()).as(fault).isEqualTo("WF_GENERATOR_OUTPUT_INVALID");
            }

            // Low configured completion token cap (600) is sent verbatim without raising to 2500
            mode.set("VALID");
            PlanRangeGenerationService cappedService = new PlanRangeGenerationService(providerOf(catalog), props, true, 600);
            int callsBefore = calls.get();
            var cappedRes = cappedService.generateAndValidate(sampleEnvelope(ReadinessStatus.READY),
                    List.of(new ImageExerciseConstraintInput("Custom Band Pull", "CUSTOM", null, null, true)),
                    new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            assertThat(cappedRes.status()).isEqualTo("GENERATED");
            assertThat(calls.get()).isEqualTo(callsBefore + 1);
            assertThat(capturedRequestBody.get()).contains("\"maxCompletionTokensBudget\":600");

            // Remaining output budget below minimum viable (2500 - 2350 = 150 < 200) -> 0 HTTP calls
            var lowBudget = new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime());
            lowBudget.recordModelUsage(1, 0, 0, 0, 1, 0, 100, 2350, 2450);
            var insufficient = service.generateAndValidate(sampleEnvelope(ReadinessStatus.READY), List.of(), lowBudget);
            assertThat(insufficient.status()).isEqualTo("BUDGET_EXCEEDED");
            assertThat(insufficient.reasonCode()).isEqualTo("WF_INSUFFICIENT_TOKEN_BUDGET");
            assertThat(calls.get()).isEqualTo(callsBefore + 1);
        } finally {
            server.stop(0);
        }
    }

    @Test void rowCandidatesMustBeUniqueAndFullyEnumerated() {
        var catalog=mock(ExerciseCatalogUseCase.class);
        var service=new PlanRangeGenerationService(providerOf(catalog),
                new AiServiceProperties(true,"simulated","http://127.0.0.1:9","k",1000,1000),true);
        var ctx=sampleEnvelope(ReadinessStatus.READY);
        var first=UUID.randomUUID();
        var second=UUID.randomUUID();
        var type=new CatalogOption("STRENGTH","Strength");
        java.util.function.Function<UUID,ExerciseCatalogItem> row=id->new ExerciseCatalogItem(
                id,"row","Row",type,"Row","BEGINNER","PULL",false,List.of(),List.of(),List.of(),1,false);
        java.util.function.Function<String,ExerciseVariation> variation=equipment->new ExerciseVariation(
                UUID.randomUUID(),"row","Row",null,null,"BEGINNER",true,List.of(),
                List.of(new ExerciseEquipment(equipment,equipment,"REQUIRED")),List.of());
        java.util.function.BiFunction<UUID,List<ExerciseVariation>,ExerciseCatalogDetail> detail=(id,vars)->
                new ExerciseCatalogDetail(id,"row","Row",type,"Row","Row","BEGINNER","PULL",false,vars,List.of(),List.of(),false);
        var db=variation.apply("DUMBBELL");
        when(catalog.getDetail(first)).thenReturn(detail.apply(first,List.of(db)));
        when(catalog.getDetail(second)).thenReturn(detail.apply(second,List.of(variation.apply("KETTLEBELL"))));
        var rows=List.of(row.apply(first),row.apply(second));
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(rows,0,15,2,1));
        assertThat(service.editCandidate(ctx,"Row").catalogExerciseId()).isEqualTo(first);
        when(catalog.getDetail(second)).thenReturn(detail.apply(second,List.of(variation.apply("DUMBBELL"))));
        assertThat(service.editCandidate(ctx,"Row")).isNull();
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(rows.reversed(),0,15,2,1));
        assertThat(service.editCandidate(ctx,"Row")).isNull();
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(List.of(rows.getFirst()),0,1,2,2));
        assertThat(service.editCandidate(ctx,"Row")).isNull();
        when(catalog.search(any())).thenReturn(new ExerciseCatalogPage(List.of(rows.getFirst()),0,1,1,1));
        when(catalog.getDetail(first)).thenReturn(detail.apply(first,List.of(db,variation.apply("DUMBBELL"))));
        assertThat(service.editCandidate(ctx,"Row")).isNull();
    }
}
