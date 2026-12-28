package com.fitnesscoaching.platform.modules.nutrition;

import com.fitnesscoaching.platform.modules.measurement.application.port.in.MeasurementUnitReferenceQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.List;

/** Reference labels for previously recorded goals. No command or decision surface. */
@Service
public class NutritionStrategyService {
    private final JdbcTemplate jdbc;
    private final MeasurementUnitReferenceQuery units;

    public NutritionStrategyService(JdbcTemplate jdbc, MeasurementUnitReferenceQuery units) {
        this.jdbc = jdbc;
        this.units = units;
    }

    public record GoalType(int id, String code, String name) {}
    public record TargetNutrient(int id, String code, String name, int defaultUnitId,
                                 String unitCode, String unitSymbol, String dimension) {}

    @Transactional(readOnly = true)
    public List<GoalType> goalTypes() {
        return jdbc.query("""
                SELECT id,code,name FROM fitness.nutrition_goal_types WHERE is_active ORDER BY id
                """, (rs, n) -> new GoalType(rs.getInt(1), rs.getString(2), rs.getString(3)));
    }

    @Transactional(readOnly = true)
    public List<TargetNutrient> targetNutrients() {
        record NutrientRow(int id, String code, String name, short unitId) {}
        List<NutrientRow> rows = jdbc.query("""
                SELECT id,code,name,default_unit_id FROM fitness.nutrients
                ORDER BY id
                """, (rs, n) -> new NutrientRow(rs.getInt(1), rs.getString(2),
                rs.getString(3), rs.getShort(4)));
        var references = units.resolveAll(rows.stream().map(NutrientRow::unitId).toList());
        return rows.stream().filter(row -> references.containsKey(row.unitId()))
                .map(row -> {
                    var unit = references.get(row.unitId());
                    return new TargetNutrient(row.id(), row.code(), row.name(), row.unitId(),
                            unit.code(), unit.symbol(), unit.dimension());
                }).toList();
    }

}
