package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService.RecognitionSummary;
import com.fitnesscoaching.platform.modules.exercise.application.model.ExerciseCatalogPage;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * WF-11 code-first exercise catalog matcher.
 * Matches recognized or user-supplied exercise names against {@link ExerciseCatalogUseCase}
 * without calling an LLM, inventing IDs, or modifying the catalog.
 */
@Service
public class ExerciseCatalogMatcherService {

    private static final int MAX_SEARCH_PAGE_SIZE = 20;
    private static final int MAX_DETAIL_LOOKUPS = 6;
    private static final int MAX_CANDIDATES = 8;

    private static final Pattern PUNCTUATION_TO_SPACE = Pattern.compile("[\\p{Punct}]+");
    private static final Pattern MULTI_SPACE = Pattern.compile("\\s+");
    private static final Pattern LEADING_PATCH_VERB = Pattern.compile(
            "^(?:(?:hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|sáng\\s+mai|chiều\\s+mai|tối\\s+mai|mai)\\s+)?"
                    + "(?:(?:hãy|giúp\\s+tôi|vui\\s+lòng|tôi|mình|cho\\s+tôi)\\s+)*"
                    + "(?:(?:muốn|định|sẽ|cần|tính)\\s+)?"
                    + "(?:tập|thêm|bổ\\s+sung|chèn|đưa|cho|xếp)(?:\\s+bài(?:\\s+tập)?)?\\s+",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern TRAILING_SCHEDULE_PHRASE = Pattern.compile(
            "\\s+(?:trong|vào|cho|lúc|từ|ngày)?\\s*(?:hôm\\s+nay|ngày\\s+mai|ngày\\s+kia|sáng\\s+mai|chiều\\s+mai|tối\\s+mai|mai(?!\\s+mốt)|mốt|tuần\\s+(?:này|sau|tới)|thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|[2-7])|chủ\\s+nhật|cn|\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?|\\d{4}-\\d{2}-\\d{2}).*$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern TRAILING_PLAN_TARGET_PHRASE = Pattern.compile(
            "\\s+(?:vào|cho)\\s+(?:giáo\\s+án|lịch(?:\\s+tập)?|bản\\s+(?:mới|nháp)|mẫu)\\b.*$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern TRAILING_PARAM_PHRASE = Pattern.compile(
            "[,\\s]+(?:với\\s+)?(?:lúc\\s+\\d{1,2}[:h]\\d{0,2}|\\d{1,2}\\s*[x×]\\s*\\d{1,3}|\\d{1,2}\\s*(?:hiệp|sets?|lần|reps?|giây)|nghỉ\\s*\\d{1,4}\\s*(?:s|giây|phút)|\\d+(?:[.,]\\d+)?\\s*kg)\\b.*$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    /**
     * Small, explicit, verifiable alias map (normalized key -> normalized canonical target).
     * Never collapses distinct variants (e.g. "squat" is never aliased to "bulgarian split squat").
     */
    private static final Map<String, String> CONTROLLED_ALIASES = Map.ofEntries(
            Map.entry("rdl", "romanian deadlift"),
            Map.entry("ohp", "overhead press"),
            Map.entry("chong day", "push up"),
            Map.entry("hit dat", "push up"),
            Map.entry("keo xa", "pull up"),
            Map.entry("gap bung", "crunch"),
            Map.entry("nhay day", "jump rope")
    );

    private static final Set<String> MODIFIER_TOKENS = Set.of(
            "bulgarian", "split", "single", "one", "arm", "leg", "unilateral",
            "dumbbell", "barbell", "kettlebell", "cable", "machine", "smith", "band", "bodyweight",
            "incline", "decline", "flat", "seated", "standing", "lying", "kneeling",
            "goblet", "sumo", "front", "back", "zercher", "hack", "overhead", "romanian",
            "stiff", "pause", "tempo", "wide", "close", "narrow", "reverse", "side", "lateral"
    );

    public enum MatchStatus {
        MATCHED,
        AMBIGUOUS,
        UNMATCHED,
        NEEDS_INPUT,
        ERROR
    }

    public enum MatchMethod {
        EXACT_ID,
        EXACT_NAME,
        CONTROLLED_ALIAS,
        FUZZY_CANDIDATE,
        USER_SELECTED_CATALOG,
        USER_CONFIRMED_CUSTOM,
        UNMATCHED
    }

    public enum ConfirmationState {
        CATALOG_AUTO_MATCHED,
        PENDING_USER_SELECTION,
        PENDING_CUSTOM_CONFIRMATION,
        USER_SELECTED_CATALOG,
        USER_CONFIRMED_CUSTOM
    }

    public record ExerciseReference(
            String source,
            UUID catalogExerciseId,
            UUID catalogVariationId,
            String displayName,
            String variantLabel,
            MatchMethod matchMethod,
            ConfirmationState confirmationState,
            UUID sourceMediaId,
            UUID recognitionTurnId,
            UUID recognitionId
    ) {
        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("source", source);
            m.put("catalogExerciseId", catalogExerciseId != null ? catalogExerciseId.toString() : null);
            m.put("catalogVariationId", catalogVariationId != null ? catalogVariationId.toString() : null);
            m.put("displayName", displayName);
            m.put("variantLabel", variantLabel);
            m.put("matchMethod", matchMethod != null ? matchMethod.name() : null);
            m.put("confirmationState", confirmationState != null ? confirmationState.name() : null);
            m.put("sourceMediaId", sourceMediaId != null ? sourceMediaId.toString() : null);
            m.put("recognitionTurnId", recognitionTurnId != null ? recognitionTurnId.toString() : null);
            m.put("recognitionId", recognitionId != null ? recognitionId.toString() : null);
            return m;
        }
    }

    public record MatchCandidate(
            String optionId,
            String source,
            UUID catalogExerciseId,
            UUID catalogVariationId,
            String displayName,
            String variantLabel,
            String exerciseName,
            String variationName,
            MatchMethod matchMethod,
            String reason
    ) {
        public Map<String, Object> toOptionMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("optionId", optionId);
            m.put("source", source);
            m.put("catalogExerciseId", catalogExerciseId != null ? catalogExerciseId.toString() : null);
            m.put("catalogVariationId", catalogVariationId != null ? catalogVariationId.toString() : null);
            m.put("displayName", displayName);
            m.put("variantLabel", variantLabel);
            m.put("exerciseName", exerciseName);
            m.put("variationName", variationName);
            m.put("matchMethod", matchMethod != null ? matchMethod.name() : null);
            m.put("reason", reason);
            m.put("editable", "CUSTOM".equals(source));
            return m;
        }
    }

    public record ExerciseMatchResult(
            MatchStatus status,
            String query,
            String normalizedQuery,
            MatchMethod matchMethod,
            String reasonCode,
            String reason,
            ExerciseReference resolvedExerciseRef,
            ExerciseReference proposedCustomRef,
            List<MatchCandidate> candidates,
            String clarificationQuestion,
            UUID sourceRecognitionId,
            UUID sourceMediaId,
            UUID recognitionTurnId
    ) {}

    private final ObjectProvider<ExerciseCatalogUseCase> catalogProvider;

    @Autowired
    public ExerciseCatalogMatcherService(ObjectProvider<ExerciseCatalogUseCase> catalogProvider) {
        this.catalogProvider = catalogProvider;
    }

    public ExerciseCatalogMatcherService(ExerciseCatalogUseCase catalogUseCase) {
        this.catalogProvider = new ObjectProvider<>() {
            @Override public ExerciseCatalogUseCase getObject(Object... args) { return catalogUseCase; }
            @Override public ExerciseCatalogUseCase getIfAvailable() { return catalogUseCase; }
            @Override public ExerciseCatalogUseCase getIfUnique() { return catalogUseCase; }
            @Override public ExerciseCatalogUseCase getObject() { return catalogUseCase; }
        };
    }

    public ExerciseMatchResult matchFromRecognition(RecognitionSummary recognition) {
        if (recognition == null) {
            return new ExerciseMatchResult(
                    MatchStatus.NEEDS_INPUT, null, null, MatchMethod.UNMATCHED,
                    "WF_VALIDATION_FAILED",
                    "Chưa có kết quả nhận diện bài tập để đối chiếu thư viện.",
                    null, null, List.of(),
                    "Bạn vui lòng gửi ảnh bài tập hoặc nêu tên bài cụ thể.",
                    null, null, null
            );
        }
        if (!"SUPPORTED".equals(recognition.decision())
                || recognition.predictedLabel() == null
                || recognition.predictedLabel().isBlank()) {
            String detail = recognition.askReason() != null
                    ? recognition.askReason()
                    : (recognition.outOfScopeDetail() != null ? recognition.outOfScopeDetail() : "Ảnh chưa xác định rõ bài tập");
            return new ExerciseMatchResult(
                    MatchStatus.NEEDS_INPUT,
                    recognition.predictedLabel(),
                    normalizeExerciseText(recognition.predictedLabel()),
                    MatchMethod.UNMATCHED,
                    "WF_RECOGNITION_NOT_SUPPORTED",
                    "Kết quả nhận diện chưa đủ chắc chắn (" + recognition.decision() + "): " + detail,
                    null, null, List.of(),
                    "Kết quả nhận diện chưa đủ rõ (" + detail + "). Bạn vui lòng gửi ảnh rõ hơn hoặc nhập tên bài tập cụ thể.",
                    recognition.recognitionId(), recognition.mediaId(), recognition.turnId()
            );
        }
        return matchInternal(
                recognition.predictedLabel(),
                null,
                null,
                recognition.recognitionId(),
                recognition.mediaId(),
                recognition.turnId()
        );
    }

    public ExerciseMatchResult matchByQuery(String rawQuery, UUID explicitExerciseId, UUID explicitVariationId) {
        return matchInternal(rawQuery, explicitExerciseId, explicitVariationId, null, null, null);
    }

    public String extractExerciseQueryFromPatchMessage(String rawMessage) {
        if (rawMessage == null || rawMessage.isBlank()) {
            return null;
        }
        String working = rawMessage.trim();
        Matcher leading = LEADING_PATCH_VERB.matcher(working);
        if (leading.find()) {
            working = working.substring(leading.end()).trim();
        }
        Matcher planTarget = TRAILING_PLAN_TARGET_PHRASE.matcher(working);
        if (planTarget.find()) {
            working = working.substring(0, planTarget.start()).trim();
        }
        Matcher trailing = TRAILING_SCHEDULE_PHRASE.matcher(working);
        if (trailing.find()) {
            working = working.substring(0, trailing.start()).trim();
        }
        Matcher paramTrailing = TRAILING_PARAM_PHRASE.matcher(working);
        if (paramTrailing.find()) {
            working = working.substring(0, paramTrailing.start()).trim();
        }
        working = working.replaceAll("^[\\s:,-]+|[\\s.,!?:;-]+$", "").trim();
        return working.isEmpty() ? null : working;
    }

    public ExerciseReference revalidateAndBuildCatalogReference(
            UUID catalogExerciseId,
            UUID catalogVariationId,
            UUID sourceMediaId,
            UUID recognitionTurnId,
            UUID recognitionId
    ) {
        if (catalogExerciseId == null) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "catalogExerciseId is required for CATALOG selection.");
        }
        ExerciseCatalogUseCase catalog = requireCatalogPort();
        ExerciseCatalogDetail detail;
        try {
            detail = catalog.getDetail(catalogExerciseId);
        } catch (ExerciseNotFoundException ex) {
            throw new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                    "Selected catalog exercise is no longer available.");
        } catch (RuntimeException ex) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CATALOG_UNAVAILABLE",
                    "Exercise catalog is currently unavailable.");
        }

        if (catalogVariationId != null) {
            ExerciseVariation matchedVar = detail.variations().stream()
                    .filter(v -> catalogVariationId.equals(v.id()))
                    .findFirst()
                    .orElseThrow(() -> new AiWorkflowException(HttpStatus.CONFLICT, "WF_SOURCE_VERSION_CONFLICT",
                            "Selected catalog variation is missing or does not belong to the exercise."));
            return new ExerciseReference(
                    "CATALOG",
                    detail.id(),
                    matchedVar.id(),
                    matchedVar.name() != null && !matchedVar.name().isBlank() ? matchedVar.name() : detail.name(),
                    matchedVar.name(),
                    MatchMethod.USER_SELECTED_CATALOG,
                    ConfirmationState.USER_SELECTED_CATALOG,
                    sourceMediaId,
                    recognitionTurnId,
                    recognitionId
            );
        }

        return new ExerciseReference(
                "CATALOG",
                detail.id(),
                null,
                detail.name(),
                null,
                MatchMethod.USER_SELECTED_CATALOG,
                ConfirmationState.USER_SELECTED_CATALOG,
                sourceMediaId,
                recognitionTurnId,
                recognitionId
        );
    }

    public ExerciseReference buildUserConfirmedCustomReference(
            String displayName,
            String variantLabel,
            UUID sourceMediaId,
            UUID recognitionTurnId,
            UUID recognitionId
    ) {
        String cleanName = displayName != null ? displayName.trim() : "";
        if (cleanName.isEmpty() || cleanName.length() > 160) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "CUSTOM displayName must be between 1 and 160 characters.");
        }
        String cleanVariant = variantLabel != null && !variantLabel.trim().isEmpty() ? variantLabel.trim() : null;
        if (cleanVariant != null && cleanVariant.length() > 120) {
            throw new AiWorkflowException(HttpStatus.UNPROCESSABLE_ENTITY, "WF_VALIDATION_FAILED",
                    "CUSTOM variantLabel must not exceed 120 characters.");
        }
        return new ExerciseReference(
                "CUSTOM",
                null,
                null,
                cleanName,
                cleanVariant,
                MatchMethod.USER_CONFIRMED_CUSTOM,
                ConfirmationState.USER_CONFIRMED_CUSTOM,
                sourceMediaId,
                recognitionTurnId,
                recognitionId
        );
    }

    private ExerciseMatchResult matchInternal(
            String rawQuery,
            UUID explicitExerciseId,
            UUID explicitVariationId,
            UUID sourceRecognitionId,
            UUID sourceMediaId,
            UUID recognitionTurnId
    ) {
        ExerciseCatalogUseCase catalog = catalogProvider != null ? catalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            return errorResult(rawQuery, "Exercise catalog service is unavailable.",
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        // 1. Explicit ID path
        if (explicitExerciseId != null) {
            return matchByExplicitId(catalog, rawQuery, explicitExerciseId, explicitVariationId,
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        String trimmedQuery = rawQuery != null ? rawQuery.trim() : "";
        String normalizedQuery = normalizeExerciseText(trimmedQuery);
        if (normalizedQuery.isEmpty()) {
            return new ExerciseMatchResult(
                    MatchStatus.NEEDS_INPUT, trimmedQuery, normalizedQuery, MatchMethod.UNMATCHED,
                    "WF_VALIDATION_FAILED",
                    "Tên bài tập không được để trống.",
                    null, null, List.of(),
                    "Bạn vui lòng nêu rõ tên bài tập hoặc gửi ảnh bài tập.",
                    sourceRecognitionId, sourceMediaId, recognitionTurnId
            );
        }

        String aliasTarget = CONTROLLED_ALIASES.get(normalizedQuery);
        Set<String> searchTerms = new LinkedHashSet<>();
        searchTerms.add(trimmedQuery);
        if (aliasTarget != null) {
            searchTerms.add(aliasTarget);
        }

        Map<UUID, ExerciseCatalogDetail> inspectedDetails = new LinkedHashMap<>();
        try {
            for (String term : searchTerms) {
                ExerciseCatalogPage page = catalog.search(new ExerciseCatalogQuery(
                        term, List.of(), List.of(), List.of(), List.of(), List.of(), List.of(), 0, MAX_SEARCH_PAGE_SIZE));
                if (page != null && page.items() != null) {
                    for (ExerciseCatalogItem item : page.items()) {
                        if (inspectedDetails.size() >= MAX_DETAIL_LOOKUPS) {
                            break;
                        }
                        if (!inspectedDetails.containsKey(item.id())) {
                            try {
                                inspectedDetails.put(item.id(), catalog.getDetail(item.id()));
                            } catch (ExerciseNotFoundException ignored) {
                                // Exercise became inactive between search and detail fetch
                            }
                        }
                    }
                }
            }
        } catch (RuntimeException ex) {
            return errorResult(trimmedQuery, "Không thể truy cập thư viện bài tập: " + ex.getMessage(),
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        List<MatchCandidate> exactMatches = new ArrayList<>();
        List<MatchCandidate> fuzzyCandidates = new ArrayList<>();

        for (ExerciseCatalogDetail detail : inspectedDetails.values()) {
            collectMatchesForDetail(detail, normalizedQuery, aliasTarget, exactMatches, fuzzyCandidates);
        }

        // Exact matches take priority over fuzzy candidates
        if (!exactMatches.isEmpty()) {
            List<MatchCandidate> sortedExact = sortAndLimitCandidates(exactMatches);
            if (sortedExact.size() == 1) {
                MatchCandidate winner = sortedExact.getFirst();
                ExerciseReference resolved = new ExerciseReference(
                        "CATALOG",
                        winner.catalogExerciseId(),
                        winner.catalogVariationId(),
                        winner.displayName(),
                        winner.variantLabel(),
                        winner.matchMethod(),
                        ConfirmationState.CATALOG_AUTO_MATCHED,
                        sourceMediaId,
                        recognitionTurnId,
                        sourceRecognitionId
                );
                return new ExerciseMatchResult(
                        MatchStatus.MATCHED, trimmedQuery, normalizedQuery, winner.matchMethod(),
                        "NONE", winner.reason(), resolved, null, sortedExact, null,
                        sourceRecognitionId, sourceMediaId, recognitionTurnId
                );
            }
            return ambiguousResult(trimmedQuery, normalizedQuery, sortedExact,
                    "Có nhiều bài tập/biến thể khớp trong thư viện. Bạn muốn chọn mục nào?",
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        if (!fuzzyCandidates.isEmpty()) {
            List<MatchCandidate> sortedFuzzy = sortAndLimitCandidates(fuzzyCandidates);
            return ambiguousResult(trimmedQuery, normalizedQuery, sortedFuzzy,
                    "Không khớp chính xác hoàn toàn; vui lòng chọn một bài tập phù hợp hoặc chọn bài tự nhập (CUSTOM).",
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        // Unmatched -> propose CUSTOM (pending user confirmation, never USER_CONFIRMED_CUSTOM)
        ExerciseReference proposedCustom = new ExerciseReference(
                "CUSTOM",
                null,
                null,
                trimmedQuery,
                null,
                MatchMethod.UNMATCHED,
                ConfirmationState.PENDING_CUSTOM_CONFIRMATION,
                sourceMediaId,
                recognitionTurnId,
                sourceRecognitionId
        );
        MatchCandidate customOption = new MatchCandidate(
                "custom",
                "CUSTOM",
                null,
                null,
                trimmedQuery,
                null,
                null,
                null,
                MatchMethod.UNMATCHED,
                "Không tìm thấy bài tập phù hợp trong thư viện; đề xuất tạo mục bài tự nhập (CUSTOM)."
        );
        return new ExerciseMatchResult(
                MatchStatus.UNMATCHED,
                trimmedQuery,
                normalizedQuery,
                MatchMethod.UNMATCHED,
                "WF_CUSTOM_EXERCISE_CONFIRMATION_REQUIRED",
                "Không tìm thấy bài tập \"" + trimmedQuery + "\" trong thư viện.",
                null,
                proposedCustom,
                List.of(customOption),
                "Bài tập \"" + trimmedQuery + "\" chưa có trong thư viện. Bạn có muốn dùng tên bài tự nhập (CUSTOM) này hoặc chỉnh sửa tên trước khi xác nhận không?",
                sourceRecognitionId,
                sourceMediaId,
                recognitionTurnId
        );
    }

    private ExerciseMatchResult matchByExplicitId(
            ExerciseCatalogUseCase catalog,
            String rawQuery,
            UUID explicitExerciseId,
            UUID explicitVariationId,
            UUID sourceRecognitionId,
            UUID sourceMediaId,
            UUID recognitionTurnId
    ) {
        ExerciseCatalogDetail detail;
        try {
            detail = catalog.getDetail(explicitExerciseId);
        } catch (ExerciseNotFoundException ex) {
            return new ExerciseMatchResult(
                    MatchStatus.UNMATCHED, rawQuery, normalizeExerciseText(rawQuery), MatchMethod.UNMATCHED,
                    "WF_VALIDATION_FAILED",
                    "Mã bài tập trong thư viện không tồn tại hoặc không còn khả dụng.",
                    null, null, List.of(),
                    "Không tìm thấy bài tập hợp lệ với mã đã chỉ định trong thư viện.",
                    sourceRecognitionId, sourceMediaId, recognitionTurnId
            );
        } catch (RuntimeException ex) {
            return errorResult(rawQuery, "Không thể truy cập thư viện bài tập: " + ex.getMessage(),
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        if (explicitVariationId != null) {
            ExerciseVariation variation = detail.variations().stream()
                    .filter(v -> explicitVariationId.equals(v.id()))
                    .findFirst()
                    .orElse(null);
            if (variation == null) {
                return new ExerciseMatchResult(
                        MatchStatus.NEEDS_INPUT, rawQuery, normalizeExerciseText(rawQuery), MatchMethod.UNMATCHED,
                        "WF_VALIDATION_FAILED",
                        "Biến thể chỉ định không thuộc bài tập hoặc không còn hoạt động.",
                        null, null, List.of(),
                        "Biến thể bài tập không hợp lệ cho bài \"" + detail.name() + "\". Vui lòng chọn lại.",
                        sourceRecognitionId, sourceMediaId, recognitionTurnId
                );
            }
            ExerciseReference ref = new ExerciseReference(
                    "CATALOG", detail.id(), variation.id(),
                    variation.name() != null && !variation.name().isBlank() ? variation.name() : detail.name(),
                    variation.name(), MatchMethod.EXACT_ID, ConfirmationState.CATALOG_AUTO_MATCHED,
                    sourceMediaId, recognitionTurnId, sourceRecognitionId
            );
            return new ExerciseMatchResult(
                    MatchStatus.MATCHED, rawQuery, normalizeExerciseText(rawQuery), MatchMethod.EXACT_ID,
                    "NONE", "Khớp trực tiếp theo mã bài tập và biến thể.", ref, null,
                    List.of(candidateFrom(detail, variation, MatchMethod.EXACT_ID, "Khớp theo ID.")),
                    null, sourceRecognitionId, sourceMediaId, recognitionTurnId
            );
        }

        if (detail.variations().size() > 1) {
            List<MatchCandidate> varCandidates = detail.variations().stream()
                    .map(v -> candidateFrom(detail, v, MatchMethod.EXACT_ID, "Khớp bài gốc theo ID; cần chọn biến thể."))
                    .toList();
            return ambiguousResult(rawQuery, normalizeExerciseText(rawQuery), sortAndLimitCandidates(varCandidates),
                    "Bài tập \"" + detail.name() + "\" có nhiều biến thể. Bạn muốn chọn biến thể nào?",
                    sourceRecognitionId, sourceMediaId, recognitionTurnId);
        }

        ExerciseVariation singleVar = detail.variations().size() == 1 ? detail.variations().getFirst() : null;
        ExerciseReference ref = new ExerciseReference(
                "CATALOG",
                detail.id(),
                singleVar != null ? singleVar.id() : null,
                detail.name(),
                singleVar != null ? singleVar.name() : null,
                MatchMethod.EXACT_ID,
                ConfirmationState.CATALOG_AUTO_MATCHED,
                sourceMediaId,
                recognitionTurnId,
                sourceRecognitionId
        );
        return new ExerciseMatchResult(
                MatchStatus.MATCHED, rawQuery, normalizeExerciseText(rawQuery), MatchMethod.EXACT_ID,
                "NONE", "Khớp trực tiếp theo mã bài tập trong thư viện.", ref, null,
                List.of(candidateFrom(detail, singleVar, MatchMethod.EXACT_ID, "Khớp theo ID.")),
                null, sourceRecognitionId, sourceMediaId, recognitionTurnId
        );
    }

    private void collectMatchesForDetail(
            ExerciseCatalogDetail detail,
            String normalizedQuery,
            String aliasTarget,
            List<MatchCandidate> exactMatches,
            List<MatchCandidate> fuzzyCandidates
    ) {
        String normExName = normalizeExerciseText(detail.name());
        String normExCode = normalizeExerciseText(detail.code());
        boolean exactExName = normExName.equals(normalizedQuery) || normExCode.equals(normalizedQuery);
        boolean aliasExName = aliasTarget != null && (normExName.equals(aliasTarget) || normExCode.equals(aliasTarget));

        List<MatchCandidate> exactVarMatches = new ArrayList<>();
        for (ExerciseVariation v : detail.variations()) {
            String normVarName = normalizeExerciseText(v.name());
            String normVarCode = normalizeExerciseText(v.code());
            if (normVarName.equals(normalizedQuery) || normVarCode.equals(normalizedQuery)) {
                exactVarMatches.add(candidateFrom(detail, v, MatchMethod.EXACT_NAME,
                        "Khớp chính xác tên/mã biến thể trong thư viện."));
            } else if (aliasTarget != null && (normVarName.equals(aliasTarget) || normVarCode.equals(aliasTarget))) {
                exactVarMatches.add(candidateFrom(detail, v, MatchMethod.CONTROLLED_ALIAS,
                        "Khớp alias đã kiểm soát (" + normalizedQuery + " -> " + aliasTarget + ")."));
            }
        }

        if (!exactVarMatches.isEmpty()) {
            exactMatches.addAll(exactVarMatches);
            return;
        }

        if (exactExName || aliasExName) {
            MatchMethod method = exactExName ? MatchMethod.EXACT_NAME : MatchMethod.CONTROLLED_ALIAS;
            String reason = exactExName
                    ? "Khớp chính xác tên/mã bài tập trong thư viện."
                    : "Khớp alias đã kiểm soát (" + normalizedQuery + " -> " + aliasTarget + ").";
            if (detail.variations().size() > 1) {
                for (ExerciseVariation v : detail.variations()) {
                    exactMatches.add(candidateFrom(detail, v, method,
                            reason + " Cần chọn biến thể cụ thể."));
                }
            } else {
                ExerciseVariation singleVar = detail.variations().size() == 1 ? detail.variations().getFirst() : null;
                exactMatches.add(candidateFrom(detail, singleVar, method, reason));
            }
            return;
        }

        // Variant-safe fuzzy candidate evaluation: never treat a base exercise as matching a modified query
        if (isVariantSafeCandidate(normalizedQuery, normExName)) {
            if (detail.variations().isEmpty()) {
                fuzzyCandidates.add(candidateFrom(detail, null, MatchMethod.FUZZY_CANDIDATE,
                        "Ứng viên tương đồng tên bài tập (cần người dùng xác nhận)."));
            } else {
                for (ExerciseVariation v : detail.variations()) {
                    fuzzyCandidates.add(candidateFrom(detail, v, MatchMethod.FUZZY_CANDIDATE,
                            "Ứng viên tương đồng (cần người dùng xác nhận biến thể)."));
                }
            }
        } else {
            for (ExerciseVariation v : detail.variations()) {
                String normVarName = normalizeExerciseText(v.name());
                if (isVariantSafeCandidate(normalizedQuery, normVarName)) {
                    fuzzyCandidates.add(candidateFrom(detail, v, MatchMethod.FUZZY_CANDIDATE,
                            "Ứng viên tương đồng biến thể (cần người dùng xác nhận)."));
                }
            }
        }
    }

    /**
     * Prevents collapsing modified exercises (e.g. "bulgarian split squat") into base "squat",
     * while allowing partial candidate suggestions when all query modifiers are present.
     */
    static boolean isVariantSafeCandidate(String normalizedQuery, String normalizedCandidate) {
        if (normalizedQuery == null || normalizedQuery.isBlank()
                || normalizedCandidate == null || normalizedCandidate.isBlank()) {
            return false;
        }
        Set<String> queryTokens = Set.of(normalizedQuery.split(" "));
        Set<String> candTokens = Set.of(normalizedCandidate.split(" "));

        for (String qTok : queryTokens) {
            if (MODIFIER_TOKENS.contains(qTok) && !candTokens.contains(qTok)) {
                return false;
            }
        }
        for (String cTok : candTokens) {
            if (MODIFIER_TOKENS.contains(cTok) && !queryTokens.contains(cTok)) {
                return false;
            }
        }
        long overlap = queryTokens.stream().filter(candTokens::contains).count();
        return overlap > 0 && (normalizedCandidate.contains(normalizedQuery) || normalizedQuery.contains(normalizedCandidate));
    }

    static String normalizeExerciseText(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String folded = Normalizer.normalize(raw.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd');
        String withoutPunct = PUNCTUATION_TO_SPACE.matcher(folded).replaceAll(" ");
        return MULTI_SPACE.matcher(withoutPunct).replaceAll(" ").trim();
    }

    private static MatchCandidate candidateFrom(
            ExerciseCatalogDetail detail,
            ExerciseVariation variation,
            MatchMethod method,
            String reason
    ) {
        String optionId = variation != null
                ? detail.id() + ":" + variation.id()
                : detail.id().toString();
        String displayName = variation != null && variation.name() != null && !variation.name().isBlank()
                ? variation.name()
                : detail.name();
        return new MatchCandidate(
                optionId,
                "CATALOG",
                detail.id(),
                variation != null ? variation.id() : null,
                displayName,
                variation != null ? variation.name() : null,
                detail.name(),
                variation != null ? variation.name() : null,
                method,
                reason
        );
    }

    private static List<MatchCandidate> sortAndLimitCandidates(List<MatchCandidate> raw) {
        return raw.stream()
                .sorted(Comparator
                        .comparingInt((MatchCandidate c) -> methodPriority(c.matchMethod()))
                        .thenComparing(c -> c.displayName() != null ? c.displayName() : "")
                        .thenComparing(c -> c.catalogExerciseId() != null ? c.catalogExerciseId().toString() : "")
                        .thenComparing(c -> c.catalogVariationId() != null ? c.catalogVariationId().toString() : ""))
                .limit(MAX_CANDIDATES)
                .toList();
    }

    private static int methodPriority(MatchMethod method) {
        if (method == null) return 99;
        return switch (method) {
            case EXACT_ID -> 0;
            case EXACT_NAME -> 1;
            case CONTROLLED_ALIAS -> 2;
            case FUZZY_CANDIDATE -> 3;
            case USER_SELECTED_CATALOG -> 4;
            case USER_CONFIRMED_CUSTOM -> 5;
            case UNMATCHED -> 6;
        };
    }

    private ExerciseMatchResult ambiguousResult(
            String query,
            String normalizedQuery,
            List<MatchCandidate> catalogCandidates,
            String question,
            UUID sourceRecognitionId,
            UUID sourceMediaId,
            UUID recognitionTurnId
    ) {
        List<MatchCandidate> withCustomFallback = new ArrayList<>(catalogCandidates);
        withCustomFallback.add(new MatchCandidate(
                "custom",
                "CUSTOM",
                null,
                null,
                query,
                null,
                null,
                null,
                MatchMethod.UNMATCHED,
                "Dùng tên bài tự nhập (CUSTOM) nếu không có ứng viên nào đúng."
        ));
        return new ExerciseMatchResult(
                MatchStatus.AMBIGUOUS,
                query,
                normalizedQuery,
                catalogCandidates.getFirst().matchMethod(),
                "WF_AMBIGUOUS_EXERCISE_MATCH",
                question,
                null,
                null,
                List.copyOf(withCustomFallback),
                question,
                sourceRecognitionId,
                sourceMediaId,
                recognitionTurnId
        );
    }

    private ExerciseMatchResult errorResult(
            String query,
            String reason,
            UUID sourceRecognitionId,
            UUID sourceMediaId,
            UUID recognitionTurnId
    ) {
        return new ExerciseMatchResult(
                MatchStatus.ERROR,
                query,
                normalizeExerciseText(query),
                MatchMethod.UNMATCHED,
                "WF_CATALOG_UNAVAILABLE",
                reason,
                null,
                null,
                List.of(),
                null,
                sourceRecognitionId,
                sourceMediaId,
                recognitionTurnId
        );
    }

    private ExerciseCatalogUseCase requireCatalogPort() {
        ExerciseCatalogUseCase catalog = catalogProvider != null ? catalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE, "WF_CATALOG_UNAVAILABLE",
                    "Exercise catalog is currently unavailable.");
        }
        return catalog;
    }
}
