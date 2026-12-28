package com.fitnesscoaching.platform;

import com.fitnesscoaching.platform.modules.nutrition.NutritionHistoryFixture;
import com.fitnesscoaching.platform.modules.nutrition.NutritionBasicService;
import com.fitnesscoaching.platform.modules.nutrition.NutritionBasicService.*;
import com.fitnesscoaching.platform.modules.nutrition.NutritionFailure;
import com.fitnesscoaching.platform.modules.nutrition.NutritionCatalogService;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class NutritionBasicIntegrationTest {
    static final PostgreSQLContainer<?> postgres = new PostgreSQLContainer<>(
            DockerImageName.parse("pgvector/pgvector:pg18").asCompatibleSubstituteFor("postgres"))
            .withDatabaseName("nutrition_b07").withUsername("fitness_app").withPassword("testpass123");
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

    @Autowired NutritionBasicService nutrition;
    @Autowired NutritionCatalogService catalog;
    @Autowired JdbcTemplate jdbc;
    @Autowired org.springframework.transaction.support.TransactionTemplate transactions;
    @Autowired MockMvc mvc;
    @Autowired org.springframework.context.ApplicationContext context;
    private static final LocalDate DAY = LocalDate.of(2026, 10, 13);
    private static final Instant AT = Instant.parse("2026-10-13T12:00:00Z");

    @Test void noManualDiaryEndpointsRemain() throws Exception {
        UUID student = student();
        var paths = context.getBean("requestMappingHandlerMapping",
                org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping.class)
                .getHandlerMethods().keySet().stream().flatMap(info -> info.getPatternValues().stream()).toList();
        assertThat(paths).contains("/api/v1/nutrition/days/{day}", "/api/v1/nutrition/catalog/foods")
                .noneMatch(path -> path.contains("/nutrition/food-analyses") || path.contains("/nutrition/strategy"))
                .doesNotContain("/api/v1/nutrition/private-foods", "/api/v1/nutrition/private-foods/{foodId}",
                        "/api/v1/nutrition/days/{day}/items", "/api/v1/nutrition/days/{day}/catalog-items",
                        "/api/v1/nutrition/items/{itemId}/correct", "/api/v1/nutrition/items/{itemId}/corrections",
                        "/api/v1/nutrition/days/{day}/confirm", "/api/v1/students/{studentId}/nutrition/days/{day}");
        mvc.perform(post("/api/v1/nutrition/days/{day}/items", DAY)
                        .contentType("application/json").content("{}")
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isNotFound())
                .andExpect(result -> assertThat(
                        result.getHandler() instanceof org.springframework.web.method.HandlerMethod).isFalse());
        assertThat(nutrition.readMine(student, DAY, "Etc/UTC").items()).isEmpty();
    }

    @Test void chartReadIsOwnerScopedAndDistinguishesUnknownFromZero() throws Exception {
        UUID student = student(), other = student();
        Day empty = nutrition.readMine(student, DAY, "Etc/UTC");
        assertThat(empty.completeness()).isEqualTo("NOT_LOGGED");
        assertThat(nutrient(empty, "B07_ENERGY_KCAL").total()).isNull();
        Day logged = NutritionHistoryFixture.history(jdbc, transactions, nutrition, student, DAY,
                "Private meal", null, BigDecimal.ZERO);
        assertThat(nutrient(logged, "B07_PROTEIN_G").total()).isEqualByComparingTo("0");
        assertThat(nutrition.readMine(other, DAY, "Etc/UTC").items()).isEmpty();
        assertThatThrownBy(() -> nutrition.readMine(student, DAY, "Asia/Bangkok"))
                .isInstanceOf(NutritionFailure.class).extracting("code")
                .isEqualTo("NUTRITION_TIMEZONE_CONFLICT");
        mvc.perform(get("/api/v1/nutrition/days/{day}", DAY).param("timezone", "Etc/UTC")
                        .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].name").value("Private meal"))
                .andExpect(jsonPath("$.nutrients[0].total").value(org.hamcrest.Matchers.nullValue()));
    }

    @Test void legacyMealWithoutTimezoneRemainsVisibleAndMakesNewSummaryUnknown() {
        UUID student = student();
        UUID meal = UUID.randomUUID(), item = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,created_by)
                VALUES (?,?,'OTHER',?,?)
                """, meal, student, java.sql.Timestamp.from(AT), student);
        jdbc.update("""
                INSERT INTO fitness.food_log_items(id,meal_id,food_name_snapshot,quantity,unit_id,entry_source)
                VALUES (?,?,?,1,(SELECT min(id) FROM fitness.measurement_units),'MANUAL')
                """, item, meal, "Historical meal");
        Day legacy = nutrition.readMine(student, DAY, "Etc/UTC");
        assertThat(legacy.items()).extracting(Item::name).contains("Historical meal");
        assertThat(nutrient(legacy, "B07_ENERGY_KCAL").total()).isNull();
        assertThat(nutrient(legacy, "B07_ENERGY_KCAL").unknownItems()).isEqualTo(1);
        Day mixed = NutritionHistoryFixture.history(jdbc, transactions, nutrition, student, DAY,
                "Rice", new BigDecimal("100"), null);
        assertThat(mixed.items()).hasSize(2);
        assertThat(nutrient(mixed, "B07_ENERGY_KCAL").total()).isNull();
        assertThat(nutrient(mixed, "B07_ENERGY_KCAL").knownSubtotal()).isEqualByComparingTo("100");
    }

    @Test void adminCuratedFoundationRevisionAndApprovedConversionFreezeHistoricalActual() throws Exception {
        UUID admin = admin(), student = student();
        var firstRevision = new NutritionCatalogService.RevisionInput("USDA oats",
                new BigDecimal("400"), BigDecimal.ZERO, null, null, "Foundation-2026",
                "https://fdc.nal.usda.gov/food-details/12345/nutrients",
                java.util.List.of(new NutritionCatalogService.PortionInput("cup",
                        new BigDecimal("40"), null, "USDA portion weight", null)));
        var draft = catalog.draft(admin, new NutritionCatalogService.DraftInput(12345,
                "Foundation October 2026", DAY, firstRevision, "catalog-draft-" + admin));
        assertThat(draft.status()).isEqualTo("DRAFT");
        mvc.perform(post("/api/v1/admin/nutrition/catalog/foods")
                .with(jwt().jwt(j -> j.subject(student.toString())))
                .contentType(org.springframework.http.MediaType.APPLICATION_JSON)
                .content("""
                        {"fdcId":23456,"sourceRelease":"Foundation 2026","sourceDate":"2026-10-16",
                         "revision":{"name":"Food","energyKcalPer100g":100,"proteinGPer100g":null,
                           "carbohydrateGPer100g":null,"fatGPer100g":null,"sourceRecordVersion":"v1",
                           "sourceUrl":"https://fdc.nal.usda.gov/food-details/23456/nutrients","portions":[]},
                         "commandKey":"denied-student-catalog"}
                        """))
                .andExpect(status().isForbidden());
        assertThatThrownBy(() -> catalog.detail(draft.id()))
                .isInstanceOf(NutritionFailure.class).extracting("code")
                .isEqualTo("NUTRITION_CATALOG_NOT_FOUND");
        var published = catalog.transition(admin, draft.id(), 0, "PUBLISH", "Reviewed source",
                "catalog-publish-" + admin);
        BigDecimal kcal = NutritionHistoryFixture.energy(published, "1.25", "SERVING", published.portions().getFirst().id());
        assertThat(kcal).isEqualByComparingTo("200");
        NutritionHistoryFixture.history(jdbc, transactions, nutrition, student, DAY, "Oats", kcal, BigDecimal.ZERO);
        assertThatThrownBy(() -> NutritionHistoryFixture.energy(published, "1", "MILLILITRE",
                published.portions().getFirst().id()))
                .isInstanceOf(NutritionFailure.class).extracting("code").isEqualTo("NUTRITION_CONVERSION_UNKNOWN");
        assertThat(NutritionHistoryFixture.energy(published, "25", "GRAM", null)).isEqualByComparingTo("100");
        var nextRevision = new NutritionCatalogService.RevisionInput("USDA oats updated",
                new BigDecimal("500"), BigDecimal.ZERO, null, null, "Foundation-2026-r2",
                firstRevision.sourceUrl(), java.util.List.of(new NutritionCatalogService.PortionInput(
                        "cup", new BigDecimal("40"), new BigDecimal("1.2"),
                        "USDA portion weight", "Separate USDA density evidence")));
        var revised = catalog.revise(admin, published.id(), 1, nextRevision, "catalog-revise-" + admin);
        assertThat(nutrient(nutrition.readMine(student, DAY, "Etc/UTC"), "B07_ENERGY_KCAL").total())
                .isEqualByComparingTo("200");
        assertThat(NutritionHistoryFixture.energy(revised, "100", "MILLILITRE",
                revised.portions().getFirst().id())).isEqualByComparingTo("600");
        mvc.perform(get("/api/v1/nutrition/catalog/foods")
                .with(jwt().jwt(j -> j.subject(student.toString()))))
                .andExpect(status().isOk()).andExpect(jsonPath("$[0].status").value("PUBLISHED"));
        catalog.transition(admin, published.id(), 2, "RETIRE", "Source retired",
                "catalog-retire-" + admin);
        assertThat(catalog.published()).noneMatch(food -> food.id().equals(published.id()));
    }

    private UUID student() {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone)
                VALUES (?,?,'hash','Student','ACTIVE','vi-VN','Etc/UTC')
                """, id, id + "@example.com");
        jdbc.update("INSERT INTO fitness.student_profiles(user_id) VALUES (?)", id);
        jdbc.update("""
                INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at)
                SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code='STUDENT'
                """, id, id);
        return id;
    }
    private UUID admin() {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone)
                VALUES (?,?,'hash','Admin','ACTIVE','vi-VN','Etc/UTC')
                """, id, id + "@example.com");
        jdbc.update("""
                INSERT INTO fitness.user_roles(user_id,role_id,assigned_by,assigned_at)
                SELECT ?,id,?,clock_timestamp() FROM fitness.roles WHERE code='ADMIN'
                """, id, id);
        return id;
    }
    private static Nutrient nutrient(Day day, String code) {
        return day.nutrients().stream().filter(n -> code.equals(n.code())).findFirst().orElseThrow();
    }
}
