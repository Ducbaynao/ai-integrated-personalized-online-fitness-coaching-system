package com.fitnesscoaching.platform.modules.nutrition;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

/** Owner-only historical intake for the energy chart. */
@Service
public class NutritionBasicService {
    private static final List<String> NUTRIENTS = List.of("B07_ENERGY_KCAL", "B07_PROTEIN_G",
            "B07_CARBOHYDRATE_G", "B07_FAT_G");
    private final JdbcTemplate jdbc;
    private final NutritionStrategyCommands commands;

    public NutritionBasicService(JdbcTemplate jdbc, NutritionStrategyCommands commands) {
        this.jdbc = jdbc;
        this.commands = commands;
    }

    public record Nutrient(String code, BigDecimal total, BigDecimal knownSubtotal,
                           int knownItems, int unknownItems) {}
    public record Item(UUID id, UUID mealId, String kind, String name, UUID privateFoodId,
                       BigDecimal servings, String servingLabel, Instant consumedAt, long version,
                       boolean removed, List<Nutrient> nutrients,
                       UUID catalogRevisionId, UUID catalogPortionId, String quantityBasis, BigDecimal gramWeight) {}
    public record Day(UUID studentId, LocalDate date, String timezone, String completeness,
                      long version, boolean noIntakeConfirmed, List<Nutrient> nutrients,
                      List<Item> items) {}

    @Transactional(readOnly = true)
    public Day readMine(UUID actor, LocalDate day, String timezone) {
        commands.requireStudent(actor);
        zone(timezone);
        return readDay(actor, day, timezone);
    }

    private Day readDay(UUID student, LocalDate day, String timezone) {
        List<DayState> states = jdbc.query("""
                SELECT timezone,completeness,day_version,no_intake_confirmed
                FROM fitness.daily_nutrition_log_status WHERE student_id=? AND log_date=?
                """, (rs, n) -> new DayState(rs.getString(1), rs.getString(2), rs.getLong(3),
                rs.getBoolean(4)), student, day);
        if (!states.isEmpty() && states.getFirst().timezone() != null
                && !timezone.equals(states.getFirst().timezone()))
            throw fail("NUTRITION_TIMEZONE_CONFLICT", 409);
        var state = states.isEmpty() ? new DayState(timezone, "NOT_LOGGED", 0, false) : states.getFirst();
        Instant start = day.atStartOfDay(zone(timezone)).toInstant();
        Instant end = day.plusDays(1).atStartOfDay(zone(timezone)).toInstant();
        List<Item> items = jdbc.query("""
                SELECT i.id,i.meal_id,i.entry_kind,i.food_name_snapshot,i.private_food_id,i.quantity,
                  i.serving_label_snapshot,m.consumed_at,i.item_version,i.deleted_at,
                  i.nutrition_catalog_revision_id,i.nutrition_catalog_portion_id,i.quantity_basis,i.gram_weight
                FROM fitness.meals m JOIN fitness.food_log_items i ON i.meal_id=m.id
                WHERE m.student_id=? AND (m.log_date=? OR (m.log_date IS NULL
                    AND m.consumed_at>=? AND m.consumed_at<?))
                  AND m.deleted_at IS NULL AND i.deleted_at IS NULL
                ORDER BY m.consumed_at,i.id
                """, (rs, n) -> new Item((UUID) rs.getObject(1), (UUID) rs.getObject(2), rs.getString(3),
                rs.getString(4), (UUID) rs.getObject(5), rs.getBigDecimal(6), rs.getString(7),
                rs.getTimestamp(8).toInstant(), rs.getLong(9), rs.getTimestamp(10) != null,
                itemNutrients((UUID) rs.getObject(1)), (UUID) rs.getObject(11),
                (UUID) rs.getObject(12), rs.getString(13), rs.getBigDecimal(14)), student, day,
                java.sql.Timestamp.from(start), java.sql.Timestamp.from(end));
        List<Nutrient> nutrients = jdbc.query("""
                SELECT n.code,s.consumed_amount,s.known_subtotal,
                  (SELECT count(*) FROM fitness.food_log_items i JOIN fitness.meals m ON m.id=i.meal_id
                     WHERE m.student_id=? AND (m.log_date=? OR (m.log_date IS NULL
                       AND m.consumed_at>=? AND m.consumed_at<?)) AND i.deleted_at IS NULL)-s.unknown_item_count,
                  s.unknown_item_count
                FROM fitness.daily_nutrition_summaries s JOIN fitness.nutrients n ON n.id=s.nutrient_id
                WHERE s.student_id=? AND s.summary_date=? AND n.code LIKE 'B07_%' ORDER BY n.id
                """, (rs, n) -> new Nutrient(rs.getString(1), rs.getBigDecimal(2), rs.getBigDecimal(3),
                rs.getInt(4), rs.getInt(5)), student, day,
                java.sql.Timestamp.from(start), java.sql.Timestamp.from(end), student, day);
        if (nutrients.isEmpty()) nutrients = NUTRIENTS.stream()
                .map(code -> new Nutrient(code, null, null, 0, items.size())).toList();
        return new Day(student, day, state.timezone(), state.completeness(), state.version(),
                state.noIntakeConfirmed(), nutrients, items);
    }

    private List<Nutrient> itemNutrients(UUID itemId) {
        return jdbc.query("""
                SELECT n.code,fn.amount FROM fitness.food_log_item_nutrients fn
                JOIN fitness.nutrients n ON n.id=fn.nutrient_id WHERE fn.food_log_item_id=? ORDER BY n.id
                """, (rs, n) -> new Nutrient(rs.getString(1), rs.getBigDecimal(2),
                rs.getBigDecimal(2), 1, 0), itemId);
    }
    private static ZoneId zone(String timezone) {
        if (timezone == null || timezone.length() > 64 || !ZoneId.getAvailableZoneIds().contains(timezone))
            throw fail("VALIDATION_FAILED", 400);
        return ZoneId.of(timezone);
    }

    private static NutritionFailure fail(String code, int status) { return new NutritionFailure(code, status); }
    private record DayState(String timezone, String completeness, long version, boolean noIntakeConfirmed) {}
}
