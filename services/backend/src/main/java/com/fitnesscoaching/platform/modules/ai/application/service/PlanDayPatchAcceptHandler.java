package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerDaySnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerExerciseSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMealSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMonthSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerTemplateSnapshot;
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
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * WF-14 production ACCEPT handler for PLAN_DAY_PATCH.
 * Persists a validated DATED_RANGE template into the planner library via MonthlyPlannerTemplateCommandPort
 * without touching active monthly calendars, executable workout occurrences, or exercise catalog (0 LLM calls).
 */
@Service
public class PlanDayPatchAcceptHandler implements WorkflowAcceptHandler {

    private static final Pattern ISO_DATE = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Pattern TIME_HH_MM = Pattern.compile("([01][0-9]|2[0-3]):[0-5][0-9]");
    private static final String DEFAULT_SAVE_MODE = "SAVE_AS_NEW_TEMPLATE";
    private static final String UPDATE_SOURCE_MODE = "UPDATE_SOURCE_TEMPLATE";

    private final ObjectProvider<MonthlyPlannerTemplateCommandPort> plannerCommandProvider;
    private final ObjectProvider<MonthlyPlannerReadPort> plannerReadProvider;
    private final ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    private final boolean datedPlannerEnabled;
    private final int datedPlannerMaxDays;

    @Autowired
    public PlanDayPatchAcceptHandler(
            ObjectProvider<MonthlyPlannerTemplateCommandPort> plannerCommandProvider,
            ObjectProvider<MonthlyPlannerReadPort> plannerReadProvider,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            @Value("${ai.workflow.dated-planner-enabled:false}") boolean datedPlannerEnabled,
            @Value("${ai.workflow.dated-planner-max-days:90}") int datedPlannerMaxDays
    ) {
        this.plannerCommandProvider = plannerCommandProvider;
        this.plannerReadProvider = plannerReadProvider;
        this.catalogMatcherProvider = catalogMatcherProvider;
        this.datedPlannerEnabled = datedPlannerEnabled;
        this.datedPlannerMaxDays = Math.max(1, datedPlannerMaxDays);
    }

    @Override
    public WorkflowType supportedType() {
        return WorkflowType.PLAN_DAY_PATCH;
    }

    @Override
    @SuppressWarnings("unchecked")
    public Map<String, Object> accept(AcceptContext ctx) {
        if (!datedPlannerEnabled) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_FEATURE_DISABLED",
                    "Tính năng lưu bản nháp giáo án vào kho hiện đang tắt.");
        }
        if (ctx == null || ctx.payload() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft payload is missing.");
        }

        Map<String, Object> payload = ctx.payload();
        Map<String, Object> sourceVersions = ctx.sourceVersions() != null ? ctx.sourceVersions() : Map.of();

        if (Boolean.TRUE.equals(payload.get("noOp"))
                || (payload.get("diff") instanceof Map<?, ?> diffMap && "NO_OP".equals(str(diffMap.get("action"))))) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Bản nháp không có thay đổi mới (no-op) nên không tạo giáo án mới trong kho.");
        }

        LocalDate startDate = parseDateStrict(payload.get("startDate"), "startDate");
        LocalDate endExclusive = parseDateStrict(payload.get("endExclusive"), "endExclusive");
        if (!startDate.isBefore(endExclusive)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "startDate must be before endExclusive.");
        }
        long spanDays = ChronoUnit.DAYS.between(startDate, endExclusive);
        if (spanDays > datedPlannerMaxDays) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Khoảng ngày vượt quá giới hạn cho phép (" + datedPlannerMaxDays + " ngày).");
        }
        LocalDate targetDate = parseDateStrict(payload.get("targetDate"), "targetDate");
        if (targetDate.isBefore(startDate) || !targetDate.isBefore(endExclusive)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "targetDate must be within [startDate, endExclusive).");
        }

        String timezone = resolveTimezone(sourceVersions, ctx.timeContext());

        if (!(payload.get("days") instanceof Map<?, ?> rawDays)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft days snapshot is missing.");
        }
        Map<String, PlannerDaySnapshot> domainDays = convertAndValidateDays(rawDays, startDate, endExclusive);

        String addedItemId = str(payload.get("addedItemId"));
        if (addedItemId == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Draft is missing addedItemId.");
        }
        Map<String, Object> exerciseRef = revalidateExerciseReference(payload.get("resolvedExerciseRef"));
        verifyAddedExerciseInTargetDay(domainDays.get(targetDate.toString()), addedItemId, exerciseRef);

        String templateName = str(ctx.templateName());
        if (templateName == null) {
            templateName = defaultTemplateName(sourceVersions, exerciseRef, targetDate);
        }
        if (templateName.length() > 160) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Tên giáo án không được vượt quá 160 ký tự.");
        }

        String saveMode = str(ctx.saveMode());
        if (saveMode == null) {
            saveMode = DEFAULT_SAVE_MODE;
        }
        if (!DEFAULT_SAVE_MODE.equals(saveMode) && !UPDATE_SOURCE_MODE.equals(saveMode)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "saveMode must be SAVE_AS_NEW_TEMPLATE or UPDATE_SOURCE_TEMPLATE.");
        }

        MonthlyPlannerReadPort plannerRead = requireReadPort();
        String sourceKind = str(sourceVersions.get("sourceKind"));
        UUID targetTemplateId;
        long expectedVersion;

        if ("TEMPLATE".equals(sourceKind)) {
            UUID sourceTemplateId = parseUuidStrict(sourceVersions.get("sourceTemplateId"), "sourceTemplateId");
            if (!(sourceVersions.get("sourceTemplateVersion") instanceof Number verNum)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "sourceTemplateVersion is required.");
            }
            long sourceTemplateVersion = verNum.longValue();
            PlannerTemplateSnapshot currentSource = plannerRead.findOwnedTemplate(ctx.actorId(), sourceTemplateId)
                    .orElseThrow(() -> new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                            "Source template no longer exists or is not owned by actor."));
            if (currentSource.version() != sourceTemplateVersion) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Source template version changed (" + sourceTemplateVersion + " -> " + currentSource.version() + ").");
            }

            if (UPDATE_SOURCE_MODE.equals(saveMode)) {
                if (!"DATED_RANGE".equalsIgnoreCase(currentSource.templateKind())) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Không thể ghi đè mẫu 30 ngày cũ bằng định dạng có mốc ngày; vui lòng lưu thành giáo án mới.");
                }
                targetTemplateId = sourceTemplateId;
                expectedVersion = sourceTemplateVersion;
            } else {
                targetTemplateId = deterministicTemplateId(ctx.draftId(), ctx.revision());
                expectedVersion = 0L;
            }
        } else if ("CURRENT_MONTH".equals(sourceKind)) {
            if (UPDATE_SOURCE_MODE.equals(saveMode)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Không thể dùng UPDATE_SOURCE_TEMPLATE khi nguồn là lịch tháng hiện tại.");
            }
            String rawMonth = str(sourceVersions.get("sourceMonth"));
            if (rawMonth == null || !(sourceVersions.get("sourceMonthVersion") instanceof Number verNum)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "sourceMonth and sourceMonthVersion are required.");
            }
            YearMonth ym = YearMonth.parse(rawMonth);
            PlannerMonthSnapshot currentMonth = plannerRead.readOwnedMonth(ctx.actorId(), ym);
            if (currentMonth.version() != verNum.longValue()) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Source monthly calendar version changed (" + verNum.longValue() + " -> " + currentMonth.version() + ").");
            }
            targetTemplateId = deterministicTemplateId(ctx.draftId(), ctx.revision());
            expectedVersion = 0L;
        } else {
            if (UPDATE_SOURCE_MODE.equals(saveMode)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Không thể dùng UPDATE_SOURCE_TEMPLATE khi tạo giáo án mới.");
            }
            targetTemplateId = deterministicTemplateId(ctx.draftId(), ctx.revision());
            expectedVersion = 0L;
        }

        Map<String, Object> sourceMetadata = new LinkedHashMap<>();
        sourceMetadata.put("origin", "AI_WORKFLOW");
        sourceMetadata.put("sourceDraftId", ctx.draftId().toString());
        sourceMetadata.put("sourceDraftRevision", ctx.revision());
        sourceMetadata.put("saveMode", saveMode);
        if (sourceVersions.get("sourceTemplateId") != null) {
            sourceMetadata.put("sourceTemplateId", String.valueOf(sourceVersions.get("sourceTemplateId")));
        }
        if (sourceVersions.get("sourceTemplateVersion") != null) {
            sourceMetadata.put("sourceTemplateVersion", sourceVersions.get("sourceTemplateVersion"));
        }
        if (sourceVersions.get("sourceMonth") != null) {
            sourceMetadata.put("sourceMonth", String.valueOf(sourceVersions.get("sourceMonth")));
        }
        if (sourceVersions.get("sourceMonthVersion") != null) {
            sourceMetadata.put("sourceMonthVersion", sourceVersions.get("sourceMonthVersion"));
        }
        if ("CUSTOM".equals(str(exerciseRef.get("source")))) {
            sourceMetadata.put("customExerciseConfirmedByAccept", true);
            sourceMetadata.put("customConfirmationStateAtAccept", "USER_CONFIRMED_CUSTOM");
        }

        MonthlyPlannerTemplateCommandPort commandPort = requireCommandPort();
        SavedTemplateResult saved;
        try {
            saved = commandPort.saveDatedTemplate(new SaveDatedTemplateCommand(
                    ctx.actorId(),
                    targetTemplateId,
                    templateName,
                    expectedVersion,
                    startDate,
                    endExclusive,
                    timezone,
                    domainDays,
                    sourceMetadata,
                    ctx.childCommandKey()
            ));
        } catch (ResponseStatusException ex) {
            throw translatePlannerException(ex);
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

    private Map<String, Object> revalidateExerciseReference(Object rawRef) {
        if (!(rawRef instanceof Map<?, ?> refMap)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "resolvedExerciseRef is missing.");
        }
        String source = str(refMap.get("source"));
        String confState = str(refMap.get("confirmationState"));
        if ("CATALOG".equals(source)) {
            if (!"CATALOG_AUTO_MATCHED".equals(confState) && !"USER_SELECTED_CATALOG".equals(confState)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CATALOG exercise reference is not confirmed.");
            }
            UUID exId = parseUuidStrict(refMap.get("catalogExerciseId"), "catalogExerciseId");
            UUID varId = refMap.get("catalogVariationId") != null
                    ? parseUuidStrict(refMap.get("catalogVariationId"), "catalogVariationId")
                    : null;
            ExerciseCatalogMatcherService matcher = catalogMatcherProvider != null
                    ? catalogMatcherProvider.getIfAvailable()
                    : null;
            if (matcher != null) {
                return matcher.revalidateAndBuildCatalogReference(
                        exId, varId,
                        parseOptionalUuid(refMap.get("sourceMediaId")),
                        parseOptionalUuid(refMap.get("recognitionTurnId")),
                        parseOptionalUuid(refMap.get("recognitionId"))
                ).toMap();
            }
            Map<String, Object> copy = new LinkedHashMap<>();
            refMap.forEach((k, v) -> copy.put(String.valueOf(k), v));
            return copy;
        }
        if ("CUSTOM".equals(source)) {
            if (!"USER_CONFIRMED_CUSTOM".equals(confState) && !"PENDING_CUSTOM_CONFIRMATION".equals(confState)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise reference is not in a valid confirmation state.");
            }
            if (refMap.get("catalogExerciseId") != null || refMap.get("catalogVariationId") != null) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise cannot have catalogExerciseId or catalogVariationId.");
            }
            Map<String, Object> copy = new LinkedHashMap<>();
            refMap.forEach((k, v) -> copy.put(String.valueOf(k), v));
            copy.put("confirmationState", "USER_CONFIRMED_CUSTOM");
            return copy;
        }
        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                "Invalid resolvedExerciseRef source: " + source);
    }

    private static void verifyAddedExerciseInTargetDay(
            PlannerDaySnapshot targetDay,
            String addedItemId,
            Map<String, Object> exerciseRef
    ) {
        if (targetDay == null || targetDay.exercises() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target day snapshot is missing added exercise.");
        }
        PlannerExerciseSnapshot added = targetDay.exercises().stream()
                .filter(e -> addedItemId.equals(e.itemId()))
                .findFirst()
                .orElseThrow(() -> new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Added exercise item not found in target day."));

        // WF-O06b is OPEN: require valid HH:mm workout time before saving to library
        if (added.time() == null || !TIME_HH_MM.matcher(added.time().trim()).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Vui lòng nhập giờ tập hợp lệ (HH:mm) cho bài tập trước khi lưu vào kho.");
        }
        String expectedSource = str(exerciseRef.get("source"));
        if (!expectedSource.equals(added.source())) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Added exercise source does not match resolvedExerciseRef.");
        }
        if ("CATALOG".equals(expectedSource)) {
            String expectedId = str(exerciseRef.get("catalogExerciseId"));
            if (!expectedId.equals(added.id())) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Added CATALOG exercise ID does not match resolvedExerciseRef.");
            }
            String expectedVarId = str(exerciseRef.get("catalogVariationId"));
            if (added.catalogVariationId() != null && expectedVarId != null
                    && !expectedVarId.equals(added.catalogVariationId())) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Added CATALOG variation ID does not match resolvedExerciseRef.");
            }
        } else {
            if (added.id() != null && !added.id().isBlank()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise must not have a catalog ID.");
            }
            if (added.catalogVariationId() != null && !added.catalogVariationId().isBlank()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise must not have a catalogVariationId.");
            }
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, PlannerDaySnapshot> convertAndValidateDays(
            Map<?, ?> rawDays,
            LocalDate startDate,
            LocalDate endExclusive
    ) {
        Map<String, PlannerDaySnapshot> result = new TreeMap<>();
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
            if (!(entry.getValue() instanceof Map<?, ?> dayMap)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid day snapshot for " + key);
            }

            String title = nonNull(dayMap.get("title"));
            String workoutTime = nonNull(dayMap.get("workoutTime"));
            List<PlannerExerciseSnapshot> exercises = new ArrayList<>();
            if (dayMap.get("exercises") instanceof List<?> exList) {
                for (Object item : exList) {
                    if (!(item instanceof Map<?, ?> exMap)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Invalid exercise entry on " + key);
                    }
                    exercises.add(new PlannerExerciseSnapshot(
                            nonNull(exMap.get("id")),
                            nonNull(exMap.get("name")),
                            nonNull(exMap.get("sets")),
                            exMap.get("kind") != null ? nonNull(exMap.get("kind")) : "reps",
                            nonNull(exMap.get("count")),
                            nonNull(exMap.get("load")),
                            nonNull(exMap.get("time")),
                            exMap.get("source") != null ? nonNull(exMap.get("source")) : "CATALOG",
                            nonNull(exMap.get("itemId")),
                            exMap.get("order") instanceof Number n ? n.intValue() : null,
                            str(exMap.get("catalogVariationId")),
                            str(exMap.get("variantLabel")),
                            str(exMap.get("loadUnit")),
                            str(exMap.get("loadGuidance")),
                            parseOptionalRestSeconds(exMap.get("restSeconds")),
                            str(exMap.get("notes")),
                            parseOptionalParameterSources(exMap.get("parameterSources")), exMap.get("sessionId") instanceof String session ? session : null
                    ));
                }
            }
            List<PlannerMealSnapshot> meals = new ArrayList<>();
            if (dayMap.get("meals") instanceof List<?> mealList) {
                for (Object item : mealList) {
                    if (!(item instanceof Map<?, ?> mMap)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "Invalid meal entry on " + key);
                    }
                    meals.add(new PlannerMealSnapshot(
                            nonNull(mMap.get("name")),
                            nonNull(mMap.get("food")),
                            nonNull(mMap.get("time")),
                            nonNull(mMap.get("kcal")),
                            nonNull(mMap.get("itemId")),
                            mMap.get("order") instanceof Number n ? n.intValue() : null
                    ));
                }
            }
            result.put(key, new PlannerDaySnapshot(title, workoutTime, exercises, meals));
        }
        return result;
    }

    private MonthlyPlannerTemplateCommandPort requireCommandPort() {
        MonthlyPlannerTemplateCommandPort port = plannerCommandProvider != null
                ? plannerCommandProvider.getIfAvailable()
                : null;
        if (port == null) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                    "Planner command port is unavailable.");
        }
        return port;
    }

    private MonthlyPlannerReadPort requireReadPort() {
        MonthlyPlannerReadPort port = plannerReadProvider != null
                ? plannerReadProvider.getIfAvailable()
                : null;
        if (port == null) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                    "Planner read port is unavailable.");
        }
        return port;
    }

    private static AiWorkflowException translatePlannerException(ResponseStatusException ex) {
        HttpStatus status = HttpStatus.resolve(ex.getStatusCode().value());
        if (status == null) {
            status = HttpStatus.INTERNAL_SERVER_ERROR;
        }
        String reason = ex.getReason() != null ? ex.getReason() : "Không thể lưu giáo án vào kho.";
        if (status == HttpStatus.CONFLICT) {
            return new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT", reason);
        }
        if (status == HttpStatus.FORBIDDEN) {
            return new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_ACCESS_DENIED", reason);
        }
        if (status == HttpStatus.NOT_FOUND) {
            return new AiWorkflowException(HttpStatus.NOT_FOUND, "WF_SOURCE_NOT_FOUND", reason);
        }
        if (status.is4xxClientError()) {
            return new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED", reason);
        }
        return new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE", reason);
    }

    private static UUID deterministicTemplateId(UUID draftId, int revision) {
        return UUID.nameUUIDFromBytes(("wf14-template:" + draftId + ":" + revision).getBytes(StandardCharsets.UTF_8));
    }

    private static String resolveTimezone(Map<String, Object> sourceVersions, AgentTimeContext timeContext) {
        String candidate = str(sourceVersions.get("timezone"));
        if (candidate == null && timeContext != null) {
            candidate = str(timeContext.timezone());
        }
        if (candidate == null) {
            candidate = "Asia/Ho_Chi_Minh";
        }
        try {
            return ZoneId.of(candidate).getId();
        } catch (DateTimeException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid timezone: " + candidate);
        }
    }

    private static LocalDate parseDateStrict(Object raw, String field) {
        String s = str(raw);
        if (s == null || !ISO_DATE.matcher(s).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " must be YYYY-MM-DD.");
        }
        try {
            return LocalDate.parse(s);
        } catch (DateTimeException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Invalid " + field + ": " + s);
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
                    "Invalid UUID for " + field + ".");
        }
    }

    private static UUID parseOptionalUuid(Object raw) {
        String s = str(raw);
        if (s == null) return null;
        try {
            return UUID.fromString(s);
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String defaultTemplateName(
            Map<String, Object> sourceVersions,
            Map<String, Object> exerciseRef,
            LocalDate targetDate
    ) {
        String sourceName = str(sourceVersions != null ? sourceVersions.get("templateName") : null);
        String candidate;
        if (sourceName != null) {
            candidate = sourceName + " (bản mới)";
        } else {
            String exName = str(exerciseRef != null ? exerciseRef.get("displayName") : null);
            if (exName != null && targetDate != null) {
                candidate = "Bổ sung " + exName + " (" + targetDate + ")";
            } else if (exName != null) {
                candidate = "Giáo án " + exName;
            } else {
                candidate = targetDate != null ? "Giáo án ngày " + targetDate : "Giáo án mới";
            }
        }
        return candidate.length() > 160 ? candidate.substring(0, 160) : candidate;
    }

    private static Integer parseOptionalRestSeconds(Object raw) {
        if (raw == null) return null;
        int val;
        if (raw instanceof Number n) {
            val = n.intValue();
        } else {
            String s = str(raw);
            if (s == null) return null;
            try {
                val = Integer.parseInt(s);
            } catch (NumberFormatException ex) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "restSeconds must be a valid integer.");
            }
        }
        if (val < 0 || val > 600) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "restSeconds must be between 0 and 600.");
        }
        return val;
    }

    private static Map<String, String> parseOptionalParameterSources(Object raw) {
        if (!(raw instanceof Map<?, ?> rawMap) || rawMap.isEmpty()) {
            return null;
        }
        Map<String, String> copy = new LinkedHashMap<>();
        for (Map.Entry<?, ?> e : rawMap.entrySet()) {
            String k = str(e.getKey());
            String v = str(e.getValue());
            if (k != null && v != null) {
                copy.put(k, v);
            }
        }
        return copy.isEmpty() ? null : Map.copyOf(copy);
    }

    private static String str(Object raw) {
        if (raw == null) return null;
        String s = String.valueOf(raw).trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }

    private static String nonNull(Object raw) {
        return raw != null ? String.valueOf(raw) : "";
    }
}
