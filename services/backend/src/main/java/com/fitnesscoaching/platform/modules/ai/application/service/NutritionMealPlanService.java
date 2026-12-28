package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.ResolutionMethod;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowRoute;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowStepMetric;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowStepType;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.AllergyStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.NutritionTargetSection;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.WorkflowNutritionContextEnvelope;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.NutritionTargetSummary;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.SectionAvailability;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.CalculationStatus;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.CatalogCalculationResult;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.CatalogFoodSummary;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.PortionOption;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.ResolvedDailyTargetContext;
import com.fitnesscoaching.platform.modules.nutrition.application.port.in.NutritionCatalogMealPort.ResolvedDailyTargetNutrient;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.SocketTimeoutException;
import java.net.http.HttpTimeoutException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeoutException;

/**
 * WF-26 Nutrition Meal Plan Proposer & Deterministic Calculator (WF-O02 L2):
 * - Calls FastAPI outside DB transactions only after mandatory context/target/allergy/budget checks pass.
 * - Strictly separates deterministic nutrient calculation completeness ({@code totalsComplete}) from
 *   validation evidence sufficiency ({@code validationStatus} / {@code fullyValidated}).
 * - Never treats "food name does not contain allergen keyword" as proof of allergen absence, and never
 *   allows a blanket user confirmation to convert UNVERIFIED Food DB evidence into VALIDATED.
 * - Compares every nutrient with compatible units against authoritative per-day effective targets,
 *   distinguishing missing targets from 0 targets, checking day-type against domain schedule/context,
 *   and reporting unrated deltas when no approved domain tolerance exists.
 * - Never writes Nutrition Targets, Food Logs, Planned Meals, or Workout Schedules.
 */
@Service
public class NutritionMealPlanService {

    private static final int MAX_FOOD_CANDIDATES = 60;
    private static final int DEFAULT_MAX_COMPLETION_TOKENS = 2500;
    private static final int MIN_VIABLE_COMPLETION_TOKENS = 200;
    private static final Set<String> FORBIDDEN_OUTPUT_KEYS = Set.of(
            "accepted", "accept", "authority", "role", "actorId", "studentId", "trainerId",
            "decision", "newTarget", "targetOverride", "kcalOverride",
            "fullyValidated", "validationStatus", "allergenVerified", "userConfirmedSafe"
    );
    private static final Set<String> COMPATIBLE_ENERGY_UNITS = Set.of("B07_KCAL", "KCAL");
    private static final Set<String> COMPATIBLE_GRAM_UNITS = Set.of("B07_GRAM", "G", "GRAM", "GRAMS");

    private final ObjectProvider<NutritionCatalogMealPort> catalogMealPortProvider;
    private final AiServiceProperties aiProperties;
    private final String baseUrl;
    private final boolean nutritionMealPlanEnabled;
    private final int configuredMaxCompletionTokens;

    public NutritionMealPlanService(
            ObjectProvider<NutritionCatalogMealPort> catalogMealPortProvider,
            AiServiceProperties aiProperties,
            boolean nutritionMealPlanEnabled
    ) {
        this(catalogMealPortProvider, aiProperties, nutritionMealPlanEnabled, DEFAULT_MAX_COMPLETION_TOKENS);
    }

    @Autowired
    public NutritionMealPlanService(
            ObjectProvider<NutritionCatalogMealPort> catalogMealPortProvider,
            AiServiceProperties aiProperties,
            @Value("${ai.workflow.nutrition-meal-plan-enabled:false}") boolean nutritionMealPlanEnabled,
            @Value("${ai.workflow.nutrition-meal-plan-max-completion-tokens:2500}") int configuredMaxCompletionTokens
    ) {
        this.catalogMealPortProvider = catalogMealPortProvider;
        this.aiProperties = aiProperties;
        this.baseUrl = aiProperties.baseUrl() != null ? aiProperties.baseUrl() : "http://localhost:8000";
        this.nutritionMealPlanEnabled = nutritionMealPlanEnabled;
        this.configuredMaxCompletionTokens = Math.max(0, configuredMaxCompletionTokens);
    }

    public boolean isEnabled() {
        return nutritionMealPlanEnabled;
    }

    public record MealPlanOutcome(
            String status, // VALIDATED_READY | UNVERIFIED | NEEDS_USER_REVIEW | FEATURE_DISABLED | NEEDS_INPUT | BLOCKED | INSUFFICIENT_DATA | BUDGET_EXCEEDED | VALIDATION_FAILED | PROVIDER_ERROR | ERROR
            String validationStatus, // VALIDATED | UNVERIFIED | CONFLICT_DETECTED | ACTION_REQUIRED | INPUT_UNKNOWN | NOT_VALIDATED
            boolean totalsComplete,
            boolean fullyValidated,
            String reasonCode,
            String message,
            String providerSource,
            String model,
            String promptVersion,
            Map<String, Object> daysByIsoDate,
            String summary,
            List<String> suggestions,
            List<String> usedData,
            List<String> missingData,
            List<String> assumptions,
            List<String> limitations,
            List<Map<String, Object>> findings,
            List<Map<String, Object>> unresolvedItems,
            int modelCalls,
            int providerAttempts,
            int retryCount,
            Integer inputTokens,
            Integer outputTokens,
            Integer totalTokens,
            boolean tokensComplete
    ) {
        public static MealPlanOutcome nonProposed(String status, String reasonCode, String message) {
            String valStatus = "NEEDS_INPUT".equals(status) ? "INPUT_UNKNOWN" : "NOT_VALIDATED";
            return nonProposed(status, valStatus, reasonCode, message);
        }

        public static MealPlanOutcome nonProposed(
                String status,
                String validationStatus,
                String reasonCode,
                String message
        ) {
            return new MealPlanOutcome(
                    status, validationStatus, false, false, reasonCode, message, null, null, null,
                    Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(),
                    0, 0, 0, null, null, null, false
            );
        }

        public static MealPlanOutcome failedTransportAttempt(
                String reasonCode,
                String message,
                int attempts
        ) {
            return new MealPlanOutcome(
                    "PROVIDER_ERROR", "NOT_VALIDATED", false, false, reasonCode, message,
                    null, null, null,
                    Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(),
                    attempts > 0 ? 1 : 0, Math.max(0, attempts), 0,
                    null, null, null, false
            );
        }
    }

    public MealPlanOutcome proposeAndCompute(
            WorkflowNutritionContextEnvelope envelope,
            WorkflowOperationBudget budget
    ) {
        long t0 = System.nanoTime();
        if (!nutritionMealPlanEnabled) {
            return MealPlanOutcome.nonProposed("FEATURE_DISABLED", "NOT_VALIDATED", "WF_FEATURE_DISABLED",
                    "Tính năng gợi ý thực đơn theo ngày hiện đang tắt.");
        }
        if (envelope == null || envelope.readiness() == ReadinessStatus.RESTRICTED) {
            return MealPlanOutcome.nonProposed("BLOCKED", "NOT_VALIDATED", "WF_NUTRITION_AUTHORITY_DENIED",
                    "Không có quyền truy cập ngữ cảnh dinh dưỡng cho học viên này.");
        }
        if (envelope.readiness() == ReadinessStatus.ERROR) {
            return MealPlanOutcome.nonProposed("ERROR", "NOT_VALIDATED", "WF_CONTEXT_QUERY_FAILED",
                    "Không thể đọc đầy đủ ngữ cảnh dinh dưỡng từ hệ thống.");
        }
        var period = envelope.resolvedPeriod();
        if (period == null || period.status() != AgentResolvedPeriod.Status.RESOLVED
                || period.startDate() == null || period.endExclusive() == null
                || !period.startDate().isBefore(period.endExclusive())) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "MISSING_OR_UNRESOLVED_PERIOD",
                    "Vui lòng chọn rõ khoảng ngày cần lập thực đơn.");
        }
        boolean chatOnly = isChatGoal(envelope);
        if (needsMealGoal(envelope)) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "WF_MISSING_NUTRITION_TARGET",
                    MealPlanChatPreferences.GOAL_QUESTION);
        }
        if (envelope.dietaryProfile() == null
                || envelope.dietaryProfile().allergyStatus() == AllergyStatus.UNKNOWN) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "WF_UNKNOWN_ALLERGIES",
                    "Chưa có thông tin dị ứng thực phẩm. Vui lòng khai báo dị ứng (hoặc xác nhận không có dị ứng) trước khi lập thực đơn.");
        }

        NutritionCatalogMealPort catalogPort = !chatOnly && catalogMealPortProvider != null
                ? catalogMealPortProvider.getIfAvailable()
                : null;
        if (!chatOnly && catalogPort == null) {
            return MealPlanOutcome.nonProposed("ERROR", "NOT_VALIDATED", "FOOD_DB_UNAVAILABLE",
                    "Cổng dữ liệu Food DB hiện không khả dụng.");
        }

        ZoneId zone = resolveTimezone(envelope.timeContext());
        Map<LocalDate, ResolvedDailyTargetContext> perDayTargets = resolvePerDayTargets(
                catalogPort, envelope, period.startDate(), period.endExclusive(), zone);
        boolean anyDayHasEffectiveTarget = perDayTargets.values().stream()
                .anyMatch(ResolvedDailyTargetContext::targetEffective);
        if (!chatOnly && !anyDayHasEffectiveTarget) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "WF_MISSING_NUTRITION_TARGET",
                    MealPlanChatPreferences.GOAL_QUESTION);
        }

        List<CatalogFoodSummary> publishedFoods = mealFoods(catalogPort, chatOnly);

        if (budget != null) {
            if (budget.remainingDeadlineMs() <= 0) {
                return MealPlanOutcome.nonProposed("PROVIDER_ERROR", "NOT_VALIDATED", "WF_PROVIDER_TIMEOUT",
                        "Đã hết thời gian xử lý (deadline tổng) trước khi gọi bộ đề xuất thực đơn.");
            }
            if (!budget.hasBudgetForModelCall(false)) {
                return MealPlanOutcome.nonProposed("BUDGET_EXCEEDED", "NOT_VALIDATED", "WF_BUDGET_EXCEEDED",
                        "Đã hết ngân sách lượt gọi model cho thao tác lập thực đơn.");
            }
            if (budget.providerAttempts() > 0 && !budget.hasOutputBound()) {
                return MealPlanOutcome.nonProposed("BUDGET_EXCEEDED", "NOT_VALIDATED", "WF_INSUFFICIENT_TOKEN_BUDGET",
                        "Không xác định được token đã tiêu thụ ở bước gọi provider trước; dừng gọi tiếp để không vượt ngân sách.");
            }
        }
        int effectiveTokenBudget = budget == null ? configuredMaxCompletionTokens
                : budget.outputAllowance(configuredMaxCompletionTokens);
        if (effectiveTokenBudget < MIN_VIABLE_COMPLETION_TOKENS) {
            return MealPlanOutcome.nonProposed("BUDGET_EXCEEDED", "NOT_VALIDATED", "WF_INSUFFICIENT_TOKEN_BUDGET",
                    "Ngân sách output token không đủ để đề xuất thực đơn hợp lệ.");
        }

        // Project Food DB candidates without internal UUIDs
        Map<String, CatalogFoodSummary> catalogByKey = new LinkedHashMap<>();
        List<Map<String, Object>> candidatePayload = new ArrayList<>();
        int idx = 1;
        for (CatalogFoodSummary f : publishedFoods) {
            String key = "food-" + (idx++);
            catalogByKey.put(key, f);
            List<Map<String, Object>> portionDtos = f.portions().stream().map(p -> {
                Map<String, Object> pm = new LinkedHashMap<>();
                pm.put("label", p.label());
                pm.put("gramsPerServing", p.gramsPerServing());
                pm.put("gramsPerMl", p.gramsPerMl());
                return pm;
            }).toList();
            candidatePayload.add(Map.of(
                    "catalogKey", key,
                    "name", f.name(),
                    "portions", portionDtos
            ));
        }

        Map<String, Object> modelContextPayload = new LinkedHashMap<>(envelope.toModelContext());
        if (chatOnly) {
            modelContextPayload.remove("nutritionTarget");
            modelContextPayload.remove("nutritionHistory");
            modelContextPayload.put("mealGoal", envelope.nutritionTarget().goalTypeName());
        }
        Map<String, String> verifiedScheduleDayTypes = new LinkedHashMap<>();
        for (ResolvedDailyTargetContext dtc : perDayTargets.values()) {
            if (dtc.scheduleContextVerified()) {
                verifiedScheduleDayTypes.put(dtc.date().toString(), dtc.authoritativeDayType());
            }
        }
        if (!verifiedScheduleDayTypes.isEmpty()) {
            modelContextPayload.put("authoritativeDayTypes", verifiedScheduleDayTypes);
        }

        long remainingDeadlineMs = budget != null
                ? Math.min(120_000L, budget.remainingDeadlineMs())
                : Math.max(1000L, aiProperties.readTimeoutMs());
        if (remainingDeadlineMs <= 0L) {
            return MealPlanOutcome.nonProposed("PROVIDER_ERROR", "NOT_VALIDATED", "WF_PROVIDER_TIMEOUT",
                    "Đã hết thời gian xử lý (deadline tổng) trước khi gửi yêu cầu đề xuất thực đơn.");
        }

        Map<String, Object> reqBody = new LinkedHashMap<>();
        reqBody.put("requestedPeriod", Map.of(
                "startDate", period.startDate().toString(),
                "endExclusive", period.endExclusive().toString(),
                "inclusiveEndDate", period.inclusiveEndDate().toString(),
                "totalDays", period.totalDays()
        ));
        reqBody.put("modelContext", modelContextPayload);
        reqBody.put("foodCandidates", candidatePayload);
        reqBody.put("budget", Map.of(
                "maxModelCalls", budget != null ? Math.min(1, budget.remainingModelCalls()) : 1,
                "maxCompletionTokensBudget", effectiveTokenBudget,
                "remainingRetries", budget != null ? budget.remainingRetries() : 1,
                "remainingDeadlineMs", remainingDeadlineMs
        ));

        RestClient boundedClient = buildDeadlineBoundedClient(remainingDeadlineMs);
        Map<?, ?> rawResp;
        try {
            rawResp = boundedClient.post()
                    .uri("/internal/v1/workflows/nutrition-meal-plan/propose")
                    .contentType(MediaType.APPLICATION_JSON)
                    .header("X-Internal-Service-Key", aiProperties.internalServiceKey() != null ? aiProperties.internalServiceKey() : "")
                    .body(reqBody)
                    .retrieve()
                    .body(Map.class);
        } catch (Exception ex) {
            boolean timedOut = isTimeoutException(ex) || (budget != null && budget.remainingDeadlineMs() <= 0);
            String errCode = timedOut ? "WF_PROVIDER_TIMEOUT" : "WF_PROVIDER_ERROR";
            if (budget != null) {
                budget.recordModelUsage(1, 0, 0, 0, 1, 0, null, null, null);
                budget.addStep(new WorkflowStepMetric(
                        budget.steps().size() + 1, WorkflowStepType.LLM_GENERATOR, WorkflowRoute.NUTRITION_MEAL_PLAN,
                        ResolutionMethod.CODE, 1, 0, 0, 0, 1, 0, null, null, null,
                        elapsedMs(t0), null, "FAILED", errCode
                ));
            }
            return MealPlanOutcome.failedTransportAttempt(
                    errCode,
                    timedOut
                            ? "Quá thời gian chờ (deadline tổng) khi gọi dịch vụ đề xuất thực đơn."
                            : ("Không thể kết nối dịch vụ đề xuất thực đơn: " + ex.getMessage()),
                    1
            );
        }

        if (rawResp == null) {
            if (budget != null) {
                budget.recordModelUsage(1, 0, 0, 0, 1, 0, null, null, null);
                budget.addStep(new WorkflowStepMetric(
                        budget.steps().size() + 1, WorkflowStepType.LLM_GENERATOR, WorkflowRoute.NUTRITION_MEAL_PLAN,
                        ResolutionMethod.CODE, 1, 0, 0, 0, 1, 0, null, null, null,
                        elapsedMs(t0), null, "FAILED", "WF_PROVIDER_EMPTY_RESPONSE"
                ));
            }
            return MealPlanOutcome.failedTransportAttempt(
                    "WF_PROVIDER_EMPTY_RESPONSE",
                    "Dịch vụ đề xuất thực đơn trả về dữ liệu rỗng.",
                    1
            );
        }

        String respStatus = str(rawResp.get("status"));
        String providerSource = str(rawResp.get("providerSource"));
        String model = str(rawResp.get("model"));
        String promptVersion = str(rawResp.get("promptVersion"));

        int modelCalls = 0;
        int attempts = 0;
        int retries = 0;
        Integer inTok = null;
        Integer outTok = null;
        Integer totTok = null;
        boolean tokensComplete = false;
        if (rawResp.get("usage") instanceof Map<?, ?> u) {
            modelCalls = toInt(u.get("modelCalls"), 0);
            attempts = toInt(u.get("providerAttempts"), 0);
            retries = toInt(u.get("retryCount"), 0);
            boolean rawComplete = Boolean.TRUE.equals(u.get("tokensComplete"));
            Integer parsedIn = toNullableInt(u.get("inputTokens"));
            Integer parsedOut = toNullableInt(u.get("outputTokens"));
            Integer parsedTot = toNullableInt(u.get("totalTokens"));
            if (attempts > 0 && rawComplete && parsedIn != null && parsedIn >= 0
                    && parsedOut != null && parsedOut >= 0) {
                inTok = parsedIn;
                outTok = parsedOut;
                totTok = parsedTot != null && parsedTot >= 0 ? parsedTot : (parsedIn + parsedOut);
                tokensComplete = true;
            }
        }

        // Enforce total operation deadline on return: never accept a late PROPOSED response after total deadline elapsed
        boolean lateAfterTotalDeadline = budget != null && budget.remainingDeadlineMs() <= 0;
        if (budget != null) {
            budget.recordModelUsage(modelCalls, 0, 0, 0, attempts, retries, inTok, outTok, totTok);
            if (budget.trace != null) budget.trace.model("MEALS", model, promptVersion,
                    modelCalls, inTok, outTok, elapsedMs(t0), respStatus);
            if (budget.trace != null) budget.trace.recovery("MEALS", retries,
                    str(rawResp.get("reviewCode")), "PROPOSED".equals(respStatus));
            String stepStatus = (!lateAfterTotalDeadline && "PROPOSED".equals(respStatus)) ? "SUCCEEDED" : "FAILED";
            String stopReason = lateAfterTotalDeadline
                    ? "WF_PROVIDER_TIMEOUT"
                    : ("PROPOSED".equals(respStatus) ? "NONE" : str(rawResp.get("errorCode")));
            budget.addStep(new WorkflowStepMetric(
                    budget.steps().size() + 1, WorkflowStepType.LLM_GENERATOR, WorkflowRoute.NUTRITION_MEAL_PLAN,
                    ResolutionMethod.CODE, modelCalls, 0, 0, 0, attempts, retries,
                    inTok, outTok, totTok, elapsedMs(t0), null,
                    stepStatus, stopReason
            ));
        }

        if (lateAfterTotalDeadline) {
            return new MealPlanOutcome(
                    "PROVIDER_ERROR",
                    "NOT_VALIDATED",
                    false,
                    false,
                    "WF_PROVIDER_TIMEOUT",
                    "Kết quả đề xuất thực đơn hoàn tất sau deadline tổng và đã bị loại bỏ.",
                    providerSource, model, promptVersion,
                    Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(),
                    modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete
            );
        }

        if ("INSUFFICIENT_DATA".equals(respStatus)) {
            return MealPlanOutcome.nonProposed("INSUFFICIENT_DATA", "NOT_VALIDATED", "NO_PUBLISHED_FOODS", str(rawResp.get("summary")));
        }
        if (!"PROPOSED".equals(respStatus)) {
            String errCode = str(rawResp.get("errorCode"));
            return new MealPlanOutcome(
                    "PROVIDER_ERROR",
                    "NOT_VALIDATED",
                    false,
                    false,
                    errCode != null ? errCode : "WF_PROVIDER_ERROR",
                    str(rawResp.get("errorMessage")) != null ? str(rawResp.get("errorMessage")) : "Meal plan proposer error",
                    providerSource, model, promptVersion,
                    Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(),
                    modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete
            );
        }

        return materializeAndValidate(
                rawResp, period, envelope, perDayTargets, publishedFoods, catalogByKey, catalogPort,
                providerSource, model, promptVersion,
                modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete, true
        );
    }

    /**
     * WF-27 deterministic revalidation & Food DB recalculation after user edits or dietary clarification.
     * Executes 0 LLM calls and 0 domain writes.
     */
    public MealPlanOutcome revalidateEditedDraft(
            WorkflowNutritionContextEnvelope envelope,
            Map<String, Object> existingDaysByIsoDate,
            String summary,
            List<String> suggestions,
            List<String> usedData,
            List<String> missingData,
            List<String> assumptions,
            List<String> limitations
    ) {
        if (!nutritionMealPlanEnabled) {
            return MealPlanOutcome.nonProposed("FEATURE_DISABLED", "NOT_VALIDATED", "WF_FEATURE_DISABLED",
                    "Tính năng gợi ý thực đơn theo ngày hiện đang tắt.");
        }
        if (envelope == null || envelope.readiness() == ReadinessStatus.RESTRICTED) {
            return MealPlanOutcome.nonProposed("BLOCKED", "NOT_VALIDATED", "WF_NUTRITION_AUTHORITY_DENIED",
                    "Không có quyền truy cập ngữ cảnh dinh dưỡng cho học viên này.");
        }
        if (envelope.readiness() == ReadinessStatus.ERROR) {
            return MealPlanOutcome.nonProposed("ERROR", "NOT_VALIDATED", "WF_CONTEXT_QUERY_FAILED",
                    "Không thể đọc đầy đủ ngữ cảnh dinh dưỡng từ hệ thống.");
        }
        var period = envelope.resolvedPeriod();
        if (period == null || period.status() != AgentResolvedPeriod.Status.RESOLVED
                || period.startDate() == null || period.endExclusive() == null
                || !period.startDate().isBefore(period.endExclusive())) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "MISSING_OR_UNRESOLVED_PERIOD",
                    "Vui lòng chọn rõ khoảng ngày cần lập thực đơn.");
        }
        boolean chatOnly = isChatGoal(envelope);
        if (needsMealGoal(envelope)) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "WF_MISSING_NUTRITION_TARGET",
                    MealPlanChatPreferences.GOAL_QUESTION);
        }
        if (envelope.dietaryProfile() == null
                || envelope.dietaryProfile().allergyStatus() == AllergyStatus.UNKNOWN) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "WF_UNKNOWN_ALLERGIES",
                    "Chưa có thông tin dị ứng thực phẩm. Vui lòng khai báo dị ứng (hoặc xác nhận không có dị ứng) trước khi lập thực đơn.");
        }
        if (existingDaysByIsoDate == null || existingDaysByIsoDate.isEmpty()) {
            return MealPlanOutcome.nonProposed("VALIDATION_FAILED", "NOT_VALIDATED", "WF_MEAL_PLAN_EMPTY_DAYS",
                    "Bản nháp chưa có thực đơn từng ngày để tính lại.");
        }

        NutritionCatalogMealPort catalogPort = !chatOnly && catalogMealPortProvider != null
                ? catalogMealPortProvider.getIfAvailable()
                : null;
        if (!chatOnly && catalogPort == null) {
            return MealPlanOutcome.nonProposed("ERROR", "NOT_VALIDATED", "FOOD_DB_UNAVAILABLE",
                    "Cổng dữ liệu Food DB hiện không khả dụng.");
        }

        ZoneId zone = resolveTimezone(envelope.timeContext());
        Map<LocalDate, ResolvedDailyTargetContext> perDayTargets = resolvePerDayTargets(
                catalogPort, envelope, period.startDate(), period.endExclusive(), zone);
        boolean anyDayHasEffectiveTarget = perDayTargets.values().stream()
                .anyMatch(ResolvedDailyTargetContext::targetEffective);
        if (!chatOnly && !anyDayHasEffectiveTarget) {
            return MealPlanOutcome.nonProposed("NEEDS_INPUT", "INPUT_UNKNOWN", "WF_MISSING_NUTRITION_TARGET",
                    MealPlanChatPreferences.GOAL_QUESTION);
        }

        List<CatalogFoodSummary> publishedFoods = mealFoods(catalogPort, chatOnly);

        List<Map<String, Object>> daysList = new ArrayList<>();
        LocalDate cur = period.startDate();
        while (cur.isBefore(period.endExclusive())) {
            Object rawDay = existingDaysByIsoDate.get(cur.toString());
            if (rawDay instanceof Map<?, ?> dayMap) {
                Map<String, Object> copy = new LinkedHashMap<>();
                dayMap.forEach((k, v) -> copy.put(String.valueOf(k), v));
                copy.putIfAbsent("date", cur.toString());
                daysList.add(copy);
            }
            cur = cur.plusDays(1);
        }
        Map<String, Object> syntheticResp = new LinkedHashMap<>();
        syntheticResp.put("days", daysList);
        if (summary != null) syntheticResp.put("summary", summary);
        if (suggestions != null) syntheticResp.put("suggestions", suggestions);
        if (usedData != null) syntheticResp.put("usedData", usedData);
        if (missingData != null) syntheticResp.put("missingData", missingData);
        if (assumptions != null) syntheticResp.put("assumptions", assumptions);
        if (limitations != null) syntheticResp.put("limitations", limitations);

        return materializeAndValidate(
                syntheticResp, period, envelope, perDayTargets, publishedFoods, Map.of(), catalogPort,
                "CODE_REVALIDATION", null, null,
                0, 0, 0, null, null, null, false, false
        );
    }

    private RestClient buildDeadlineBoundedClient(long remainingDeadlineMs) {
        int timeoutMs = (int) Math.min(Integer.MAX_VALUE, Math.max(1L, remainingDeadlineMs));
        int connectMs = (int) Math.min(Math.max(1, aiProperties.connectTimeoutMs()), timeoutMs);
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(connectMs);
        rf.setReadTimeout(timeoutMs);
        return RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(rf)
                .build();
    }

    private static boolean needsMealGoal(WorkflowNutritionContextEnvelope envelope) {
        var target = envelope.nutritionTarget();
        if (isChatGoal(envelope)) return target.goalTypeName() == null;
        return target == null || target.availability() != SectionAvailability.AVAILABLE
                || target.effectiveTargets().isEmpty() || "PAUSED".equalsIgnoreCase(target.goalStatus());
    }

    private static List<CatalogFoodSummary> mealFoods(NutritionCatalogMealPort port, boolean chatOnly) {
        return chatOnly ? List.of() : port.listPublishedFoods(MAX_FOOD_CANDIDATES);
    }

    private static boolean isChatGoal(WorkflowNutritionContextEnvelope envelope) {
        return envelope.nutritionTarget() != null && "CHAT_ONLY".equals(envelope.nutritionTarget().availabilityReason());
    }

    private Map<LocalDate, ResolvedDailyTargetContext> resolvePerDayTargets(
            NutritionCatalogMealPort catalogPort,
            WorkflowNutritionContextEnvelope envelope,
            LocalDate startDate,
            LocalDate endExclusive,
            ZoneId zone
    ) {
        if (isChatGoal(envelope)) return Map.of();
        Optional<Map<LocalDate, ResolvedDailyTargetContext>> fromPort =
                catalogPort.resolveDailyTargetsForRange(
                        envelope.actorId(), envelope.studentId(), startDate, endExclusive, zone);
        if (fromPort != null && fromPort.isPresent() && !fromPort.get().isEmpty()) {
            return fromPort.get();
        }

        // Envelope fallback (e.g., standalone unit tests without DB target port):
        // evaluates half-open [effectiveFrom, effectiveUntil) per date and marks schedule context as unverified.
        NutritionTargetSection nt = envelope.nutritionTarget();
        boolean goalActive = nt != null
                && nt.availability() == SectionAvailability.AVAILABLE
                && (nt.goalStatus() == null || "ACTIVE".equalsIgnoreCase(nt.goalStatus()));
        Map<LocalDate, ResolvedDailyTargetContext> map = new LinkedHashMap<>();
        LocalDate cur = startDate;
        while (cur.isBefore(endExclusive)) {
            boolean inWindow = goalActive
                    && (nt.effectiveFrom() == null || !cur.isBefore(nt.effectiveFrom()))
                    && (nt.effectiveUntil() == null || cur.isBefore(nt.effectiveUntil()));
            List<ResolvedDailyTargetNutrient> dayTargets = new ArrayList<>();
            if (inWindow && nt != null) {
                for (NutritionTargetSummary s : nt.effectiveTargets()) {
                    dayTargets.add(new ResolvedDailyTargetNutrient(
                            s.nutrientCode(),
                            s.unitCode(),
                            s.unitCode(),
                            s.dayType() != null ? s.dayType() : "DEFAULT",
                            s.targetAmount(),
                            "DEFAULT".equalsIgnoreCase(s.dayType()) ? "DEFAULT" : "DAY_TYPE"
                    ));
                }
            }
            map.put(cur, new ResolvedDailyTargetContext(
                    cur,
                    inWindow && !dayTargets.isEmpty(),
                    nt != null ? nt.nutritionGoalId() : null,
                    nt != null ? nt.activeTargetVersionId() : null,
                    nt != null ? nt.targetVersionNumber() : null,
                    nt != null ? nt.effectiveFrom() : null,
                    nt != null ? nt.effectiveUntil() : null,
                    "HALF_OPEN",
                    "DEFAULT",
                    "SCHEDULE_CONTEXT_UNAVAILABLE",
                    false,
                    List.copyOf(dayTargets)
            ));
            cur = cur.plusDays(1);
        }
        return Map.copyOf(map);
    }

    private MealPlanOutcome materializeAndValidate(
            Map<?, ?> rawResp,
            AgentResolvedPeriod period,
            WorkflowNutritionContextEnvelope envelope,
            Map<LocalDate, ResolvedDailyTargetContext> perDayTargets,
            List<CatalogFoodSummary> publishedFoods,
            Map<String, CatalogFoodSummary> catalogByKey,
            NutritionCatalogMealPort catalogPort,
            String providerSource,
            String model,
            String promptVersion,
            int modelCalls,
            int attempts,
            int retries,
            Integer inTok,
            Integer outTok,
            Integer totTok,
            boolean tokensComplete,
            boolean checkForbiddenProviderKeys
    ) {
        if (checkForbiddenProviderKeys && containsForbiddenKeys(rawResp)) {
            return failValidation("WF_FORBIDDEN_AUTHORITY_OUTPUT",
                    "Provider output attempted to emit forbidden authority/target/verification key.",
                    providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
        }
        if (!(rawResp.get("days") instanceof List<?> rawDays) || rawDays.isEmpty()) {
            return failValidation("WF_MEAL_PLAN_EMPTY_DAYS", "Meal plan output missing days.",
                    providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
        }

        Set<String> expectedDates = new LinkedHashSet<>();
        LocalDate cur = period.startDate();
        while (cur.isBefore(period.endExclusive())) {
            expectedDates.add(cur.toString());
            cur = cur.plusDays(1);
        }

        Map<String, Object> daysByIsoDate = new LinkedHashMap<>();
        // Only reuse identical portions within this validation of this catalog snapshot.
        record PortionKey(UUID food, UUID revision, BigDecimal quantity, String basis, UUID portion) {}
        Map<PortionKey, CatalogCalculationResult> calculations = new LinkedHashMap<>();
        List<Map<String, Object>> findings = new ArrayList<>();
        List<Map<String, Object>> unresolvedItems = new ArrayList<>();
        boolean planTotalsComplete = true;
        boolean hasAllergyEvidenceFinding = false;
        boolean hasRestrictionEvidenceFinding = false;

        List<String> allergies = envelope.dietaryProfile().allergies();
        List<String> restrictions = envelope.dietaryProfile().foodRestrictions();
        boolean envelopeHasDaySpecificTargets = envelope.nutritionTarget().effectiveTargets().stream()
                .anyMatch(t -> t.dayType() != null && !"DEFAULT".equalsIgnoreCase(t.dayType()));

        for (Object dObj : rawDays) {
            if (!(dObj instanceof Map<?, ?> dMap)) {
                return failValidation("WF_MEAL_PLAN_INVALID_DAY", "Invalid day entry.",
                        providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
            }
            String isoDate = str(dMap.get("date"));
            if (isoDate == null || !expectedDates.contains(isoDate) || daysByIsoDate.containsKey(isoDate)) {
                return failValidation("WF_MEAL_PLAN_DATE_OUT_OF_RANGE",
                        "Day date out of requested range or duplicated: " + isoDate,
                        providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
            }
            // Only the server's edit path can intentionally omit meals on a specific date.
            if (!checkForbiddenProviderKeys && "CODE_REVALIDATION".equals(providerSource)
                    && PlanPatch.mealSkip(isoDate).equals(dMap)) {
                daysByIsoDate.put(isoDate,PlanPatch.mealSkip(isoDate));
                planTotalsComplete=false;
                continue;
            }
            LocalDate parsedDate = LocalDate.parse(isoDate);
            String llmDeclaredDayType = str(dMap.get("dayType")) != null
                    ? str(dMap.get("dayType")).trim().toUpperCase(Locale.ROOT)
                    : "DEFAULT";

            ResolvedDailyTargetContext dayTargetCtx = perDayTargets.get(parsedDate);
            DayTypeEvaluation dayTypeEval = evaluateDayType(
                    isoDate, llmDeclaredDayType, dayTargetCtx, envelopeHasDaySpecificTargets, findings);

            if (!(dMap.get("meals") instanceof List<?> rawMeals) || rawMeals.isEmpty()) {
                return failValidation("WF_MEAL_PLAN_EMPTY_MEALS",
                        "Meal plan day must contain at least one meal: " + isoDate,
                        providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
            }

            List<Map<String, Object>> materializedMeals = new ArrayList<>();
            BigDecimal dayKcal = BigDecimal.ZERO;
            BigDecimal dayProtein = BigDecimal.ZERO;
            BigDecimal dayCarb = BigDecimal.ZERO;
            BigDecimal dayFat = BigDecimal.ZERO;
            boolean dayTotalsComplete = true;
            boolean dayHasConflict = false;
            boolean dayHasActionRequired = false;
            boolean dayHasUnverified = dayTypeEval.unverified();

            for (Object mObj : rawMeals) {
                if (!(mObj instanceof Map<?, ?> mMap)) {
                    return failValidation("WF_MEAL_PLAN_INVALID_MEAL", "Invalid meal entry.",
                            providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
                }
                if (!(mMap.get("items") instanceof List<?> rawItems) || rawItems.isEmpty()) {
                    return failValidation("WF_MEAL_PLAN_EMPTY_ITEMS",
                            "Meal must contain at least one item on " + isoDate,
                            providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
                }
                String mealSlot = str(mMap.get("mealSlot"));
                String title = str(mMap.get("title"));
                List<Map<String, Object>> materializedItems = new ArrayList<>();
                BigDecimal mealKcal = BigDecimal.ZERO;
                BigDecimal mealProtein = BigDecimal.ZERO;
                BigDecimal mealCarb = BigDecimal.ZERO;
                BigDecimal mealFat = BigDecimal.ZERO;
                boolean mealTotalsComplete = true;

                for (Object iObj : rawItems) {
                    if (!(iObj instanceof Map<?, ?> iMap)) {
                        return failValidation("WF_MEAL_PLAN_INVALID_ITEM", "Invalid meal item.",
                                providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
                    }
                    String existingItemId = str(iMap.get("itemId"));
                    String catalogFoodIdStr = str(iMap.get("catalogFoodId"));
                    String catalogKey = str(iMap.get("catalogKey"));
                    String foodQuery = str(iMap.get("foodNameQuery"));
                    BigDecimal quantity = toBigDecimal(iMap.get("quantity"));
                    String basis = str(iMap.get("basis")) != null ? str(iMap.get("basis")) : "GRAM";
                    String portionLabel = str(iMap.get("portionLabel"));
                    String prepState = str(iMap.get("preparationState")) != null ? str(iMap.get("preparationState")) : "UNSPECIFIED";
                    Integer seq = toNullableInt(iMap.get("sequenceNumber"));

                    if (quantity == null || quantity.signum() <= 0) {
                        return failValidation("WF_MEAL_PLAN_INVALID_QUANTITY", "Quantity must be > 0.",
                                providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
                    }

                    // 1. Deterministic Food DB match
                    CatalogFoodSummary matched = null;
                    String matchIssue = null;
                    List<CatalogFoodSummary> ambiguousCandidates = List.of();
                    if (isChatGoal(envelope)) {
                        // Never resolve a supplied id, even when revalidating a previously saved edit.
                        catalogFoodIdStr = null;
                        catalogKey = null;
                        matchIssue = "FOOD_NOT_FOUND";
                    } else if (catalogFoodIdStr != null && !catalogFoodIdStr.isBlank()) {
                        try {
                            UUID foodUuid = UUID.fromString(catalogFoodIdStr.trim());
                            matched = publishedFoods.stream()
                                    .filter(f -> foodUuid.equals(f.foodId()))
                                    .findFirst()
                                    .orElse(null);
                            if (matched == null) {
                                CatalogCalculationResult probe = catalogPort.calculateForFood(foodUuid, quantity, basis, null);
                                if (probe.food() != null && probe.status() != CalculationStatus.FOOD_NOT_FOUND) {
                                    matched = probe.food();
                                } else {
                                    matchIssue = "FOOD_NOT_FOUND";
                                }
                            }
                        } catch (IllegalArgumentException ex) {
                            matchIssue = "FOOD_NOT_FOUND";
                        }
                    } else if (catalogKey != null && catalogByKey.containsKey(catalogKey)) {
                        matched = catalogByKey.get(catalogKey);
                        if (foodQuery != null && !matched.name().equalsIgnoreCase(foodQuery.trim())) {
                            matched = null;
                            matchIssue = "CATALOG_NAME_MISMATCH";
                        }
                    } else if (catalogKey != null) {
                        matchIssue = "UNKNOWN_CATALOG_KEY";
                    } else if (foodQuery != null && !foodQuery.isBlank()) {
                        List<CatalogFoodSummary> nameMatches = findByQuery(publishedFoods, foodQuery);
                        if (nameMatches.isEmpty()) {
                            matchIssue = "FOOD_NOT_FOUND";
                        } else if (nameMatches.size() > 1) {
                            matchIssue = "AMBIGUOUS_FOOD_MATCH";
                            ambiguousCandidates = nameMatches.stream().limit(10).toList();
                        } else {
                            matched = nameMatches.getFirst();
                        }
                    } else {
                        matchIssue = "FOOD_NOT_FOUND";
                    }

                    String stableItemId = (existingItemId != null && !existingItemId.isBlank())
                            ? existingItemId.trim()
                            : UUID.randomUUID().toString();
                    Map<String, Object> itemOut = new LinkedHashMap<>();
                    itemOut.put("itemId", stableItemId);
                    itemOut.put("sequenceNumber", seq != null ? seq : materializedItems.size() + 1);
                    itemOut.put("foodNameQuery", foodQuery);
                    itemOut.put("quantity", quantity);
                    itemOut.put("basis", basis);
                    itemOut.put("portionLabel", portionLabel);
                    itemOut.put("preparationState", prepState);

                    if (matched == null) {
                        mealTotalsComplete = false;
                        dayTotalsComplete = false;
                        planTotalsComplete = false;
                        // A named food outside the reference catalog is a valid proposed item.
                        // Explicit invalid IDs/keys still require correction; ambiguous names stay custom.
                        if (catalogFoodIdStr == null && catalogKey == null && foodQuery != null
                                && !foodQuery.isBlank() && ("FOOD_NOT_FOUND".equals(matchIssue)
                                || "AMBIGUOUS_FOOD_MATCH".equals(matchIssue))) {
                            itemOut.put("foodSource", "CUSTOM");
                            itemOut.put("resolutionStatus", "CUSTOM_REFERENCE");
                            itemOut.put("computedNutrients", null);
                            itemOut.put("nutritionSource", "UNKNOWN");
                            // A display-only estimate must never enter catalog totals or target comparison.
                            if (isChatGoal(envelope) && "GRAM".equals(basis)
                                    && iMap.get("aiKcalPer100g") instanceof Number density
                                    && density.doubleValue() >= 0 && density.doubleValue() <= 900
                                    && density.doubleValue() == density.intValue()) {
                                itemOut.put("aiKcalPer100g", density.intValue());
                            }
                            itemOut.put("allergenVerificationStatus", allergies.isEmpty() ? "NOT_APPLICABLE_NONE_DECLARED" : "UNVERIFIED");
                            itemOut.put("restrictionVerificationStatus", restrictions.isEmpty() ? "NOT_APPLICABLE_NONE_DECLARED" : "UNVERIFIED");
                            String queryLower = foodQuery.toLowerCase(Locale.ROOT);
                            if (findKeywordMatch(queryLower, allergies) != null || findKeywordMatch(queryLower, restrictions) != null) {
                                dayHasConflict = true;
                                findings.add(itemFinding("BLOCKER", "CONFLICT_DETECTED", "CUSTOM_FOOD_DIETARY_CONFLICT",
                                        isoDate, mealSlot, stableItemId, "Món đề xuất trùng với dị ứng hoặc hạn chế bạn đã khai báo: " + foodQuery));
                            }
                            dayHasUnverified = true;
                            if (!isChatGoal(envelope)) findings.add(itemFinding("UNVERIFIED", "CUSTOM_REFERENCE", "CUSTOM_FOOD_NUTRIENTS_UNKNOWN",
                                    isoDate, mealSlot, stableItemId, "Món ngoài danh mục tham khảo; chưa có dữ liệu dinh dưỡng đã đối chiếu."));
                            materializedItems.add(itemOut);
                            continue;
                        }
                        dayHasActionRequired = true;
                        itemOut.put("resolutionStatus", matchIssue);
                        itemOut.put("computedNutrients", null);
                        itemOut.put("allergenVerificationStatus", allergies.isEmpty() ? "NOT_APPLICABLE_NONE_DECLARED" : "UNVERIFIED");
                        itemOut.put("restrictionVerificationStatus", restrictions.isEmpty() ? "NOT_APPLICABLE_NONE_DECLARED" : "UNVERIFIED");
                        List<Map<String, Object>> candidateOptions = ambiguousCandidates.stream()
                                .map(NutritionMealPlanService::toCandidateOptionDto)
                                .toList();
                        if (!candidateOptions.isEmpty()) {
                            itemOut.put("candidateOptions", candidateOptions);
                        }
                        Map<String, Object> ur = new LinkedHashMap<>();
                        ur.put("itemId", stableItemId);
                        ur.put("date", isoDate);
                        ur.put("mealSlot", mealSlot != null ? mealSlot : "UNKNOWN");
                        ur.put("foodNameQuery", foodQuery != null ? foodQuery : "");
                        ur.put("reason", matchIssue);
                        if (!candidateOptions.isEmpty()) {
                            ur.put("candidateOptions", candidateOptions);
                        }
                        unresolvedItems.add(ur);
                        Map<String, Object> itemFinding = finding("ACTION_REQUIRED", "UNRESOLVED_ITEM", matchIssue, isoDate,
                                "Không thể đối chiếu đơn nhất thực phẩm trong Food DB: " + (foodQuery != null ? foodQuery : ""));
                        itemFinding.put("mealSlot", mealSlot);
                        itemFinding.put("itemId", stableItemId);
                        findings.add(itemFinding);
                        materializedItems.add(itemOut);
                        continue;
                    }

                    itemOut.put("catalogFoodId", matched.foodId().toString());
                    if (matched.fdcId() > 0) itemOut.put("catalogFdcId", matched.fdcId());
                    itemOut.put("catalogFoodName", matched.name());
                    itemOut.put("catalogRevisionId", matched.revisionId().toString());
                    itemOut.put("catalogRevisionNumber", matched.revisionNumber());
                    itemOut.put("catalogSourceRecordVersion", matched.sourceRecordVersion());
                    itemOut.put("catalogSourceUrl", matched.sourceUrl());
                    itemOut.put("availablePortions", matched.portions().stream().map(p -> {
                        Map<String, Object> pm = new LinkedHashMap<>();
                        pm.put("label", p.label());
                        pm.put("gramsPerServing", p.gramsPerServing());
                        pm.put("gramsPerMl", p.gramsPerMl());
                        return pm;
                    }).toList());

                    // 2. Raw vs Cooked check (never silently convert)
                    String nameLower = matched.name().toLowerCase(Locale.ROOT);
                    boolean foodIsRaw = nameLower.contains("raw") || nameLower.contains("sống") || nameLower.contains("chưa nấu");
                    boolean foodIsCooked = nameLower.contains("cooked") || nameLower.contains("luộc")
                            || nameLower.contains("nướng") || nameLower.contains("nấu chín")
                            || matched.fdcId() > 0 && nameLower.contains("chín");
                    if (("RAW".equals(prepState) && foodIsCooked) || ("COOKED".equals(prepState) && foodIsRaw)) {
                        dayHasActionRequired = true;
                        findings.add(itemFinding("ACTION_REQUIRED", "CONFLICT_DETECTED", "PREPARATION_STATE_MISMATCH", isoDate,
                                mealSlot, stableItemId,
                                "Trạng thái sống/chín đề xuất (" + prepState + ") không khớp thực phẩm Food DB (" + matched.name() + ")."));
                        itemOut.put("preparationStatus", "MISMATCH");
                    } else if (!"UNSPECIFIED".equals(prepState) && !foodIsRaw && !foodIsCooked) {
                        dayHasUnverified = true;
                        findings.add(itemFinding("UNVERIFIED", "INSUFFICIENT_EVIDENCE", "PREPARATION_STATE_UNVERIFIED", isoDate,
                                mealSlot, stableItemId,
                                "Food DB không ghi rõ sống/chín cho " + matched.name() + "; không tự quy đổi hệ số nấu."));
                        itemOut.put("preparationStatus", "UNVERIFIED");
                    } else {
                        itemOut.put("preparationStatus", "MATCHED");
                    }

                    // 3. Allergy & Restriction verification:
                    // Keyword hit -> CONFLICT_DETECTED (BLOCKER).
                    // No keyword hit when allergies/restrictions declared -> UNVERIFIED (absence of keyword in food name
                    // is NEVER proof that the food lacks the allergen/restricted ingredient, because Food DB lacks structured ingredient/allergen metadata).
                    if (allergies.isEmpty()) {
                        itemOut.put("allergenVerificationStatus", "NOT_APPLICABLE_NONE_DECLARED");
                        itemOut.put("allergenEvidence", "NONE_DECLARED_EXPLICITLY");
                    } else {
                        String allergenHit = findKeywordMatch(nameLower, allergies);
                        if (allergenHit != null) {
                            dayHasConflict = true;
                            itemOut.put("allergenVerificationStatus", "CONFLICT_DETECTED");
                            itemOut.put("allergenEvidence", "NAME_KEYWORD_MATCH:" + allergenHit);
                            findings.add(itemFinding("BLOCKER", "CONFLICT_DETECTED", "ALLERGEN_CONFLICT", isoDate,
                                    mealSlot, stableItemId,
                                    "Thực phẩm " + matched.name() + " trùng với dị ứng đã khai báo (" + allergenHit + ")."));
                        } else {
                            dayHasUnverified = true;
                            itemOut.put("allergenVerificationStatus", "UNVERIFIED");
                            itemOut.put("allergenEvidence", "INSUFFICIENT_FOOD_DB_INGREDIENT_EVIDENCE");
                            if (!hasAllergyEvidenceFinding) {
                                hasAllergyEvidenceFinding = true;
                                findings.add(unverifiedEvidenceFinding(
                                        "ALLERGEN_INGREDIENT_EVIDENCE_LIMITED",
                                        isoDate,
                                        "Food DB hiện chỉ lưu tên món và chỉ số dinh dưỡng (chưa có bảng thành phần/dị ứng có cấu trúc). "
                                                + "Việc tên món không chứa từ khóa dị ứng không chứng minh món không chứa allergen; kiểm tra dị ứng vẫn ở trạng thái UNVERIFIED."
                                ));
                            }
                        }
                    }

                    if (restrictions.isEmpty()) {
                        itemOut.put("restrictionVerificationStatus", "NOT_APPLICABLE_NONE_DECLARED");
                        itemOut.put("restrictionEvidence", "NONE_DECLARED");
                    } else {
                        String restrictionHit = findKeywordMatch(nameLower, restrictions);
                        if (restrictionHit != null) {
                            dayHasConflict = true;
                            itemOut.put("restrictionVerificationStatus", "CONFLICT_DETECTED");
                            itemOut.put("restrictionEvidence", "NAME_KEYWORD_MATCH:" + restrictionHit);
                            findings.add(finding("BLOCKER", "CONFLICT_DETECTED", "FOOD_RESTRICTION_CONFLICT", isoDate,
                                    "Thực phẩm " + matched.name() + " trùng với hạn chế ăn uống (" + restrictionHit + ")."));
                        } else {
                            dayHasUnverified = true;
                            itemOut.put("restrictionVerificationStatus", "UNVERIFIED");
                            itemOut.put("restrictionEvidence", "INSUFFICIENT_FOOD_DB_INGREDIENT_EVIDENCE");
                            if (!hasRestrictionEvidenceFinding) {
                                hasRestrictionEvidenceFinding = true;
                                findings.add(unverifiedEvidenceFinding(
                                        "FOOD_RESTRICTION_EVIDENCE_LIMITED",
                                        isoDate,
                                        "Food DB chưa có bảng thành phần/nhãn chế độ ăn có cấu trúc để xác minh đầy đủ hạn chế ăn uống đã khai báo; kiểm tra hạn chế ở trạng thái UNVERIFIED."
                                ));
                            }
                        }
                    }

                    // 4. Resolve portionId when SERVING/MILLILITRE
                    UUID portionId = null;
                    if ("SERVING".equals(basis) || "MILLILITRE".equals(basis)) {
                        portionId = resolvePortionId(matched.portions(), portionLabel);
                    }

                    // 5. Deterministic calculation via NutritionCatalogMealPort (decoupled from allergen/restriction verification)
                    var key = new PortionKey(matched.foodId(), matched.revisionId(), quantity.stripTrailingZeros(), basis, portionId);
                    CatalogCalculationResult calc = calculations.computeIfAbsent(key,
                            k -> catalogPort.calculateForFood(k.food(), k.quantity(), k.basis(), k.portion()));
                    if (calc.food() != null && !key.revision().equals(calc.food().revisionId())) {
                        return failValidation("WF_MEAL_PLAN_CATALOG_CHANGED", "Food revision changed during calculation.",
                                providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
                    }
                    if (calc.status() != CalculationStatus.COMPUTED) {
                        mealTotalsComplete = false;
                        dayTotalsComplete = false;
                        planTotalsComplete = false;
                        dayHasActionRequired = true;
                        itemOut.put("resolutionStatus", calc.status().name());
                        itemOut.put("missingNutrients", calc.missingNutrients());
                        itemOut.put("computedNutrients", null);
                        unresolvedItems.add(Map.of(
                                "date", isoDate,
                                "mealSlot", mealSlot != null ? mealSlot : "UNKNOWN",
                                "foodNameQuery", matched.name(),
                                "reason", calc.status().name(),
                                "missingNutrients", calc.missingNutrients()
                        ));
                        findings.add(itemFinding("ACTION_REQUIRED", "INCOMPLETE_CALCULATION", calc.status().name(), isoDate,
                                mealSlot, stableItemId,
                                "Thiếu quy đổi hoặc chỉ số dinh dưỡng cho " + matched.name() + " (" + calc.reasonCode() + "); không tự thay bằng 0."));
                    } else {
                        itemOut.put("resolutionStatus", "COMPUTED");
                        itemOut.put("computedGrams", round4(calc.grams()));
                        itemOut.put("computedNutrients", Map.of(
                                "energyKcal", round2(calc.energyKcal()),
                                "proteinG", round2(calc.proteinG()),
                                "carbohydrateG", round2(calc.carbohydrateG()),
                                "fatG", round2(calc.fatG())
                        ));
                        mealKcal = mealKcal.add(calc.energyKcal());
                        mealProtein = mealProtein.add(calc.proteinG());
                        mealCarb = mealCarb.add(calc.carbohydrateG());
                        mealFat = mealFat.add(calc.fatG());
                    }
                    materializedItems.add(itemOut);
                }

                Map<String, Object> mealOut = new LinkedHashMap<>();
                mealOut.put("mealSlot", mealSlot);
                mealOut.put("title", title);
                mealOut.put("totalsComplete", mealTotalsComplete);
                mealOut.put("totals", mealTotalsComplete ? Map.of(
                        "energyKcal", round2(mealKcal),
                        "proteinG", round2(mealProtein),
                        "carbohydrateG", round2(mealCarb),
                        "fatG", round2(mealFat)
                ) : null);
                mealOut.put("items", materializedItems);
                if (!checkForbiddenProviderKeys) {
                    for (String key : List.of("mealId", "time", "suggestedTime", "timeStatus")) {
                        if (mMap.get(key) instanceof String value) mealOut.put(key, value);
                    }
                }
                materializedMeals.add(mealOut);

                if (mealTotalsComplete) {
                    dayKcal = dayKcal.add(mealKcal);
                    dayProtein = dayProtein.add(mealProtein);
                    dayCarb = dayCarb.add(mealCarb);
                    dayFat = dayFat.add(mealFat);
                } else {
                    dayTotalsComplete = false;
                    planTotalsComplete = false;
                }
            }

            Map<String, Object> targetComparison;
            if (isChatGoal(envelope)) {
                targetComparison = new LinkedHashMap<>();
                targetComparison.put("overallStatus", "CHAT_GOAL_ONLY");
                targetComparison.put("targetEffectiveOnDate", false);
                targetComparison.put("targetMet", null);
                targetComparison.put("totalsComplete", dayTotalsComplete);
                dayHasUnverified = true;
                if (isoDate.equals(period.startDate().toString())) findings.add(finding("UNVERIFIED", "TARGET_COVERAGE", "CHAT_GOAL_ONLY", isoDate,
                        "Thực đơn gợi ý theo yêu cầu của bạn. Hãy kiểm tra thành phần và khẩu phần trước khi dùng."));
            } else {
                targetComparison = compareWithEffectiveTarget(isoDate, dayTypeEval, dayTargetCtx,
                        dayTotalsComplete, dayKcal, dayProtein, dayCarb, dayFat, findings);
                if (!Boolean.TRUE.equals(targetComparison.get("targetEffectiveOnDate"))
                        || "PARTIAL_UNIT_INCOMPATIBLE".equals(targetComparison.get("overallStatus"))) {
                    dayHasActionRequired = true;
                }
            }

            String dayValidationStatus = dayHasConflict ? "CONFLICT_DETECTED"
                    : (dayHasActionRequired ? "ACTION_REQUIRED"
                    : (dayHasUnverified ? "UNVERIFIED" : "VALIDATED"));

            Map<String, Object> dayOut = new LinkedHashMap<>();
            dayOut.put("date", isoDate);
            dayOut.put("dayType", dayTypeEval.effectiveDayType());
            dayOut.put("llmDeclaredDayType", llmDeclaredDayType);
            dayOut.put("dayTypeSource", dayTypeEval.dayTypeSource());
            dayOut.put("dayTypeVerificationStatus", dayTypeEval.verificationStatus());
            dayOut.put("totalsComplete", dayTotalsComplete);
            dayOut.put("validationStatus", dayValidationStatus);
            dayOut.put("fullyValidated", "VALIDATED".equals(dayValidationStatus));
            dayOut.put("totals", dayTotalsComplete ? Map.of(
                    "energyKcal", round2(dayKcal),
                    "proteinG", round2(dayProtein),
                    "carbohydrateG", round2(dayCarb),
                    "fatG", round2(dayFat)
            ) : null);
            dayOut.put("targetComparison", targetComparison);
            dayOut.put("meals", com.fitnesscoaching.platform.modules.nutrition.MealTimeSuggestions.suggest(
                    materializedMeals, envelope.dietaryProfile().dietaryPreferences(),
                    (int) java.time.temporal.ChronoUnit.DAYS.between(period.startDate(), parsedDate) + 1));
            dayOut.put("notes", str(dMap.get("notes")));
            daysByIsoDate.put(isoDate, dayOut);
        }

        if (daysByIsoDate.size() != expectedDates.size()) {
            // Keep only materialized days for a bounded repair. This result is never acceptable.
            if (!daysByIsoDate.isEmpty() && unresolvedItems.isEmpty()
                    && findings.stream().noneMatch(f -> Set.of("BLOCKER", "ACTION_REQUIRED").contains(String.valueOf(f.get("severity"))))) {
                return new MealPlanOutcome("VALIDATION_FAILED", "NOT_VALIDATED", false, false,
                        "WF_MEAL_PLAN_INCOMPLETE_RANGE", "Thiếu một ngày thực đơn.", providerSource, model, promptVersion,
                        daysByIsoDate, null, List.of(), List.of(), List.of(), List.of(), List.of(), findings, unresolvedItems,
                        modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
            }
            return failValidation("WF_MEAL_PLAN_INCOMPLETE_RANGE",
                    "Meal plan did not cover all dates in requested range (" + daysByIsoDate.size() + "/" + expectedDates.size() + ").",
                    providerSource, model, promptVersion, modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete);
        }

        boolean hasConflict = findings.stream().anyMatch(f -> "BLOCKER".equals(f.get("severity")));
        boolean hasActionRequired = !unresolvedItems.isEmpty()
                || findings.stream().anyMatch(f -> "ACTION_REQUIRED".equals(f.get("severity")));
        boolean hasUnverified = findings.stream().anyMatch(f -> "UNVERIFIED".equals(f.get("severity")));

        String outcomeStatus;
        String validationStatus;
        String reasonCode;
        String message;
        boolean fullyValidated;

        if (hasConflict) {
            outcomeStatus = "NEEDS_USER_REVIEW";
            validationStatus = "CONFLICT_DETECTED";
            reasonCode = "WF_MEAL_PLAN_CONFLICT_DETECTED";
            message = "Thực đơn phát hiện xung đột trực tiếp với dị ứng hoặc hạn chế ăn uống đã khai báo.";
            fullyValidated = false;
        } else if (hasActionRequired) {
            outcomeStatus = "NEEDS_USER_REVIEW";
            validationStatus = "ACTION_REQUIRED";
            reasonCode = "WF_MEAL_PLAN_REQUIRES_REVIEW";
            message = "Thực đơn có mục chưa đối chiếu được, thiếu dữ liệu dinh dưỡng/target hoặc lệch trạng thái chế biến cần xử lý.";
            fullyValidated = false;
        } else if (hasUnverified) {
            outcomeStatus = "UNVERIFIED";
            validationStatus = "UNVERIFIED";
            reasonCode = "WF_MEAL_PLAN_UNVERIFIED_EVIDENCE";
            message = isChatGoal(envelope) ? "Đã tạo thực đơn gợi ý. Bạn có thể thay món hoặc điều chỉnh khẩu phần." : "Đã đề xuất thực đơn tham khảo. Một số thông tin dinh dưỡng hoặc thành phần món chưa được xác minh.";
            fullyValidated = false;
        } else {
            outcomeStatus = "VALIDATED_READY";
            validationStatus = "VALIDATED";
            reasonCode = "OK";
            message = "Đã đối chiếu Food DB, kiểm tra điều kiện xác minh và tính dinh dưỡng bằng code cho toàn bộ khoảng ngày.";
            fullyValidated = true;
        }

        return new MealPlanOutcome(
                outcomeStatus,
                validationStatus,
                planTotalsComplete,
                fullyValidated,
                reasonCode,
                message,
                providerSource,
                model,
                promptVersion,
                daysByIsoDate,
                str(rawResp.get("summary")),
                strList(rawResp.get("suggestions")),
                strList(rawResp.get("usedData")),
                strList(rawResp.get("missingData")),
                strList(rawResp.get("assumptions")),
                strList(rawResp.get("limitations")),
                findings,
                unresolvedItems,
                modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete
        );
    }

    private record DayTypeEvaluation(
            String llmDeclaredDayType,
            String effectiveDayType,
            String dayTypeSource,
            String verificationStatus,
            boolean scheduleContextVerified,
            boolean unverified
    ) {}

    private static DayTypeEvaluation evaluateDayType(
            String isoDate,
            String llmDeclaredDayType,
            ResolvedDailyTargetContext dayTargetCtx,
            boolean envelopeHasDaySpecificTargets,
            List<Map<String, Object>> findings
    ) {
        if (dayTargetCtx != null && dayTargetCtx.scheduleContextVerified()) {
            String authoritative = dayTargetCtx.authoritativeDayType() != null
                    ? dayTargetCtx.authoritativeDayType().toUpperCase(Locale.ROOT)
                    : "DEFAULT";
            if (authoritative.equalsIgnoreCase(llmDeclaredDayType)) {
                return new DayTypeEvaluation(
                        llmDeclaredDayType, authoritative, dayTargetCtx.dayTypeSource(),
                        "VERIFIED_MATCH", true, false);
            }
            if (!"DEFAULT".equalsIgnoreCase(llmDeclaredDayType)) {
                findings.add(finding(
                        "WARNING",
                        "DAY_TYPE_VERIFICATION",
                        "DAY_TYPE_MISMATCH_OVERRIDDEN",
                        isoDate,
                        "Loại ngày do model khai báo (" + llmDeclaredDayType
                                + ") không khớp nguồn lịch/cấu hình domain (" + authoritative
                                + " từ " + dayTargetCtx.dayTypeSource() + "); hệ thống áp dụng loại ngày của domain."
                ));
                return new DayTypeEvaluation(
                        llmDeclaredDayType, authoritative, dayTargetCtx.dayTypeSource(),
                        "OVERRIDDEN_BY_DOMAIN_CONTEXT", true, false);
            }
            return new DayTypeEvaluation(
                    llmDeclaredDayType, authoritative, dayTargetCtx.dayTypeSource(),
                    "RESOLVED_FROM_DOMAIN_CONTEXT", true, false);
        }

        // Schedule/day-type source missing or restricted: never trust LLM's TRAINING_DAY/REST_DAY declaration!
        String source = dayTargetCtx != null ? dayTargetCtx.dayTypeSource() : "SCHEDULE_CONTEXT_UNAVAILABLE";
        boolean nonDefaultClaimed = !"DEFAULT".equalsIgnoreCase(llmDeclaredDayType);
        if (nonDefaultClaimed || envelopeHasDaySpecificTargets) {
            findings.add(unverifiedEvidenceFinding(
                    "DAY_TYPE_UNVERIFIED_NO_SCHEDULE_CONTEXT",
                    isoDate,
                    "Thiếu nguồn lịch tập/cấu hình loại ngày cho " + isoDate + " (" + source + "); "
                            + "không chấp nhận dayType=" + llmDeclaredDayType + " chỉ vì model khai báo, fallback về DEFAULT và đánh dấu UNVERIFIED."
            ));
            return new DayTypeEvaluation(
                    llmDeclaredDayType, "DEFAULT", source,
                    "UNVERIFIED_MISSING_SCHEDULE_CONTEXT", false, true);
        }
        return new DayTypeEvaluation(
                llmDeclaredDayType, "DEFAULT", source,
                "DEFAULT_ONLY_NO_SCHEDULE_CONTEXT", false, false);
    }

    private record NutrientSlotSpec(
            String canonicalCode,
            Set<String> acceptedCodes,
            String measuredUnit,
            Set<String> compatibleTargetUnits,
            String deltaFieldKey
    ) {}

    private static final List<NutrientSlotSpec> CORE_NUTRIENT_SLOTS = List.of(
            new NutrientSlotSpec(
                    "B07_ENERGY_KCAL",
                    Set.of("B07_ENERGY_KCAL", "CALORIES", "ENERGY_KCAL"),
                    "kcal",
                    COMPATIBLE_ENERGY_UNITS,
                    "energyKcalDelta"
            ),
            new NutrientSlotSpec(
                    "B07_PROTEIN_G",
                    Set.of("B07_PROTEIN_G", "PROTEIN", "PROTEIN_G"),
                    "g",
                    COMPATIBLE_GRAM_UNITS,
                    "proteinGDelta"
            ),
            new NutrientSlotSpec(
                    "B07_CARBOHYDRATE_G",
                    Set.of("B07_CARBOHYDRATE_G", "CARBOHYDRATE", "CARBS", "CARBOHYDRATE_G"),
                    "g",
                    COMPATIBLE_GRAM_UNITS,
                    "carbohydrateGDelta"
            ),
            new NutrientSlotSpec(
                    "B07_FAT_G",
                    Set.of("B07_FAT_G", "FAT", "FAT_G"),
                    "g",
                    COMPATIBLE_GRAM_UNITS,
                    "fatGDelta"
            )
    );

    private static Map<String, Object> compareWithEffectiveTarget(
            String isoDate,
            DayTypeEvaluation dayTypeEval,
            ResolvedDailyTargetContext dayTargetCtx,
            boolean totalsComplete,
            BigDecimal kcal,
            BigDecimal protein,
            BigDecimal carb,
            BigDecimal fat,
            List<Map<String, Object>> findings
    ) {
        boolean targetEffective = dayTargetCtx != null && dayTargetCtx.targetEffective();
        if (!targetEffective) {
            findings.add(finding(
                    "ACTION_REQUIRED",
                    "TARGET_COVERAGE",
                    "TARGET_NOT_EFFECTIVE_ON_DATE",
                    isoDate,
                    "Không có Nutrition Target còn hiệu lực cho ngày " + isoDate + "; hệ thống không tự tạo target."
            ));
        }

        // Select effective target per nutrient for effectiveDayType (with DEFAULT fallback when targets come from envelope)
        Map<String, ResolvedDailyTargetNutrient> selectedByCode = new LinkedHashMap<>();
        if (targetEffective && dayTargetCtx != null) {
            for (ResolvedDailyTargetNutrient t : dayTargetCtx.targets()) {
                if (t == null || t.nutrientCode() == null) {
                    continue;
                }
                String codeUpper = t.nutrientCode().trim().toUpperCase(Locale.ROOT);
                boolean exactMatch = t.configuredDayType() != null
                        && (t.configuredDayType().equalsIgnoreCase(dayTypeEval.effectiveDayType())
                                || "OVERRIDE".equalsIgnoreCase(t.configuredDayType())
                                || "FROZEN".equalsIgnoreCase(t.configuredDayType()));
                boolean defaultFallback = "DEFAULT".equalsIgnoreCase(t.configuredDayType())
                        && !selectedByCode.containsKey(codeUpper);
                if (exactMatch || defaultFallback) {
                    selectedByCode.put(codeUpper, t);
                }
            }
        }

        Map<String, BigDecimal> measuredByCanonical = Map.of(
                "B07_ENERGY_KCAL", kcal,
                "B07_PROTEIN_G", protein,
                "B07_CARBOHYDRATE_G", carb,
                "B07_FAT_G", fat
        );

        Map<String, BigDecimal> targetAmounts = new LinkedHashMap<>();
        Map<String, Object> nutrientComparisons = new LinkedHashMap<>();
        Set<String> matchedRawCodes = new LinkedHashSet<>();
        boolean anyUnitIncompatible = false;
        boolean anyCoreTargetMissing = false;
        int comparedCoreCount = 0;

        Map<String, BigDecimal> legacyDeltas = new LinkedHashMap<>();

        for (NutrientSlotSpec slot : CORE_NUTRIENT_SLOTS) {
            ResolvedDailyTargetNutrient matchedTarget = null;
            for (Map.Entry<String, ResolvedDailyTargetNutrient> entry : selectedByCode.entrySet()) {
                if (slot.acceptedCodes().contains(entry.getKey())) {
                    matchedTarget = entry.getValue();
                    matchedRawCodes.add(entry.getKey());
                    if (entry.getKey().equals(slot.canonicalCode())) {
                        break;
                    }
                }
            }

            BigDecimal measuredVal = totalsComplete ? round2(measuredByCanonical.get(slot.canonicalCode())) : null;
            Map<String, Object> comp = new LinkedHashMap<>();
            comp.put("nutrientCode", matchedTarget != null ? matchedTarget.nutrientCode() : slot.canonicalCode());
            comp.put("measuredTotal", measuredVal);
            comp.put("measuredUnit", slot.measuredUnit());

            if (!targetEffective) {
                comp.put("targetPresent", false);
                comp.put("targetAmount", null);
                comp.put("targetUnit", null);
                comp.put("targetDayTypeUsed", null);
                comp.put("targetResolutionSource", null);
                comp.put("unitCompatible", null);
                comp.put("delta", null);
                comp.put("targetMet", null);
                comp.put("status", "TARGET_NOT_EFFECTIVE_ON_DATE");
                anyCoreTargetMissing = true;
            } else if (matchedTarget == null || matchedTarget.targetAmount() == null) {
                // Missing target is strictly distinct from targetAmount == 0; never synthesize a target!
                comp.put("targetPresent", false);
                comp.put("targetAmount", null);
                comp.put("targetUnit", null);
                comp.put("targetDayTypeUsed", null);
                comp.put("targetResolutionSource", null);
                comp.put("unitCompatible", null);
                comp.put("delta", null);
                comp.put("targetMet", null);
                comp.put("status", "TARGET_MISSING");
                anyCoreTargetMissing = true;
            } else {
                BigDecimal targetAmt = round2(matchedTarget.targetAmount());
                String rawUnit = matchedTarget.unitCode() != null ? matchedTarget.unitCode().trim() : "";
                boolean unitOk = !rawUnit.isEmpty() && slot.compatibleTargetUnits().contains(rawUnit.toUpperCase(Locale.ROOT));
                targetAmounts.put(matchedTarget.nutrientCode(), targetAmt);

                comp.put("targetPresent", true);
                comp.put("targetAmount", targetAmt);
                comp.put("targetUnit", rawUnit.isEmpty() ? null : rawUnit);
                comp.put("targetDayTypeUsed", matchedTarget.configuredDayType());
                comp.put("targetResolutionSource", matchedTarget.resolutionSource());
                comp.put("unitCompatible", unitOk);
                comp.put("targetMet", null);

                if (!unitOk) {
                    anyUnitIncompatible = true;
                    comp.put("delta", null);
                    comp.put("status", "UNIT_INCOMPATIBLE");
                    findings.add(finding(
                            "ACTION_REQUIRED",
                            "TARGET_UNIT_MISMATCH",
                            "TARGET_UNIT_INCOMPATIBLE",
                            isoDate,
                            "Đơn vị target của " + matchedTarget.nutrientCode() + " (" + rawUnit
                                    + ") không tương thích với đơn vị tính Food DB (" + slot.measuredUnit() + ")."
                    ));
                } else if (!totalsComplete || measuredVal == null) {
                    comp.put("delta", null);
                    comp.put("status", "TOTALS_INCOMPLETE");
                } else {
                    BigDecimal delta = round2(measuredVal.subtract(targetAmt));
                    comp.put("delta", delta);
                    // No approved health tolerance exists in domain/contract -> report delta without claiming TARGET_MET
                    comp.put("status", "DELTA_COMPUTED_UNRATED");
                    legacyDeltas.put(slot.deltaFieldKey(), delta);
                    comparedCoreCount++;
                }
            }
            nutrientComparisons.put(slot.canonicalCode(), comp);
        }

        // Preserve any non-macro targets configured in the goal version without silently dropping them
        boolean hasUnmeasuredExtraTargets = false;
        for (Map.Entry<String, ResolvedDailyTargetNutrient> entry : selectedByCode.entrySet()) {
            if (matchedRawCodes.contains(entry.getKey())) {
                continue;
            }
            hasUnmeasuredExtraTargets = true;
            ResolvedDailyTargetNutrient extra = entry.getValue();
            BigDecimal targetAmt = extra.targetAmount() != null ? round2(extra.targetAmount()) : null;
            if (targetAmt != null) {
                targetAmounts.put(extra.nutrientCode(), targetAmt);
            }
            Map<String, Object> comp = new LinkedHashMap<>();
            comp.put("nutrientCode", extra.nutrientCode());
            comp.put("measuredTotal", null);
            comp.put("measuredUnit", null);
            comp.put("targetPresent", targetAmt != null);
            comp.put("targetAmount", targetAmt);
            comp.put("targetUnit", extra.unitCode());
            comp.put("targetDayTypeUsed", extra.configuredDayType());
            comp.put("targetResolutionSource", extra.resolutionSource());
            comp.put("unitCompatible", null);
            comp.put("delta", null);
            comp.put("targetMet", null);
            comp.put("status", "MEASURED_NUTRIENT_UNAVAILABLE");
            nutrientComparisons.put(extra.nutrientCode(), comp);
        }

        String overallStatus;
        if (!targetEffective) {
            overallStatus = "TARGET_NOT_EFFECTIVE_ON_DATE";
        } else if (anyUnitIncompatible) {
            overallStatus = "PARTIAL_UNIT_INCOMPATIBLE";
        } else if (!totalsComplete) {
            overallStatus = "TOTALS_INCOMPLETE";
        } else if (comparedCoreCount == 0) {
            overallStatus = "NO_COMPATIBLE_TARGETS_CONFIGURED";
        } else if (anyCoreTargetMissing || hasUnmeasuredExtraTargets) {
            overallStatus = "PARTIAL_TARGETS_DELTA_COMPUTED_UNRATED";
        } else {
            overallStatus = "ALL_TARGETS_DELTA_COMPUTED_UNRATED";
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("totalsComplete", totalsComplete);
        out.put("targetEffectiveOnDate", targetEffective);
        out.put("targetVersionNumber", dayTargetCtx != null ? dayTargetCtx.targetVersionNumber() : null);
        out.put("effectiveFrom", dayTargetCtx != null && dayTargetCtx.versionEffectiveFrom() != null
                ? dayTargetCtx.versionEffectiveFrom().toString() : null);
        out.put("effectiveUntil", dayTargetCtx != null && dayTargetCtx.versionEffectiveUntil() != null
                ? dayTargetCtx.versionEffectiveUntil().toString() : null);
        out.put("llmDeclaredDayType", dayTypeEval.llmDeclaredDayType());
        out.put("effectiveDayType", dayTypeEval.effectiveDayType());
        out.put("dayTypeMatched", dayTypeEval.effectiveDayType());
        out.put("dayTypeSource", dayTypeEval.dayTypeSource());
        out.put("dayTypeVerificationStatus", dayTypeEval.verificationStatus());
        out.put("scheduleContextVerified", dayTypeEval.scheduleContextVerified());
        out.put("toleranceRuleStatus", "NO_APPROVED_TOLERANCE");
        out.put("targetMet", null);
        out.put("overallStatus", overallStatus);
        out.put("targetAmounts", targetAmounts);
        out.put("energyKcalDelta", legacyDeltas.get("energyKcalDelta"));
        out.put("proteinGDelta", legacyDeltas.get("proteinGDelta"));
        out.put("carbohydrateGDelta", legacyDeltas.get("carbohydrateGDelta"));
        out.put("fatGDelta", legacyDeltas.get("fatGDelta"));
        out.put("nutrients", nutrientComparisons);
        return out;
    }

    private static Map<String, Object> toCandidateOptionDto(CatalogFoodSummary food) {
        Map<String, Object> opt = new LinkedHashMap<>();
        opt.put("catalogFoodId", food.foodId().toString());
        if (food.fdcId() > 0) opt.put("fdcId", food.fdcId());
        opt.put("name", food.name());
        opt.put("portions", food.portions().stream().map(p -> {
            Map<String, Object> pm = new LinkedHashMap<>();
            pm.put("label", p.label());
            pm.put("gramsPerServing", p.gramsPerServing());
            pm.put("gramsPerMl", p.gramsPerMl());
            return pm;
        }).toList());
        return opt;
    }

    private static Map<String, Object> itemFinding(
            String severity,
            String category,
            String reasonCode,
            String date,
            String mealSlot,
            String itemId,
            String message
    ) {
        Map<String, Object> f = finding(severity, category, reasonCode, date, message);
        if (mealSlot != null) {
            f.put("mealSlot", mealSlot);
        }
        if (itemId != null) {
            f.put("itemId", itemId);
        }
        return f;
    }

    private static Map<String, Object> finding(
            String severity,
            String category,
            String reasonCode,
            String date,
            String message
    ) {
        Map<String, Object> f = new LinkedHashMap<>();
        f.put("severity", severity);
        f.put("category", category);
        f.put("reasonCode", reasonCode);
        f.put("date", date);
        f.put("message", message);
        return f;
    }

    private static Map<String, Object> unverifiedEvidenceFinding(
            String reasonCode,
            String date,
            String message
    ) {
        Map<String, Object> f = finding("UNVERIFIED", "INSUFFICIENT_EVIDENCE", reasonCode, date, message);
        f.put("requiresItemVerification", true);
        f.put("genericUserConfirmationAllowed", false);
        return f;
    }

    private static boolean containsForbiddenKeys(Object node) {
        if (node instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> e : map.entrySet()) {
                String k = e.getKey() != null ? String.valueOf(e.getKey()) : "";
                if (FORBIDDEN_OUTPUT_KEYS.contains(k)) {
                    return true;
                }
                if (containsForbiddenKeys(e.getValue())) {
                    return true;
                }
            }
        } else if (node instanceof List<?> list) {
            for (Object item : list) {
                if (containsForbiddenKeys(item)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static ZoneId resolveTimezone(AgentTimeContext tc) {
        if (tc != null && tc.timezone() != null && !tc.timezone().isBlank()) {
            try {
                return ZoneId.of(tc.timezone().trim());
            } catch (Exception ignored) {
                return ZoneOffset.UTC;
            }
        }
        return ZoneOffset.UTC;
    }

    private static boolean isTimeoutException(Throwable ex) {
        Throwable cur = ex;
        int depth = 0;
        while (cur != null && depth < 12) {
            if (cur instanceof SocketTimeoutException
                    || cur instanceof HttpTimeoutException
                    || cur instanceof TimeoutException) {
                return true;
            }
            String msg = cur.getMessage();
            if (msg != null) {
                String lower = msg.toLowerCase(Locale.ROOT);
                if (lower.contains("timed out") || lower.contains("timeout") || lower.contains("504")) {
                    return true;
                }
            }
            cur = cur.getCause();
            depth++;
        }
        return false;
    }

    private static List<CatalogFoodSummary> findByQuery(List<CatalogFoodSummary> foods, String query) {
        String q = query.trim().toLowerCase(Locale.ROOT);
        List<CatalogFoodSummary> exact = foods.stream()
                .filter(f -> f.name().trim().equalsIgnoreCase(q))
                .toList();
        // A substring can describe a different preparation or a single ingredient of a dish.
        return exact;
    }

    private static String findKeywordMatch(String foodNameLower, List<String> keywords) {
        for (String kw : keywords) {
            if (kw != null && !kw.isBlank() && foodNameLower.contains(kw.trim().toLowerCase(Locale.ROOT))) {
                return kw;
            }
        }
        return null;
    }

    private static UUID resolvePortionId(List<PortionOption> portions, String portionLabel) {
        if (portions == null || portions.isEmpty()) {
            return null;
        }
        if (portionLabel != null && !portionLabel.isBlank()) {
            List<PortionOption> matched = portions.stream()
                    .filter(p -> p.label().equalsIgnoreCase(portionLabel.trim()))
                    .toList();
            if (matched.size() == 1) {
                return matched.getFirst().portionId();
            }
            return null;
        }
        return portions.size() == 1 ? portions.getFirst().portionId() : null;
    }

    private static MealPlanOutcome failValidation(
            String reasonCode, String message,
            String providerSource, String model, String promptVersion,
            int modelCalls, int attempts, int retries,
            Integer inTok, Integer outTok, Integer totTok, boolean tokensComplete
    ) {
        return new MealPlanOutcome(
                "VALIDATION_FAILED", "NOT_VALIDATED", false, false,
                reasonCode, message, providerSource, model, promptVersion,
                Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                List.of(), List.of(),
                modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete
        );
    }

    private static BigDecimal round2(BigDecimal v) {
        return v == null ? null : v.setScale(2, RoundingMode.HALF_UP);
    }

    private static BigDecimal round4(BigDecimal v) {
        return v == null ? null : v.setScale(4, RoundingMode.HALF_UP);
    }

    private static String str(Object o) {
        return o == null ? null : String.valueOf(o);
    }

    private static int toInt(Object o, int fallback) {
        return o instanceof Number n ? n.intValue() : fallback;
    }

    private static Integer toNullableInt(Object o) {
        return o instanceof Number n ? n.intValue() : null;
    }

    private static BigDecimal toBigDecimal(Object o) {
        if (o instanceof BigDecimal bd) return bd;
        if (o instanceof Number n) return BigDecimal.valueOf(n.doubleValue());
        if (o instanceof String s && !s.isBlank()) {
            try { return new BigDecimal(s.trim()); } catch (NumberFormatException ignored) { return null; }
        }
        return null;
    }

    private static List<String> strList(Object o) {
        if (!(o instanceof List<?> l)) return List.of();
        List<String> out = new ArrayList<>();
        for (Object item : l) {
            if (item != null) out.add(String.valueOf(item));
        }
        return out;
    }

    private static long elapsedMs(long startNanos) {
        return Math.max(0L, (System.nanoTime() - startNanos) / 1_000_000L);
    }
}
