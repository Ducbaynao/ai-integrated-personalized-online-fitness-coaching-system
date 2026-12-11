package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.AllergyStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.DietaryPreferenceStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.DietaryProfileSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionHistorySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionScopeCapabilities;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionTargetSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.BodyMetricsSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.GoalSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionTargetSummary;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.TrainingContinuitySection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ValueSource;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.CalculationStatus;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.CatalogCalculationResult;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.CatalogFoodSummary;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.ResolvedDailyTargetContext;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.ResolvedDailyTargetNutrient;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.StaticListableBeanFactory;
import tools.jackson.databind.ObjectMapper;

import java.io.OutputStream;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class NutritionMealPlanServiceTest {

    @Test
    void outsideCatalogFoodsRemainSaveableReferencesWithUnknownNutrientsAndStillBlockAllergyConflicts() {
        NutritionCatalogMealPort catalog = mock(NutritionCatalogMealPort.class);
        when(catalog.listPublishedFoods(anyInt())).thenReturn(List.of());
        var service = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog),
                new AiServiceProperties(true, "simulated", "http://127.0.0.1:9", "k", 1000, 1000), true);
        Map<String, Object> days = Map.of("2026-12-09", Map.of("date", "2026-12-09", "dayType", "DEFAULT",
                "meals", List.of(Map.of("mealSlot", "LUNCH", "title", "Bữa trưa", "items", List.of(
                        Map.of("foodNameQuery", "Cơm cá hấp", "quantity", 350, "basis", "GRAM", "sequenceNumber", 1))))));
        var env = envelope(SectionAvailability.AVAILABLE, AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), LocalDate.of(2026, 12, 9), 1);
        var result = service.revalidateEditedDraft(env, days, "Thực đơn tham khảo", List.of(), List.of(), List.of(), List.of(), List.of());
        assertThat(result.validationStatus()).isEqualTo("UNVERIFIED");
        assertThat(result.totalsComplete()).isFalse();
        assertThat(result.fullyValidated()).isFalse();
        assertThat(result.unresolvedItems()).isEmpty();
        var day = (Map<?, ?>) result.daysByIsoDate().get("2026-12-09");
        assertThat(day.get("totals")).isNull();
        var meal = (Map<?, ?>) ((List<?>) day.get("meals")).getFirst();
        var item = (Map<?, ?>) ((List<?>) meal.get("items")).getFirst();
        assertThat(item.get("resolutionStatus")).isEqualTo("CUSTOM_REFERENCE");
        assertThat(item.get("computedNutrients")).isNull();
        assertThat(item.get("catalogFoodId")).isNull();
        var allergic = envelope(SectionAvailability.AVAILABLE, AllergyStatus.DECLARED, List.of("cá"), LocalDate.of(2026, 12, 9), 1);
        var conflict = service.revalidateEditedDraft(allergic, days, "Menu", List.of(), List.of(), List.of(), List.of(), List.of());
        assertThat(conflict.validationStatus()).isEqualTo("CONFLICT_DETECTED");
    }

    private static <T> ObjectProvider<T> providerOf(Class<T> type, T bean) {
        StaticListableBeanFactory bf = new StaticListableBeanFactory();
        if (bean != null) {
            bf.addBean("bean", bean);
        }
        return bf.getBeanProvider(type);
    }

    private static WorkflowNutritionContextEnvelope envelope(
            SectionAvailability targetAvail,
            AllergyStatus allergyStatus,
            List<String> allergies,
            LocalDate startDate,
            int days
    ) {
        return envelopeWithTargetsAndRestrictions(
                targetAvail,
                "ACTIVE",
                LocalDate.of(2026, 12, 1),
                null,
                targetAvail == SectionAvailability.AVAILABLE
                        ? List.of(new NutritionTargetSummary("B07_ENERGY_KCAL", "B07_KCAL", "DEFAULT", new BigDecimal("2000")))
                        : List.of(),
                allergyStatus,
                allergies,
                List.of(),
                startDate,
                days
        );
    }

    private static WorkflowNutritionContextEnvelope envelopeWithTargetsAndRestrictions(
            SectionAvailability targetAvail,
            String goalStatus,
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            List<NutritionTargetSummary> targets,
            AllergyStatus allergyStatus,
            List<String> allergies,
            List<String> restrictions,
            LocalDate startDate,
            int days
    ) {
        Instant now = Instant.parse("2026-12-09T08:00:00Z");
        AgentTimeContext tc = new AgentTimeContext(now, "Asia/Ho_Chi_Minh", LocalDate.of(2026, 12, 9), "WEDNESDAY", now);
        AgentResolvedPeriod period = AgentResolvedPeriod.resolved(
                startDate, startDate.plusDays(days), tc, days + " ngày", "EXPLICIT_DAYS");
        DietaryPreferenceStatus prefStatus = restrictions.isEmpty()
                ? DietaryPreferenceStatus.UNKNOWN : DietaryPreferenceStatus.DECLARED;
        return new WorkflowNutritionContextEnvelope(
                UUID.randomUUID(), "STUDENT", UUID.randomUUID(), null, "SELF_DIRECTED", null,
                tc, period,
                (targetAvail == SectionAvailability.AVAILABLE && allergyStatus != AllergyStatus.UNKNOWN)
                        ? ReadinessStatus.READY : ReadinessStatus.NEEDS_INPUT,
                NutritionScopeCapabilities.wfO02DecidedL2(true),
                new NutritionTargetSection(targetAvail, UUID.randomUUID(), 1L, goalStatus, "FAT_LOSS", "Fat Loss",
                        UUID.randomUUID(), 1, effectiveFrom, effectiveUntil,
                        targets, "wm", targetAvail == SectionAvailability.AVAILABLE ? "OK" : "NO_ACTIVE_NUTRITION_GOAL"),
                new NutritionHistorySection(SectionAvailability.UNAVAILABLE, null, null, 0, 0, 0, 7, "NOT_LOGGED", "NO_RECENT_FOOD_LOGS"),
                new DietaryProfileSection(allergyStatus, allergies,
                        allergyStatus == AllergyStatus.UNKNOWN ? ValueSource.UNKNOWN : ValueSource.REQUEST_PROVIDED,
                        prefStatus, List.of(), restrictions,
                        restrictions.isEmpty() ? ValueSource.UNKNOWN : ValueSource.REQUEST_PROVIDED),
                new GoalSection(SectionAvailability.AVAILABLE, UUID.randomUUID(), 1, "ACTIVE", "Fat Loss", "OK"),
                new BodyMetricsSection(SectionAvailability.UNAVAILABLE, null, null, List.of(), null, "UNCLASSIFIED",
                        null, List.of(), List.of(), List.of(), List.of(), null, "NONE"),
                new TrainingContinuitySection(SectionAvailability.AVAILABLE, "UNKNOWN_HISTORY", null, null, null,
                        0, 0, 0, 0, null, List.of(), null, "OK"),
                List.of(), List.of(), List.of(), Map.of("nutritionGoalVersion", 1L), Map.of(),
                WorkflowNutritionContextBuilder.CONSISTENCY_NOTE, now
        );
    }

    @Test
    void preProviderGuardsBlockDisabledMissingTargetOutOfWindowTargetUnknownAllergiesAndUnknownPriorTokenUsage() {
        NutritionCatalogMealPort catalog = mock(NutritionCatalogMealPort.class);
        CatalogFoodSummary chicken = new CatalogFoodSummary(
                UUID.randomUUID(), 171077L, "Chicken breast, raw", "PUBLISHED", 1L, UUID.randomUUID(), 1,
                new BigDecimal("120"), new BigDecimal("22.5"), BigDecimal.ZERO, new BigDecimal("2.6"),
                "USDA-v1", "https://fdc.nal.usda.gov/food-details/171077/nutrients", List.of());
        when(catalog.listPublishedFoods(anyInt())).thenReturn(List.of(chicken));
        AiServiceProperties props = new AiServiceProperties(true, "simulated", "http://127.0.0.1:9", "k", 1000, 1000);

        NutritionMealPlanService disabled = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog), props, false);
        assertThat(disabled.proposeAndCompute(
                envelope(SectionAvailability.AVAILABLE, AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), LocalDate.of(2026, 12, 9), 7),
                new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime())).status())
                .isEqualTo("FEATURE_DISABLED");

        NutritionMealPlanService enabled = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog), props, true);
        var noTarget = enabled.proposeAndCompute(
                envelope(SectionAvailability.UNAVAILABLE, AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), LocalDate.of(2026, 12, 9), 7),
                new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
        assertThat(noTarget.status()).isEqualTo("NEEDS_INPUT");
        assertThat(noTarget.validationStatus()).isEqualTo("INPUT_UNKNOWN");
        assertThat(noTarget.reasonCode()).isEqualTo("WF_MISSING_NUTRITION_TARGET");
        assertThat(noTarget.providerAttempts()).isZero();
        assertThat(noTarget.tokensComplete()).isFalse();

        // Target effective window [2026-12-01, 2026-12-10) does not overlap requested [2026-12-15, 2026-12-18)
        var outOfWindowTarget = enabled.proposeAndCompute(
                envelopeWithTargetsAndRestrictions(
                        SectionAvailability.AVAILABLE, "ACTIVE",
                        LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 10),
                        List.of(new NutritionTargetSummary("B07_ENERGY_KCAL", "B07_KCAL", "DEFAULT", new BigDecimal("2000"))),
                        AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), List.of(),
                        LocalDate.of(2026, 12, 15), 3),
                new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
        assertThat(outOfWindowTarget.status()).isEqualTo("NEEDS_INPUT");
        assertThat(outOfWindowTarget.reasonCode()).isEqualTo("WF_MISSING_NUTRITION_TARGET");
        assertThat(outOfWindowTarget.providerAttempts()).isZero();

        var unknownAllergy = enabled.proposeAndCompute(
                envelope(SectionAvailability.AVAILABLE, AllergyStatus.UNKNOWN, List.of(), LocalDate.of(2026, 12, 9), 7),
                new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
        assertThat(unknownAllergy.status()).isEqualTo("NEEDS_INPUT");
        assertThat(unknownAllergy.validationStatus()).isEqualTo("INPUT_UNKNOWN");
        assertThat(unknownAllergy.reasonCode()).isEqualTo("WF_UNKNOWN_ALLERGIES");
        assertThat(unknownAllergy.providerAttempts()).isZero();

        // Prior provider call in same operation had unknown token usage -> never assume 0 tokens
        WorkflowOperationBudget unknownUsageBudget = new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime());
        unknownUsageBudget.recordModelUsage(1, 0, 0, 0, 1, 0, null, null, null);
        var blockedByUnknownUsage = enabled.proposeAndCompute(
                envelope(SectionAvailability.AVAILABLE, AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), LocalDate.of(2026, 12, 9), 7),
                unknownUsageBudget);
        assertThat(blockedByUnknownUsage.status()).isEqualTo("BUDGET_EXCEEDED");
        assertThat(blockedByUnknownUsage.reasonCode()).isEqualTo("WF_INSUFFICIENT_TOKEN_BUDGET");
        assertThat(blockedByUnknownUsage.providerAttempts()).isZero();
    }

    @Test
    void computesFoodDbNutrientsDeterministicallyAndFlagsPrepMismatchAllergenMissingNutrientAndCrossMonth() throws Exception {
        UUID chickenId = UUID.randomUUID();
        UUID peanutId = UUID.randomUUID();
        CatalogFoodSummary chicken = new CatalogFoodSummary(
                chickenId, 171077L, "Chicken breast, raw", "PUBLISHED", 1L, UUID.randomUUID(), 1,
                new BigDecimal("120"), new BigDecimal("22.5"), BigDecimal.ZERO, new BigDecimal("2.6"),
                "USDA-v1", "https://fdc.nal.usda.gov/food-details/171077/nutrients", List.of());
        CatalogFoodSummary peanut = new CatalogFoodSummary(
                peanutId, 172470L, "Peanut butter, smooth", "PUBLISHED", 1L, UUID.randomUUID(), 1,
                null, new BigDecimal("25"), new BigDecimal("20"), new BigDecimal("50"),
                "USDA-v1", "https://fdc.nal.usda.gov/food-details/172470/nutrients", List.of());

        NutritionCatalogMealPort catalog = mock(NutritionCatalogMealPort.class);
        when(catalog.listPublishedFoods(anyInt())).thenReturn(List.of(chicken, peanut));
        when(catalog.calculateForFood(eq(chickenId), any(), eq("GRAM"), any()))
                .thenReturn(new CatalogCalculationResult(
                        CalculationStatus.COMPUTED, chicken, new BigDecimal("150"),
                        new BigDecimal("180.004"), new BigDecimal("33.75"), BigDecimal.ZERO, new BigDecimal("3.90"),
                        List.of(), "OK"));
        when(catalog.calculateForFood(eq(peanutId), any(), eq("GRAM"), any()))
                .thenReturn(new CatalogCalculationResult(
                        CalculationStatus.MISSING_NUTRIENT, peanut, new BigDecimal("30"),
                        null, new BigDecimal("7.5"), new BigDecimal("6"), new BigDecimal("15"),
                        List.of("CALORIES"), "MISSING_CATALOG_NUTRIENT"));

        AtomicReference<String> mode = new AtomicReference<>("VALID_31_DAYS");
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/internal/v1/workflows/nutrition-meal-plan/propose", ex -> {
            Map<String, Object> resp;
            if ("VALID_31_DAYS".equals(mode.get())) {
                List<Map<String, Object>> days = new ArrayList<>();
                LocalDate start = LocalDate.of(2026, 12, 28);
                for (int i = 0; i < 31; i++) {
                    days.add(Map.of(
                            "date", start.plusDays(i).toString(),
                            "dayType", "DEFAULT",
                            "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH",
                                    "title", "Bữa trưa",
                                    "items", List.of(Map.of(
                                            "sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", "Chicken breast, raw",
                                            "quantity", 150, "basis", "GRAM", "preparationState", "RAW"))
                            ))
                    ));
                }
                resp = Map.of("status", "PROPOSED", "providerSource", "SIMULATED", "days", days, "summary", "31-day plan",
                        "usage", Map.of("modelCalls", 0, "providerAttempts", 0, "retryCount", 0, "tokensComplete", false));
            } else {
                resp = Map.of("status", "PROPOSED", "providerSource", "OPENAI", "summary", "Conflict plan",
                        "days", List.of(Map.of(
                                "date", "2026-12-09", "dayType", "DEFAULT",
                                "meals", List.of(Map.of(
                                        "mealSlot", "LUNCH", "title", "Test",
                                        "items", List.of(
                                                Map.of("sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", "Chicken breast, raw",
                                                        "quantity", 150, "basis", "GRAM", "preparationState", "COOKED"),
                                                Map.of("sequenceNumber", 2, "catalogKey", "food-2", "foodNameQuery", "Peanut butter, smooth",
                                                        "quantity", 30, "basis", "GRAM", "preparationState", "UNSPECIFIED")
                                        )
                                ))
                        )),
                        "usage", Map.of("modelCalls", 1, "providerAttempts", 1, "retryCount", 0,
                                "inputTokens", 120, "outputTokens", 200, "totalTokens", 320, "tokensComplete", true));
            }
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
            NutritionMealPlanService service = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog), props, true);

            // 1. Cross-month 31 days computed deterministically with HALF_UP rounding and explicit no allergies
            var ok31 = service.proposeAndCompute(
                    envelope(SectionAvailability.AVAILABLE, AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), LocalDate.of(2026, 12, 28), 31),
                    new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            assertThat(ok31.status()).isEqualTo("VALIDATED_READY");
            assertThat(ok31.validationStatus()).isEqualTo("VALIDATED");
            assertThat(ok31.totalsComplete()).isTrue();
            assertThat(ok31.fullyValidated()).isTrue();
            assertThat(ok31.daysByIsoDate()).hasSize(31);
            @SuppressWarnings("unchecked")
            Map<String, Object> day1 = (Map<String, Object>) ok31.daysByIsoDate().get("2026-12-28");
            assertThat(day1.get("totalsComplete")).isEqualTo(true);
            @SuppressWarnings("unchecked")
            Map<String, Object> totals = (Map<String, Object>) day1.get("totals");
            assertThat((BigDecimal) totals.get("energyKcal")).isEqualByComparingTo("180.00");

            // 2. Prep mismatch (COOKED vs raw) + Allergen conflict (PEANUT) + Missing nutrient (CALORIES) -> NEEDS_USER_REVIEW / CONFLICT_DETECTED, totalsComplete=false
            mode.set("ISSUES");
            var issues = service.proposeAndCompute(
                    envelope(SectionAvailability.AVAILABLE, AllergyStatus.DECLARED, List.of("PEANUT"), LocalDate.of(2026, 12, 9), 1),
                    new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            assertThat(issues.status()).isEqualTo("NEEDS_USER_REVIEW");
            assertThat(issues.validationStatus()).isEqualTo("CONFLICT_DETECTED");
            assertThat(issues.totalsComplete()).isFalse();
            assertThat(issues.fullyValidated()).isFalse();
            assertThat(issues.unresolvedItems()).hasSize(1);
            assertThat(issues.findings().stream().map(f -> f.get("reasonCode")))
                    .contains("PREPARATION_STATE_MISMATCH", "ALLERGEN_CONFLICT", "MISSING_NUTRIENT");
            @SuppressWarnings("unchecked")
            Map<String, Object> badDay = (Map<String, Object>) issues.daysByIsoDate().get("2026-12-09");
            assertThat(badDay.get("totalsComplete")).isEqualTo(false);
            assertThat(badDay.get("totals")).isNull();
        } finally {
            server.stop(0);
        }
    }

    @Test
    void distinguishesCompleteNutrientCalculationFromUnverifiedAllergenAndRestrictionEvidence() throws Exception {
        UUID chickenId = UUID.randomUUID();
        CatalogFoodSummary chicken = new CatalogFoodSummary(
                chickenId, 171077L, "Chicken breast, raw", "PUBLISHED", 1L, UUID.randomUUID(), 1,
                new BigDecimal("120"), new BigDecimal("22.5"), BigDecimal.ZERO, new BigDecimal("2.6"),
                "USDA-v1", "https://fdc.nal.usda.gov/food-details/171077/nutrients", List.of());

        NutritionCatalogMealPort catalog = mock(NutritionCatalogMealPort.class);
        when(catalog.listPublishedFoods(anyInt())).thenReturn(List.of(chicken));
        when(catalog.calculateForFood(eq(chickenId), any(), eq("GRAM"), any()))
                .thenReturn(new CatalogCalculationResult(
                        CalculationStatus.COMPUTED, chicken, new BigDecimal("200"),
                        new BigDecimal("240.00"), new BigDecimal("45.00"), BigDecimal.ZERO, new BigDecimal("5.20"),
                        List.of(), "OK"));

        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/internal/v1/workflows/nutrition-meal-plan/propose", ex -> {
            Map<String, Object> resp = Map.of(
                    "status", "PROPOSED",
                    "providerSource", "SIMULATED",
                    "summary", "1-day chicken plan",
                    "days", List.of(Map.of(
                            "date", "2026-12-09",
                            "dayType", "DEFAULT",
                            "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH",
                                    "title", "Bữa trưa",
                                    "items", List.of(Map.of(
                                            "sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", "Chicken breast, raw",
                                            "quantity", 200, "basis", "GRAM", "preparationState", "RAW"))
                            ))
                    )),
                    "usage", Map.of("modelCalls", 0, "providerAttempts", 0, "retryCount", 0, "tokensComplete", false)
            );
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
            NutritionMealPlanService service = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog), props, true);

            // Student has Milk allergy + Pork restriction; "Chicken breast, raw" has no keyword hit,
            // AND Food DB lacks structured ingredient/allergen evidence -> totalsComplete=true, yet status=UNVERIFIED (never VALIDATED_READY)
            var unverifiedOutcome = service.proposeAndCompute(
                    envelopeWithTargetsAndRestrictions(
                            SectionAvailability.AVAILABLE, "ACTIVE",
                            LocalDate.of(2026, 12, 1), null,
                            List.of(new NutritionTargetSummary("B07_ENERGY_KCAL", "B07_KCAL", "DEFAULT", new BigDecimal("2000"))),
                            AllergyStatus.DECLARED, List.of("Milk"), List.of("Pork"),
                            LocalDate.of(2026, 12, 9), 1),
                    new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));

            assertThat(unverifiedOutcome.totalsComplete()).isTrue();
            assertThat(unverifiedOutcome.status()).isEqualTo("UNVERIFIED");
            assertThat(unverifiedOutcome.validationStatus()).isEqualTo("UNVERIFIED");
            assertThat(unverifiedOutcome.fullyValidated()).isFalse();
            assertThat(unverifiedOutcome.findings())
                    .anySatisfy(f -> {
                        assertThat(f.get("reasonCode")).isEqualTo("ALLERGEN_INGREDIENT_EVIDENCE_LIMITED");
                        assertThat(f.get("severity")).isEqualTo("UNVERIFIED");
                        assertThat(f.get("genericUserConfirmationAllowed")).isEqualTo(false);
                    })
                    .anySatisfy(f -> {
                        assertThat(f.get("reasonCode")).isEqualTo("FOOD_RESTRICTION_EVIDENCE_LIMITED");
                        assertThat(f.get("severity")).isEqualTo("UNVERIFIED");
                        assertThat(f.get("genericUserConfirmationAllowed")).isEqualTo(false);
                    });

            @SuppressWarnings("unchecked")
            Map<String, Object> day = (Map<String, Object>) unverifiedOutcome.daysByIsoDate().get("2026-12-09");
            assertThat(day.get("totalsComplete")).isEqualTo(true);
            assertThat(day.get("validationStatus")).isEqualTo("UNVERIFIED");
            assertThat(day.get("fullyValidated")).isEqualTo(false);
            @SuppressWarnings("unchecked")
            Map<String, Object> totals = (Map<String, Object>) day.get("totals");
            assertThat((BigDecimal) totals.get("energyKcal")).isEqualByComparingTo("240.00");
            assertThat((BigDecimal) totals.get("proteinG")).isEqualByComparingTo("45.00");

            @SuppressWarnings("unchecked")
            List<Map<String, Object>> meals = (List<Map<String, Object>>) day.get("meals");
            @SuppressWarnings("unchecked")
            List<Map<String, Object>> items = (List<Map<String, Object>>) meals.getFirst().get("items");
            assertThat(items.getFirst().get("allergenVerificationStatus")).isEqualTo("UNVERIFIED");
            assertThat(items.getFirst().get("restrictionVerificationStatus")).isEqualTo("UNVERIFIED");
        } finally {
            server.stop(0);
        }
    }

    @Test
    @SuppressWarnings("unchecked")
    void targetComparisonChecksMacrosZeroVsMissingTargetUnitCompatibilityScheduleDayTypeAndVersionTransition() throws Exception {
        UUID riceChickenId = UUID.randomUUID();
        CatalogFoodSummary food = new CatalogFoodSummary(
                riceChickenId, 171077L, "Balanced meal, cooked", "PUBLISHED", 1L, UUID.randomUUID(), 1,
                new BigDecimal("200"), new BigDecimal("10"), new BigDecimal("25"), new BigDecimal("1.5"),
                "USDA-v1", "https://fdc.nal.usda.gov/food-details/171077/nutrients", List.of());

        NutritionCatalogMealPort catalog = mock(NutritionCatalogMealPort.class);
        when(catalog.listPublishedFoods(anyInt())).thenReturn(List.of(food));
        // 1000g -> 2000 kcal, 100g protein, 250g carb, 15g fat
        when(catalog.calculateForFood(eq(riceChickenId), any(), eq("GRAM"), any()))
                .thenReturn(new CatalogCalculationResult(
                        CalculationStatus.COMPUTED, food, new BigDecimal("1000"),
                        new BigDecimal("2000.00"), new BigDecimal("100.00"), new BigDecimal("250.00"), new BigDecimal("15.00"),
                        List.of(), "OK"));

        LocalDate d1 = LocalDate.of(2026, 12, 10); // Verified TRAINING_DAY on v1 (kcal=2500, protein=160, fat=0, carb MISSING)
        LocalDate d2 = LocalDate.of(2026, 12, 11); // Verified REST_DAY on v1 (kcal=2000, protein=140, fat=0, carb MISSING); LLM falsely claims TRAINING_DAY!
        LocalDate d3 = LocalDate.of(2026, 12, 12); // Verified DEFAULT on v2 (kcal=2100, protein incompatible unit PERCENT)

        UUID goalId = UUID.randomUUID();
        UUID v1Id = UUID.randomUUID();
        UUID v2Id = UUID.randomUUID();
        AtomicReference<Optional<Map<LocalDate, ResolvedDailyTargetContext>>> resolvedRangeRef = new AtomicReference<>(Optional.empty());
        when(catalog.resolveDailyTargetsForRange(any(), any(), any(), any(), any()))
                .thenAnswer(inv -> resolvedRangeRef.get());

        AtomicReference<String> llmDay2Type = new AtomicReference<>("TRAINING_DAY");
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/internal/v1/workflows/nutrition-meal-plan/propose", ex -> {
            Map<String, Object> resp = Map.of(
                    "status", "PROPOSED",
                    "providerSource", "OPENAI",
                    "summary", "3-day target comparison test",
                    "days", List.of(
                            Map.of("date", d1.toString(), "dayType", "DEFAULT", "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH", "title", "M1", "items", List.of(Map.of(
                                            "sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", food.name(),
                                            "quantity", 1000, "basis", "GRAM", "preparationState", "COOKED"))))),
                            Map.of("date", d2.toString(), "dayType", llmDay2Type.get(), "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH", "title", "M2", "items", List.of(Map.of(
                                            "sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", food.name(),
                                            "quantity", 1000, "basis", "GRAM", "preparationState", "COOKED"))))),
                            Map.of("date", d3.toString(), "dayType", "DEFAULT", "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH", "title", "M3", "items", List.of(Map.of(
                                            "sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", food.name(),
                                            "quantity", 1000, "basis", "GRAM", "preparationState", "COOKED")))))
                    ),
                    "usage", Map.of("modelCalls", 1, "providerAttempts", 1, "retryCount", 0,
                            "inputTokens", 150, "outputTokens", 220, "totalTokens", 370, "tokensComplete", true)
            );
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
                    true, "http", "http://127.0.0.1:" + server.getAddress().getPort(), "test-key", 2000, 5000);
            NutritionMealPlanService service = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog), props, true);

            // Part A: No schedule context available, and LLM declares TRAINING_DAY on d2 -> never trusted, marked UNVERIFIED
            var noScheduleEnv = envelopeWithTargetsAndRestrictions(
                    SectionAvailability.AVAILABLE, "ACTIVE", LocalDate.of(2026, 12, 1), null,
                    List.of(
                            new NutritionTargetSummary("B07_ENERGY_KCAL", "B07_KCAL", "DEFAULT", new BigDecimal("2000")),
                            new NutritionTargetSummary("B07_ENERGY_KCAL", "B07_KCAL", "TRAINING_DAY", new BigDecimal("2600"))
                    ),
                    AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), List.of(), d1, 3);
            var unverifiedDayTypeOutcome = service.proposeAndCompute(
                    noScheduleEnv, new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            assertThat(unverifiedDayTypeOutcome.status()).isEqualTo("UNVERIFIED");
            assertThat(unverifiedDayTypeOutcome.fullyValidated()).isFalse();
            Map<String, Object> d2NoSched = (Map<String, Object>) unverifiedDayTypeOutcome.daysByIsoDate().get(d2.toString());
            assertThat(d2NoSched.get("dayType")).isEqualTo("DEFAULT");
            assertThat(d2NoSched.get("llmDeclaredDayType")).isEqualTo("TRAINING_DAY");
            assertThat(d2NoSched.get("dayTypeVerificationStatus")).isEqualTo("UNVERIFIED_MISSING_SCHEDULE_CONTEXT");
            Map<String, Object> d2NoSchedComp = (Map<String, Object>) d2NoSched.get("targetComparison");
            assertThat((BigDecimal) d2NoSchedComp.get("energyKcalDelta")).isEqualByComparingTo("0.00"); // fell back to 2000 DEFAULT, not 2600 TRAINING_DAY!

            // Part B: Authoritative domain schedule + target version transition (v1 -> v2) + 0 target vs missing target + unit check
            Map<LocalDate, ResolvedDailyTargetContext> portMap = new LinkedHashMap<>();
            portMap.put(d1, new ResolvedDailyTargetContext(
                    d1, true, goalId, v1Id, 1, LocalDate.of(2026, 12, 1), d3, "HALF_OPEN",
                    "TRAINING_DAY", "WORKOUT_SCHEDULE_SIGNAL", true,
                    List.of(
                            new ResolvedDailyTargetNutrient("B07_ENERGY_KCAL", "B07_KCAL", "kcal", "TRAINING_DAY", new BigDecimal("2500"), "DAY_TYPE"),
                            new ResolvedDailyTargetNutrient("B07_PROTEIN_G", "B07_GRAM", "g", "DEFAULT", new BigDecimal("160"), "DEFAULT"),
                            new ResolvedDailyTargetNutrient("B07_FAT_G", "B07_GRAM", "g", "DEFAULT", BigDecimal.ZERO, "DEFAULT")
                    )));
            portMap.put(d2, new ResolvedDailyTargetContext(
                    d2, true, goalId, v1Id, 1, LocalDate.of(2026, 12, 1), d3, "HALF_OPEN",
                    "REST_DAY", "NUTRITION_DAY_TYPE_CHOICE", true,
                    List.of(
                            new ResolvedDailyTargetNutrient("B07_ENERGY_KCAL", "B07_KCAL", "kcal", "REST_DAY", new BigDecimal("2000"), "DAY_TYPE"),
                            new ResolvedDailyTargetNutrient("B07_PROTEIN_G", "B07_GRAM", "g", "REST_DAY", new BigDecimal("140"), "DAY_TYPE"),
                            new ResolvedDailyTargetNutrient("B07_FAT_G", "B07_GRAM", "g", "DEFAULT", BigDecimal.ZERO, "DEFAULT")
                    )));
            portMap.put(d3, new ResolvedDailyTargetContext(
                    d3, true, goalId, v2Id, 2, d3, null, "HALF_OPEN",
                    "DEFAULT", "WORKOUT_SCHEDULE_NO_SESSION_DEFAULT", true,
                    List.of(
                            new ResolvedDailyTargetNutrient("B07_ENERGY_KCAL", "B07_KCAL", "kcal", "DEFAULT", new BigDecimal("2100"), "DEFAULT"),
                            new ResolvedDailyTargetNutrient("B07_PROTEIN_G", "PERCENT", "%", "DEFAULT", new BigDecimal("30"), "DEFAULT")
                    )));
            resolvedRangeRef.set(Optional.of(portMap));

            var verifiedScheduleOutcome = service.proposeAndCompute(
                    noScheduleEnv, new WorkflowOperationBudget(5, 1, 8, 1, 10_000L, System.nanoTime()));
            // d3 has incompatible PERCENT unit for B07_PROTEIN_G -> ACTION_REQUIRED / NEEDS_USER_REVIEW
            assertThat(verifiedScheduleOutcome.status()).isEqualTo("NEEDS_USER_REVIEW");
            assertThat(verifiedScheduleOutcome.validationStatus()).isEqualTo("ACTION_REQUIRED");
            assertThat(verifiedScheduleOutcome.totalsComplete()).isTrue();

            // Check Day 1: upgraded from LLM DEFAULT -> verified TRAINING_DAY (2500 kcal -> delta -500.00)
            Map<String, Object> day1 = (Map<String, Object>) verifiedScheduleOutcome.daysByIsoDate().get(d1.toString());
            assertThat(day1.get("dayType")).isEqualTo("TRAINING_DAY");
            Map<String, Object> comp1 = (Map<String, Object>) day1.get("targetComparison");
            assertThat(comp1.get("targetVersionNumber")).isEqualTo(1);
            assertThat((BigDecimal) comp1.get("energyKcalDelta")).isEqualByComparingTo("-500.00");
            assertThat((BigDecimal) comp1.get("proteinGDelta")).isEqualByComparingTo("-60.00");
            assertThat(comp1.get("carbohydrateGDelta")).isNull();
            assertThat((BigDecimal) comp1.get("fatGDelta")).isEqualByComparingTo("15.00");

            // Check Day 2: LLM lied TRAINING_DAY, overridden by REST_DAY (kcal exact 2000 -> delta 0.00, protein off -40.00, carb MISSING, fat target=0 -> delta +15.00, targetMet=null)
            Map<String, Object> day2 = (Map<String, Object>) verifiedScheduleOutcome.daysByIsoDate().get(d2.toString());
            assertThat(day2.get("dayType")).isEqualTo("REST_DAY");
            assertThat(day2.get("dayTypeVerificationStatus")).isEqualTo("OVERRIDDEN_BY_DOMAIN_CONTEXT");
            Map<String, Object> comp2 = (Map<String, Object>) day2.get("targetComparison");
            assertThat(comp2.get("targetMet")).isNull();
            assertThat(comp2.get("toleranceRuleStatus")).isEqualTo("NO_APPROVED_TOLERANCE");
            assertThat(comp2.get("overallStatus")).isEqualTo("PARTIAL_TARGETS_DELTA_COMPUTED_UNRATED");
            Map<String, Object> nutrients2 = (Map<String, Object>) comp2.get("nutrients");

            Map<String, Object> kcal2 = (Map<String, Object>) nutrients2.get("B07_ENERGY_KCAL");
            assertThat((BigDecimal) kcal2.get("measuredTotal")).isEqualByComparingTo("2000.00");
            assertThat((BigDecimal) kcal2.get("targetAmount")).isEqualByComparingTo("2000.00");
            assertThat((BigDecimal) kcal2.get("delta")).isEqualByComparingTo("0.00");
            assertThat(kcal2.get("targetMet")).isNull();
            assertThat(kcal2.get("status")).isEqualTo("DELTA_COMPUTED_UNRATED");

            Map<String, Object> prot2 = (Map<String, Object>) nutrients2.get("B07_PROTEIN_G");
            assertThat((BigDecimal) prot2.get("measuredTotal")).isEqualByComparingTo("100.00");
            assertThat((BigDecimal) prot2.get("targetAmount")).isEqualByComparingTo("140.00");
            assertThat((BigDecimal) prot2.get("delta")).isEqualByComparingTo("-40.00");
            assertThat(prot2.get("status")).isEqualTo("DELTA_COMPUTED_UNRATED");

            Map<String, Object> carb2 = (Map<String, Object>) nutrients2.get("B07_CARBOHYDRATE_G");
            assertThat(carb2.get("targetPresent")).isEqualTo(false);
            assertThat(carb2.get("targetAmount")).isNull();
            assertThat(carb2.get("delta")).isNull();
            assertThat(carb2.get("status")).isEqualTo("TARGET_MISSING");

            Map<String, Object> fat2 = (Map<String, Object>) nutrients2.get("B07_FAT_G");
            assertThat(fat2.get("targetPresent")).isEqualTo(true);
            assertThat((BigDecimal) fat2.get("targetAmount")).isEqualByComparingTo("0.00");
            assertThat((BigDecimal) fat2.get("delta")).isEqualByComparingTo("15.00");
            assertThat(fat2.get("status")).isEqualTo("DELTA_COMPUTED_UNRATED");

            // Check Day 3: switched to Target Version 2 (2100 kcal) and rejected incompatible PERCENT unit for protein
            Map<String, Object> day3 = (Map<String, Object>) verifiedScheduleOutcome.daysByIsoDate().get(d3.toString());
            Map<String, Object> comp3 = (Map<String, Object>) day3.get("targetComparison");
            assertThat(comp3.get("targetVersionNumber")).isEqualTo(2);
            assertThat((BigDecimal) comp3.get("energyKcalDelta")).isEqualByComparingTo("-100.00");
            Map<String, Object> nutrients3 = (Map<String, Object>) comp3.get("nutrients");
            Map<String, Object> prot3 = (Map<String, Object>) nutrients3.get("B07_PROTEIN_G");
            assertThat(prot3.get("unitCompatible")).isEqualTo(false);
            assertThat(prot3.get("delta")).isNull();
            assertThat(prot3.get("status")).isEqualTo("UNIT_INCOMPATIBLE");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void rejectsProviderResponseArrivingAfterTotalDeadlineOnSpringSide() throws Exception {
        UUID chickenId = UUID.randomUUID();
        CatalogFoodSummary chicken = new CatalogFoodSummary(
                chickenId, 171077L, "Chicken breast, raw", "PUBLISHED", 1L, UUID.randomUUID(), 1,
                new BigDecimal("120"), new BigDecimal("22.5"), BigDecimal.ZERO, new BigDecimal("2.6"),
                "USDA-v1", "https://fdc.nal.usda.gov/food-details/171077/nutrients", List.of());

        NutritionCatalogMealPort catalog = mock(NutritionCatalogMealPort.class);
        when(catalog.listPublishedFoods(anyInt())).thenReturn(List.of(chicken));

        AtomicInteger serverHits = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/internal/v1/workflows/nutrition-meal-plan/propose", ex -> {
            serverHits.incrementAndGet();
            try {
                Thread.sleep(160L);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
            }
            Map<String, Object> resp = Map.of(
                    "status", "PROPOSED",
                    "providerSource", "OPENAI",
                    "summary", "Late response",
                    "days", List.of(Map.of(
                            "date", "2026-12-09",
                            "dayType", "DEFAULT",
                            "meals", List.of(Map.of(
                                    "mealSlot", "LUNCH", "title", "Bữa trưa",
                                    "items", List.of(Map.of(
                                            "sequenceNumber", 1, "catalogKey", "food-1", "foodNameQuery", "Chicken breast, raw",
                                            "quantity", 150, "basis", "GRAM", "preparationState", "RAW"))
                            ))
                    )),
                    "usage", Map.of("modelCalls", 1, "providerAttempts", 1, "retryCount", 0,
                            "inputTokens", 100, "outputTokens", 150, "totalTokens", 250, "tokensComplete", true)
            );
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
                    true, "http", "http://127.0.0.1:" + server.getAddress().getPort(), "test-key", 1000, 1000);
            NutritionMealPlanService service = new NutritionMealPlanService(providerOf(NutritionCatalogMealPort.class, catalog), props, true);

            // Total budget deadline = 70ms, server takes 160ms -> either bounded readTimeout aborts or post-call deadline check discards PROPOSED
            WorkflowOperationBudget tightBudget = new WorkflowOperationBudget(5, 1, 8, 1, 70L, System.nanoTime());
            var lateOutcome = service.proposeAndCompute(
                    envelope(SectionAvailability.AVAILABLE, AllergyStatus.NONE_DECLARED_EXPLICITLY, List.of(), LocalDate.of(2026, 12, 9), 1),
                    tightBudget);

            assertThat(lateOutcome.status()).isEqualTo("PROVIDER_ERROR");
            assertThat(lateOutcome.reasonCode()).isEqualTo("WF_PROVIDER_TIMEOUT");
            assertThat(lateOutcome.daysByIsoDate()).isEmpty();
            assertThat(lateOutcome.fullyValidated()).isFalse();
            assertThat(lateOutcome.providerAttempts()).isEqualTo(1);
        } finally {
            server.stop(0);
        }
    }
}
