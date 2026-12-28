package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerDaySnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerExerciseSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort.SaveDatedTemplateCommand;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerTemplateCommandPort.SavedTemplateResult;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * WF-24 production ACCEPT handler for {@code PLAN_RANGE_CREATE}.
 * Persists a WF-22 validated {@code DATED_RANGE} template into the planner library via
 * {@link MonthlyPlannerTemplateCommandPort} without modifying active schedules, occurrences, or catalog.
 */
@Service
public class PlanRangeAcceptHandler implements WorkflowAcceptHandler {

    @org.springframework.beans.factory.annotation.Autowired
    private NutritionMealPlanAcceptHandler nutritionHandler;

    private static final Pattern ISO_DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Pattern TIME_HH_MM = Pattern.compile("([01][0-9]|2[0-3]):[0-5][0-9]");
    private static final String DEFAULT_SAVE_MODE = "SAVE_AS_NEW_TEMPLATE";

    private final ObjectProvider<MonthlyPlannerTemplateCommandPort> plannerCommandProvider;
    private final ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider;
    private final boolean datedPlannerEnabled;
    private final boolean planRangeGenerateEnabled;
    private final int datedPlannerMaxDays;

    @Autowired
    public PlanRangeAcceptHandler(
            ObjectProvider<MonthlyPlannerTemplateCommandPort> plannerCommandProvider,
            ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider,
            @Value("${ai.workflow.dated-planner-enabled:false}") boolean datedPlannerEnabled,
            @Value("${ai.workflow.plan-range-generate-enabled:false}") boolean planRangeGenerateEnabled,
            @Value("${ai.workflow.dated-planner-max-days:90}") int datedPlannerMaxDays
    ) {
        this.plannerCommandProvider = plannerCommandProvider;
        this.exerciseCatalogProvider = exerciseCatalogProvider;
        this.datedPlannerEnabled = datedPlannerEnabled;
        this.planRangeGenerateEnabled = planRangeGenerateEnabled;
        this.datedPlannerMaxDays = Math.max(1, datedPlannerMaxDays);
    }

    @Override
    public WorkflowType supportedType() {
        return WorkflowType.PLAN_RANGE_CREATE;
    }

    public boolean isEnabled() {
        return datedPlannerEnabled && planRangeGenerateEnabled;
    }

    @Override
    public Map<String, Object> accept(AcceptContext ctx) {
        if (!isEnabled()) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_FEATURE_DISABLED",
                    "Tính năng lưu giáo án nhiều ngày vào kho hiện đang tắt.");
        }
        if (ctx == null || ctx.payload() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft payload is missing.");
        }

        Map<String, Object> payload = ctx.payload();
        Map<String, Object> sourceVersions = ctx.sourceVersions() != null ? ctx.sourceVersions() : Map.of();

        // 1. Require authoritative WF-22 PASSED validation bound to current revision
        String validationLevel = str(payload.get("validationLevel"));
        String validationStatus = str(payload.get("validationStatus"));
        boolean pending = Boolean.TRUE.equals(payload.get("wf22ValidationPending"));
        if (!"WF22_DOMAIN_VALIDATED".equals(validationLevel) || pending || !"PASSED".equals(validationStatus)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Giáo án chưa hoàn tất kiểm chứng domain WF-22 (trạng thái hiện tại: " + validationStatus + ").");
        }
        verifyValidationReportMatchesRevision(
                payload.get("validationReport"), payload.get("validatedRevision"), ctx.revision(), sourceVersions);

        // 2. Validate saveMode and optional templateName length
        String requestedTemplateName = str(ctx.templateName());
        if (requestedTemplateName != null && requestedTemplateName.length() > 160) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Tên giáo án không được vượt quá 160 ký tự.");
        }
        String saveMode = str(ctx.saveMode());
        if (saveMode == null) {
            saveMode = DEFAULT_SAVE_MODE;
        }
        if (!DEFAULT_SAVE_MODE.equals(saveMode)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Chưa hỗ trợ cập nhật trực tiếp mẫu nguồn cho giáo án sinh mới; vui lòng lưu thành giáo án mới.");
        }

        // 3. Validate canonical [startDate, endExclusive) and timezone
        if (ctx.resolvedPeriod() == null
                || ctx.resolvedPeriod().status() != AgentResolvedPeriod.Status.RESOLVED
                || ctx.resolvedPeriod().startDate() == null
                || ctx.resolvedPeriod().endExclusive() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Khoảng ngày giáo án chưa được xác định hợp lệ.");
        }
        LocalDate startDate = ctx.resolvedPeriod().startDate();
        LocalDate endExclusive = ctx.resolvedPeriod().endExclusive();
        if (!startDate.isBefore(endExclusive)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "startDate must be before endExclusive.");
        }
        long spanDays = ChronoUnit.DAYS.between(startDate, endExclusive);
        if (spanDays > datedPlannerMaxDays) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Khoảng ngày vượt quá giới hạn cho phép (" + datedPlannerMaxDays + " ngày).");
        }
        String timezone = resolveTimezone(sourceVersions, ctx.timeContext());
        String templateName = requestedTemplateName != null
                ? requestedTemplateName
                : "Giáo án " + startDate + " (" + spanDays + " ngày)";

        // 4. Convert days, re-verify catalog/custom references, and enforce WF-O06b HH:mm time policy
        if (!(payload.get("days") instanceof Map<?, ?> rawDays) || rawDays.isEmpty()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft days snapshot is missing.");
        }
        if (!PlanSchedule.valid(rawDays,payload.get("preferences"))) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Lịch không khớp ngày nghỉ hoặc số buổi đã chọn.");
        }
        var keepExisting = new java.util.TreeSet<String>();
        rawDays.forEach((key,day) -> { if (PlanPatch.skipped(day)) keepExisting.add(String.valueOf(key)); });
        Map<String, PlannerDaySnapshot> domainDays = convertAndVerifyDays(rawDays, startDate, endExclusive);
        verifyValidationDigests(payload.get("validationReport"), startDate, endExclusive, rawDays);

        if (Boolean.TRUE.equals(payload.get("combinedRequested"))) {
            if (!(payload.get("nutritionPlan") instanceof Map<?,?> nutrition)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_VALIDATION_FAILED", "Chưa đủ phần ăn.");
            }
            @SuppressWarnings("unchecked")
            var nutritionPayload = (Map<String,Object>) nutrition;
            var meals = nutritionHandler.verifiedCombinedDays(ctx, nutritionPayload);
            var combined = new LinkedHashMap<>(domainDays);
            for (var entry : meals.entrySet()) {
                if (PlanPatch.skipped(entry.getValue())) {
                    keepExisting.add(entry.getKey());
                    continue;
                }
                var training = domainDays.getOrDefault(entry.getKey(), new PlannerDaySnapshot("", "", List.of(), List.of()));
                @SuppressWarnings("unchecked")
                var rich = new LinkedHashMap<>((Map<String,Object>) entry.getValue());
                rich.put("findings", nutritionPayload.get("findings"));
                rich.put("validationStatus", nutritionPayload.get("validationStatus"));
                rich.put("fullyValidated", "VALIDATED".equals(nutritionPayload.get("validationStatus"))
                        && Boolean.TRUE.equals(nutritionPayload.get("fullyValidated")));
                combined.put(entry.getKey(), new PlannerDaySnapshot(training.title(), training.workoutTime(),
                        training.exercises(), List.of(), rich));
            }
            domainDays = combined;
        }

        // 5. Persist DATED_RANGE template via domain command port
        UUID targetTemplateId = UUID.nameUUIDFromBytes(
                ("wf24-plan-range:" + ctx.draftId() + ":rev:" + ctx.revision()).getBytes(StandardCharsets.UTF_8));
        Map<String, Object> sourceMetadata = new LinkedHashMap<>();
        sourceMetadata.put("origin", "AI_WORKFLOW");
        sourceMetadata.put("workflowType", WorkflowType.PLAN_RANGE_CREATE.name());
        sourceMetadata.put("sourceDraftId", ctx.draftId().toString());
        sourceMetadata.put("sourceDraftRevision", ctx.revision());
        sourceMetadata.put("saveMode", saveMode);
        if (!keepExisting.isEmpty()) sourceMetadata.put("protectedDates",List.copyOf(keepExisting));

        MonthlyPlannerTemplateCommandPort commandPort = plannerCommandProvider != null
                ? plannerCommandProvider.getIfAvailable()
                : null;
        if (commandPort == null) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                    "MonthlyPlannerTemplateCommandPort is unavailable.");
        }

        SavedTemplateResult saved;
        try {
            saved = commandPort.saveDatedTemplate(new SaveDatedTemplateCommand(
                    ctx.actorId(),
                    targetTemplateId,
                    templateName,
                    0L,
                    startDate,
                    endExclusive,
                    timezone,
                    domainDays,
                    sourceMetadata,
                    ctx.childCommandKey()
            ));
        } catch (ResponseStatusException ex) {
            HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
            throw new AiWorkflowException(
                    status != null ? status : HttpStatus.UNPROCESSABLE_ENTITY,
                    status == HttpStatus.CONFLICT ? "WF_SOURCE_VERSION_CONFLICT" : "WF_VALIDATION_FAILED",
                    ex.getReason() != null ? ex.getReason() : ex.getMessage());
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("saveMode", saveMode);
        result.put("templateId", saved.templateId().toString());
        result.put("templateName", saved.name());
        result.put("templateVersion", saved.version());
        result.put("schemaVersion", saved.schemaVersion());
        result.put("templateKind", saved.templateKind());
        result.put("startDate", saved.startDate().toString());
        result.put("endExclusive", saved.endExclusive().toString());
        result.put("timezone", saved.timezone());
        return result;
    }

    @SuppressWarnings("unchecked")
    private static void verifyValidationReportMatchesRevision(
            Object rawReport,
            Object rawValidatedRev,
            int currentRevision,
            Map<String, Object> draftSourceVersions
    ) {
        if (!(rawReport instanceof Map<?, ?> reportMap)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Thiếu báo cáo kiểm chứng WF-22 cho bản nháp.");
        }
        if (!Boolean.TRUE.equals(reportMap.get("passed")) || !"PASSED".equals(str(reportMap.get("status")))) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Báo cáo kiểm chứng WF-22 chưa đạt trạng thái PASSED.");
        }
        String reportRuleVer = str(reportMap.get("ruleVersion"));
        if (reportRuleVer == null || !PlanRangeValidationModels.RULE_VERSION.equals(reportRuleVer)) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                    "Phiên bản quy tắc kiểm chứng đã thay đổi (" + reportRuleVer + " != " + PlanRangeValidationModels.RULE_VERSION
                            + "). Vui lòng kiểm chứng lại bản nháp.");
        }
        if (!(rawValidatedRev instanceof Number n) || n.intValue() != currentRevision) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Báo cáo kiểm chứng không khớp phiên bản nháp hiện tại (" + currentRevision + ").");
        }
        if (reportMap.get("sourceVersions") instanceof Map<?, ?> reportSvRaw) {
            Map<String, Object> reportSv = new LinkedHashMap<>();
            reportSvRaw.forEach((k, v) -> reportSv.put(String.valueOf(k), v));
            if (PlanRangeDomainValidator.hasSourceVersionDrift(reportSv, draftSourceVersions)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                        "Báo cáo kiểm chứng gắn với phiên bản nguồn khác với bản nháp hiện tại.");
            }
        }
    }

    private void verifyValidationDigests(
            Object rawReport,
            LocalDate startDate,
            LocalDate endExclusive,
            Map<?, ?> rawDays
    ) {
        if (!(rawReport instanceof Map<?, ?> reportMap)) {
            return;
        }
        String expectedPlanDigest = str(reportMap.get("planDigest"));
        String actualPlanDigest = PlanRangeDomainValidator.computePlanDigest(startDate, endExclusive, rawDays);
        if (expectedPlanDigest == null || !expectedPlanDigest.equals(actualPlanDigest)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Nội dung giáo án đã thay đổi so với báo cáo kiểm chứng WF-22; vui lòng kiểm chứng lại.");
        }
        String expectedCatDigest = str(reportMap.get("catalogMetadataDigest"));
        ExerciseCatalogUseCase catalog = exerciseCatalogProvider != null ? exerciseCatalogProvider.getIfAvailable() : null;
        String actualCatDigest = PlanRangeDomainValidator.computeCatalogMetadataDigest(rawDays, catalog);
        if (expectedCatDigest == null || !expectedCatDigest.equals(actualCatDigest)) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_DRIFT",
                    "Metadata bài tập/thiết bị/độ khó trong thư viện đã thay đổi sau khi kiểm chứng. Vui lòng kiểm chứng lại.");
        }
    }

    private Map<String, PlannerDaySnapshot> convertAndVerifyDays(
            Map<?, ?> rawDays,
            LocalDate startDate,
            LocalDate endExclusive
    ) {
        Map<String, PlannerDaySnapshot> result = new TreeMap<>();
        Set<LocalDate> seenDates = new HashSet<>();
        Map<UUID, ExerciseCatalogDetail> catalogCache = new HashMap<>();

        for (Map.Entry<?, ?> entry : rawDays.entrySet()) {
            String key = str(entry.getKey());
            if (key == null || !ISO_DATE.matcher(key).matches()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid ISO day key in draft: " + entry.getKey());
            }
            LocalDate dayDate;
            try {
                dayDate = LocalDate.parse(key);
            } catch (DateTimeException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid date in draft: " + key);
            }
            if (dayDate.isBefore(startDate) || !dayDate.isBefore(endExclusive)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Day key " + key + " is outside [" + startDate + ", " + endExclusive + ").");
            }
            seenDates.add(dayDate);
            if (!(entry.getValue() instanceof Map<?, ?> dayMap)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid day snapshot for " + key);
            }

            boolean isRestDay = Boolean.TRUE.equals(dayMap.get("isRestDay"));
            String title = str(dayMap.get("focus")) != null ? str(dayMap.get("focus")) : "";
            List<PlannerExerciseSnapshot> exercises = new ArrayList<>();
            Set<String> usedTimesOnDay = new HashSet<>();

            if (dayMap.get("exercises") instanceof List<?> exList && !exList.isEmpty()) {
                if (isRestDay) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Ngày nghỉ " + key + " không được chứa bài tập.");
                }
                int idx = 0;
                for (Object item : exList) {
                    idx++;
                    if (!(item instanceof Map<?, ?> exMap)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Invalid exercise entry on " + key);
                    }
                    String time = str(exMap.get("time"));
                    // WF-O06b is OPEN: require valid HH:mm workout time before saving to library
                    if (time == null || !TIME_HH_MM.matcher(time).matches()) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Vui lòng nhập giờ tập hợp lệ (HH:mm) cho tất cả bài tập ngày " + key + " trước khi lưu vào kho.");
                    }
                    if (!usedTimesOnDay.add(time)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Trùng giờ tập " + time + " trong ngày " + key + ".");
                    }

                    String source = str(exMap.get("source"));
                    String catalogIdStr = "";
                    String displayName = str(exMap.get("displayName"));
                    if ("CATALOG".equalsIgnoreCase(source)) {
                        UUID exId = parseUuidStrict(exMap.get("catalogExerciseId"), "catalogExerciseId");
                        UUID varId = parseUuidStrict(exMap.get("catalogVariationId"), "catalogVariationId");
                        verifyActiveCatalogExercise(exId, varId, catalogCache);
                        catalogIdStr = exId.toString();
                        if (displayName == null) {
                            displayName = catalogCache.get(exId).name();
                        }
                    } else if ("CUSTOM".equalsIgnoreCase(source)) {
                        if (exMap.get("catalogExerciseId") != null || exMap.get("catalogVariationId") != null) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "Bài CUSTOM không được có catalog ID.");
                        }
                        if (displayName == null) {
                            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                    "Bài CUSTOM thiếu tên hiển thị.");
                        }
                    } else {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Invalid exercise source: " + source);
                    }

                    String itemId = str(exMap.get("itemId"));
                    if (itemId == null) {
                        itemId = "wf24-" + key + "-" + idx;
                    }
                    String kind = "DURATION".equalsIgnoreCase(str(exMap.get("kind"))) ? "seconds" : "reps";
                    String sets = exMap.get("sets") != null ? String.valueOf(exMap.get("sets")) : "";
                    String count = exMap.get("count") != null ? String.valueOf(exMap.get("count")) : "";
                    String load = exMap.get("load") != null ? String.valueOf(exMap.get("load")).trim() : "";
                    String catVarId = "CATALOG".equalsIgnoreCase(source) ? str(exMap.get("catalogVariationId")) : null;
                    String variantLabel = str(exMap.get("variantLabel")) != null
                            ? str(exMap.get("variantLabel"))
                            : str(exMap.get("variationName"));
                    String loadUnit = str(exMap.get("loadUnit"));
                    String notes = str(exMap.get("notes"));
                    String loadGuidance = str(exMap.get("loadGuidance"));
                    if (loadGuidance == null && load.isBlank() && notes != null && notes.contains("RPE")) {
                        loadGuidance = notes;
                    }
                    Integer restSeconds = exMap.get("restSeconds") instanceof Number rn ? rn.intValue() : null;
                    Map<String, String> parameterSources = null;
                    if (exMap.get("parameterSources") instanceof Map<?, ?> rawPs && !rawPs.isEmpty()) {
                        Map<String, String> tmp = new LinkedHashMap<>();
                        rawPs.forEach((k, v) -> {
                            if (k != null && v != null) {
                                tmp.put(String.valueOf(k), String.valueOf(v));
                            }
                        });
                        if (!tmp.isEmpty()) {
                            parameterSources = Map.copyOf(tmp);
                        }
                    }

                    exercises.add(new PlannerExerciseSnapshot(
                            catalogIdStr,
                            displayName,
                            sets,
                            kind,
                            count,
                            load,
                            time,
                            source.toUpperCase(),
                            itemId,
                            idx - 1,
                            catVarId,
                            variantLabel,
                            loadUnit,
                            loadGuidance,
                            restSeconds,
                            notes,
                            parameterSources, exMap.get("sessionId") instanceof String session ? session : null
                    ));
                }
            } else if (!isRestDay) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Ngày tập " + key + " phải có ít nhất một bài tập.");
            }

            result.put(key, new PlannerDaySnapshot(title, "", exercises, List.of()));
        }

        for (LocalDate d = startDate; d.isBefore(endExclusive); d = d.plusDays(1)) {
            if (!seenDates.contains(d)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Thiếu ngày " + d + " trong khoảng [" + startDate + ", " + endExclusive + ").");
            }
        }
        return result;
    }

    private void verifyActiveCatalogExercise(
            UUID exId,
            UUID varId,
            Map<UUID, ExerciseCatalogDetail> cache
    ) {
        ExerciseCatalogUseCase catalog = exerciseCatalogProvider != null ? exerciseCatalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CATALOG_UNAVAILABLE",
                    "Exercise catalog service is unavailable.");
        }
        ExerciseCatalogDetail detail = cache.get(exId);
        if (detail == null) {
            try {
                detail = catalog.getDetail(exId);
                cache.put(exId, detail);
            } catch (ExerciseNotFoundException nf) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Bài tập thư viện không còn tồn tại hoặc đã ngừng kích hoạt.");
            }
        }
        boolean hasVar = detail.variations().stream().anyMatch(v -> varId.equals(v.id()));
        if (!hasVar) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                    "Biến thể bài tập không còn hợp lệ hoặc đã ngừng kích hoạt.");
        }
    }

    private static String resolveTimezone(Map<String, Object> sourceVersions, AgentTimeContext timeContext) {
        String tz = str(sourceVersions.get("timezone"));
        if (tz == null && timeContext != null) {
            tz = str(timeContext.timezone());
        }
        if (tz == null) {
            tz = "Asia/Ho_Chi_Minh";
        }
        try {
            return ZoneId.of(tz).getId();
        } catch (DateTimeException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid timezone: " + tz);
        }
    }

    private static UUID parseUuidStrict(Object raw, String field) {
        String s = str(raw);
        if (s == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " is required.");
        }
        try {
            return UUID.fromString(s);
        } catch (IllegalArgumentException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid UUID for " + field + ": " + s);
        }
    }

    private static String str(Object raw) {
        return raw instanceof String s && !s.isBlank() ? s.trim() : null;
    }
}
