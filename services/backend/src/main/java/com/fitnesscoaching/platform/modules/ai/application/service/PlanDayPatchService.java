package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerDaySnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerExerciseSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMealSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMonthSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerTemplateSnapshot;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * WF-12 deterministic code-first PLAN_DAY_PATCH engine:
 * source selection, deep-copy snapshot & ISO date mapping, target-day dedup,
 * minimal patch, structured diff, and missing-parameter validation (0 LLM/Vision calls).
 */
@Service
public class PlanDayPatchService {

    private static final Pattern LEGACY_DAY_KEY = Pattern.compile("[1-9]|[12][0-9]|3[01]");
    private static final Pattern ISO_DATE_KEY = Pattern.compile("\\d{4}-\\d{2}-\\d{2}");
    private static final Pattern TIME_HH_MM = Pattern.compile("([01][0-9]|2[0-3]):[0-5][0-9]");
    private static final Pattern POSITIVE_INT = Pattern.compile("[1-9][0-9]{0,3}");
    private static final Pattern NUMBER_PATTERN = Pattern.compile("[0-9]{1,7}([.,][0-9]{1,3})?");

    private final ObjectProvider<MonthlyPlannerReadPort> plannerReadProvider;
    private final ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    private final ObjectProvider<PlanDayPatchParameterAdvisor> parameterAdvisorProvider;

    @Autowired
    public PlanDayPatchService(
            ObjectProvider<MonthlyPlannerReadPort> plannerReadProvider,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<PlanDayPatchParameterAdvisor> parameterAdvisorProvider
    ) {
        this.plannerReadProvider = plannerReadProvider;
        this.catalogMatcherProvider = catalogMatcherProvider;
        this.parameterAdvisorProvider = parameterAdvisorProvider;
    }

    public PlanDayPatchService(MonthlyPlannerReadPort plannerReadPort, ExerciseCatalogMatcherService matcher) {
        this(plannerReadPort, matcher, new PlanDayPatchParameterAdvisor());
    }

    public PlanDayPatchService(
            MonthlyPlannerReadPort plannerReadPort,
            ExerciseCatalogMatcherService matcher,
            PlanDayPatchParameterAdvisor parameterAdvisor
    ) {
        this.plannerReadProvider = singleProvider(plannerReadPort);
        this.catalogMatcherProvider = singleProvider(matcher);
        this.parameterAdvisorProvider = singleProvider(parameterAdvisor);
    }

    public record PatchOutcome(
            boolean ready,
            boolean noOp,
            String operationStatus,
            String message,
            Map<String, Object> sourceVersions,
            Map<String, Object> payload,
            List<String> missingData,
            Map<String, Object> clarification
    ) {}

    public Map<String, Object> buildSourceSelectionClarification(
            UUID actorId,
            UUID subjectId,
            String coachingMode,
            LocalDate targetDate
    ) {
        MonthlyPlannerReadPort planner = requirePlannerReadPort();
        List<PlannerTemplateSnapshot> templates;
        try {
            templates = planner.listOwnedTemplates(actorId);
        } catch (RuntimeException ex) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                    "Không thể đọc danh sách giáo án nguồn từ kho.");
        }

        List<Map<String, Object>> options = new ArrayList<>();
        for (PlannerTemplateSnapshot t : templates) {
            Map<String, Object> opt = new LinkedHashMap<>();
            opt.put("optionId", "template:" + t.id());
            opt.put("sourceKind", "TEMPLATE");
            opt.put("sourceTemplateId", t.id().toString());
            opt.put("sourceTemplateVersion", t.version());
            opt.put("templateName", t.name());
            opt.put("templateKind", detectTemplateKind(t));
            if (t.startDate() != null) {
                opt.put("startDate", t.startDate().toString());
            }
            if (t.endExclusive() != null) {
                opt.put("endExclusive", t.endExclusive().toString());
            }
            options.add(opt);
        }

        boolean canUseCurrentMonth = !"HUMAN_COACH".equalsIgnoreCase(coachingMode)
                && (subjectId == null || subjectId.equals(actorId));
        if (canUseCurrentMonth && targetDate != null) {
            YearMonth ym = YearMonth.from(targetDate);
            PlannerMonthSnapshot monthSnap;
            try {
                monthSnap = planner.readOwnedMonth(actorId, ym);
            } catch (RuntimeException ex) {
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                        "Không thể đọc lịch tháng hiện có.");
            }
            Map<String, Object> monthOpt = new LinkedHashMap<>();
            monthOpt.put("optionId", "current-month:" + ym);
            monthOpt.put("sourceKind", "CURRENT_MONTH");
            monthOpt.put("sourceMonth", ym.toString());
            monthOpt.put("sourceMonthVersion", monthSnap.version());
            options.add(monthOpt);
        }

        Map<String, Object> newOpt = new LinkedHashMap<>();
        newOpt.put("optionId", "new-template");
        newOpt.put("sourceKind", "NEW_TEMPLATE");
        newOpt.put("label", "Tạo bản nháp giáo án mới");
        options.add(newOpt);

        String question = templates.isEmpty()
                ? "Bạn chưa có giáo án mẫu nào trong kho. Vui lòng chọn dùng lịch tháng hiện có (nếu khả dụng) hoặc tạo bản nháp mới."
                : "Bạn muốn thêm bài tập vào giáo án/lịch nguồn nào? (Chọn mẫu trong kho, lịch tháng hiện tại hoặc tạo bản mới)";

        Map<String, Object> clarification = new LinkedHashMap<>();
        clarification.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
        clarification.put("question", question);
        clarification.put("options", options);
        return clarification;
    }

    public PatchOutcome autoSelectSourceAndPatch(
            UUID actorId,
            UUID draftId,
            UUID subjectId,
            String coachingMode,
            int nextRevision,
            LocalDate targetDate,
            AgentTimeContext timeContext,
            Map<String, Object> currentPayload,
            String rawMessage
    ) {
        if (targetDate == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target date is required before patching.");
        }
        MonthlyPlannerReadPort planner = requirePlannerReadPort();
        ZoneId zone = resolveZoneId(timeContext);
        boolean canUseCurrentMonth = !"HUMAN_COACH".equalsIgnoreCase(coachingMode)
                && (subjectId == null || subjectId.equals(actorId));

        Map<String, Object> selection = resolveAutomaticSourceSelection(
                planner, actorId, canUseCurrentMonth, targetDate, rawMessage);

        return applySourceSelectionAndPatchInternal(
                actorId, draftId, subjectId, coachingMode, nextRevision,
                targetDate, currentPayload, selection, zone, rawMessage, true
        );
    }

    private Map<String, Object> resolveAutomaticSourceSelection(
            MonthlyPlannerReadPort planner,
            UUID actorId,
            boolean canUseCurrentMonth,
            LocalDate targetDate,
            String rawMessage
    ) {
        String msgLower = rawMessage != null ? rawMessage.toLowerCase(Locale.ROOT) : "";

        // 1. Explicit source mentioned by user in conversation
        if (!msgLower.isEmpty()) {
            List<PlannerTemplateSnapshot> templates;
            try {
                templates = planner.listOwnedTemplates(actorId);
            } catch (RuntimeException ex) {
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                        "Không thể đọc danh sách giáo án nguồn từ kho.");
            }
            if (templates != null && !templates.isEmpty()) {
                for (PlannerTemplateSnapshot t : templates) {
                    if (t.name() != null && !t.name().isBlank()) {
                        String tNameLower = t.name().trim().toLowerCase(Locale.ROOT);
                        if (tNameLower.length() >= 3 && msgLower.contains(tNameLower)) {
                            Map<String, Object> sel = new LinkedHashMap<>();
                            sel.put("optionId", "template:" + t.id());
                            sel.put("sourceKind", "TEMPLATE");
                            sel.put("sourceTemplateId", t.id().toString());
                            sel.put("sourceTemplateVersion", t.version());
                            if ("LEGACY_30_DAY".equals(detectTemplateKind(t))) {
                                sel.put("legacyAnchorMonth", YearMonth.from(targetDate).toString());
                            }
                            return sel;
                        }
                    }
                }
            }

            if (msgLower.contains("giáo án mới") || msgLower.contains("bản mới")
                    || msgLower.contains("mẫu mới") || msgLower.contains("tạo mới")) {
                return Map.of("optionId", "new-template", "sourceKind", "NEW_TEMPLATE");
            }

            if (msgLower.contains("lịch tháng") || msgLower.contains("lịch hiện tại")
                    || msgLower.contains("lịch đang dùng")) {
                YearMonth ym = YearMonth.from(targetDate);
                return Map.of(
                        "optionId", "current-month:" + ym,
                        "sourceKind", "CURRENT_MONTH",
                        "sourceMonth", ym.toString()
                );
            }
        }

        // 2. Default priority when user didn't specify: current month snapshot containing targetDate (if readable & present)
        if (canUseCurrentMonth) {
            YearMonth ym = YearMonth.from(targetDate);
            PlannerMonthSnapshot monthSnap;
            try {
                monthSnap = planner.readOwnedMonth(actorId, ym);
            } catch (RuntimeException ex) {
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                        "Không thể đọc lịch tháng hiện có.");
            }
            if (monthSnap != null && (monthSnap.version() > 0 || (monthSnap.days() != null && !monthSnap.days().isEmpty()))) {
                Map<String, Object> sel = new LinkedHashMap<>();
                sel.put("optionId", "current-month:" + ym);
                sel.put("sourceKind", "CURRENT_MONTH");
                sel.put("sourceMonth", ym.toString());
                sel.put("sourceMonthVersion", monthSnap.version());
                return sel;
            }
        }

        // 3. Fallback: create new proposal for targetDate (never randomly pick a library template)
        return Map.of("optionId", "new-template", "sourceKind", "NEW_TEMPLATE");
    }

    @SuppressWarnings("unchecked")
    public PatchOutcome applySourceSelectionAndPatch(
            UUID actorId,
            UUID draftId,
            UUID subjectId,
            String coachingMode,
            int nextRevision,
            LocalDate targetDate,
            Map<String, Object> currentPayload,
            Map<String, Object> selection
    ) {
        return applySourceSelectionAndPatchInternal(
                actorId, draftId, subjectId, coachingMode, nextRevision,
                targetDate, currentPayload, selection, ZoneId.of("Asia/Ho_Chi_Minh"), null, false
        );
    }

    @SuppressWarnings("unchecked")
    private PatchOutcome applySourceSelectionAndPatchInternal(
            UUID actorId,
            UUID draftId,
            UUID subjectId,
            String coachingMode,
            int nextRevision,
            LocalDate targetDate,
            Map<String, Object> currentPayload,
            Map<String, Object> selection,
            ZoneId timezone,
            String rawMessage,
            boolean autoProposeParams
    ) {
        if (targetDate == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target date is required before patching.");
        }
        Map<String, Object> exerciseRef = validateReadyExerciseReference(currentPayload.get("resolvedExerciseRef"));

        String sourceKind = str(selection.get("sourceKind"));
        if (sourceKind == null) {
            if (selection.get("sourceTemplateId") != null) {
                sourceKind = "TEMPLATE";
            } else if (selection.get("sourceMonth") != null) {
                sourceKind = "CURRENT_MONTH";
            } else if ("new-template".equals(str(selection.get("optionId")))) {
                sourceKind = "NEW_TEMPLATE";
            }
        }
        if (sourceKind == null || !List.of("TEMPLATE", "CURRENT_MONTH", "NEW_TEMPLATE").contains(sourceKind)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "sourceKind must be TEMPLATE, CURRENT_MONTH, or NEW_TEMPLATE.");
        }

        MonthlyPlannerReadPort planner = requirePlannerReadPort();
        Map<String, Object> nextSourceVersions = new LinkedHashMap<>();
        nextSourceVersions.put("sourceKind", sourceKind);

        Map<String, Map<String, Object>> isoDays = new TreeMap<>();
        LocalDate rangeStart;
        LocalDate rangeEndExclusive;
        List<Integer> droppedLegacyDays = new ArrayList<>();

        if ("TEMPLATE".equals(sourceKind)) {
            UUID templateId = parseUuidStrict(selection.get("sourceTemplateId"), "sourceTemplateId");
            Optional<PlannerTemplateSnapshot> foundOpt;
            try {
                foundOpt = planner.findOwnedTemplate(actorId, templateId);
            } catch (RuntimeException ex) {
                throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                        "Không thể đọc giáo án nguồn.");
            }
            PlannerTemplateSnapshot tmpl = foundOpt.orElseThrow(() ->
                    new AiWorkflowException(HttpStatus.NOT_FOUND, "WF_SOURCE_NOT_FOUND",
                            "Source template not found or not owned by actor."));

            if (selection.get("sourceTemplateVersion") instanceof Number expectedVer
                    && expectedVer.longValue() != tmpl.version()) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Source template version changed (" + expectedVer.longValue() + " -> " + tmpl.version() + ").");
            }

            nextSourceVersions.put("sourceTemplateId", tmpl.id().toString());
            nextSourceVersions.put("sourceTemplateVersion", tmpl.version());
            nextSourceVersions.put("templateName", tmpl.name());

            String templateKind = detectTemplateKind(tmpl);
            nextSourceVersions.put("templateKind", templateKind);

            if ("LEGACY_30_DAY".equals(templateKind)) {
                String rawAnchor = str(selection.get("legacyAnchorMonth"));
                if (rawAnchor == null) {
                    Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
                    Map<String, Object> clar = new LinkedHashMap<>();
                    clar.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
                    clar.put("pendingReason", "LEGACY_ANCHOR_MONTH_REQUIRED");
                    clar.put("question", "Mẫu \"" + tmpl.name() + "\" là mẫu 30 ngày chưa có tháng/năm. Vui lòng chọn tháng áp dụng (YYYY-MM) để map ngày chính xác.");
                    clar.put("options", List.of(Map.of(
                            "optionId", "template:" + tmpl.id(),
                            "sourceKind", "TEMPLATE",
                            "sourceTemplateId", tmpl.id().toString(),
                            "sourceTemplateVersion", tmpl.version(),
                            "suggestedLegacyAnchorMonth", YearMonth.from(targetDate).toString()
                    )));
                    return new PatchOutcome(false, false, "NEEDS_INPUT",
                            "Legacy 30-day template requires explicit legacyAnchorMonth.",
                            nextSourceVersions, nextPayload, List.of("legacyAnchorMonth"), clar);
                }
                YearMonth anchorMonth = parseYearMonthStrict(rawAnchor, "legacyAnchorMonth");
                nextSourceVersions.put("legacyAnchorMonth", anchorMonth.toString());
                int mappedLimit = Math.min(30, anchorMonth.lengthOfMonth());

                // Finding 1: detect unmappable legacy days (> mappedLimit) that contain actual content
                List<Map<String, Object>> unmappableContentDays = new ArrayList<>();
                for (Map.Entry<String, PlannerDaySnapshot> e : tmpl.days().entrySet()) {
                    if (LEGACY_DAY_KEY.matcher(e.getKey()).matches()) {
                        int dayNum = Integer.parseInt(e.getKey());
                        if (dayNum > mappedLimit && dayHasContent(e.getValue())) {
                            Map<String, Object> info = new LinkedHashMap<>();
                            info.put("dayNumber", dayNum);
                            info.put("title", e.getValue().title() != null ? e.getValue().title() : "");
                            info.put("exerciseCount", e.getValue().exercises() != null ? e.getValue().exercises().size() : 0);
                            info.put("mealCount", e.getValue().meals() != null ? e.getValue().meals().size() : 0);
                            unmappableContentDays.add(info);
                        }
                    }
                }
                unmappableContentDays.sort(java.util.Comparator.comparingInt(m -> (Integer) m.get("dayNumber")));
                if (!unmappableContentDays.isEmpty()) {
                    String unmappableAction = str(selection.get("unmappableDaysAction"));
                    if (!"DROP_UNMAPPABLE_DAYS".equalsIgnoreCase(unmappableAction)) {
                        YearMonth nextAdequateMonth = anchorMonth.plusMonths(1);
                        while (Math.min(30, nextAdequateMonth.lengthOfMonth()) < 30) {
                            nextAdequateMonth = nextAdequateMonth.plusMonths(1);
                        }
                        Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
                        Map<String, Object> clar = new LinkedHashMap<>();
                        clar.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
                        clar.put("pendingReason", "LEGACY_UNMAPPABLE_DAYS");
                        clar.put("unmappableDays", unmappableContentDays);
                        StringBuilder daySummary = new StringBuilder();
                        for (int i = 0; i < unmappableContentDays.size(); i++) {
                            Map<String, Object> u = unmappableContentDays.get(i);
                            if (i > 0) daySummary.append(", ");
                            daySummary.append("Ngày ").append(u.get("dayNumber"))
                                    .append(" (").append(u.get("exerciseCount")).append(" bài tập, ")
                                    .append(u.get("mealCount")).append(" bữa ăn)");
                        }
                        clar.put("question", "Tháng " + anchorMonth + " chỉ có " + anchorMonth.lengthOfMonth()
                                + " ngày nên không thể map: " + daySummary
                                + ". Vui lòng chọn tháng khác đủ 30 ngày (ví dụ " + nextAdequateMonth
                                + ") hoặc xác nhận bỏ các ngày này.");
                        clar.put("options", List.of(
                                Map.of("optionId", "template:" + tmpl.id(),
                                        "sourceKind", "TEMPLATE",
                                        "sourceTemplateId", tmpl.id().toString(),
                                        "sourceTemplateVersion", tmpl.version(),
                                        "suggestedLegacyAnchorMonth", nextAdequateMonth.toString()),
                                Map.of("optionId", "template:" + tmpl.id(),
                                        "sourceKind", "TEMPLATE",
                                        "sourceTemplateId", tmpl.id().toString(),
                                        "sourceTemplateVersion", tmpl.version(),
                                        "legacyAnchorMonth", anchorMonth.toString(),
                                        "unmappableDaysAction", "DROP_UNMAPPABLE_DAYS")
                        ));
                        return new PatchOutcome(false, false, "NEEDS_INPUT",
                                "Legacy template has unmappable days with content for " + anchorMonth + ".",
                                nextSourceVersions, nextPayload, List.of("legacyUnmappableDays"), clar);
                    }
                    for (Map<String, Object> u : unmappableContentDays) {
                        droppedLegacyDays.add((Integer) u.get("dayNumber"));
                    }
                }

                rangeStart = anchorMonth.atDay(1);
                rangeEndExclusive = anchorMonth.atDay(mappedLimit).plusDays(1);
                for (int d = 1; d <= mappedLimit; d++) {
                    String key = String.valueOf(d);
                    if (tmpl.days().containsKey(key)) {
                        isoDays.put(anchorMonth.atDay(d).toString(), deepCopyDay(tmpl.days().get(key)));
                    }
                }
            } else if ("DATED_RANGE".equals(templateKind)) {
                // Finding 2: Canonical range MUST come from verified metadata, NEVER inferred from min/max days keys
                if (tmpl.startDate() == null || tmpl.endExclusive() == null
                        || !tmpl.startDate().isBefore(tmpl.endExclusive())) {
                    Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
                    Map<String, Object> clar = new LinkedHashMap<>();
                    clar.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
                    clar.put("pendingReason", "DATED_TEMPLATE_METADATA_MISSING");
                    clar.put("question", "Mẫu \"" + tmpl.name() + "\" thiếu metadata phạm vi ngày chuẩn (startDate/endExclusive); không thể tự suy từ danh sách ngày.");
                    return new PatchOutcome(false, false, "NEEDS_INPUT",
                            "DATED_RANGE template is missing canonical startDate/endExclusive metadata.",
                            nextSourceVersions, nextPayload, List.of("datedTemplateMetadata"), clar);
                }
                rangeStart = tmpl.startDate();
                rangeEndExclusive = tmpl.endExclusive();
                if (tmpl.timezone() != null && !tmpl.timezone().isBlank()) {
                    nextSourceVersions.put("timezone", tmpl.timezone());
                }
                for (Map.Entry<String, PlannerDaySnapshot> e : tmpl.days().entrySet()) {
                    if (!ISO_DATE_KEY.matcher(e.getKey()).matches()) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "DATED_RANGE source template contains non-ISO day key: " + e.getKey());
                    }
                    LocalDate dayDate = LocalDate.parse(e.getKey());
                    if (dayDate.isBefore(rangeStart) || !dayDate.isBefore(rangeEndExclusive)) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "DATED_RANGE source template contains day key outside canonical ["
                                        + rangeStart + ", " + rangeEndExclusive + "): " + e.getKey());
                    }
                    isoDays.put(e.getKey(), deepCopyDay(e.getValue()));
                }
            } else {
                // Unclassified / V78 template lacking DATED_RANGE metadata (never guess from empty or ISO keys)
                Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
                Map<String, Object> clar = new LinkedHashMap<>();
                clar.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
                clar.put("pendingReason", "DATED_TEMPLATE_NOT_SUPPORTED");
                clar.put("question", "Mẫu \"" + tmpl.name() + "\" chưa có metadata phân loại hợp lệ (LEGACY_30_DAY hoặc DATED_RANGE có startDate/endExclusive); kho DATED_RANGE chưa mở ở phiên bản hiện tại (WF-14/WF-23). Vui lòng chọn mẫu legacy, lịch tháng hiện có hoặc tạo bản mới.");
                return new PatchOutcome(false, false, "NEEDS_INPUT",
                        "Source template lacks valid LEGACY_30_DAY/DATED_RANGE metadata; DATED_RANGE persistence is deferred to WF-14/WF-23.",
                        nextSourceVersions, nextPayload, List.of("sourceTemplate"), clar);
            }

            if (targetDate.isBefore(rangeStart) || !targetDate.isBefore(rangeEndExclusive)) {
                boolean expandConfirmed = Boolean.TRUE.equals(selection.get("expandRangeToIncludeTarget"));
                if (!expandConfirmed) {
                    Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
                    Map<String, Object> clar = new LinkedHashMap<>();
                    clar.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
                    clar.put("pendingReason", "TARGET_OUTSIDE_SOURCE_RANGE");
                    clar.put("question", "Ngày đích " + targetDate + " nằm ngoài phạm vi nguồn ["
                            + rangeStart + ", " + rangeEndExclusive.minusDays(1)
                            + "]. Bạn có muốn mở rộng phạm vi bản nháp để bao gồm ngày này (giữ nguyên mọi ngày hiện có) không?");
                    Map<String, Object> expandOpt = new LinkedHashMap<>();
                    expandOpt.put("optionId", "template:" + tmpl.id());
                    expandOpt.put("sourceKind", "TEMPLATE");
                    expandOpt.put("sourceTemplateId", tmpl.id().toString());
                    expandOpt.put("sourceTemplateVersion", tmpl.version());
                    expandOpt.put("expandRangeToIncludeTarget", true);
                    if (nextSourceVersions.get("legacyAnchorMonth") != null) {
                        expandOpt.put("legacyAnchorMonth", nextSourceVersions.get("legacyAnchorMonth"));
                    }
                    if (!droppedLegacyDays.isEmpty()) {
                        expandOpt.put("unmappableDaysAction", "DROP_UNMAPPABLE_DAYS");
                    }
                    clar.put("options", List.of(expandOpt));
                    return new PatchOutcome(false, false, "NEEDS_INPUT",
                            "Target date is outside source range; confirmation required to expand.",
                            nextSourceVersions, nextPayload, List.of("rangeExpansion"), clar);
                }
                if (targetDate.isBefore(rangeStart)) {
                    rangeStart = targetDate;
                }
                if (!targetDate.isBefore(rangeEndExclusive)) {
                    rangeEndExclusive = targetDate.plusDays(1);
                }
            }
        } else if ("CURRENT_MONTH".equals(sourceKind)) {
            if ("HUMAN_COACH".equalsIgnoreCase(coachingMode) || (subjectId != null && !subjectId.equals(actorId))) {
                throw new AiWorkflowException(HttpStatus.FORBIDDEN, "WF_COACHING_AUTHORITY_DENIED",
                        "HUMAN_COACH cannot modify trainer-managed active monthly plan via workflow.");
            }
            YearMonth ym = selection.get("sourceMonth") != null
                    ? parseYearMonthStrict(str(selection.get("sourceMonth")), "sourceMonth")
                    : YearMonth.from(targetDate);
            PlannerMonthSnapshot monthSnap = planner.readOwnedMonth(actorId, ym);
            if (selection.get("sourceMonthVersion") instanceof Number expectedVer
                    && expectedVer.longValue() != monthSnap.version()) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                        "Source monthly calendar version changed (" + expectedVer.longValue() + " -> " + monthSnap.version() + ").");
            }
            nextSourceVersions.put("sourceMonth", ym.toString());
            nextSourceVersions.put("sourceMonthVersion", monthSnap.version());
            rangeStart = ym.atDay(1);
            rangeEndExclusive = ym.plusMonths(1).atDay(1);
            for (Map.Entry<String, PlannerDaySnapshot> e : monthSnap.days().entrySet()) {
                if (LEGACY_DAY_KEY.matcher(e.getKey()).matches()) {
                    int dayOfMonth = Integer.parseInt(e.getKey());
                    if (dayOfMonth <= ym.lengthOfMonth()) {
                        isoDays.put(ym.atDay(dayOfMonth).toString(), deepCopyDay(e.getValue()));
                    }
                } else if (ISO_DATE_KEY.matcher(e.getKey()).matches()) {
                    isoDays.put(e.getKey(), deepCopyDay(e.getValue()));
                }
            }
            if (targetDate.isBefore(rangeStart) || !targetDate.isBefore(rangeEndExclusive)) {
                if (targetDate.isBefore(rangeStart)) rangeStart = targetDate;
                if (!targetDate.isBefore(rangeEndExclusive)) rangeEndExclusive = targetDate.plusDays(1);
            }
        } else {
            // NEW_TEMPLATE
            rangeStart = targetDate;
            rangeEndExclusive = targetDate.plusDays(1);
        }

        nextSourceVersions.put("rangeStart", rangeStart.toString());
        nextSourceVersions.put("rangeEndExclusive", rangeEndExclusive.toString());
        Object sourceVersionVal = nextSourceVersions.get("sourceTemplateVersion") != null
                ? nextSourceVersions.get("sourceTemplateVersion")
                : nextSourceVersions.get("sourceMonthVersion");

        return executeDedupAndPatch(
                actorId, subjectId, draftId, nextRevision, targetDate, rangeStart, rangeEndExclusive,
                sourceVersionVal, nextSourceVersions, isoDays, exerciseRef, currentPayload, selection, droppedLegacyDays,
                timezone, rawMessage, autoProposeParams
        );
    }

    @SuppressWarnings("unchecked")
    public PatchOutcome applyMissingTime(
            UUID draftId,
            int nextRevision,
            LocalDate targetDate,
            Map<String, Object> currentSourceVersions,
            Map<String, Object> currentPayload,
            String rawTime
    ) {
        if (rawTime == null || !TIME_HH_MM.matcher(rawTime.trim()).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "time must match HH:mm (00:00-23:59).");
        }
        String normalizedTime = rawTime.trim();
        Map<String, Object> nextPayload = deepCopyMap(currentPayload);
        Map<String, Object> days = (Map<String, Object>) nextPayload.get("days");
        if (days == null || !(days.get(targetDate.toString()) instanceof Map<?, ?> rawDay)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target day snapshot is missing.");
        }
        Map<String, Object> dayMap = (Map<String, Object>) rawDay;
        List<Map<String, Object>> exercises = (List<Map<String, Object>>) dayMap.get("exercises");
        List<Map<String, Object>> meals = (List<Map<String, Object>>) dayMap.get("meals");

        String addedItemId = str(nextPayload.get("addedItemId"));
        checkTimeConflict(normalizedTime, exercises, meals, addedItemId);

        Map<String, Object> updatedAdded = null;
        if (exercises != null) {
            for (Map<String, Object> ex : exercises) {
                if (addedItemId != null && addedItemId.equals(str(ex.get("itemId")))) {
                    ex.put("time", normalizedTime);
                    updatedAdded = new LinkedHashMap<>(ex);
                    break;
                }
            }
        }
        if (updatedAdded == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Added exercise item not found in target day.");
        }

        Map<String, Object> diff = (Map<String, Object>) nextPayload.get("diff");
        if (diff != null) {
            diff.put("addedExercises", List.of(updatedAdded));
            diff.put("draftRevision", nextRevision);
        }
        return new PatchOutcome(
                true, false, "COMPLETED",
                "Workout time recorded; patch draft is ready for review.",
                currentSourceVersions, nextPayload, List.of(), null
        );
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> applyExercisePatch(
            int nextRevision,
            LocalDate targetDate,
            Map<String, Object> currentPayload,
            Map<String, Object> updates
    ) {
        if (targetDate == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target date is missing.");
        }
        String addedItemId = str(currentPayload.get("addedItemId"));
        if (addedItemId == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "No added exercise item to edit in this draft.");
        }
        Map<String, Object> nextPayload = deepCopyMap(currentPayload);
        Map<String, Object> days = (Map<String, Object>) nextPayload.get("days");
        if (days == null || !(days.get(targetDate.toString()) instanceof Map<?, ?> rawDay)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Target day snapshot is missing.");
        }
        Map<String, Object> dayMap = (Map<String, Object>) rawDay;
        List<Map<String, Object>> exercises = (List<Map<String, Object>>) dayMap.get("exercises");
        List<Map<String, Object>> meals = (List<Map<String, Object>>) dayMap.get("meals");

        Map<String, Object> targetItem = null;
        if (exercises != null) {
            for (Map<String, Object> ex : exercises) {
                if (addedItemId.equals(str(ex.get("itemId")))) {
                    targetItem = ex;
                    break;
                }
            }
        }
        if (targetItem == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Added exercise item not found in target day.");
        }

        Map<String, String> paramSources = new LinkedHashMap<>();
        if (targetItem.get("parameterSources") instanceof Map<?, ?> existingPs) {
            existingPs.forEach((k, v) -> {
                if (k != null && v != null) {
                    paramSources.put(String.valueOf(k), String.valueOf(v));
                }
            });
        }

        if (updates.containsKey("sets")) {
            targetItem.put("sets", validateOptionalPositiveInt(updates.get("sets"), "sets"));
            paramSources.put("sets", "USER_DECLARED");
        }
        if (updates.containsKey("kind")) {
            targetItem.put("kind", validateKind(updates.get("kind")));
            paramSources.put("count", "USER_DECLARED");
        }
        if (updates.containsKey("count")) {
            targetItem.put("count", validateOptionalPositiveInt(updates.get("count"), "count"));
            paramSources.put("count", "USER_DECLARED");
        }
        if (updates.containsKey("load")) {
            String nextLoad = validateOptionalNumber(updates.get("load"), "load");
            targetItem.put("load", nextLoad);
            if (!nextLoad.isEmpty()) {
                targetItem.put("loadUnit", "kg");
                targetItem.remove("loadGuidance");
                paramSources.put("load", "USER_DECLARED");
            } else {
                targetItem.put("loadUnit", null);
                if (targetItem.get("loadGuidance") != null) {
                    paramSources.put("load", "GUIDANCE_ONLY");
                } else {
                    paramSources.remove("load");
                }
            }
        }
        if (updates.containsKey("restSeconds")) {
            Object rawRest = updates.get("restSeconds");
            if (rawRest == null || String.valueOf(rawRest).trim().isEmpty()) {
                targetItem.put("restSeconds", null);
                paramSources.remove("restSeconds");
            } else {
                try {
                    int restVal = Integer.parseInt(String.valueOf(rawRest).trim());
                    if (restVal < 0 || restVal > 600) {
                        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                                "restSeconds must be between 0 and 600.");
                    }
                    targetItem.put("restSeconds", restVal);
                    paramSources.put("restSeconds", "USER_DECLARED");
                } catch (NumberFormatException ex) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "restSeconds must be a valid integer.");
                }
            }
        }
        if (updates.containsKey("time")) {
            String nextTime = validateOptionalTime(updates.get("time"));
            if (nextTime.isEmpty()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "time cannot be cleared while WF-O06b is open.");
            }
            checkTimeConflict(nextTime, exercises, meals, addedItemId);
            targetItem.put("time", nextTime);
            paramSources.put("time", "USER_DECLARED");
        }
        if (updates.containsKey("notes")) {
            String notes = updates.get("notes") != null ? String.valueOf(updates.get("notes")).trim() : "";
            if (notes.length() > 300) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "notes must not exceed 300 characters.");
            }
            targetItem.put("notes", notes);
        }
        if ("CUSTOM".equals(str(targetItem.get("source")))) {
            if (updates.containsKey("displayName")) {
                String dn = str(updates.get("displayName"));
                if (dn == null || dn.length() > 160) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "CUSTOM displayName must be between 1 and 160 characters.");
                }
                targetItem.put("name", dn);
            }
            if (updates.containsKey("variantLabel")) {
                String vl = str(updates.get("variantLabel"));
                if (vl != null && vl.length() > 120) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "variantLabel must not exceed 120 characters.");
                }
                targetItem.put("variantLabel", vl);
            }
        }

        if (!paramSources.isEmpty()) {
            targetItem.put("parameterSources", paramSources);
        }

        Map<String, Object> diff = (Map<String, Object>) nextPayload.get("diff");
        if (diff != null) {
            diff.put("addedExercises", List.of(new LinkedHashMap<>(targetItem)));
            diff.put("draftRevision", nextRevision);
        }
        return nextPayload;
    }

    @SuppressWarnings("unchecked")
    private PatchOutcome executeDedupAndPatch(
            UUID actorId,
            UUID subjectId,
            UUID draftId,
            int nextRevision,
            LocalDate targetDate,
            LocalDate rangeStart,
            LocalDate rangeEndExclusive,
            Object sourceVersionVal,
            Map<String, Object> sourceVersions,
            Map<String, Map<String, Object>> isoDays,
            Map<String, Object> exerciseRef,
            Map<String, Object> currentPayload,
            Map<String, Object> selection,
            List<Integer> droppedLegacyDays,
            ZoneId timezone,
            String rawMessage,
            boolean autoProposeParams
    ) {
        String targetKey = targetDate.toString();
        Map<String, Object> targetDay = isoDays.computeIfAbsent(targetKey, k -> emptyDayMap());
        List<Map<String, Object>> existingExercises = (List<Map<String, Object>>) targetDay.get("exercises");
        List<Map<String, Object>> existingMeals = (List<Map<String, Object>>) targetDay.get("meals");

        int preservedExercisesBefore = existingExercises.size();
        int preservedMealsBefore = existingMeals.size();
        int preservedOtherDaysCount = (int) isoDays.keySet().stream().filter(k -> !k.equals(targetKey)).count();

        DedupEvaluation dedup = evaluateDedup(existingExercises, exerciseRef);
        if (dedup.ambiguousLegacyMatch()) {
            String decision = str(selection.get("legacyDuplicateDecision"));
            if (decision == null) {
                Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
                Map<String, Object> clar = new LinkedHashMap<>();
                clar.put("clarificationType", "SELECT_SOURCE_TEMPLATE");
                clar.put("pendingReason", "LEGACY_VARIATION_AMBIGUOUS");
                clar.put("question", "Ngày " + targetKey + " đã có bài \"" + dedup.matchedLegacyName()
                        + "\" (bản cũ chưa ghi rõ biến thể). Bạn muốn giữ nguyên (no-op) hay thêm như một biến thể riêng?");
                clar.put("options", List.of(
                        Map.of("optionId", str(selection.get("optionId")),
                                "sourceKind", sourceVersions.get("sourceKind"),
                                "legacyDuplicateDecision", "NOOP_TREAT_AS_SAME"),
                        Map.of("optionId", str(selection.get("optionId")),
                                "sourceKind", sourceVersions.get("sourceKind"),
                                "legacyDuplicateDecision", "ADD_AS_DISTINCT_VARIATION")
                ));
                return new PatchOutcome(false, false, "NEEDS_INPUT",
                        "Legacy exercise without variationId requires user confirmation.",
                        sourceVersions, nextPayload, List.of("legacyDuplicateDecision"), clar);
            }
            if ("NOOP_TREAT_AS_SAME".equalsIgnoreCase(decision)) {
                dedup = new DedupEvaluation(true, false, dedup.matchedLegacyName(), "Matched existing legacy exercise (user treated as same).");
            } else {
                dedup = new DedupEvaluation(false, false, null, null);
            }
        }

        Map<String, Object> nextPayload = new LinkedHashMap<>(currentPayload);
        nextPayload.put("templateKind", "DATED_RANGE");
        nextPayload.put("schemaVersion", 2);
        nextPayload.put("startDate", rangeStart.toString());
        nextPayload.put("endExclusive", rangeEndExclusive.toString());
        nextPayload.put("targetDate", targetKey);
        nextPayload.put("resolvedExerciseRef", exerciseRef);

        if (dedup.isDuplicate()) {
            nextPayload.put("days", isoDays);
            nextPayload.put("noOp", true);
            Map<String, Object> diff = buildDiffMap(
                    targetKey, "NO_OP", dedup.reason(), List.of(),
                    preservedExercisesBefore, preservedMealsBefore, preservedOtherDaysCount,
                    isoDays.size(), rangeStart, rangeEndExclusive, droppedLegacyDays, sourceVersionVal, nextRevision
            );
            nextPayload.put("diff", diff);
            return new PatchOutcome(
                    true, true, "NO_OP",
                    "Bài tập \"" + exerciseRef.get("displayName") + "\" đã có trong ngày " + targetKey
                            + "; giữ nguyên toàn bộ thông số và các mục khác (no-op).",
                    sourceVersions, nextPayload, List.of(), null
            );
        }

        // Validate optional user-supplied workout parameters (never invent kg from image)
        String sets = validateOptionalPositiveInt(selection.get("sets"), "sets");
        String kind = validateKind(selection.get("kind"));
        String count = validateOptionalPositiveInt(selection.get("count"), "count");
        String load = validateOptionalNumber(selection.get("load"), "load");
        String time = validateOptionalTime(selection.get("time"));
        String loadUnit = !load.isEmpty() ? "kg" : null;
        String loadGuidance = null;
        Integer restSeconds = null;
        Map<String, String> parameterSources = Map.of();
        List<String> assumptions = List.of();

        if (autoProposeParams) {
            PlanDayPatchParameterAdvisor advisor = parameterAdvisorProvider != null
                    ? parameterAdvisorProvider.getIfAvailable()
                    : null;
            if (advisor == null) {
                advisor = new PlanDayPatchParameterAdvisor();
            }
            PlanDayPatchParameterAdvisor.UserDeclaredParams parsed = advisor.parseUserDeclaredParams(rawMessage);
            // Selection overrides take precedence if explicitly provided
            PlanDayPatchParameterAdvisor.UserDeclaredParams effectiveDeclared =
                    new PlanDayPatchParameterAdvisor.UserDeclaredParams(
                            !time.isEmpty() ? time : parsed.time(),
                            !sets.isEmpty() ? sets : parsed.sets(),
                            selection.get("kind") != null ? kind : parsed.kind(),
                            !count.isEmpty() ? count : parsed.count(),
                            !load.isEmpty() ? load : parsed.load(),
                            !load.isEmpty() ? "kg" : parsed.loadUnit(),
                            parsed.restSeconds()
                    );
            String dayWorkoutTime = str(targetDay.get("workoutTime"));
            PlanDayPatchParameterAdvisor.RecommendedParams rec = advisor.recommend(
                    actorId, subjectId, targetDate, timezone, exerciseRef,
                    effectiveDeclared, dayWorkoutTime, existingExercises, existingMeals
            );
            time = rec.time();
            sets = rec.sets();
            kind = rec.kind();
            count = rec.count();
            load = rec.load();
            loadUnit = rec.loadUnit();
            loadGuidance = rec.loadGuidance();
            restSeconds = rec.restSeconds();
            parameterSources = rec.parameterSources();
            assumptions = rec.assumptions();
        }

        if (!time.isEmpty()) {
            checkTimeConflict(time, existingExercises, existingMeals, null);
        }

        String canonicalKey = canonicalExerciseKey(exerciseRef);
        String stableItemId = "wf12-" + UUID.nameUUIDFromBytes(
                (draftId + ":" + targetKey + ":" + canonicalKey).getBytes(StandardCharsets.UTF_8));

        // Guard against duplicate itemId on retry/double-apply
        boolean alreadyHasItemId = existingExercises.stream()
                .anyMatch(e -> stableItemId.equals(str(e.get("itemId"))));
        Map<String, Object> addedItem = new LinkedHashMap<>();
        addedItem.put("id", "CATALOG".equals(exerciseRef.get("source")) ? str(exerciseRef.get("catalogExerciseId")) : "");
        addedItem.put("catalogVariationId", exerciseRef.get("catalogVariationId"));
        addedItem.put("name", str(exerciseRef.get("displayName")));
        addedItem.put("variantLabel", exerciseRef.get("variantLabel"));
        addedItem.put("sets", sets);
        addedItem.put("kind", kind);
        addedItem.put("count", count);
        addedItem.put("load", load);
        if (loadUnit != null) {
            addedItem.put("loadUnit", loadUnit);
        }
        if (loadGuidance != null) {
            addedItem.put("loadGuidance", loadGuidance);
        }
        if (restSeconds != null) {
            addedItem.put("restSeconds", restSeconds);
        }
        addedItem.put("time", time);
        addedItem.put("source", exerciseRef.get("source"));
        addedItem.put("itemId", stableItemId);
        addedItem.put("order", existingExercises.size());
        if (!parameterSources.isEmpty()) {
            addedItem.put("parameterSources", parameterSources);
        }

        if (!alreadyHasItemId) {
            existingExercises.add(addedItem);
        }

        nextPayload.put("days", isoDays);
        nextPayload.put("noOp", false);
        nextPayload.put("addedItemId", stableItemId);
        if (!assumptions.isEmpty()) {
            nextPayload.put("assumptions", assumptions);
        }
        Map<String, Object> diff = buildDiffMap(
                targetKey, "ADDED", null, List.of(addedItem),
                preservedExercisesBefore, preservedMealsBefore, preservedOtherDaysCount,
                isoDays.size(), rangeStart, rangeEndExclusive, droppedLegacyDays, sourceVersionVal, nextRevision
        );
        nextPayload.put("diff", diff);

        if (time.isEmpty()) {
            Map<String, Object> clar = new LinkedHashMap<>();
            clar.put("clarificationType", "PROVIDE_MISSING_TIME");
            clar.put("question", "Vui lòng chọn giờ tập (HH:mm) cho bài \"" + addedItem.get("name")
                    + "\" vào ngày " + targetKey + " (WF-O06b chưa cho phép lưu kho thiếu giờ).");
            return new PatchOutcome(
                    false, false, "NEEDS_INPUT",
                    "Exercise patched into draft; workout time (HH:mm) is required before DRAFT_READY.",
                    sourceVersions, nextPayload, List.of("time"), clar
            );
        }

        return new PatchOutcome(
                true, false, "COMPLETED",
                "Đã thêm bài \"" + addedItem.get("name") + "\" vào bản nháp ngày " + targetKey + " (chưa lưu kho/lịch).",
                sourceVersions, nextPayload, List.of(), null
        );
    }

    private Map<String, Object> validateReadyExerciseReference(Object rawRef) {
        if (!(rawRef instanceof Map<?, ?> refMap)) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                    "Exercise reference must be resolved before selecting a source plan.");
        }
        String source = str(refMap.get("source"));
        String confState = str(refMap.get("confirmationState"));
        if ("CATALOG".equals(source)) {
            if (!"CATALOG_AUTO_MATCHED".equals(confState) && !"USER_SELECTED_CATALOG".equals(confState)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "CATALOG exercise reference is not yet confirmed.");
            }
            UUID exId = parseUuidStrict(refMap.get("catalogExerciseId"), "catalogExerciseId");
            UUID varId = refMap.get("catalogVariationId") != null
                    ? parseUuidStrict(refMap.get("catalogVariationId"), "catalogVariationId")
                    : null;
            ExerciseCatalogMatcherService matcher = catalogMatcherProvider != null
                    ? catalogMatcherProvider.getIfAvailable()
                    : null;
            if (matcher != null) {
                Map<String, Object> validated = new LinkedHashMap<>(matcher.revalidateAndBuildCatalogReference(
                        exId, varId,
                        parseOptionalUuid(refMap.get("sourceMediaId")),
                        parseOptionalUuid(refMap.get("recognitionTurnId")),
                        parseOptionalUuid(refMap.get("recognitionId"))
                ).toMap());
                // Revalidation checks availability; it is not a new user selection.
                validated.put("confirmationState", confState);
                if (refMap.get("matchMethod") != null) {
                    validated.put("matchMethod", refMap.get("matchMethod"));
                }
                return validated;
            }
            return deepCopyMap(refMap);
        }
        if ("CUSTOM".equals(source)) {
            if (!"USER_CONFIRMED_CUSTOM".equals(confState) && !"PENDING_CUSTOM_CONFIRMATION".equals(confState)) {
                throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_INVALID_STATE_TRANSITION",
                        "CUSTOM exercise reference is not in a valid confirmation state.");
            }
            if (refMap.get("catalogExerciseId") != null || refMap.get("catalogVariationId") != null) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "CUSTOM exercise cannot have catalogExerciseId or catalogVariationId.");
            }
            return deepCopyMap(refMap);
        }
        throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                "Invalid resolvedExerciseRef source: " + source);
    }

    private record DedupEvaluation(boolean isDuplicate, boolean ambiguousLegacyMatch, String matchedLegacyName, String reason) {}

    private DedupEvaluation evaluateDedup(List<Map<String, Object>> existingExercises, Map<String, Object> incomingRef) {
        String incomingSource = str(incomingRef.get("source"));
        String incomingExId = str(incomingRef.get("catalogExerciseId"));
        String incomingVarId = str(incomingRef.get("catalogVariationId"));
        String incomingNorm = normalizeCustomIdentity(str(incomingRef.get("displayName")), str(incomingRef.get("variantLabel")));

        for (Map<String, Object> ex : existingExercises) {
            String exSource = str(ex.get("source"));
            if ("CATALOG".equals(incomingSource) && "CATALOG".equals(exSource)) {
                String exId = str(ex.get("id"));
                String exVarId = str(ex.get("catalogVariationId"));
                if (incomingExId != null && incomingExId.equals(exId)) {
                    if (incomingVarId != null && exVarId != null) {
                        if (incomingVarId.equals(exVarId)) {
                            return new DedupEvaluation(true, false, null,
                                    "CATALOG exercise and variation already exist on target date.");
                        }
                    } else if (incomingVarId == null && exVarId == null) {
                        return new DedupEvaluation(true, false, null,
                                "CATALOG exercise already exists on target date.");
                    } else if (exVarId == null) {
                        // Conservative: legacy item has no variationId while incoming specifies a variationId
                        return new DedupEvaluation(false, true, str(ex.get("name")),
                                "Legacy CATALOG exercise lacks variationId.");
                    }
                }
            } else if ("CUSTOM".equals(incomingSource) && "CUSTOM".equals(exSource)) {
                String exNorm = normalizeCustomIdentity(str(ex.get("name")), str(ex.get("variantLabel")));
                if (incomingNorm.equals(exNorm)) {
                    return new DedupEvaluation(true, false, null,
                            "Confirmed CUSTOM exercise already exists on target date.");
                }
            }
        }
        return new DedupEvaluation(false, false, null, null);
    }

    private static String normalizeCustomIdentity(String name, String variant) {
        String base = ExerciseCatalogMatcherService.normalizeExerciseText(name);
        String v = ExerciseCatalogMatcherService.normalizeExerciseText(variant);
        return v.isEmpty() ? base : base + "|" + v;
    }

    private static String canonicalExerciseKey(Map<String, Object> ref) {
        if ("CATALOG".equals(str(ref.get("source")))) {
            String exId = str(ref.get("catalogExerciseId"));
            String varId = str(ref.get("catalogVariationId"));
            return "CATALOG:" + exId + ":" + (varId != null ? varId : "");
        }
        return "CUSTOM:" + normalizeCustomIdentity(str(ref.get("displayName")), str(ref.get("variantLabel")));
    }

    private static Map<String, Object> buildDiffMap(
            String targetDate,
            String action,
            String noOpReason,
            List<Map<String, Object>> addedExercises,
            int preservedExercisesOnTargetDay,
            int preservedMealsOnTargetDay,
            int preservedOtherDaysCount,
            int totalDaysInSnapshot,
            LocalDate rangeStart,
            LocalDate rangeEndExclusive,
            List<Integer> droppedLegacyDays,
            Object sourceVersion,
            int draftRevision
    ) {
        long totalRangeDays = java.time.temporal.ChronoUnit.DAYS.between(rangeStart, rangeEndExclusive);
        Map<String, Object> diff = new LinkedHashMap<>();
        diff.put("targetDate", targetDate);
        diff.put("rangeStart", rangeStart.toString());
        diff.put("rangeEndExclusive", rangeEndExclusive.toString());
        diff.put("totalRangeDays", totalRangeDays);
        diff.put("action", action);
        diff.put("noOpReason", noOpReason);
        diff.put("addedExercises", addedExercises);
        diff.put("preservedExercisesOnTargetDay", preservedExercisesOnTargetDay);
        diff.put("preservedMealsOnTargetDay", preservedMealsOnTargetDay);
        diff.put("preservedOtherDaysCount", preservedOtherDaysCount);
        diff.put("totalDaysInSnapshot", totalDaysInSnapshot);
        diff.put("droppedLegacyDays", droppedLegacyDays != null ? List.copyOf(droppedLegacyDays) : List.of());
        diff.put("sourceVersion", sourceVersion);
        diff.put("draftRevision", draftRevision);
        return diff;
    }

    private static boolean dayHasContent(PlannerDaySnapshot day) {
        if (day == null) return false;
        boolean hasTitle = day.title() != null && !day.title().isBlank();
        boolean hasWorkoutTime = day.workoutTime() != null && !day.workoutTime().isBlank();
        boolean hasExercises = day.exercises() != null && !day.exercises().isEmpty();
        boolean hasMeals = day.meals() != null && !day.meals().isEmpty();
        return hasTitle || hasWorkoutTime || hasExercises || hasMeals;
    }

    private static String detectTemplateKind(PlannerTemplateSnapshot tmpl) {
        if (tmpl == null) {
            return "UNCLASSIFIED";
        }
        if (tmpl.templateKind() != null && !tmpl.templateKind().isBlank()) {
            String kind = tmpl.templateKind().trim().toUpperCase(Locale.ROOT);
            if ("LEGACY_30_DAY".equals(kind) && tmpl.days() != null && !tmpl.days().isEmpty()
                    && tmpl.days().keySet().stream().anyMatch(k -> !LEGACY_DAY_KEY.matcher(k).matches())) {
                return "UNCLASSIFIED";
            }
            return kind;
        }
        if (Integer.valueOf(2).equals(tmpl.schemaVersion())) {
            return "DATED_RANGE";
        }
        if (Integer.valueOf(1).equals(tmpl.schemaVersion())) {
            return "LEGACY_30_DAY";
        }
        Map<String, PlannerDaySnapshot> days = tmpl.days();
        if (days == null || days.isEmpty()) {
            return "UNCLASSIFIED";
        }
        boolean allLegacy = days.keySet().stream().allMatch(k -> LEGACY_DAY_KEY.matcher(k).matches());
        if (allLegacy) {
            return "LEGACY_30_DAY";
        }
        return "UNCLASSIFIED";
    }

    private static Map<String, Object> deepCopyDay(PlannerDaySnapshot day) {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("title", day.title() != null ? day.title() : "");
        d.put("workoutTime", day.workoutTime() != null ? day.workoutTime() : "");
        List<Map<String, Object>> exs = new ArrayList<>();
        if (day.exercises() != null) {
            for (PlannerExerciseSnapshot x : day.exercises()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", x.id() != null ? x.id() : "");
                m.put("name", x.name() != null ? x.name() : "");
                m.put("sets", x.sets() != null ? x.sets() : "");
                m.put("kind", x.kind() != null ? x.kind() : "reps");
                m.put("count", x.count() != null ? x.count() : "");
                m.put("load", x.load() != null ? x.load() : "");
                m.put("time", x.time() != null ? x.time() : "");
                m.put("source", x.source() != null ? x.source() : "CATALOG");
                m.put("itemId", x.itemId() != null ? x.itemId() : "");
                m.put("order", x.order() != null ? x.order() : exs.size());
                if (x.catalogVariationId() != null) m.put("catalogVariationId", x.catalogVariationId());
                if (x.variantLabel() != null) m.put("variantLabel", x.variantLabel());
                if (x.loadUnit() != null) m.put("loadUnit", x.loadUnit());
                if (x.loadGuidance() != null) m.put("loadGuidance", x.loadGuidance());
                if (x.restSeconds() != null) m.put("restSeconds", x.restSeconds());
                if (x.notes() != null) m.put("notes", x.notes());
                if (x.parameterSources() != null && !x.parameterSources().isEmpty()) {
                    m.put("parameterSources", new LinkedHashMap<>(x.parameterSources()));
                }
                exs.add(m);
            }
        }
        List<Map<String, Object>> mls = new ArrayList<>();
        if (day.meals() != null) {
            for (PlannerMealSnapshot meal : day.meals()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("name", meal.name() != null ? meal.name() : "");
                m.put("food", meal.food() != null ? meal.food() : "");
                m.put("time", meal.time() != null ? meal.time() : "");
                m.put("kcal", meal.kcal() != null ? meal.kcal() : "");
                m.put("itemId", meal.itemId() != null ? meal.itemId() : "");
                m.put("order", meal.order() != null ? meal.order() : mls.size());
                mls.add(m);
            }
        }
        d.put("exercises", exs);
        d.put("meals", mls);
        return d;
    }

    private static Map<String, Object> emptyDayMap() {
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("title", "");
        d.put("workoutTime", "");
        d.put("exercises", new ArrayList<Map<String, Object>>());
        d.put("meals", new ArrayList<Map<String, Object>>());
        return d;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> deepCopyMap(Map<?, ?> src) {
        Map<String, Object> copy = new LinkedHashMap<>();
        if (src == null) return copy;
        for (Map.Entry<?, ?> e : src.entrySet()) {
            if (e.getKey() == null) continue;
            String k = String.valueOf(e.getKey());
            Object v = e.getValue();
            if (v instanceof Map<?, ?> m) {
                copy.put(k, deepCopyMap(m));
            } else if (v instanceof List<?> l) {
                copy.put(k, deepCopyList(l));
            } else {
                copy.put(k, v);
            }
        }
        return copy;
    }

    private static List<Object> deepCopyList(List<?> src) {
        List<Object> copy = new ArrayList<>(src.size());
        for (Object item : src) {
            if (item instanceof Map<?, ?> m) {
                copy.add(deepCopyMap(m));
            } else if (item instanceof List<?> l) {
                copy.add(deepCopyList(l));
            } else {
                copy.add(item);
            }
        }
        return copy;
    }

    private static void checkTimeConflict(
            String time,
            List<Map<String, Object>> exercises,
            List<Map<String, Object>> meals,
            String excludeItemId
    ) {
        if (exercises != null) {
            for (Map<String, Object> ex : exercises) {
                if (excludeItemId != null && excludeItemId.equals(str(ex.get("itemId")))) continue;
                if (time.equals(str(ex.get("time")))) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Giờ " + time + " bị trùng với bài tập \"" + ex.get("name") + "\".");
                }
            }
        }
        if (meals != null) {
            for (Map<String, Object> meal : meals) {
                if (time.equals(str(meal.get("time")))) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Giờ " + time + " bị trùng với bữa ăn \"" + meal.get("name") + "\".");
                }
            }
        }
    }

    private MonthlyPlannerReadPort requirePlannerReadPort() {
        MonthlyPlannerReadPort port = plannerReadProvider != null ? plannerReadProvider.getIfAvailable() : null;
        if (port == null) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_PLANNER_UNAVAILABLE",
                    "Monthly planner read port is unavailable.");
        }
        return port;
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
                    field + " must be a valid UUID.");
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

    private static YearMonth parseYearMonthStrict(String raw, String field) {
        if (raw == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " is required (YYYY-MM).");
        }
        try {
            return YearMonth.parse(raw);
        } catch (DateTimeParseException ex) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " must match YYYY-MM.");
        }
    }

    private static String validateOptionalPositiveInt(Object raw, String field) {
        String s = str(raw);
        if (s == null) return "";
        if (!POSITIVE_INT.matcher(s).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " must be a positive integer.");
        }
        return s;
    }

    private static String validateKind(Object raw) {
        String s = str(raw);
        if (s == null) return "reps";
        String lower = s.toLowerCase(Locale.ROOT);
        if (!"reps".equals(lower) && !"seconds".equals(lower)) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "kind must be reps or seconds.");
        }
        return lower;
    }

    private static String validateOptionalNumber(Object raw, String field) {
        String s = str(raw);
        if (s == null) return "";
        if (!NUMBER_PATTERN.matcher(s).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    field + " must be a valid non-negative number.");
        }
        return s;
    }

    private static String validateOptionalTime(Object raw) {
        String s = str(raw);
        if (s == null) return "";
        if (!TIME_HH_MM.matcher(s).matches()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "time must match HH:mm.");
        }
        return s;
    }

    private static ZoneId resolveZoneId(AgentTimeContext timeContext) {
        if (timeContext != null && timeContext.timezone() != null && !timeContext.timezone().isBlank()) {
            try {
                return ZoneId.of(timeContext.timezone().trim());
            } catch (DateTimeException ignored) {
                // fallback below
            }
        }
        return ZoneId.of("Asia/Ho_Chi_Minh");
    }

    private static String str(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }

    private static <T> ObjectProvider<T> singleProvider(T instance) {
        if (instance == null) return null;
        return new ObjectProvider<>() {
            @Override public T getObject(Object... args) { return instance; }
            @Override public T getIfAvailable() { return instance; }
            @Override public T getIfUnique() { return instance; }
            @Override public T getObject() { return instance; }
        };
    }
}
