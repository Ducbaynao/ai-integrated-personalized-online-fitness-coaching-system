package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionInput;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ExtractionWarning;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.FieldOrigin;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.InbodyDraftPayload;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.InbodySaveMode;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.NormalizedExtractionResult;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.NormalizedFieldView;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ObservedFieldInput;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.PriorReportContext;
import com.fitnesscoaching.platform.modules.ai.application.service.InbodyExtractionContract.ServerProvenance;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * WF-15 deterministic InBody extraction validator, unit/decimal normalizer,
 * server-provenance binder, and draft merge/precedence engine (0 LLM calls, 0 domain writes).
 */
@Service
public class InbodyExtractionValidatorService {

    private static final Pattern DATETIME_INPUT = Pattern.compile("^(\\d{4})[-./](\\d{1,2})[-./](\\d{1,2})(?:[T ](\\d{1,2}):(\\d{2})(?::\\d{2})?)?$");
    private static final Pattern DATETIME_DMY_INPUT = Pattern.compile("^(\\d{1,2})[-./](\\d{1,2})[-./](\\d{4})(?:[T ](\\d{1,2}):(\\d{2})(?::\\d{2})?)?$");
    private static final Pattern MISSING_YEAR_HINT = Pattern.compile("\\b\\d{1,2}[./-]\\d{1,2}\\b");
    private static final Pattern YEAR_HINT = Pattern.compile("\\b\\d{4}\\b");
    private static final Pattern NUMBER_PATTERN = Pattern.compile("^[+-]?\\d+(?:[.,]\\d+)?$");
    private static final Pattern NUMBER_WITH_RANGE_PATTERN = Pattern.compile("^([+-]?\\d+(?:[.,]\\d+)?)\\s*\\(\\s*\\d+(?:[.,]\\d+)?\\s*[~–-]\\s*\\d+(?:[.,]\\d+)?\\s*\\)$");
    private static final Pattern NUMBER_WITH_UNIT_PATTERN = Pattern.compile("^([+-]?\\d+(?:[.,]\\d+)?)\\s*([a-zA-Z%²]+)$");
    private static final Pattern SCORE_OVER_100_PATTERN = Pattern.compile("^(\\d+(?:[.,]\\d+)?)\\s*/\\s*100(?:\\s*(?:points?|pts?|điểm))?$", Pattern.CASE_INSENSITIVE);
    private static final Pattern EMBEDDED_IMAGE = Pattern.compile("(?:data:image/|;base64,)", Pattern.CASE_INSENSITIVE);
    private static final Set<String> FORBIDDEN_FIELD_KEYS = Set.of("smmKg", "pbf");
    private static final Set<String> HISTORY_ALLOWED_KEYS = Set.of("at", "weightKg", "smmKg", "pbf");
    private static final Map<String, String> SELECT_LABEL_MAP = Map.of(
            "", "",
            "chưa nhập", "",
            "under", "under",
            "dưới chuẩn", "under",
            "normal", "normal",
            "bình thường", "normal",
            "over", "over",
            "trên chuẩn", "over"
    );

    private final Map<String, JsonNode> schemaByKey;

    public InbodyExtractionValidatorService(ObjectMapper objectMapper) throws IOException {
        Map<String, JsonNode> map = new LinkedHashMap<>();
        try (InputStream is = new ClassPathResource("inbody-field-schema.json").getInputStream()) {
            JsonNode root = objectMapper.readTree(is);
            for (JsonNode node : root) {
                String key = node.path("key").asText("");
                if (!key.isBlank()) {
                    map.put(key, node);
                }
            }
        }
        this.schemaByKey = Collections.unmodifiableMap(map);
    }

    public Set<String> schemaKeys() {
        return schemaByKey.keySet();
    }

    public NormalizedExtractionResult normalizeAndValidate(ExtractionInput input, ServerProvenance provenance) {
        if (input == null || input.status() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "InBody extraction input and status are required.");
        }
        validateProvenance(provenance);
        rejectEmbeddedImages(input.measuredAtRaw(), "measuredAtRaw");

        List<ExtractionWarning> warnings = new ArrayList<>();
        if (input.warnings() != null) {
            warnings.addAll(input.warnings());
        }
        Set<String> unreadable = new LinkedHashSet<>();
        if (input.unreadableFields() != null) {
            for (String uKey : input.unreadableFields()) {
                if (!schemaByKey.containsKey(uKey)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unknown key in unreadableFields: " + uKey);
                }
                unreadable.add(uKey);
            }
        }

        if (input.status() == ExtractionStatus.NOT_INBODY_REPORT
                || input.status() == ExtractionStatus.NEEDS_BETTER_IMAGE
                || input.status() == ExtractionStatus.OPERATIONAL_ERROR) {
            if (input.fields() != null && !input.fields().isEmpty()) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Status " + input.status() + " must not contain extracted fields.");
            }
            return new NormalizedExtractionResult(
                    input.status(), null, Map.of(), Map.of(), List.of(),
                    List.copyOf(unreadable), List.copyOf(warnings), provenance);
        }

        Map<String, String> extracted = new TreeMap<>();
        Map<String, NormalizedFieldView> observed = new LinkedHashMap<>();

        if (input.fields() != null) {
            for (Map.Entry<String, ObservedFieldInput> entry : input.fields().entrySet()) {
                String key = entry.getKey();
                if (FORBIDDEN_FIELD_KEYS.contains(key)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "History key '" + key + "' is forbidden in report.fields; use skeletalMuscleKg / bodyFatPercent.");
                }
                JsonNode fieldDef = schemaByKey.get(key);
                if (fieldDef == null) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unknown InBody field key: " + key);
                }
                ObservedFieldInput obs = entry.getValue();
                if (obs == null) {
                    continue;
                }
                rejectEmbeddedImages(obs.rawText(), "field " + key);
                rejectEmbeddedImages(obs.rawUnit(), "field unit " + key);

                String ftype = fieldDef.path("type").asText();
                switch (ftype) {
                    case "datetime-local" -> {
                        DateNorm dt = normalizeDatetime(obs.rawText());
                        if (dt.errorCode() != null) {
                            unreadable.add(key);
                            warnings.add(new ExtractionWarning(dt.errorCode(), key,
                                    "Không xác định được ngày giờ đo hợp lệ (" + dt.errorCode() + ")."));
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), null, FieldOrigin.EXTRACTED, true, dt.errorCode()));
                        } else {
                            extracted.put(key, dt.canonical());
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), dt.canonical(), FieldOrigin.EXTRACTED, false, null));
                        }
                    }
                    case "number" -> {
                        NumberNorm num = normalizeNumberField(key, fieldDef, obs.rawText(), obs.rawUnit());
                        if (num.canonical() == null) {
                            unreadable.add(key);
                            warnings.add(new ExtractionWarning(
                                    num.reviewReason() != null ? num.reviewReason() : "INVALID_NUMBER",
                                    key,
                                    "Trường " + key + " không đủ căn cứ chuẩn hóa (" + num.reviewReason() + ")."));
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), null, FieldOrigin.EXTRACTED, true, num.reviewReason()));
                        } else {
                            extracted.put(key, num.canonical());
                            if (num.reviewReason() != null) {
                                warnings.add(new ExtractionWarning(num.reviewReason(), key,
                                        "Trường " + key + " đã được chuyển đổi đơn vị sang " + num.canonical() + "."));
                            }
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), num.canonical(),
                                    FieldOrigin.EXTRACTED, num.needsReview(), num.reviewReason()));
                        }
                    }
                    case "select" -> {
                        String rawOpt = obs.rawText() != null ? obs.rawText().trim().toLowerCase(Locale.ROOT) : "";
                        String mapped = SELECT_LABEL_MAP.get(rawOpt);
                        Set<String> validCodes = new LinkedHashSet<>();
                        for (JsonNode opt : fieldDef.path("options")) {
                            validCodes.add(opt.get(0).asText());
                        }
                        if (mapped == null || !validCodes.contains(mapped)) {
                            unreadable.add(key);
                            warnings.add(new ExtractionWarning("UNMAPPED_ENUM_OPTION", key,
                                    "Giá trị '" + obs.rawText() + "' của " + key + " không khớp lựa chọn chuẩn."));
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), null, FieldOrigin.EXTRACTED, true, "UNMAPPED_ENUM_OPTION"));
                        } else {
                            if (!mapped.isEmpty()) {
                                extracted.put(key, mapped);
                            }
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), mapped, FieldOrigin.EXTRACTED, false, null));
                        }
                    }
                    default -> {
                        int maxLen = fieldDef.path("maxLength").asInt(100);
                        String txt = obs.rawText() != null ? obs.rawText().trim() : "";
                        if (!txt.isEmpty()) {
                            if (txt.length() > maxLen) {
                                txt = txt.substring(0, maxLen);
                                warnings.add(new ExtractionWarning("TEXT_TRUNCATED", key,
                                        "Trường " + key + " vượt quá " + maxLen + " ký tự."));
                            }
                            extracted.put(key, txt);
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), txt, FieldOrigin.EXTRACTED, false, null));
                        } else {
                            observed.put(key, new NormalizedFieldView(
                                    obs.rawText(), obs.rawUnit(), null, FieldOrigin.EXTRACTED, false, null));
                        }
                    }
                }
            }
        }

        // Reference range low <= high check
        for (String key : List.copyOf(extracted.keySet())) {
            if (key.startsWith("ref_") && key.endsWith("_low")) {
                String highKey = key.substring(0, key.length() - 4) + "_high";
                String highVal = extracted.get(highKey);
                if (highVal != null && new BigDecimal(extracted.get(key)).compareTo(new BigDecimal(highVal)) > 0) {
                    warnings.add(new ExtractionWarning("INVALID_REFERENCE_RANGE", key,
                            "Khoảng tham chiếu " + key + " lớn hơn " + highKey + "; cần người dùng kiểm tra."));
                    NormalizedFieldView prev = observed.get(key);
                    if (prev != null) {
                        observed.put(key, new NormalizedFieldView(
                                prev.rawText(), prev.rawUnit(), prev.canonicalValue(),
                                prev.origin(), true, "INVALID_REFERENCE_RANGE"));
                    }
                }
            }
        }

        String measuredAt = extracted.get("measuredAt");
        if (measuredAt == null && input.measuredAtRaw() != null && !input.measuredAtRaw().isBlank()) {
            DateNorm dt = normalizeDatetime(input.measuredAtRaw());
            if (dt.canonical() != null) {
                measuredAt = dt.canonical();
                extracted.put("measuredAt", measuredAt);
            } else {
                unreadable.add("measuredAt");
                warnings.add(new ExtractionWarning(dt.errorCode(), "measuredAt",
                        "Ngày đo trên phiếu thiếu năm hoặc không rõ ràng; không tự lấy ngày hiện tại."));
            }
        }

        List<Map<String, String>> normalizedHistory = normalizeHistory(input.history(), warnings);

        ExtractionStatus effectiveStatus = input.status();
        if (effectiveStatus == ExtractionStatus.SUCCEEDED && (measuredAt == null || !unreadable.isEmpty())) {
            effectiveStatus = ExtractionStatus.PARTIAL;
        }

        return new NormalizedExtractionResult(
                effectiveStatus,
                measuredAt,
                Collections.unmodifiableMap(extracted),
                Collections.unmodifiableMap(observed),
                Collections.unmodifiableList(normalizedHistory),
                List.copyOf(unreadable),
                List.copyOf(warnings),
                provenance
        );
    }

    /**
     * Merges extractedFields, userEditedFields, userClearedFields, and preservedPriorFields
     * with strict precedence and same-date/same-session guards. Does NOT persist to InbodyReportService.
     */
    public InbodyDraftPayload buildAndValidateDraftPayload(
            NormalizedExtractionResult extraction,
            InbodySaveMode saveMode,
            PriorReportContext priorReport,
            Map<String, String> rawUserEditedFields,
            Set<String> rawUserClearedFields,
            boolean sameDateSessionConfirmed
    ) {
        if (extraction == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Normalized extraction result is required.");
        }
        InbodySaveMode effectiveMode = saveMode != null ? saveMode : InbodySaveMode.INBODY_NEW_VERSION;

        Map<String, String> userEdited = new TreeMap<>();
        if (rawUserEditedFields != null) {
            for (Map.Entry<String, String> entry : rawUserEditedFields.entrySet()) {
                String key = entry.getKey();
                if (FORBIDDEN_FIELD_KEYS.contains(key) || !schemaByKey.containsKey(key)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unknown or disallowed InBody field key in userEditedFields: " + key);
                }
                if (entry.getValue() != null && !entry.getValue().trim().isEmpty()) {
                    String val = validateCanonicalDomainValue(key, entry.getValue().trim());
                    userEdited.put(key, val);
                }
            }
        }

        Set<String> userCleared = new TreeSet<>();
        if (rawUserClearedFields != null) {
            for (String key : rawUserClearedFields) {
                if (!schemaByKey.containsKey(key)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Unknown InBody field key in userClearedFields: " + key);
                }
                if (!userEdited.containsKey(key)) {
                    userCleared.add(key);
                }
            }
        }

        String effectiveMeasuredAt = userEdited.containsKey("measuredAt")
                ? userEdited.get("measuredAt")
                : (userCleared.contains("measuredAt") ? null : extraction.measuredAt());

        List<ExtractionWarning> warnings = new ArrayList<>(extraction.warnings());
        Map<String, String> preservedPrior = new TreeMap<>();
        boolean sameDateSessionConfirmationRequired = false;

        if (effectiveMode == InbodySaveMode.INBODY_UPDATE_SAME_DATE) {
            if (priorReport == null || priorReport.version() <= 0) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "INBODY_UPDATE_SAME_DATE requires an existing prior InBody report.");
            }
            if (effectiveMeasuredAt == null || priorReport.measuredAt() == null
                    || effectiveMeasuredAt.length() < 10 || priorReport.measuredAt().length() < 10) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "INBODY_UPDATE_SAME_DATE requires valid measuredAt on both current and prior reports.");
            }
            String currentDate = effectiveMeasuredAt.substring(0, 10);
            String priorDate = priorReport.measuredAt().substring(0, 10);
            if (!currentDate.equals(priorDate)) {
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "INBODY_DATE_MISMATCH_FOR_UPDATE: Cannot mix two different measurement dates ("
                                + priorDate + " vs " + currentDate + ").");
            }
            if (!effectiveMeasuredAt.equals(priorReport.measuredAt())) {
                sameDateSessionConfirmationRequired = true;
                if (!sameDateSessionConfirmed) {
                    warnings.add(new ExtractionWarning("SAME_DATE_DIFFERENT_TIME_CONFIRM_REQUIRED", "measuredAt",
                            "Cùng ngày đo (" + currentDate + ") nhưng khác giờ (" + priorReport.measuredAt()
                                    + " vs " + effectiveMeasuredAt + "); cần xác nhận cùng lần đo hay tạo phiếu mới."));
                }
            }
            if (priorReport.fields() != null) {
                for (Map.Entry<String, String> entry : priorReport.fields().entrySet()) {
                    String key = entry.getKey();
                    if (schemaByKey.containsKey(key)
                            && entry.getValue() != null && !entry.getValue().isBlank()
                            && !userCleared.contains(key)
                            && !userEdited.containsKey(key)
                            && !extraction.extractedFields().containsKey(key)) {
                        preservedPrior.put(key, entry.getValue().trim());
                    }
                }
            }
        }

        // Strict precedence: userClearedFields > userEditedFields > extractedFields > preservedPriorFields
        Map<String, String> merged = new TreeMap<>();
        Map<String, FieldOrigin> origins = new TreeMap<>();

        for (Map.Entry<String, String> e : preservedPrior.entrySet()) {
            merged.put(e.getKey(), e.getValue());
            origins.put(e.getKey(), FieldOrigin.PRESERVED_PRIOR);
        }
        for (Map.Entry<String, String> e : extraction.extractedFields().entrySet()) {
            String key = e.getKey();
            if (!userCleared.contains(key) && !userEdited.containsKey(key)) {
                merged.put(key, e.getValue());
                origins.put(key, FieldOrigin.EXTRACTED);
            }
        }
        for (Map.Entry<String, String> e : userEdited.entrySet()) {
            merged.put(e.getKey(), e.getValue());
            origins.put(e.getKey(), FieldOrigin.USER_EDITED);
        }
        for (String clearedKey : userCleared) {
            origins.put(clearedKey, FieldOrigin.USER_CLEARED);
        }

        // Final domain compatibility check on mergedFields (matching InbodyReportService)
        for (Map.Entry<String, String> e : merged.entrySet()) {
            validateCanonicalDomainValue(e.getKey(), e.getValue());
        }
        for (String key : merged.keySet()) {
            if (key.startsWith("ref_") && key.endsWith("_low")) {
                String highKey = key.substring(0, key.length() - 4) + "_high";
                String highVal = merged.get(highKey);
                if (highVal != null && new BigDecimal(merged.get(key)).compareTo(new BigDecimal(highVal)) > 0) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Reference low exceeds high for " + key);
                }
            }
        }

        return new InbodyDraftPayload(
                extraction.status(),
                effectiveMode,
                effectiveMeasuredAt,
                sameDateSessionConfirmationRequired,
                sameDateSessionConfirmed,
                extraction.extractedFields(),
                Collections.unmodifiableMap(userEdited),
                Collections.unmodifiableSet(userCleared),
                Collections.unmodifiableMap(preservedPrior),
                Collections.unmodifiableMap(merged),
                Collections.unmodifiableMap(origins),
                extraction.observedFields(),
                extraction.history(),
                extraction.unreadableFields(),
                Collections.unmodifiableList(warnings),
                extraction.provenance()
        );
    }

    private String validateCanonicalDomainValue(String key, String value) {
        JsonNode fieldDef = schemaByKey.get(key);
        String type = fieldDef.path("type").asText();
        switch (type) {
            case "number" -> {
                if (!NUMBER_PATTERN.matcher(value).matches()) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Invalid numeric value for " + key);
                }
                BigDecimal dec = new BigDecimal(value.replace(',', '.'));
                boolean signed = fieldDef.path("signed").asBoolean(false);
                boolean positive = fieldDef.path("positive").asBoolean(false);
                if (!signed && dec.compareTo(BigDecimal.ZERO) < 0) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            key + " cannot be negative.");
                }
                if (positive && dec.compareTo(BigDecimal.ZERO) <= 0) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            key + " must be positive.");
                }
                if (fieldDef.has("max") && dec.compareTo(BigDecimal.valueOf(fieldDef.path("max").asDouble())) > 0) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            key + " exceeds maximum allowed value.");
                }
                return formatDecimal(dec);
            }
            case "select" -> {
                for (JsonNode option : fieldDef.path("options")) {
                    if (option.get(0).asText().equals(value)) {
                        return value;
                    }
                }
                throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                        "Invalid select option '" + value + "' for " + key);
            }
            case "datetime-local" -> {
                DateNorm dt = normalizeDatetime(value);
                if (dt.canonical() == null) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Invalid datetime-local value for " + key);
                }
                return dt.canonical();
            }
            default -> {
                int maxLen = fieldDef.path("maxLength").asInt(100);
                if (value.length() > maxLen) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            key + " exceeds maxLength " + maxLen);
                }
                return value;
            }
        }
    }

    private List<Map<String, String>> normalizeHistory(
            List<Map<String, String>> rawHistory,
            List<ExtractionWarning> warnings
    ) {
        if (rawHistory == null || rawHistory.isEmpty()) {
            return List.of();
        }
        if (rawHistory.size() > 8) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "InBody history cannot exceed 8 rows.");
        }
        List<Map<String, String>> result = new ArrayList<>();
        for (int i = 0; i < rawHistory.size(); i++) {
            Map<String, String> row = rawHistory.get(i);
            if (row == null) {
                continue;
            }
            for (String key : row.keySet()) {
                if (!HISTORY_ALLOWED_KEYS.contains(key)) {
                    throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                            "Disallowed history key: " + key + " (only at, weightKg, smmKg, pbf allowed).");
                }
            }
            DateNorm atNorm = normalizeDatetime(row.get("at"));
            if (atNorm.canonical() == null) {
                warnings.add(new ExtractionWarning(
                        atNorm.errorCode() != null ? atNorm.errorCode() : "INVALID_HISTORY_DATE",
                        "history",
                        "Dòng lịch sử #" + (i + 1) + " có ngày giờ không hợp lệ."));
                continue;
            }
            Map<String, String> clean = new TreeMap<>();
            clean.put("at", atNorm.canonical());
            for (String hKey : List.of("weightKg", "smmKg", "pbf")) {
                String rawVal = row.get(hKey);
                if (rawVal != null && !rawVal.isBlank()) {
                    rejectEmbeddedImages(rawVal, "history." + hKey);
                    if (!NUMBER_PATTERN.matcher(rawVal.trim()).matches()) {
                        warnings.add(new ExtractionWarning("INVALID_HISTORY_VALUE", "history",
                                "Giá trị " + hKey + " ở dòng lịch sử #" + (i + 1) + " không hợp lệ."));
                        continue;
                    }
                    BigDecimal dec = new BigDecimal(rawVal.trim().replace(',', '.'));
                    boolean invalid = "pbf".equals(hKey)
                            ? dec.compareTo(BigDecimal.ZERO) < 0 || dec.compareTo(BigDecimal.valueOf(100)) > 0
                            : dec.compareTo(BigDecimal.ZERO) <= 0;
                    if (invalid) {
                        warnings.add(new ExtractionWarning("INVALID_HISTORY_VALUE", "history",
                                "Giá trị " + hKey + " ở dòng lịch sử #" + (i + 1) + " ngoài ngưỡng."));
                    } else {
                        clean.put(hKey, formatDecimal(dec));
                    }
                }
            }
            result.add(Collections.unmodifiableMap(clean));
        }
        return result;
    }

    private record DateNorm(String canonical, String errorCode) {}

    private static DateNorm normalizeDatetime(String rawText) {
        if (rawText == null || rawText.isBlank()) {
            return new DateNorm(null, "UNREADABLE_DATE");
        }
        String trimmed = rawText.trim();
        int year;
        int month;
        int day;
        int hour = 0;
        int minute = 0;
        Matcher ymd = DATETIME_INPUT.matcher(trimmed);
        if (ymd.matches()) {
            year = Integer.parseInt(ymd.group(1));
            month = Integer.parseInt(ymd.group(2));
            day = Integer.parseInt(ymd.group(3));
            if (ymd.group(4) != null) {
                hour = Integer.parseInt(ymd.group(4));
                minute = Integer.parseInt(ymd.group(5));
            }
        } else {
            Matcher dmy = DATETIME_DMY_INPUT.matcher(trimmed);
            if (!dmy.matches()) {
                if (MISSING_YEAR_HINT.matcher(trimmed).find() && !YEAR_HINT.matcher(trimmed).find()) {
                    return new DateNorm(null, "MISSING_YEAR_IN_DATE");
                }
                return new DateNorm(null, "AMBIGUOUS_MEASURED_AT");
            }
            day = Integer.parseInt(dmy.group(1));
            month = Integer.parseInt(dmy.group(2));
            year = Integer.parseInt(dmy.group(3));
            if (dmy.group(4) != null) {
                hour = Integer.parseInt(dmy.group(4));
                minute = Integer.parseInt(dmy.group(5));
            }
        }
        try {
            LocalDateTime ldt = LocalDateTime.of(year, month, day, hour, minute);
            return new DateNorm(String.format(Locale.ROOT, "%04d-%02d-%02dT%02d:%02d",
                    ldt.getYear(), ldt.getMonthValue(), ldt.getDayOfMonth(), ldt.getHour(), ldt.getMinute()), null);
        } catch (java.time.DateTimeException ex) {
            return new DateNorm(null, "INVALID_DATE_VALUE");
        }
    }

    private record NumberNorm(String canonical, boolean needsReview, String reviewReason) {}

    private static NumberNorm normalizeNumberField(
            String key,
            JsonNode fieldDef,
            String rawText,
            String rawUnit
    ) {
        if (rawText == null || rawText.isBlank()) {
            return new NumberNorm(null, true, "UNREADABLE_FIELD");
        }
        String cleaned = rawText.trim();
        String numberToken = null;
        String embeddedUnit = null;

        if (NUMBER_PATTERN.matcher(cleaned).matches()) {
            numberToken = cleaned;
        } else {
            Matcher rangeM = NUMBER_WITH_RANGE_PATTERN.matcher(cleaned);
            if (rangeM.matches()) {
                numberToken = rangeM.group(1);
            } else if ("score".equals(key)) {
                Matcher scoreM = SCORE_OVER_100_PATTERN.matcher(cleaned);
                if (scoreM.matches()) {
                    numberToken = scoreM.group(1);
                }
            }
            if (numberToken == null) {
                Matcher unitM = NUMBER_WITH_UNIT_PATTERN.matcher(cleaned);
                if (unitM.matches()) {
                    numberToken = unitM.group(1);
                    embeddedUnit = unitM.group(2);
                }
            }
        }

        if (numberToken == null) {
            return new NumberNorm(null, true, "INVALID_NUMBER_FORMAT");
        }
        BigDecimal dec;
        try {
            dec = new BigDecimal(numberToken.replace(',', '.'));
        } catch (NumberFormatException ex) {
            return new NumberNorm(null, true, "INVALID_NUMBER_FORMAT");
        }

        String expectedUnit = expectedUnitForField(key, fieldDef);
        String unitIn = rawUnit != null ? rawUnit.trim() : "";
        if (embeddedUnit != null) {
            if (unitIn.isEmpty()) {
                unitIn = embeddedUnit;
            } else if (!unitIn.equalsIgnoreCase(embeddedUnit)) {
                return new NumberNorm(null, true, "CONFLICTING_UNIT");
            }
        }
        boolean needsReview = false;
        String reviewReason = null;

        if (!unitIn.isEmpty()) {
            String uLow = unitIn.toLowerCase(Locale.ROOT);
            String expLow = expectedUnit.toLowerCase(Locale.ROOT);
            if ("kg".equals(expLow)) {
                if ("g".equals(uLow)) {
                    dec = dec.divide(BigDecimal.valueOf(1000), 6, RoundingMode.HALF_UP);
                    needsReview = true;
                    reviewReason = "UNIT_CONVERTED_G_TO_KG";
                } else if (!"kg".equals(uLow)) {
                    return new NumberNorm(null, true, "CONFLICTING_UNIT");
                }
            } else if ("l".equals(expLow)) {
                if ("ml".equals(uLow)) {
                    dec = dec.divide(BigDecimal.valueOf(1000), 6, RoundingMode.HALF_UP);
                    needsReview = true;
                    reviewReason = "UNIT_CONVERTED_ML_TO_L";
                } else if (!"l".equals(uLow)) {
                    return new NumberNorm(null, true, "CONFLICTING_UNIT");
                }
            } else if ("cm".equals(expLow)) {
                if ("m".equals(uLow)) {
                    dec = dec.multiply(BigDecimal.valueOf(100));
                    needsReview = true;
                    reviewReason = "UNIT_CONVERTED_M_TO_CM";
                } else if (!"cm".equals(uLow)) {
                    return new NumberNorm(null, true, "CONFLICTING_UNIT");
                }
            } else if (!expLow.isEmpty()) {
                if (!uLow.equals(expLow)) {
                    return new NumberNorm(null, true, "CONFLICTING_UNIT");
                }
            } else {
                return new NumberNorm(null, true, "UNEXPECTED_UNIT");
            }
        }

        boolean signed = fieldDef.path("signed").asBoolean(false);
        boolean positive = fieldDef.path("positive").asBoolean(false);
        if (!signed && dec.compareTo(BigDecimal.ZERO) < 0) {
            return new NumberNorm(null, true, "NEGATIVE_NOT_ALLOWED");
        }
        if (positive && dec.compareTo(BigDecimal.ZERO) <= 0) {
            return new NumberNorm(null, true, "POSITIVE_REQUIRED");
        }
        if (fieldDef.has("max") && dec.compareTo(BigDecimal.valueOf(fieldDef.path("max").asDouble())) > 0) {
            return new NumberNorm(null, true, "EXCEEDS_MAX_VALUE");
        }

        return new NumberNorm(formatDecimal(dec), needsReview, reviewReason);
    }

    private static String expectedUnitForField(String key, JsonNode fieldDef) {
        String unit = fieldDef.path("unit").asText("").trim();
        if (!unit.isEmpty()) {
            return unit;
        }
        if ("weightKg".equals(key)) {
            return "kg";
        }
        if ("heightCm".equals(key)) {
            return "cm";
        }
        return "";
    }

    private static String formatDecimal(BigDecimal dec) {
        BigDecimal stripped = dec.stripTrailingZeros();
        if (stripped.compareTo(BigDecimal.ZERO) == 0) {
            return "0";
        }
        return stripped.toPlainString();
    }

    private static void validateProvenance(ServerProvenance provenance) {
        if (provenance == null
                || provenance.mediaId() == null
                || provenance.mediaSha256() == null || provenance.mediaSha256().isBlank()
                || provenance.actorId() == null
                || provenance.subjectId() == null
                || provenance.conversationId() == null
                || provenance.schemaVersion() == null || provenance.schemaVersion().isBlank()
                || provenance.extractedAt() == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Server-verified provenance (mediaId, mediaSha256, actorId, subjectId, conversationId, schemaVersion, extractedAt) is required.");
        }
    }

    private static void rejectEmbeddedImages(String value, String label) {
        if (value != null && EMBEDDED_IMAGE.matcher(value).find()) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "Embedded image bytes/base64 are forbidden in " + label);
        }
    }
}
