package com.fitnesscoaching.platform.modules.nutrition;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

/** Seed retained, pre-retirement food data without reinstating a manual write endpoint. */
public final class NutritionHistoryFixture {
    private NutritionHistoryFixture() {}

    public static NutritionBasicService.Day history(JdbcTemplate jdbc, TransactionTemplate tx,
            NutritionBasicService nutrition, UUID student, LocalDate day, String name,
            BigDecimal kcal, BigDecimal protein) {
        return tx.execute(status -> {
            jdbc.update("""
                    INSERT INTO fitness.daily_nutrition_log_status(student_id,log_date,completeness,timezone)
                    VALUES (?,?,'PARTIAL','Etc/UTC') ON CONFLICT DO NOTHING
                    """, student, day);
            UUID meal = UUID.randomUUID(), item = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO fitness.meals(id,student_id,meal_type,consumed_at,created_by,log_date,timezone)
                    VALUES (?,?,'LUNCH',?,?,?,'Etc/UTC')
                    """, meal, student, Timestamp.from(day.atTime(12,0).toInstant(ZoneOffset.UTC)), student, day);
            jdbc.update("""
                    INSERT INTO fitness.food_log_items(id,meal_id,food_name_snapshot,entry_source,
                            confirmed_by_user,confirmed_at,entry_kind)
                    VALUES (?,?,?,'MANUAL',true,clock_timestamp(),'DESCRIPTION_ONLY')
                    """, item, meal, name);
            nutrient(jdbc, item, "B07_ENERGY_KCAL", kcal);
            nutrient(jdbc, item, "B07_PROTEIN_G", protein);
            jdbc.update("""
                    INSERT INTO fitness.daily_nutrition_summaries(student_id,summary_date,nutrient_id,
                      consumed_amount,known_subtotal,unknown_item_count,unit_id,calculated_at)
                    SELECT ?,?,n.id,CASE WHEN count(*) = count(fn.amount) THEN sum(fn.amount) END,
                           sum(fn.amount),count(*)-count(fn.amount),n.default_unit_id,clock_timestamp()
                    FROM fitness.meals m JOIN fitness.food_log_items i ON i.meal_id=m.id
                    CROSS JOIN fitness.nutrients n
                    LEFT JOIN fitness.food_log_item_nutrients fn ON fn.food_log_item_id=i.id AND fn.nutrient_id=n.id
                    WHERE m.student_id=? AND n.code IN ('B07_ENERGY_KCAL','B07_PROTEIN_G')
                    GROUP BY n.id,n.default_unit_id
                    """, student, day, student);
            return nutrition.readMine(student, day, "Etc/UTC");
        });
    }

    private static void nutrient(JdbcTemplate jdbc, UUID item, String code, BigDecimal amount) {
        if (amount != null) jdbc.update("""
                INSERT INTO fitness.food_log_item_nutrients(food_log_item_id,nutrient_id,amount,unit_id,calculation_source)
                SELECT ?,id,?,default_unit_id,'CATALOG' FROM fitness.nutrients WHERE code=?
                """, item, amount, code);
    }

    public static BigDecimal energy(NutritionCatalogService.Food food, String quantity, String basis, UUID portion) {
        return NutritionCatalogCalculation.calculate(food, new BigDecimal(quantity), basis, portion).nutrients().energyKcal();
    }
}
