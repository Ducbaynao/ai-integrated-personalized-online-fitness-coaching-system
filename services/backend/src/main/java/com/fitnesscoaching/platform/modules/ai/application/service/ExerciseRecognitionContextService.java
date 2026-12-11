package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.ConversationContextType;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort.UploadedExerciseImage;
import com.fitnesscoaching.platform.modules.user.application.port.in.AccountErasureFence;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * WF-10 service for persistent structured exercise recognition contexts in {@code fitness.ai_conversation_contexts},
 * permission-checked cache reuse, and multi-turn "bài này" / explicit recognitionId reference resolution.
 */
@Service
public class ExerciseRecognitionContextService {

    public static final String DEFAULT_PROMPT_VERSION = "open-exercise-llm-vision-v2";
    public static final String DEFAULT_SCHEMA_VERSION = "exercise_image_vision_classification_v2";

    private static final Pattern UUID_PATTERN = Pattern.compile(
            "\\b([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\\b");
    private static final Pattern RE_RECOGNIZE_PATTERN = Pattern.compile(
            "(?:nhận\\s+diện\\s+lại|phân\\s+tích\\s+lại|đọc\\s+lại\\s+ảnh|xem\\s+lại\\s+ảnh|re-?recognize|re-?analyze)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern EXERCISE_REF_PATTERN = Pattern.compile(
            "(?:bài(?:\\s+tập)?\\s+(?:này|vừa\\s+rồi|trước(?:\\s+đó)?|đó|ở\\s+trên)|động\\s+tác\\s+(?:này|vừa\\s+rồi|đó)|ảnh\\s+(?:này|vừa\\s+rồi|trước)|this\\s+exercise|recognitionId)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern SHA256_PATTERN = Pattern.compile("^[0-9a-f]{64}$");

    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final AccountErasureFence erasureFence;
    private final ObjectProvider<ExerciseImageMediaPort> mediaPortProvider;
    private final String configuredVisionModel;
    private final String configuredPromptVersion;
    private final String configuredSchemaVersion;
    private final long cacheTtlHours;
    private final boolean cacheEnabled;

    @Autowired
    public ExerciseRecognitionContextService(
            JdbcTemplate jdbcTemplate,
            ObjectMapper objectMapper,
            Clock clock,
            AccountErasureFence erasureFence,
            ObjectProvider<ExerciseImageMediaPort> mediaPortProvider,
            @Value("${ai.exercise-image.vision-model:gpt-4.1-mini-2025-04-14}") String configuredVisionModel,
            @Value("${ai.exercise-image.prompt-version:" + DEFAULT_PROMPT_VERSION + "}") String configuredPromptVersion,
            @Value("${ai.exercise-image.schema-version:" + DEFAULT_SCHEMA_VERSION + "}") String configuredSchemaVersion,
            @Value("${ai.workflow.recognition-cache-ttl-hours:0}") long cacheTtlHours,
            @Value("${ai.workflow.recognition-cache-enabled:true}") boolean cacheEnabled
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.objectMapper = objectMapper;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.erasureFence = erasureFence;
        this.mediaPortProvider = mediaPortProvider;
        this.configuredVisionModel = nonBlankOrDefault(configuredVisionModel, "gpt-4.1-mini-2025-04-14");
        this.configuredPromptVersion = nonBlankOrDefault(configuredPromptVersion, DEFAULT_PROMPT_VERSION);
        this.configuredSchemaVersion = nonBlankOrDefault(configuredSchemaVersion, DEFAULT_SCHEMA_VERSION);
        this.cacheTtlHours = Math.max(0L, cacheTtlHours);
        this.cacheEnabled = cacheEnabled;
    }

    public ExerciseRecognitionContextService(
            JdbcTemplate jdbcTemplate,
            ObjectMapper objectMapper,
            Clock clock,
            AccountErasureFence erasureFence,
            ObjectProvider<ExerciseImageMediaPort> mediaPortProvider,
            String configuredVisionModel,
            String configuredPromptVersion,
            String configuredSchemaVersion,
            long cacheTtlHours
    ) {
        this(jdbcTemplate, objectMapper, clock, erasureFence, mediaPortProvider,
                configuredVisionModel, configuredPromptVersion, configuredSchemaVersion, cacheTtlHours, true);
    }

    public record RecognitionSummary(
            UUID recognitionId,
            UUID conversationId,
            UUID turnId,
            UUID mediaId,
            String mediaSha256,
            String decision,
            String predictedLabel,
            String observedExercise,
            String reasoningBrief,
            String askReason,
            String outOfScopeDetail,
            String resultSource,
            UUID originContextId,
            String modelVersion,
            String promptVersion,
            String schemaVersion,
            boolean catalogMapped,
            Instant createdAt
    ) {
        public Map<String, Object> toContextMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("recognitionId", recognitionId != null ? recognitionId.toString() : null);
            m.put("conversationId", conversationId != null ? conversationId.toString() : null);
            m.put("turnId", turnId != null ? turnId.toString() : null);
            m.put("mediaId", mediaId != null ? mediaId.toString() : null);
            m.put("mediaSha256", mediaSha256);
            m.put("decision", decision);
            m.put("predictedLabel", predictedLabel);
            m.put("observedExercise", observedExercise);
            m.put("reasoningBrief", reasoningBrief);
            m.put("askReason", askReason);
            m.put("outOfScopeDetail", outOfScopeDetail);
            m.put("resultSource", resultSource);
            m.put("originContextId", originContextId != null ? originContextId.toString() : null);
            m.put("modelVersion", modelVersion);
            m.put("promptVersion", promptVersion);
            m.put("schemaVersion", schemaVersion);
            m.put("catalogMapped", false);
            m.put("createdAt", createdAt != null ? createdAt.toString() : null);
            return m;
        }
    }

    public enum ReferenceResolutionStatus {
        NOT_REFERENCED,
        RESOLVED,
        AMBIGUOUS,
        MISSING,
        INVALID_EXPLICIT_ID
    }

    public record ReferenceResolution(
            ReferenceResolutionStatus status,
            RecognitionSummary resolved,
            List<RecognitionSummary> candidates,
            String clarificationQuestion,
            String reasonCode
    ) {}

    public boolean isReRecognizeRequest(String message) {
        return message != null && RE_RECOGNIZE_PATTERN.matcher(message).find();
    }

    public boolean isExerciseReferencePhrase(String message) {
        return message != null && EXERCISE_REF_PATTERN.matcher(message).find();
    }

    public Optional<RecognitionSummary> findReusableCacheHit(
            UUID actorId,
            UUID subjectId,
            UUID coachingPeriodId,
            UUID mediaId,
            String expectedResultSource
    ) {
        if (!cacheEnabled || actorId == null || mediaId == null) {
            return Optional.empty();
        }
        ExerciseImageMediaPort mediaPort = mediaPortProvider != null ? mediaPortProvider.getIfAvailable() : null;
        if (mediaPort == null) {
            return Optional.empty();
        }
        Optional<UploadedExerciseImage> mediaMetaOpt = mediaPort.findOwnedCleanMediaMetadata(
                mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE);
        if (mediaMetaOpt.isEmpty()) {
            return Optional.empty();
        }
        String serverSha256 = normalizeSha256(mediaMetaOpt.get().sha256());
        if (serverSha256 == null) {
            return Optional.empty();
        }
        String sourceFilter = nonBlankOrDefault(expectedResultSource, "PROVIDER");
        Instant cutoff = cacheTtlHours > 0 ? Instant.now(clock).minusSeconds(cacheTtlHours * 3600L) : null;

        String sql = """
                SELECT c.id, c.conversation_id, c.turn_id, c.media_id, c.media_sha256,
                       c.source_model_version, c.source_prompt_version, c.source_schema_version,
                       c.context_json::text AS context_text, c.created_at
                FROM fitness.ai_conversation_contexts c
                WHERE c.context_type = 'EXERCISE_RECOGNITION'
                  AND c.actor_id = ?
                  AND c.subject_id IS NOT DISTINCT FROM ?
                  AND c.coaching_period_id IS NOT DISTINCT FROM ?
                  AND c.media_sha256 = ?
                  AND c.source_model_version = ?
                  AND c.source_prompt_version = ?
                  AND c.source_schema_version = ?
                  AND c.context_json->>'decision' = 'SUPPORTED'
                  AND c.context_json->>'resultSource' = ?
                """ + (cutoff != null ? "  AND c.created_at >= ?\n" : "") + """
                ORDER BY c.created_at DESC, c.id DESC
                LIMIT 5
                """;
        List<Object> params = new ArrayList<>();
        params.add(actorId);
        params.add(subjectId);
        params.add(coachingPeriodId);
        params.add(serverSha256);
        params.add(configuredVisionModel);
        params.add(configuredPromptVersion);
        params.add(configuredSchemaVersion);
        params.add(sourceFilter);
        if (cutoff != null) {
            params.add(Timestamp.from(cutoff));
        }

        List<RecognitionSummary> matches = jdbcTemplate.query(
                sql,
                (rs, n) -> mapContextRow(
                        (UUID) rs.getObject("id"),
                        (UUID) rs.getObject("conversation_id"),
                        (UUID) rs.getObject("turn_id"),
                        (UUID) rs.getObject("media_id"),
                        rs.getString("media_sha256"),
                        rs.getString("source_model_version"),
                        rs.getString("source_prompt_version"),
                        rs.getString("source_schema_version"),
                        rs.getString("context_text"),
                        rs.getTimestamp("created_at").toInstant()
                ),
                params.toArray()
        );

        for (RecognitionSummary candidate : matches) {
            if ("SUPPORTED".equals(candidate.decision())
                    && candidate.predictedLabel() != null
                    && !candidate.predictedLabel().isBlank()
                    && candidate.mediaId() != null
                    && mediaPort.isOwnedCleanMediaWithPurpose(
                            candidate.mediaId(), actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE)) {
                return Optional.of(candidate);
            }
        }
        return Optional.empty();
    }

    public RecognitionSummary validateAndNormalizeFastApiRecognition(
            UUID actorId,
            UUID conversationId,
            UUID turnId,
            UUID attachedMediaId,
            Map<String, Object> rawRecognition
    ) {
        if (rawRecognition == null || attachedMediaId == null) {
            throw new AiRunValidationException("Structured recognition payload and attachedMediaId are required.");
        }
        if (rawRecognition.containsKey("catalogExerciseId") && rawRecognition.get("catalogExerciseId") != null) {
            throw new AiRunValidationException("WF-10 recognition cannot assign catalogExerciseId directly.");
        }
        validateNoEmbeddedBytes(rawRecognition);

        String rawMediaId = str(rawRecognition.get("mediaId"));
        if (rawMediaId == null || !attachedMediaId.toString().equals(rawMediaId)) {
            throw new AiRunValidationException("Recognition mediaId does not match bound attachedMediaId.");
        }

        ExerciseImageMediaPort mediaPort = mediaPortProvider != null ? mediaPortProvider.getIfAvailable() : null;
        if (mediaPort == null) {
            throw new AiRunAccessDeniedException("Media verification port is unavailable.");
        }
        UploadedExerciseImage mediaMeta = mediaPort.findOwnedCleanMediaMetadata(
                        attachedMediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE)
                .orElseThrow(() -> new AiRunAccessDeniedException("Attached media is missing, revoked, or not CLEAN."));
        String serverSha256 = normalizeSha256(mediaMeta.sha256());
        if (serverSha256 == null) {
            throw new AiRunValidationException("Server media SHA-256 digest is missing or invalid.");
        }
        String reportedSha = normalizeSha256(str(rawRecognition.get("imageSha256")));
        if (reportedSha != null && !serverSha256.equals(reportedSha)) {
            throw new AiRunValidationException("Recognition imageSha256 does not match server media SHA-256.");
        }

        String decision = str(rawRecognition.get("decision"));
        if (!List.of("SUPPORTED", "ASK", "OUT_OF_SCOPE").contains(decision)) {
            throw new AiRunValidationException("Invalid exercise recognition decision: " + decision);
        }
        String predictedLabel = str(rawRecognition.get("predictedLabel"));
        if ("SUPPORTED".equals(decision) && (predictedLabel == null || predictedLabel.isBlank())) {
            throw new AiRunValidationException("SUPPORTED recognition requires predictedLabel.");
        }
        if (!"SUPPORTED".equals(decision) && predictedLabel != null) {
            throw new AiRunValidationException("ASK / OUT_OF_SCOPE recognition must not set predictedLabel.");
        }
        String observedExercise = str(rawRecognition.get("observedExercise"));
        if (observedExercise == null || observedExercise.isBlank()) {
            throw new AiRunValidationException("Recognition requires non-empty observedExercise.");
        }

        String resultSource = "SIMULATED".equalsIgnoreCase(str(rawRecognition.get("resultSource")))
                || "simulated".equalsIgnoreCase(str(rawRecognition.get("provider")))
                ? "SIMULATED"
                : "PROVIDER";
        String modelVersion = nonBlankOrDefault(str(rawRecognition.get("model")), configuredVisionModel);
        String promptVersion = nonBlankOrDefault(str(rawRecognition.get("promptVersion")), configuredPromptVersion);
        String schemaVersion = nonBlankOrDefault(str(rawRecognition.get("schemaVersion")), configuredSchemaVersion);

        return new RecognitionSummary(
                UUID.randomUUID(),
                conversationId,
                turnId,
                attachedMediaId,
                serverSha256,
                decision,
                predictedLabel,
                observedExercise,
                str(rawRecognition.get("reasoningBrief")),
                str(rawRecognition.get("askReason")),
                str(rawRecognition.get("outOfScopeDetail")),
                resultSource,
                null,
                modelVersion,
                promptVersion,
                schemaVersion,
                false,
                Instant.now(clock)
        );
    }

    public RecognitionSummary recordRecognitionInCurrentTx(
            UUID actorId,
            UUID subjectId,
            UUID coachingPeriodId,
            RecognitionSummary summary
    ) {
        if (erasureFence != null) {
            erasureFence.lockActiveWithoutErasure(actorId);
            if (subjectId != null && !subjectId.equals(actorId)) {
                erasureFence.lockActiveWithoutErasure(subjectId);
            }
        }
        if (summary.turnId() != null) {
            List<RecognitionSummary> existing = jdbcTemplate.query("""
                    SELECT id, conversation_id, turn_id, media_id, media_sha256,
                           source_model_version, source_prompt_version, source_schema_version,
                           context_json::text AS context_text, created_at
                    FROM fitness.ai_conversation_contexts
                    WHERE conversation_id = ? AND turn_id = ? AND context_type = 'EXERCISE_RECOGNITION'
                    ORDER BY created_at DESC, id DESC
                    LIMIT 1
                    """,
                    (rs, n) -> mapContextRow(
                            (UUID) rs.getObject("id"),
                            (UUID) rs.getObject("conversation_id"),
                            (UUID) rs.getObject("turn_id"),
                            (UUID) rs.getObject("media_id"),
                            rs.getString("media_sha256"),
                            rs.getString("source_model_version"),
                            rs.getString("source_prompt_version"),
                            rs.getString("source_schema_version"),
                            rs.getString("context_text"),
                            rs.getTimestamp("created_at").toInstant()
                    ),
                    summary.conversationId(), summary.turnId());
            if (!existing.isEmpty()) {
                return existing.getFirst();
            }
        }

        UUID contextId = summary.recognitionId() != null ? summary.recognitionId() : UUID.randomUUID();
        Instant createdAt = summary.createdAt() != null ? summary.createdAt() : Instant.now(clock);
        RecognitionSummary persisted = new RecognitionSummary(
                contextId, summary.conversationId(), summary.turnId(), summary.mediaId(), summary.mediaSha256(),
                summary.decision(), summary.predictedLabel(), summary.observedExercise(), summary.reasoningBrief(),
                summary.askReason(), summary.outOfScopeDetail(), summary.resultSource(), summary.originContextId(),
                summary.modelVersion(), summary.promptVersion(), summary.schemaVersion(), false, createdAt
        );
        String json;
        try {
            json = objectMapper.writeValueAsString(persisted.toContextMap());
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to serialize recognition context.", ex);
        }

        jdbcTemplate.update("""
                INSERT INTO fitness.ai_conversation_contexts (
                    id, conversation_id, turn_id, actor_id, subject_id, coaching_period_id,
                    context_type, media_id, media_sha256, source_model_version,
                    source_prompt_version, source_schema_version, context_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?)
                """,
                contextId,
                persisted.conversationId(),
                persisted.turnId(),
                actorId,
                subjectId,
                coachingPeriodId,
                ConversationContextType.EXERCISE_RECOGNITION.name(),
                persisted.mediaId(),
                persisted.mediaSha256(),
                persisted.modelVersion(),
                persisted.promptVersion(),
                persisted.schemaVersion(),
                json,
                Timestamp.from(createdAt)
        );
        return persisted;
    }

    public ReferenceResolution resolveExerciseReference(
            UUID actorId,
            UUID subjectId,
            UUID conversationId,
            String message
    ) {
        if (!isExerciseReferencePhrase(message)) {
            return new ReferenceResolution(ReferenceResolutionStatus.NOT_REFERENCED, null, List.of(), null, "NONE");
        }
        ExerciseImageMediaPort mediaPort = mediaPortProvider != null ? mediaPortProvider.getIfAvailable() : null;

        List<RecognitionSummary> allRows = jdbcTemplate.query("""
                SELECT id, conversation_id, turn_id, media_id, media_sha256,
                       source_model_version, source_prompt_version, source_schema_version,
                       context_json::text AS context_text, created_at
                FROM fitness.ai_conversation_contexts
                WHERE conversation_id = ?
                  AND actor_id = ?
                  AND subject_id IS NOT DISTINCT FROM ?
                  AND context_type = 'EXERCISE_RECOGNITION'
                ORDER BY created_at DESC, id DESC
                LIMIT 30
                """,
                (rs, n) -> mapContextRow(
                        (UUID) rs.getObject("id"),
                        (UUID) rs.getObject("conversation_id"),
                        (UUID) rs.getObject("turn_id"),
                        (UUID) rs.getObject("media_id"),
                        rs.getString("media_sha256"),
                        rs.getString("source_model_version"),
                        rs.getString("source_prompt_version"),
                        rs.getString("source_schema_version"),
                        rs.getString("context_text"),
                        rs.getTimestamp("created_at").toInstant()
                ),
                conversationId, actorId, subjectId);

        List<RecognitionSummary> accessibleRows = new ArrayList<>();
        for (RecognitionSummary row : allRows) {
            if (row.mediaId() == null || mediaPort == null
                    || !mediaPort.isOwnedCleanMediaWithPurpose(
                    row.mediaId(), actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE)) {
                continue;
            }
            accessibleRows.add(row);
        }

        UUID explicitId = extractExplicitUuid(message);
        if (explicitId != null) {
            Optional<RecognitionSummary> explicitMatch = accessibleRows.stream()
                    .filter(r -> explicitId.equals(r.recognitionId()) || explicitId.equals(r.mediaId()))
                    .findFirst();
            if (explicitMatch.isEmpty() || !"SUPPORTED".equals(explicitMatch.get().decision())) {
                return new ReferenceResolution(
                        ReferenceResolutionStatus.INVALID_EXPLICIT_ID,
                        null,
                        List.of(),
                        "Không tìm thấy kết quả nhận diện bài tập hợp lệ với mã bạn đã chỉ định trong hội thoại này.",
                        "WF_VALIDATION_FAILED"
                );
            }
            return new ReferenceResolution(
                    ReferenceResolutionStatus.RESOLVED,
                    explicitMatch.get(),
                    List.of(explicitMatch.get()),
                    null,
                    "NONE"
            );
        }

        // Deduplicate distinct SUPPORTED exercises by (mediaSha256, normalizedLabel) so cache reuse of the same image does not appear ambiguous.
        Map<String, RecognitionSummary> distinctSupported = new LinkedHashMap<>();
        String latestAskReason = null;
        for (RecognitionSummary row : accessibleRows) {
            if ("SUPPORTED".equals(row.decision()) && row.predictedLabel() != null && !row.predictedLabel().isBlank()) {
                String key = (row.mediaSha256() != null ? row.mediaSha256() : row.mediaId().toString())
                        + "|" + row.predictedLabel().trim().toLowerCase(Locale.ROOT);
                distinctSupported.putIfAbsent(key, row);
            } else if ("ASK".equals(row.decision()) && latestAskReason == null && row.askReason() != null) {
                latestAskReason = row.askReason();
            }
        }

        if (distinctSupported.isEmpty()) {
            String q = latestAskReason != null
                    ? "Ảnh trước đó chưa đủ rõ (" + latestAskReason + "). Bạn vui lòng gửi ảnh rõ hơn hoặc nêu tên bài tập cụ thể."
                    : "Chưa có bài tập nào được nhận diện hợp lệ trong hội thoại này. Bạn vui lòng gửi ảnh bài tập hoặc nêu tên bài cụ thể.";
            return new ReferenceResolution(
                    ReferenceResolutionStatus.MISSING,
                    null,
                    List.of(),
                    q,
                    "WF_VALIDATION_FAILED"
            );
        }

        if (distinctSupported.size() > 1) {
            List<RecognitionSummary> candidates = new ArrayList<>(distinctSupported.values());
            return new ReferenceResolution(
                    ReferenceResolutionStatus.AMBIGUOUS,
                    null,
                    candidates,
                    "Bạn muốn lên đề xuất cho bài nào?",
                    "WF_AMBIGUOUS_EXERCISE_REFERENCE"
            );
        }

        RecognitionSummary single = distinctSupported.values().iterator().next();
        return new ReferenceResolution(
                ReferenceResolutionStatus.RESOLVED,
                single,
                List.of(single),
                null,
                "NONE"
        );
    }

    public Map<UUID, RecognitionSummary> loadTurnRecognitions(UUID conversationId, List<UUID> turnIds) {
        if (conversationId == null || turnIds == null || turnIds.isEmpty()) {
            return Map.of();
        }
        String placeholders = String.join(",", java.util.Collections.nCopies(turnIds.size(), "?"));
        List<Object> params = new ArrayList<>(turnIds.size() + 1);
        params.add(conversationId);
        params.addAll(turnIds);
        List<RecognitionSummary> rows = jdbcTemplate.query("""
                SELECT DISTINCT ON (turn_id)
                       id, conversation_id, turn_id, media_id, media_sha256,
                       source_model_version, source_prompt_version, source_schema_version,
                       context_json::text AS context_text, created_at
                FROM fitness.ai_conversation_contexts
                WHERE conversation_id = ?
                  AND context_type = 'EXERCISE_RECOGNITION'
                  AND turn_id IN (""" + placeholders + """
                )
                ORDER BY turn_id, created_at DESC, id DESC
                """,
                (rs, n) -> mapContextRow(
                        (UUID) rs.getObject("id"),
                        (UUID) rs.getObject("conversation_id"),
                        (UUID) rs.getObject("turn_id"),
                        (UUID) rs.getObject("media_id"),
                        rs.getString("media_sha256"),
                        rs.getString("source_model_version"),
                        rs.getString("source_prompt_version"),
                        rs.getString("source_schema_version"),
                        rs.getString("context_text"),
                        rs.getTimestamp("created_at").toInstant()
                ),
                params.toArray()
        );
        Map<UUID, RecognitionSummary> byTurn = new LinkedHashMap<>();
        for (RecognitionSummary r : rows) {
            if (r.turnId() != null) {
                byTurn.putIfAbsent(r.turnId(), r);
            }
        }
        return byTurn;
    }

    private RecognitionSummary mapContextRow(
            UUID id,
            UUID conversationId,
            UUID turnId,
            UUID mediaId,
            String mediaSha256,
            String modelVersion,
            String promptVersion,
            String schemaVersion,
            String contextText,
            Instant createdAt
    ) {
        Map<String, Object> ctx = parseMap(contextText);
        String decision = str(ctx.get("decision"));
        UUID originId = parseUuid(str(ctx.get("originContextId")));
        return new RecognitionSummary(
                id,
                conversationId,
                turnId,
                mediaId,
                mediaSha256,
                decision != null ? decision : "ASK",
                "SUPPORTED".equals(decision) ? str(ctx.get("predictedLabel")) : null,
                str(ctx.get("observedExercise")),
                str(ctx.get("reasoningBrief")),
                str(ctx.get("askReason")),
                str(ctx.get("outOfScopeDetail")),
                nonBlankOrDefault(str(ctx.get("resultSource")), "PROVIDER"),
                originId,
                nonBlankOrDefault(modelVersion, str(ctx.get("modelVersion"))),
                nonBlankOrDefault(promptVersion, str(ctx.get("promptVersion"))),
                nonBlankOrDefault(schemaVersion, str(ctx.get("schemaVersion"))),
                false,
                createdAt
        );
    }

    private Map<String, Object> parseMap(String raw) {
        if (raw == null || raw.isBlank()) {
            return Map.of();
        }
        try {
            return objectMapper.readValue(raw, new TypeReference<>() {});
        } catch (Exception ex) {
            return Map.of();
        }
    }

    private static void validateNoEmbeddedBytes(Object node) {
        if (node instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> e : map.entrySet()) {
                String k = String.valueOf(e.getKey()).toLowerCase(Locale.ROOT);
                if (k.contains("base64") || k.equals("imagebytes") || k.equals("rawbytes") || k.equals("datauri")) {
                    throw new AiRunValidationException("Structured recognition context cannot embed raw image bytes.");
                }
                validateNoEmbeddedBytes(e.getValue());
            }
        } else if (node instanceof List<?> list) {
            for (Object item : list) {
                validateNoEmbeddedBytes(item);
            }
        } else if (node instanceof String s && s.startsWith("data:image/")) {
            throw new AiRunValidationException("Structured recognition context cannot embed data:image URI.");
        }
    }

    private static UUID extractExplicitUuid(String msg) {
        if (msg == null) return null;
        Matcher m = UUID_PATTERN.matcher(msg);
        if (!m.find()) return null;
        try {
            return UUID.fromString(m.group(1));
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String normalizeSha256(String raw) {
        if (raw == null) return null;
        String trimmed = raw.trim().toLowerCase(Locale.ROOT);
        return SHA256_PATTERN.matcher(trimmed).matches() ? trimmed : null;
    }

    private static UUID parseUuid(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return UUID.fromString(raw.trim());
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String str(Object o) {
        if (o == null) return null;
        String s = String.valueOf(o).trim();
        return s.isEmpty() || "null".equals(s) ? null : s;
    }

    private static String nonBlankOrDefault(String value, String fallback) {
        return value != null && !value.isBlank() ? value.trim() : fallback;
    }
}
