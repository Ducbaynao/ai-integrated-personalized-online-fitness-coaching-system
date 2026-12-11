package com.fitnesscoaching.platform.modules.nutrition;

import com.fitnesscoaching.platform.modules.auth.domain.AccountStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionContextQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserAccountStatusQuery;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
public class NutritionContextService implements NutritionContextQuery {

    private final JdbcTemplate jdbc;
    private final CoachingAuthorityQuery coaching;
    private final UserAccountStatusQuery accountStatusQuery;
    private final NutritionStrategyService strategyService;

    public NutritionContextService(
            JdbcTemplate jdbc,
            CoachingAuthorityQuery coaching,
            UserAccountStatusQuery accountStatusQuery,
            NutritionStrategyService strategyService
    ) {
        this.jdbc = jdbc;
        this.coaching = coaching;
        this.accountStatusQuery = accountStatusQuery;
        this.strategyService = strategyService;
    }

    @Override
    @Transactional(isolation = Isolation.READ_COMMITTED)
    public NutritionContextSnapshot queryContext(
            UUID actorId,
            UUID studentId,
            ZoneId timezone,
            Instant asOf,
            boolean includeActualIntake
    ) {
        if (actorId == null || studentId == null || timezone == null || asOf == null) {
            throw new IllegalArgumentException("actorId, studentId, timezone, and asOf are required");
        }
        AccountStatus actorStatus = accountStatusQuery.getAccountStatus(actorId).orElse(null);
        AccountStatus studentStatus = accountStatusQuery.getAccountStatus(studentId).orElse(null);
        if (actorStatus != AccountStatus.ACTIVE || studentStatus != AccountStatus.ACTIVE) {
            return restrictedSnapshot("ACCOUNT_INACTIVE", includeActualIntake, asOf);
        }

        boolean isSelf = actorId.equals(studentId);
        if (!isSelf) {
            AuthorityDecision goalDecision = coaching.evaluateCurrent(new AuthorityRequest(
                    actorId, studentId, DataScope.NUTRITION_GOAL, DataAccessLevel.VIEW));
            if (goalDecision == null || !goalDecision.allowed()) {
                return restrictedSnapshot("NUTRITION_GOAL_SCOPE_DENIED", includeActualIntake, asOf);
            }
        }

        LocalDate asOfDate = asOf.atZone(timezone).toLocalDate();

        record GoalRow(UUID id, String status, long version) {}
        GoalRow goal = jdbc.query("""
                SELECT id, status::text, aggregate_version
                FROM fitness.nutrition_goals
                WHERE student_id = ? AND deleted_at IS NULL
                  AND status IN ('ACTIVE', 'PAUSED')
                ORDER BY CASE status WHEN 'ACTIVE' THEN 0 ELSE 1 END, created_at DESC, id DESC
                LIMIT 1
                """, (rs, n) -> new GoalRow((UUID) rs.getObject(1), rs.getString(2), rs.getLong(3)), studentId)
                .stream().findFirst().orElse(null);

        ActualIntakeCompletenessSummary intakeSummary = resolveActualIntake(
                actorId, studentId, isSelf, asOfDate, timezone, includeActualIntake);

        if (goal == null) {
            return new NutritionContextSnapshot(
                    NutritionAvailability.UNAVAILABLE,
                    "NO_ACTIVE_NUTRITION_GOAL",
                    null, null, null, null, null, null, null, null, null,
                    List.of(),
                    intakeSummary,
                    null,
                    asOf
            );
        }

        record VersionRow(UUID id, int versionNumber, LocalDate effectiveFrom, LocalDate effectiveUntil, Integer goalTypeId) {}
        VersionRow version = jdbc.query("""
                SELECT id, version_number, effective_from, effective_until, nutrition_goal_type_id
                FROM fitness.nutrition_goal_versions
                WHERE nutrition_goal_id = ?
                  AND effective_from <= ?
                  AND (effective_until IS NULL OR effective_until >= ?)
                ORDER BY version_number DESC
                LIMIT 1
                """, (rs, n) -> new VersionRow(
                (UUID) rs.getObject(1),
                rs.getInt(2),
                rs.getDate(3).toLocalDate(),
                rs.getDate(4) != null ? rs.getDate(4).toLocalDate() : null,
                (Integer) rs.getObject(5)
        ), goal.id(), asOfDate, asOfDate).stream().findFirst().orElse(null);

        if (version == null) {
            return new NutritionContextSnapshot(
                    NutritionAvailability.UNAVAILABLE,
                    "NO_EFFECTIVE_TARGET_VERSION",
                    goal.id(), goal.version(), goal.status(),
                    null, null, null, null, null, null,
                    List.of(),
                    intakeSummary,
                    "nutrition-goal:" + goal.id() + ":v" + goal.version(),
                    asOf
            );
        }

        Map<Integer, NutritionStrategyService.GoalType> goalTypes = strategyService.goalTypes().stream()
                .collect(Collectors.toMap(NutritionStrategyService.GoalType::id, g -> g, (a, b) -> a));
        NutritionStrategyService.GoalType gt = version.goalTypeId() != null ? goalTypes.get(version.goalTypeId()) : null;

        Map<Integer, NutritionStrategyService.TargetNutrient> nutrientsById = strategyService.targetNutrients().stream()
                .collect(Collectors.toMap(NutritionStrategyService.TargetNutrient::id, n -> n, (a, b) -> a));

        List<EffectiveTargetItem> targets = jdbc.query("""
                SELECT nutrient_id, day_type, target_amount
                FROM fitness.daily_nutrition_targets
                WHERE nutrition_goal_version_id = ?
                ORDER BY nutrient_id, day_type
                """, (rs, n) -> {
            int nutrientId = rs.getInt(1);
            var nutrient = nutrientsById.get(nutrientId);
            return new EffectiveTargetItem(
                    nutrientId,
                    nutrient != null ? nutrient.code() : "NUTRIENT_" + nutrientId,
                    nutrient != null ? nutrient.name() : "Unknown",
                    nutrient != null ? nutrient.unitCode() : null,
                    nutrient != null ? nutrient.unitSymbol() : null,
                    rs.getString(2),
                    rs.getBigDecimal(3)
            );
        }, version.id());

        String watermark = "nutrition-goal:" + goal.id() + ":v" + goal.version() + ":tv" + version.versionNumber();
        return new NutritionContextSnapshot(
                targets.isEmpty() ? NutritionAvailability.UNAVAILABLE : NutritionAvailability.AVAILABLE,
                targets.isEmpty() ? "NO_EFFECTIVE_TARGETS" : "OK",
                goal.id(),
                goal.version(),
                goal.status(),
                gt != null ? gt.code() : null,
                gt != null ? gt.name() : null,
                version.id(),
                version.versionNumber(),
                version.effectiveFrom(),
                version.effectiveUntil(),
                List.copyOf(targets),
                intakeSummary,
                watermark,
                asOf
        );
    }

    private ActualIntakeCompletenessSummary resolveActualIntake(
            UUID actorId,
            UUID studentId,
            boolean isSelf,
            LocalDate asOfDate,
            ZoneId timezone,
            boolean includeActualIntake
    ) {
        if (!includeActualIntake) {
            return new ActualIntakeCompletenessSummary(
                    NutritionAvailability.NOT_REQUESTED, null, null, 0, 0, 0, 0, null, "NOT_REQUESTED");
        }
        LocalDate windowFrom = asOfDate.minusDays(6);
        if (!isSelf) {
            AuthorityDecision logsDecision = coaching.evaluateCurrent(new AuthorityRequest(
                    actorId, studentId, DataScope.NUTRITION_LOGS, DataAccessLevel.VIEW));
            if (logsDecision == null || !logsDecision.allowed()) {
                return new ActualIntakeCompletenessSummary(
                        NutritionAvailability.RESTRICTED, windowFrom, asOfDate, 0, 0, 0, 0,
                        null, "NUTRITION_LOGS_SCOPE_DENIED");
            }
            Instant fromInst = windowFrom.atStartOfDay(timezone).toInstant();
            Instant untilInst = asOfDate.plusDays(1).atStartOfDay(timezone).toInstant();
            if (logsDecision.historyFrom() == null || logsDecision.historyFrom().isAfter(fromInst)
                    || (logsDecision.historyUntil() != null && logsDecision.historyUntil().isBefore(untilInst))) {
                return new ActualIntakeCompletenessSummary(
                        NutritionAvailability.RESTRICTED, windowFrom, asOfDate, 0, 0, 0, 0,
                        null, "NUTRITION_LOGS_OUTSIDE_WINDOW");
            }
        }

        List<String> statuses = jdbc.query("""
                SELECT completeness
                FROM fitness.daily_nutrition_log_status
                WHERE student_id = ? AND log_date >= ? AND log_date <= ?
                ORDER BY log_date DESC
                """, (rs, n) -> rs.getString(1), studentId, windowFrom, asOfDate);

        int complete = 0;
        int partial = 0;
        int notLogged = 0;
        for (String st : statuses) {
            if ("COMPLETE".equalsIgnoreCase(st)) {
                complete++;
            } else if ("PARTIAL".equalsIgnoreCase(st)) {
                partial++;
            } else {
                notLogged++;
            }
        }
        int totalDays = 7;
        int missingRows = Math.max(0, totalDays - statuses.size());
        notLogged += missingRows;
        String latest = statuses.isEmpty() ? "NOT_LOGGED" : statuses.getFirst();
        return new ActualIntakeCompletenessSummary(
                statuses.isEmpty() ? NutritionAvailability.UNAVAILABLE : NutritionAvailability.AVAILABLE,
                windowFrom,
                asOfDate,
                complete + partial,
                complete,
                partial,
                notLogged,
                latest,
                statuses.isEmpty() ? "NO_RECENT_FOOD_LOGS" : "OK"
        );
    }

    private static NutritionContextSnapshot restrictedSnapshot(String reason, boolean includeActualIntake, Instant asOf) {
        return new NutritionContextSnapshot(
                NutritionAvailability.RESTRICTED,
                reason,
                null, null, null, null, null, null, null, null, null,
                List.of(),
                new ActualIntakeCompletenessSummary(
                        includeActualIntake ? NutritionAvailability.RESTRICTED : NutritionAvailability.NOT_REQUESTED,
                        null, null, 0, 0, 0, 0, null, reason),
                null,
                asOf
        );
    }
}
