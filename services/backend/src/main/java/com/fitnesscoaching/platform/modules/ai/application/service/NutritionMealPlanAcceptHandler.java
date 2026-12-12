package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.ResolvedDailyTargetContext;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.MealPlanReferenceDetail;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionMealPlanReferencePort.SaveMealPlanReferenceCommand;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;

/**
 * WF-27b ACCEPT handler for NUTRITION_MEAL_PLAN.
 * Saves an independent reference meal plan owned by the confirming Student
 * without activating it, mutating Nutrition Targets, writing Food Logs, or touching Workout Schedules.
 */
@Service
public class NutritionMealPlanAcceptHandler implements WorkflowAcceptHandler {

    private final ObjectProvider<NutritionMealPlanReferencePort> referencePortProvider;
    private final ObjectProvider<NutritionCatalogMealPort> catalogMealPortProvider;
    private final boolean nutritionMealPlanEnabled;
    private final boolean nutritionMealPlanSaveEnabled;

    @Autowired
    public NutritionMealPlanAcceptHandler(
            ObjectProvider<NutritionMealPlanReferencePort> referencePortProvider,
            ObjectProvider<NutritionCatalogMealPort> catalogMealPortProvider,
            @Value("${ai.workflow.nutrition-meal-plan-enabled:false}") boolean nutritionMealPlanEnabled,
            @Value("${ai.workflow.nutrition-meal-plan-save-enabled:false}") boolean nutritionMealPlanSaveEnabled
    ) {
        this.referencePortProvider = referencePortProvider;
        this.catalogMealPortProvider = catalogMealPortProvider;
        this.nutritionMealPlanEnabled = nutritionMealPlanEnabled;
        this.nutritionMealPlanSaveEnabled = nutritionMealPlanSaveEnabled;
    }

    @Override
    public WorkflowType supportedType() {
        return WorkflowType.NUTRITION_MEAL_PLAN;
    }

    @Override
    public Map<String, Object> accept(AcceptContext ctx) {
        if (!nutritionMealPlanEnabled || !nutritionMealPlanSaveEnabled) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_FEATURE_DISABLED",
                    "Chức năng lưu thực đơn tham khảo hiện đang tắt.");
        }
        if (ctx == null || ctx.payload() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft payload is missing.");
        }

        // WF-27b decision #4: PT/agent may propose only; Student makes the final save decision.
        if (ctx.actorId() == null || ctx.subjectId() == null
                || !ctx.actorId().equals(ctx.subjectId())
                || !"STUDENT".equalsIgnoreCase(ctx.actorRole())) {
            throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_FORBIDDEN",
                    "Chỉ học viên sở hữu mới có quyền xác nhận lưu bản thực đơn tham khảo.");
        }

        NutritionMealPlanReferencePort referencePort = referencePortProvider != null
                ? referencePortProvider.getIfAvailable()
                : null;
        if (referencePort == null) {
            throw new AiWorkflowException(HttpStatus.NOT_IMPLEMENTED, "WF_DOMAIN_HANDLER_NOT_IMPLEMENTED",
                    "NutritionMealPlanReferencePort is not available.");
        }

        Map<String, Object> payload = ctx.payload();

        // 1. Block stale or un-revalidated edits after PATCH
        if (Boolean.TRUE.equals(payload.get("mealPlanValidationPending"))) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_VALIDATION_STALE",
                    "Bản nháp thực đơn đã được chỉnh sửa; vui lòng tính & kiểm chứng lại trước khi lưu.");
        }
        Integer validatedRevision = toInt(payload.get("validatedRevision"));
        if (validatedRevision == null || validatedRevision != ctx.revision()) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_VALIDATION_STALE",
                    "Kết quả kiểm chứng không khớp revision hiện tại; vui lòng kiểm chứng lại trước khi lưu.");
        }

        // 2. Enforce exact validation status rules (UNVERIFIED allowed; CONFLICT/BLOCKED/ERROR/NOT_VALIDATED blocked)
        String validationStatus = str(payload.get("validationStatus"));
        if ("CONFLICT_DETECTED".equals(validationStatus)
                || "BLOCKED".equals(validationStatus)
                || "ERROR".equals(validationStatus)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_CONFLICT_BLOCKED",
                    "Thực đơn đang có xung đột hoặc lỗi kiểm chứng (" + validationStatus + "); cần xử lý trước khi lưu.");
        }
        if (!"VALIDATED".equals(validationStatus) && !"UNVERIFIED".equals(validationStatus)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_REQUIRED",
                    "Thực đơn chưa ở trạng thái hợp lệ để lưu tham khảo (validationStatus=" + validationStatus + ").");
        }

        // Never flip UNVERIFIED -> fullyValidated=true
        boolean fullyValidated = "VALIDATED".equals(validationStatus)
                && Boolean.TRUE.equals(payload.get("fullyValidated"));
        boolean totalsComplete = Boolean.TRUE.equals(payload.get("totalsComplete"));

        // 3. Validate resolvedPeriod & days
        PeriodBounds period = resolvePeriodBounds(ctx, payload);
        Map<String, Object> days = asObjectMap(payload.get("days"));
        if (days.isEmpty()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Thực đơn không có dữ liệu ngày nào để lưu.");
        }

        // 4. Source drift check against current Nutrition Target versions per day (no provider call)
        verifyNutritionTargetDrift(ctx, period, days);

        List<Map<String, Object>> unverifiedChecks = asListOfMaps(payload.get("unverifiedChecks"));
        List<Map<String, Object>> findings = asListOfMaps(payload.get("findings"));
        Map<String, Object> targetReferences = extractTargetReferences(payload, ctx.sourceVersions(), days);
        Map<String, Object> provenance = buildProvenance(ctx, payload, validationStatus, fullyValidated);

        String title = str(ctx.templateName());
        if (title == null) {
            title = str(payload.get("summary"));
        }

        String commandKey = ctx.childCommandKey() != null && !ctx.childCommandKey().isBlank()
                ? ctx.childCommandKey()
                : ctx.commandKey();

        MealPlanReferenceDetail saved = referencePort.saveReference(new SaveMealPlanReferenceCommand(
                ctx.subjectId(),
                ctx.actorId(),
                title,
                period.startDate(),
                period.endExclusive(),
                period.timezone(),
                totalsComplete,
                validationStatus,
                fullyValidated,
                unverifiedChecks,
                findings,
                targetReferences,
                provenance,
                days,
                ctx.draftId(),
                ctx.revision(),
                commandKey
        ));

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("mealPlanId", saved.id().toString());
        result.put("title", saved.title());
        result.put("startDate", saved.startDate().toString());
        result.put("endExclusive", saved.endExclusive().toString());
        result.put("timezone", saved.timezone());
        result.put("totalsComplete", saved.totalsComplete());
        result.put("validationStatus", saved.validationStatus());
        result.put("fullyValidated", saved.fullyValidated());
        result.put("unverifiedCount", saved.unverifiedChecks().size());
        result.put("findingsCount", saved.findings().size());
        result.put("version", saved.version());
        result.put("referenceOnly", true);
        result.put("savedAt", saved.createdAt().toString());
        return result;
    }

    Map<String,Object> verifiedCombinedDays(AcceptContext ctx, Map<String,Object> payload) {
        if (!nutritionMealPlanEnabled || !nutritionMealPlanSaveEnabled || !"STUDENT".equals(ctx.actorRole())
                || !ctx.actorId().equals(ctx.subjectId())) {
            throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_FORBIDDEN", "Không có quyền lưu thực đơn.");
        }
        if (!java.util.Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(payload.get("validationStatus")))
                || !Boolean.FALSE.equals(payload.get("mealPlanValidationPending"))
                || !java.util.Objects.equals(toInt(payload.get("validatedRevision")), ctx.revision())) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_VALIDATION_STALE", "Cần kiểm tra lại phần ăn.");
        }
        var period = resolvePeriodBounds(ctx, payload);
        var days = asObjectMap(payload.get("days"));
        if (!days.keySet().equals(period.startDate().datesUntil(period.endExclusive()).map(LocalDate::toString)
                .collect(java.util.stream.Collectors.toSet()))) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_VALIDATION_FAILED", "Thực đơn chưa đủ ngày.");
        }
        verifyNutritionTargetDrift(ctx, period, days);
        return days;
    }

    private void verifyNutritionTargetDrift(AcceptContext ctx, PeriodBounds period, Map<String, Object> days) {
        NutritionCatalogMealPort catalogPort = catalogMealPortProvider != null
                ? catalogMealPortProvider.getIfAvailable()
                : null;
        if (catalogPort == null) {
            return;
        }
        Optional<Map<LocalDate, ResolvedDailyTargetContext>> resolvedOpt = catalogPort.resolveDailyTargetsForRange(
                ctx.actorId(),
                ctx.subjectId(),
                period.startDate(),
                period.endExclusive(),
                ZoneId.of(period.timezone())
        );
        if (resolvedOpt.isEmpty()) {
            return;
        }
        Map<LocalDate, ResolvedDailyTargetContext> currentTargets = resolvedOpt.get();
        for (Map.Entry<String, Object> dayEntry : days.entrySet()) {
            LocalDate date;
            try {
                date = LocalDate.parse(dayEntry.getKey());
            } catch (Exception ex) {
                continue;
            }
            Map<String, Object> dayMap = asObjectMap(dayEntry.getValue());
            Map<String, Object> targetComp = asObjectMap(dayMap.get("targetComparison"));
            if (targetComp.isEmpty()) {
                continue;
            }
            String recordedTargetVerId = str(targetComp.get("targetVersionId"));
            Integer recordedTargetVerNum = toInt(targetComp.get("targetVersionNumber"));
            String recordedGoalId = str(targetComp.get("goalId"));
            if (recordedTargetVerId == null && recordedTargetVerNum == null && recordedGoalId == null) {
                continue;
            }
            ResolvedDailyTargetContext currentDay = currentTargets.get(date);
            String currentTargetVerId = currentDay != null && currentDay.targetVersionId() != null
                    ? currentDay.targetVersionId().toString()
                    : null;
            Integer currentTargetVerNum = currentDay != null ? currentDay.targetVersionNumber() : null;
            String currentGoalId = currentDay != null && currentDay.goalId() != null
                    ? currentDay.goalId().toString()
                    : null;
            boolean verIdDrift = recordedTargetVerId != null && !Objects.equals(recordedTargetVerId, currentTargetVerId);
            boolean verNumDrift = recordedTargetVerNum != null && !Objects.equals(recordedTargetVerNum, currentTargetVerNum);
            boolean goalIdDrift = recordedGoalId != null && !Objects.equals(recordedGoalId, currentGoalId);
            if (verIdDrift || verNumDrift || goalIdDrift) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Nutrition Target cho ngày " + date + " đã thay đổi; vui lòng tính & kiểm chứng lại trước khi lưu.");
            }
        }
    }

    private PeriodBounds resolvePeriodBounds(AcceptContext ctx, Map<String, Object> payload) {
        LocalDate startDate = null;
        LocalDate endExclusive = null;
        String timezone = null;

        if (ctx.resolvedPeriod() != null) {
            startDate = ctx.resolvedPeriod().startDate();
            endExclusive = ctx.resolvedPeriod().endExclusive();
        }
        Map<String, Object> payloadPeriod = asObjectMap(payload.get("resolvedPeriod"));
        if (timezone == null) timezone = str(payloadPeriod.get("timezone"));
        if (timezone == null && ctx.timeContext() != null) {
            timezone = ctx.timeContext().timezone();
        }
        if (timezone == null) {
            timezone = "UTC";
        }
        try {
            if (startDate == null) {
                String startStr = str(payloadPeriod.get("startDate"));
                if (startStr != null) startDate = LocalDate.parse(startStr);
            }
            if (endExclusive == null) {
                String endStr = str(payloadPeriod.get("endExclusive"));
                if (endStr != null) endExclusive = LocalDate.parse(endStr);
            }
            if (startDate == null || endExclusive == null) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Thiếu khoảng ngày (startDate/endExclusive) của thực đơn.");
            }
            if (!endExclusive.isAfter(startDate)) {
                throw new IllegalArgumentException("endExclusive must be after startDate");
            }
            ZoneId.of(timezone);
            return new PeriodBounds(startDate, endExclusive, timezone);
        } catch (AiWorkflowException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Khoảng ngày hoặc timezone thực đơn không hợp lệ.");
        }
    }

    private static Map<String, Object> extractTargetReferences(
            Map<String, Object> payload,
            Map<String, Object> sourceVersions,
            Map<String, Object> days
    ) {
        Map<String, Object> refs = new LinkedHashMap<>();
        if (sourceVersions != null && !sourceVersions.isEmpty()) {
            refs.put("sourceVersions", sourceVersions);
        }
        Map<String, Object> perDay = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : days.entrySet()) {
            Map<String, Object> dayMap = asObjectMap(e.getValue());
            Map<String, Object> tc = asObjectMap(dayMap.get("targetComparison"));
            if (!tc.isEmpty()) {
                Map<String, Object> dayRef = new LinkedHashMap<>();
                if (tc.get("goalId") != null) dayRef.put("goalId", tc.get("goalId"));
                if (tc.get("targetVersionId") != null) dayRef.put("targetVersionId", tc.get("targetVersionId"));
                if (tc.get("targetVersionNumber") != null) dayRef.put("targetVersionNumber", tc.get("targetVersionNumber"));
                if (tc.get("dayType") != null) dayRef.put("dayType", tc.get("dayType"));
                if (tc.get("dayTypeSource") != null) dayRef.put("dayTypeSource", tc.get("dayTypeSource"));
                perDay.put(e.getKey(), dayRef);
            }
        }
        if (!perDay.isEmpty()) {
            refs.put("dailyTargets", perDay);
        }
        Object nutritionCtx = payload.get("nutritionContext");
        if (nutritionCtx instanceof Map<?, ?>) {
            refs.put("nutritionContextSnapshot", nutritionCtx);
        }
        return refs;
    }

    private static Map<String, Object> buildProvenance(
            AcceptContext ctx,
            Map<String, Object> payload,
            String validationStatus,
            boolean fullyValidated
    ) {
        Map<String, Object> prov = new LinkedHashMap<>();
        prov.put("sourceWorkflow", WorkflowType.NUTRITION_MEAL_PLAN.name());
        prov.put("sourceDraftId", ctx.draftId() != null ? ctx.draftId().toString() : null);
        prov.put("sourceDraftRevision", ctx.revision());
        prov.put("confirmedByActorId", ctx.actorId().toString());
        prov.put("confirmedByActorRole", ctx.actorRole());
        prov.put("coachingMode", ctx.coachingMode());
        prov.put("validationStatus", validationStatus);
        prov.put("fullyValidated", fullyValidated);
        prov.put("referenceOnly", true);
        if (payload.get("ruleVersion") != null) {
            prov.put("ruleVersion", payload.get("ruleVersion"));
        }
        if (payload.get("calculationProvenance") != null) {
            prov.put("calculationProvenance", payload.get("calculationProvenance"));
        }
        return prov;
    }

    private record PeriodBounds(LocalDate startDate, LocalDate endExclusive, String timezone) {}

    private static String str(Object value) {
        if (value == null) return null;
        String s = value.toString().trim();
        return s.isEmpty() ? null : s;
    }

    private static Integer toInt(Object value) {
        if (value instanceof Number n) return n.intValue();
        if (value instanceof String s && !s.isBlank()) {
            try {
                return Integer.parseInt(s.trim());
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asObjectMap(Object value) {
        if (value instanceof Map<?, ?> m) {
            Map<String, Object> out = new LinkedHashMap<>();
            m.forEach((k, v) -> {
                if (k != null) out.put(k.toString(), v);
            });
            return out;
        }
        return Map.of();
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> asListOfMaps(Object value) {
        if (value instanceof List<?> list) {
            return list.stream()
                    .filter(Map.class::isInstance)
                    .map(item -> asObjectMap(item))
                    .toList();
        }
        return List.of();
    }
}
