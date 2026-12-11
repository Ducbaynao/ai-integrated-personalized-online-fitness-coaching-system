package com.fitnesscoaching.platform.modules.nutrition;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutTrainingDaySignalQuery;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * WF-26 adapter over {@link NutritionCatalogService}, {@link NutritionCatalogCalculation},
 * and read-only per-day Nutrition Target / DayType resolution.
 * Preserves module boundaries and never replaces missing nutrients or unknown conversions with 0.
 */
@Service
public class NutritionCatalogMealQueryService implements NutritionCatalogMealPort {

    private final NutritionCatalogService catalogService;
    private final JdbcTemplate jdbc;
    private final CoachingAuthorityQuery coaching;
    private final UserAccountStatusQuery accountStatusQuery;
    private final WorkoutTrainingDaySignalQuery workouts;

    public NutritionCatalogMealQueryService(NutritionCatalogService catalogService) {
        this(catalogService, null, null, null, null);
    }

    @Autowired
    public NutritionCatalogMealQueryService(
            NutritionCatalogService catalogService,
            JdbcTemplate jdbc,
            CoachingAuthorityQuery coaching,
            UserAccountStatusQuery accountStatusQuery,
            WorkoutTrainingDaySignalQuery workouts
    ) {
        this.catalogService = catalogService;
        this.jdbc = jdbc;
        this.coaching = coaching;
        this.accountStatusQuery = accountStatusQuery;
        this.workouts = workouts;
    }

    @Override
    @Transactional(readOnly = true)
    public List<CatalogFoodSummary> listPublishedFoods(int limit) {
        int safeLimit = Math.max(1, Math.min(limit, 100));
        return catalogService.published().stream()
                .limit(safeLimit)
                .map(NutritionCatalogMealQueryService::toSummary)
                .toList();
    }

    @Override
    // publishedForLogging acquires FOR SHARE to stabilize the food revision during calculation.
    // PostgreSQL requires a read-write transaction for locking reads, even without domain writes.
    @Transactional
    public CatalogCalculationResult calculateForFood(
            UUID foodId,
            BigDecimal quantity,
            String basis,
            UUID portionId
    ) {
        if (foodId == null || quantity == null || basis == null) {
            return new CatalogCalculationResult(
                    CalculationStatus.CONVERSION_UNKNOWN, null, null, null, null, null, null,
                    List.of(), "INVALID_QUANTITY_OR_BASIS"
            );
        }
        NutritionCatalogService.Food food;
        try {
            food = catalogService.publishedForLogging(foodId);
        } catch (NutritionFailure ex) {
            return new CatalogCalculationResult(
                    CalculationStatus.FOOD_NOT_FOUND, null, null, null, null, null, null,
                    List.of(), ex.getMessage()
            );
        }

        CatalogFoodSummary summary = toSummary(food);
        NutritionCatalogCalculation.Calculation calc;
        try {
            calc = NutritionCatalogCalculation.calculate(food, quantity, basis, portionId);
        } catch (NutritionFailure ex) {
            return new CatalogCalculationResult(
                    CalculationStatus.CONVERSION_UNKNOWN, summary, null, null, null, null, null,
                    List.of(), ex.getMessage()
            );
        }

        List<String> missing = new ArrayList<>();
        if (calc.nutrients().energyKcal() == null) missing.add("CALORIES");
        if (calc.nutrients().proteinG() == null) missing.add("PROTEIN");
        if (calc.nutrients().carbohydrateG() == null) missing.add("CARBOHYDRATE");
        if (calc.nutrients().fatG() == null) missing.add("FAT");

        CalculationStatus status = missing.isEmpty()
                ? CalculationStatus.COMPUTED
                : CalculationStatus.MISSING_NUTRIENT;

        return new CatalogCalculationResult(
                status,
                summary,
                calc.grams(),
                calc.nutrients().energyKcal(),
                calc.nutrients().proteinG(),
                calc.nutrients().carbohydrateG(),
                calc.nutrients().fatG(),
                List.copyOf(missing),
                missing.isEmpty() ? "OK" : "MISSING_CATALOG_NUTRIENT"
        );
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Map<LocalDate, ResolvedDailyTargetContext>> resolveDailyTargetsForRange(
            UUID actorId,
            UUID studentId,
            LocalDate startDate,
            LocalDate endExclusive,
            ZoneId timezone
    ) {
        if (jdbc == null || actorId == null || studentId == null
                || startDate == null || endExclusive == null || timezone == null
                || !startDate.isBefore(endExclusive)) {
            return Optional.empty();
        }
        if (accountStatusQuery != null) {
            AccountStatus actorSt = accountStatusQuery.getAccountStatus(actorId).orElse(null);
            AccountStatus studentSt = accountStatusQuery.getAccountStatus(studentId).orElse(null);
            if (actorSt != AccountStatus.ACTIVE || studentSt != AccountStatus.ACTIVE) {
                return Optional.of(Map.of());
            }
        }
        boolean isSelf = actorId.equals(studentId);
        if (!isSelf && coaching != null) {
            AuthorityDecision nutDecision = coaching.evaluateCurrent(new AuthorityRequest(
                    actorId, studentId, DataScope.NUTRITION_GOAL, DataAccessLevel.VIEW));
            if (nutDecision == null || !nutDecision.allowed()) {
                return Optional.of(Map.of());
            }
        }
        boolean workoutScheduleAuthorized = isSelf || isTrainerWorkoutScheduleReadable(actorId, studentId);

        record ActiveGoalRow(UUID id) {}
        ActiveGoalRow activeGoal = jdbc.query("""
                SELECT id
                FROM fitness.nutrition_goals
                WHERE student_id = ? AND deleted_at IS NULL AND status = 'ACTIVE'
                ORDER BY created_at DESC, id DESC
                LIMIT 1
                """, (rs, n) -> new ActiveGoalRow((UUID) rs.getObject(1)), studentId)
                .stream().findFirst().orElse(null);

        record VersionRow(UUID id, int versionNumber, LocalDate effectiveFrom, LocalDate effectiveUntil, String dateSemantics) {}
        record TargetRow(int nutrientId, String nutrientCode, String unitCode, String unitSymbol, String dayType, BigDecimal amount) {}

        List<VersionRow> versions = activeGoal == null ? List.of() : jdbc.query("""
                SELECT id, version_number, effective_from, effective_until, COALESCE(date_semantics, 'LEGACY')
                FROM fitness.nutrition_goal_versions
                WHERE nutrition_goal_id = ?
                ORDER BY version_number DESC
                """, (rs, n) -> new VersionRow(
                (UUID) rs.getObject(1),
                rs.getInt(2),
                rs.getDate(3).toLocalDate(),
                rs.getDate(4) != null ? rs.getDate(4).toLocalDate() : null,
                rs.getString(5)
        ), activeGoal.id());

        Map<UUID, List<TargetRow>> targetsByVersion = new LinkedHashMap<>();
        for (VersionRow v : versions) {
            List<TargetRow> rows = jdbc.query("""
                    SELECT t.nutrient_id, n.code, u.code, u.symbol, t.day_type, t.target_amount
                    FROM fitness.daily_nutrition_targets t
                    JOIN fitness.nutrients n ON n.id = t.nutrient_id
                    JOIN fitness.measurement_units u ON u.id = t.unit_id
                    WHERE t.nutrition_goal_version_id = ?
                    ORDER BY t.nutrient_id, t.day_type
                    """, (rs, n) -> new TargetRow(
                    rs.getInt(1),
                    rs.getString(2),
                    rs.getString(3),
                    rs.getString(4),
                    rs.getString(5),
                    rs.getBigDecimal(6)
            ), v.id());
            targetsByVersion.put(v.id(), rows);
        }

        Set<LocalDate> explicitRestDays = new LinkedHashSet<>(jdbc.query("""
                SELECT target_date
                FROM fitness.nutrition_day_type_choices
                WHERE student_id = ? AND target_date >= ? AND target_date < ? AND day_type = 'REST_DAY'
                """, (rs, n) -> rs.getDate(1).toLocalDate(), studentId, startDate, endExclusive));

        record SnapshotHeader(LocalDate date, UUID versionId, String resolvedDayType) {}
        Map<LocalDate, SnapshotHeader> frozenSnapshots = new LinkedHashMap<>();
        jdbc.query("""
                SELECT target_date, nutrition_goal_version_id, resolved_day_type
                FROM fitness.nutrition_target_day_snapshots
                WHERE student_id = ? AND target_date >= ? AND target_date < ?
                """, (rs, n) -> new SnapshotHeader(
                rs.getDate(1).toLocalDate(),
                (UUID) rs.getObject(2),
                rs.getString(3)
        ), studentId, startDate, endExclusive).forEach(s -> frozenSnapshots.put(s.date(), s));

        Map<LocalDate, ResolvedDailyTargetContext> out = new LinkedHashMap<>();
        LocalDate cur = startDate;
        while (cur.isBefore(endExclusive)) {
            SnapshotHeader frozen = frozenSnapshots.get(cur);
            if (frozen != null) {
                out.put(cur, resolveFrozenDay(studentId, cur, activeGoal != null ? activeGoal.id() : null, frozen));
            } else {
                String dayType;
                String dayTypeSource;
                boolean scheduleVerified;
                if (explicitRestDays.contains(cur)) {
                    dayType = "REST_DAY";
                    dayTypeSource = "NUTRITION_DAY_TYPE_CHOICE";
                    scheduleVerified = true;
                } else if (workoutScheduleAuthorized && workouts != null) {
                    boolean hasWorkout = workouts.hasConfirmedOrPerformedWorkout(studentId, cur, timezone);
                    dayType = hasWorkout ? "TRAINING_DAY" : "DEFAULT";
                    dayTypeSource = hasWorkout ? "WORKOUT_SCHEDULE_SIGNAL" : "WORKOUT_SCHEDULE_NO_SESSION_DEFAULT";
                    scheduleVerified = true;
                } else {
                    dayType = "DEFAULT";
                    dayTypeSource = !workoutScheduleAuthorized ? "WORKOUT_SCOPE_RESTRICTED" : "WORKOUT_SIGNAL_PORT_UNAVAILABLE";
                    scheduleVerified = false;
                }

                final LocalDate checkDate = cur;
                VersionRow matchedVersion = versions.stream()
                        .filter(v -> isVersionEffectiveOnDate(v.effectiveFrom(), v.effectiveUntil(), v.dateSemantics(), checkDate))
                        .findFirst()
                        .orElse(null);

                if (matchedVersion == null || activeGoal == null) {
                    out.put(cur, new ResolvedDailyTargetContext(
                            cur, false, activeGoal != null ? activeGoal.id() : null,
                            null, null, null, null, "NONE",
                            dayType, dayTypeSource, scheduleVerified, List.of()
                    ));
                } else {
                    Map<Integer, ResolvedDailyTargetNutrient> selected = new LinkedHashMap<>();
                    for (TargetRow tr : targetsByVersion.getOrDefault(matchedVersion.id(), List.of())) {
                        if (tr.dayType().equalsIgnoreCase(dayType)) {
                            selected.put(tr.nutrientId(), new ResolvedDailyTargetNutrient(
                                    tr.nutrientCode(), tr.unitCode(), tr.unitSymbol(),
                                    tr.dayType(), tr.amount(), "DAY_TYPE"
                            ));
                        } else if ("DEFAULT".equalsIgnoreCase(tr.dayType()) && !selected.containsKey(tr.nutrientId())) {
                            selected.put(tr.nutrientId(), new ResolvedDailyTargetNutrient(
                                    tr.nutrientCode(), tr.unitCode(), tr.unitSymbol(),
                                    "DEFAULT", tr.amount(), "DEFAULT"
                            ));
                        }
                    }

                    jdbc.query("""
                            SELECT o.nutrient_id, n.code, u.code, u.symbol, o.target_amount
                            FROM fitness.daily_nutrition_target_overrides o
                            JOIN fitness.nutrients n ON n.id = o.nutrient_id
                            JOIN fitness.measurement_units u ON u.id = o.unit_id
                            WHERE o.student_id = ? AND o.target_date = ? AND o.nutrition_goal_version_id = ?
                            ORDER BY o.nutrient_id
                            """, (rs, n) -> {
                        int nid = rs.getInt(1);
                        selected.put(nid, new ResolvedDailyTargetNutrient(
                                rs.getString(2), rs.getString(3), rs.getString(4),
                                "OVERRIDE", rs.getBigDecimal(5), "OVERRIDE"
                        ));
                        return nid;
                    }, studentId, cur, matchedVersion.id());

                    List<ResolvedDailyTargetNutrient> resolvedList = List.copyOf(selected.values());
                    out.put(cur, new ResolvedDailyTargetContext(
                            cur,
                            !resolvedList.isEmpty(),
                            activeGoal.id(),
                            matchedVersion.id(),
                            matchedVersion.versionNumber(),
                            matchedVersion.effectiveFrom(),
                            matchedVersion.effectiveUntil(),
                            matchedVersion.dateSemantics(),
                            dayType,
                            dayTypeSource,
                            scheduleVerified,
                            resolvedList
                    ));
                }
            }
            cur = cur.plusDays(1);
        }
        return Optional.of(Map.copyOf(out));
    }

    private ResolvedDailyTargetContext resolveFrozenDay(
            UUID studentId,
            LocalDate day,
            UUID activeGoalId,
            Object snapshotObj
    ) {
        // Frozen snapshot resolution matching NutritionTargetDayService
        record FrozenRow(int nutrientId, String nutrientCode, String unitCode, String unitSymbol,
                         BigDecimal amount, String sourceDayType, boolean isOverride) {}
        String resolvedDayType = jdbc.queryForObject("""
                SELECT resolved_day_type FROM fitness.nutrition_target_day_snapshots
                WHERE student_id = ? AND target_date = ?
                """, String.class, studentId, day);
        UUID versionId = jdbc.queryForObject("""
                SELECT nutrition_goal_version_id FROM fitness.nutrition_target_day_snapshots
                WHERE student_id = ? AND target_date = ?
                """, UUID.class, studentId, day);
        Integer versionNumber = versionId == null ? null : jdbc.query("""
                SELECT version_number FROM fitness.nutrition_goal_versions WHERE id = ?
                """, (rs, n) -> rs.getInt(1), versionId).stream().findFirst().orElse(null);

        List<FrozenRow> rows = jdbc.query("""
                SELECT r.nutrient_id, n.code, u.code, u.symbol, r.target_amount,
                       COALESCE(src.day_type, r.day_type), (r.source_override_id IS NOT NULL)
                FROM fitness.resolved_daily_nutrition_targets r
                JOIN fitness.nutrients n ON n.id = r.nutrient_id
                JOIN fitness.measurement_units u ON u.id = r.unit_id
                LEFT JOIN fitness.daily_nutrition_targets src ON src.id = r.source_target_id
                WHERE r.student_id = ? AND r.target_date = ?
                ORDER BY r.nutrient_id
                """, (rs, n) -> new FrozenRow(
                rs.getInt(1), rs.getString(2), rs.getString(3), rs.getString(4),
                rs.getBigDecimal(5), rs.getString(6), rs.getBoolean(7)
        ), studentId, day);

        record CorrectionRow(int nutrientId, BigDecimal afterAmount, String unitCode, String unitSymbol) {}
        Map<Integer, CorrectionRow> corrections = new LinkedHashMap<>();
        jdbc.query("""
                SELECT DISTINCT ON (c.nutrient_id) c.nutrient_id, c.after_amount, u.code, u.symbol
                FROM fitness.nutrition_frozen_target_corrections c
                JOIN fitness.measurement_units u ON u.id = c.unit_id
                WHERE c.student_id = ? AND c.target_date = ?
                ORDER BY c.nutrient_id, c.version DESC
                """, (rs, n) -> new CorrectionRow(
                rs.getInt(1), rs.getBigDecimal(2), rs.getString(3), rs.getString(4)
        ), studentId, day).forEach(c -> corrections.put(c.nutrientId(), c));

        List<ResolvedDailyTargetNutrient> targets = new ArrayList<>();
        for (FrozenRow r : rows) {
            CorrectionRow corr = corrections.get(r.nutrientId());
            if (corr != null) {
                targets.add(new ResolvedDailyTargetNutrient(
                        r.nutrientCode(), corr.unitCode(), corr.unitSymbol(),
                        "FROZEN", corr.afterAmount(), "FROZEN_CORRECTED"
                ));
            } else {
                targets.add(new ResolvedDailyTargetNutrient(
                        r.nutrientCode(), r.unitCode(), r.unitSymbol(),
                        r.isOverride() ? "OVERRIDE" : r.sourceDayType(),
                        r.amount(),
                        r.isOverride() ? "FROZEN_OVERRIDE" : "FROZEN_SNAPSHOT"
                ));
            }
        }
        return new ResolvedDailyTargetContext(
                day,
                !targets.isEmpty(),
                activeGoalId,
                versionId,
                versionNumber,
                null,
                null,
                "FROZEN_SNAPSHOT",
                resolvedDayType != null ? resolvedDayType : "DEFAULT",
                "FROZEN_TARGET_SNAPSHOT",
                true,
                List.copyOf(targets)
        );
    }

    private boolean isTrainerWorkoutScheduleReadable(UUID trainerId, UUID studentId) {
        if (coaching == null) {
            return false;
        }
        AuthorityDecision planDec = coaching.evaluateCurrent(new AuthorityRequest(
                trainerId, studentId, DataScope.WORKOUT_PLAN, DataAccessLevel.VIEW));
        if (planDec != null && planDec.allowed()) {
            return true;
        }
        AuthorityDecision histDec = coaching.evaluateCurrent(new AuthorityRequest(
                trainerId, studentId, DataScope.WORKOUT_HISTORY, DataAccessLevel.VIEW));
        return histDec != null && histDec.allowed();
    }

    private static boolean isVersionEffectiveOnDate(
            LocalDate effectiveFrom,
            LocalDate effectiveUntil,
            String dateSemantics,
            LocalDate day
    ) {
        if (effectiveFrom != null && day.isBefore(effectiveFrom)) {
            return false;
        }
        if (effectiveUntil == null) {
            return true;
        }
        if ("HALF_OPEN".equalsIgnoreCase(dateSemantics)) {
            return day.isBefore(effectiveUntil);
        }
        return !day.isAfter(effectiveUntil);
    }

    private static CatalogFoodSummary toSummary(NutritionCatalogService.Food f) {
        List<PortionOption> portions = f.portions() == null ? List.of() : f.portions().stream()
                .map(p -> new PortionOption(
                        p.id(), p.label(), p.gramsPerServing(), p.gramsPerMl(), p.factorSource(), p.mlFactorSource()))
                .toList();
        return new CatalogFoodSummary(
                f.id(),
                f.fdcId(),
                f.name(),
                f.status(),
                f.aggregateVersion(),
                f.revisionId(),
                f.revisionNumber(),
                f.energyKcalPer100g(),
                f.proteinGPer100g(),
                f.carbohydrateGPer100g(),
                f.fatGPer100g(),
                f.sourceRecordVersion(),
                f.sourceUrl(),
                portions
        );
    }
}
