package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiFeatureDisabledException;
import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AiRunNotFoundException;
import com.fitnesscoaching.platform.common.exception.AiRunValidationException;
import com.fitnesscoaching.platform.common.exception.AiRunLifecycleConflictException;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.F01KnowledgeQueryResponse.CitationDto;
import com.fitnesscoaching.platform.modules.ai.adapter.in.web.dto.F01KnowledgeQueryResponse.LocatorDto;
import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.port.in.AiRunF01UseCase;
import com.fitnesscoaching.platform.modules.ai.application.port.in.CompleteF01AiRunCommand;
import com.fitnesscoaching.platform.modules.ai.application.port.in.CreateF01AiRunCommand;
import com.fitnesscoaching.platform.modules.ai.application.port.out.AiRunRepository;
import com.fitnesscoaching.platform.modules.ai.domain.AiRun;
import com.fitnesscoaching.platform.modules.ai.domain.AiRunStatus;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.KnowledgeRetrievalService;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.content.domain.RetrievedKnowledgeChunk;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

import java.net.SocketTimeoutException;
import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * Manages scoped AI Agent conversations, turn execution, history, idempotency, and cancellation.
 * Strictly isolated from Student-Trainer human chat and never holds DB transactions during HTTP I/O.
 */
@Service
public class AiAgentConversationService {

    private static final int MAX_HISTORY_MESSAGES = 12;
    private static final int MAX_CONTEXT_TURNS = MAX_HISTORY_MESSAGES / 2;
    private static final int MAX_CONTEXT_CHARS = 8_000;
    public static final int DEFAULT_CONVERSATIONS_LIMIT = 20;
    public static final int MAX_CONVERSATIONS_LIMIT = 50;
    public static final int DEFAULT_TURNS_LIMIT = 30;
    public static final int MAX_TURNS_LIMIT = 50;

    private final JdbcTemplate jdbcTemplate;
    private final AiRunF01UseCase aiRunUseCase;
    private final AiRunRepository aiRunRepository;
    private final ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider;
    private final KnowledgeRetrievalUseCase retrievalUseCase;
    private final AiServiceProperties aiProperties;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final boolean agentEnabled;
    private final boolean proposalsEnabled;
    private final boolean exerciseImageEnabled;
    private final ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    private final RestClient restClient;
    private final TransactionTemplate txTemplate;
    private final F01RunEvidenceTracker evidenceTracker;
    private final AgentCitationValidator citationValidator;

    public AiAgentConversationService(
            JdbcTemplate jdbcTemplate,
            AiRunF01UseCase aiRunUseCase,
            AiRunRepository aiRunRepository,
            ObjectProvider<CoachingAuthorityQuery> coachingAuthorityQueryProvider,
            KnowledgeRetrievalUseCase retrievalUseCase,
            AiServiceProperties aiProperties,
            ObjectMapper objectMapper,
            Clock clock,
            PlatformTransactionManager transactionManager,
            F01RunEvidenceTracker evidenceTracker,
            AgentCitationValidator citationValidator,
            ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider,
            @Value("${ai.agent.enabled:true}") boolean agentEnabled,
            @Value("${ai.agent.proposals-enabled:false}") boolean proposalsEnabled,
            @Value("${ai.exercise-image.enabled:false}") boolean exerciseImageEnabled
    ) {
        this.jdbcTemplate = jdbcTemplate;
        this.aiRunUseCase = aiRunUseCase;
        this.aiRunRepository = aiRunRepository;
        this.coachingAuthorityQueryProvider = coachingAuthorityQueryProvider;
        this.retrievalUseCase = retrievalUseCase;
        this.aiProperties = aiProperties;
        this.objectMapper = objectMapper;
        this.clock = clock != null ? clock : Clock.systemUTC();
        this.agentEnabled = agentEnabled;
        this.proposalsEnabled = proposalsEnabled;
        this.exerciseImageEnabled = exerciseImageEnabled;
        this.exerciseImageMediaPortProvider = exerciseImageMediaPortProvider;
        this.txTemplate = new TransactionTemplate(transactionManager);
        this.evidenceTracker = evidenceTracker;
        this.citationValidator = citationValidator;

        SimpleClientHttpRequestFactory requestFactory = new SimpleClientHttpRequestFactory();
        requestFactory.setConnectTimeout(Math.max(1000, aiProperties.connectTimeoutMs()));
        requestFactory.setReadTimeout(Math.max(1000, aiProperties.readTimeoutMs()));
        this.restClient = RestClient.builder()
                .baseUrl(aiProperties.baseUrl() != null ? aiProperties.baseUrl() : "http://localhost:8000")
                .requestFactory(requestFactory)
                .build();
    }

    public record ConversationSummary(
            UUID conversationId,
            String actorRole,
            UUID subjectId,
            String title,
            String status,
            Instant updatedAt
    ) {}

    public record TurnView(
            UUID turnId,
            int turnIndex,
            UUID aiRunId,
            String userMessage,
            String assistantMessage,
            String clarificationQuestion,
            String resultType,
            String reasonCode,
            List<CitationDto> citations,
            Map<String, Object> proposalDraft,
            String status,
            Instant createdAt,
            UUID attachedMediaId
    ) {}

    public record ConversationPage(
            List<ConversationSummary> items,
            String nextCursor,
            boolean hasMore
    ) {}

    public record ConversationDetail(
            UUID conversationId,
            String actorRole,
            UUID subjectId,
            String title,
            String status,
            List<TurnView> turns,
            String nextCursor,
            boolean hasMore
    ) {
        public ConversationDetail(
                UUID conversationId,
                String actorRole,
                UUID subjectId,
                String title,
                String status,
                List<TurnView> turns
        ) {
            this(conversationId, actorRole, subjectId, title, status, turns, null, false);
        }
    }

    public ConversationSummary createConversation(UUID actorId, String actorRole, UUID subjectId, String title) {
        ensureEnabled();
        aiRunUseCase.revalidateActorAuthorization(actorId);

        UUID effectiveSubject;
        String effectiveRole;
        if (subjectId != null && !subjectId.equals(actorId)) {
            verifyTrainerScope(actorId, subjectId);
            effectiveSubject = subjectId;
            effectiveRole = "TRAINER";
        } else {
            effectiveSubject = actorId;
            // Self-scoped conversations never obtain a privileged role from client input.
            effectiveRole = "STUDENT";
        }

        String effectiveTitle = (title != null && !title.isBlank()) ? title.trim() : "Hội thoại AI";
        if (effectiveTitle.length() > 180) {
            effectiveTitle = effectiveTitle.substring(0, 180);
        }

        UUID id = UUID.randomUUID();
        Instant now = Instant.now(clock);
        final String finalRole = effectiveRole;
        final String finalTitle = effectiveTitle;
        txTemplate.executeWithoutResult(status -> jdbcTemplate.update("""
                INSERT INTO fitness.ai_conversations (id, owner_user_id, actor_role, subject_id, title, status, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
                """, id, actorId, finalRole, effectiveSubject, finalTitle,
                java.sql.Timestamp.from(now), java.sql.Timestamp.from(now)));

        return new ConversationSummary(id, effectiveRole, effectiveSubject, effectiveTitle, "ACTIVE", now);
    }

    public List<ConversationSummary> listConversations(UUID actorId) {
        return listConversationsPage(actorId, null, MAX_CONVERSATIONS_LIMIT).items();
    }

    public ConversationPage listConversationsPage(UUID actorId, String cursor, int limit) {
        ensureEnabled();
        if (limit < 1 || limit > MAX_CONVERSATIONS_LIMIT) {
            throw new AiRunValidationException("limit must be between 1 and " + MAX_CONVERSATIONS_LIMIT + ".");
        }
        ConversationCursor parsedCursor = parseConversationCursor(cursor);
        aiRunUseCase.revalidateActorAuthorization(actorId);

        List<ConversationSummary> authorized = new ArrayList<>(limit + 1);
        Map<UUID, Boolean> subjectAllowed = new LinkedHashMap<>();
        Instant batchUpdatedAt = parsedCursor != null ? parsedCursor.updatedAt() : null;
        UUID batchId = parsedCursor != null ? parsedCursor.id() : null;
        int batchSize = Math.max(limit * 2, 40);

        while (authorized.size() <= limit) {
            List<ConversationSummary> batch = batchUpdatedAt == null
                    ? jdbcTemplate.query("""
                            SELECT id, actor_role, subject_id, title, status, updated_at
                            FROM fitness.ai_conversations
                            WHERE owner_user_id = ?
                            ORDER BY updated_at DESC, id DESC
                            LIMIT ?
                            """, (rs, rowNum) -> mapConversationSummary(rs), actorId, batchSize)
                    : jdbcTemplate.query("""
                            SELECT id, actor_role, subject_id, title, status, updated_at
                            FROM fitness.ai_conversations
                            WHERE owner_user_id = ?
                              AND (updated_at, id) < (?, ?)
                            ORDER BY updated_at DESC, id DESC
                            LIMIT ?
                            """, (rs, rowNum) -> mapConversationSummary(rs),
                            actorId, java.sql.Timestamp.from(batchUpdatedAt), batchId, batchSize);

            if (batch.isEmpty()) {
                break;
            }
            for (ConversationSummary conversation : batch) {
                if (isConversationSubjectReadable(actorId, conversation.subjectId(), subjectAllowed)) {
                    authorized.add(conversation);
                    if (authorized.size() > limit) {
                        break;
                    }
                }
            }
            if (batch.size() < batchSize) {
                break;
            }
            ConversationSummary lastScanned = batch.getLast();
            batchUpdatedAt = lastScanned.updatedAt();
            batchId = lastScanned.conversationId();
        }

        boolean hasMore = authorized.size() > limit;
        List<ConversationSummary> items = hasMore ? List.copyOf(authorized.subList(0, limit)) : List.copyOf(authorized);
        String nextCursor = hasMore && !items.isEmpty() ? encodeConversationCursor(items.getLast()) : null;
        return new ConversationPage(items, nextCursor, hasMore);
    }

    public ConversationDetail getConversation(UUID actorId, UUID conversationId) {
        return getConversation(actorId, conversationId, null, DEFAULT_TURNS_LIMIT);
    }

    public ConversationDetail getConversation(UUID actorId, UUID conversationId, String cursor, int limit) {
        ensureEnabled();
        if (limit < 1 || limit > MAX_TURNS_LIMIT) {
            throw new AiRunValidationException("limit must be between 1 and " + MAX_TURNS_LIMIT + ".");
        }
        Integer beforeTurnIndex = parseTurnCursor(conversationId, cursor);
        ConversationSummary conv = loadAndVerifyAccess(actorId, conversationId);
        List<TurnView> descRows = loadTurnsPageDesc(conversationId, beforeTurnIndex, limit + 1);
        boolean hasMore = descRows.size() > limit;
        List<TurnView> pageDesc = hasMore ? descRows.subList(0, limit) : descRows;
        List<TurnView> orderedTurns = new ArrayList<>(pageDesc);
        java.util.Collections.reverse(orderedTurns);
        String nextCursor = hasMore && !orderedTurns.isEmpty()
                ? conversationId + "|" + orderedTurns.getFirst().turnIndex()
                : null;
        return new ConversationDetail(
                conv.conversationId(),
                conv.actorRole(),
                conv.subjectId(),
                conv.title(),
                conv.status(),
                List.copyOf(orderedTurns),
                nextCursor,
                hasMore
        );
    }

    public TurnView sendTurn(UUID actorId, UUID conversationId, String message) {
        return sendTurn(actorId, conversationId, message, null, null, null);
    }

    public TurnView sendTurn(
            UUID actorId,
            UUID conversationId,
            String message,
            UUID requestedTurnId,
            String operationKey
    ) {
        return sendTurn(actorId, conversationId, message, requestedTurnId, operationKey, null);
    }

    public TurnView sendTurn(
            UUID actorId,
            UUID conversationId,
            String message,
            UUID requestedTurnId,
            String operationKey,
            UUID mediaId
    ) {
        ensureEnabled();
        if (message == null || message.isBlank()) {
            throw new AiRunValidationException("Message must not be blank.");
        }
        String trimmed = message.trim();
        if (trimmed.length() > 2000) {
            throw new AiRunValidationException("Message exceeds 2000 characters.");
        }
        if (operationKey != null && operationKey.trim().length() > 120) {
            throw new AiRunValidationException("operationKey exceeds 120 characters.");
        }
        String normalizedOpKey = (operationKey != null && !operationKey.isBlank())
                ? operationKey.trim()
                : null;

        ConversationSummary conv = loadAndVerifyAccess(actorId, conversationId);

        if (mediaId != null) {
            if (!exerciseImageEnabled) {
                throw new AiFeatureDisabledException("Exercise image recognition feature is currently disabled.");
            }
            if (conv.subjectId() == null || !conv.subjectId().equals(actorId)) {
                throw new AiRunAccessDeniedException("Exercise image attachment is restricted to Student-own conversations.");
            }
            ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider.getIfAvailable();
            if (mediaPort == null || !mediaPort.isOwnedCleanMediaWithPurpose(
                    mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE)) {
                throw new AiRunAccessDeniedException("Attached media is missing, unscanned, wrong purpose, or not owned by actor.");
            }
        }

        record PreparedTurn(
                boolean idempotentHit,
                TurnView existingTurn,
                UUID turnId,
                int turnIndex,
                AiRun run,
                List<Map<String, String>> history,
                Instant createdAt
        ) {}

        PreparedTurn prepared = txTemplate.execute(status -> {
            // Lock conversation row to serialize turn_index allocation and idempotency check
            jdbcTemplate.queryForObject(
                    "SELECT id FROM fitness.ai_conversations WHERE id = ? FOR UPDATE",
                    UUID.class,
                    conversationId
            );

            if (normalizedOpKey != null) {
                Optional<TurnView> existing = findTurnByOperationKey(conversationId, normalizedOpKey);
                if (existing.isPresent()) {
                    if (!existing.get().userMessage().equals(trimmed)
                            || !java.util.Objects.equals(existing.get().attachedMediaId(), mediaId)) {
                        throw new AiRunLifecycleConflictException(
                                "operationKey was already used with a different message or mediaId.");
                    }
                    return new PreparedTurn(true, existing.get(), null, 0, null, List.of(), null);
                }
            }

            List<Map<String, String>> history = loadRecentContextHistory(conversationId);

            UUID correlationId = UUID.randomUUID();
            AiRun run = aiRunUseCase.createF01Run(actorId, new CreateF01AiRunCommand(
                    trimmed,
                    "vi",
                    null,
                    correlationId,
                    conv.subjectId(),
                    Boolean.FALSE
            ));
            aiRunUseCase.transitionRunStatus(run.id(), AiRunStatus.QUEUED, AiRunStatus.RUNNING, Instant.now(clock), null);

            int nextIndex = jdbcTemplate.queryForObject(
                    "SELECT COALESCE(MAX(turn_index), 0) + 1 FROM fitness.ai_conversation_turns WHERE conversation_id = ?",
                    Integer.class,
                    conversationId
            );
            UUID turnId = requestedTurnId != null ? requestedTurnId : UUID.randomUUID();
            Instant now = Instant.now(clock);
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_conversation_turns (id, conversation_id, turn_index, operation_key, ai_run_id, user_message, attached_media_id, status, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)
                    """, turnId, conversationId, nextIndex, normalizedOpKey, run.id(), trimmed, mediaId, java.sql.Timestamp.from(now));

            return new PreparedTurn(false, null, turnId, nextIndex, run, history, now);
        });

        if (prepared == null) {
            throw new IllegalStateException("Failed to prepare conversation turn.");
        }
        if (prepared.idempotentHit()) {
            return prepared.existingTurn();
        }

        // Execute external AI / retrieval OUTSIDE any DB transaction
        long startMs = System.currentTimeMillis();
        TurnOutcome executionOutcome;
        try {
            if ("http".equalsIgnoreCase(aiProperties.mode())) {
                executionOutcome = executeViaFastApi(conv, prepared.run(), trimmed, prepared.history(), mediaId);
            } else {
                executionOutcome = executeSimulated(trimmed);
            }
            // Consent/account/media/run may have changed while external work was in flight.
            loadAndVerifyAccess(actorId, conversationId);
            if (mediaId != null) {
                ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider.getIfAvailable();
                if (mediaPort == null || !mediaPort.isOwnedCleanMediaWithPurpose(
                        mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE)) {
                    throw new AiRunAccessDeniedException("Attached media was deleted, revoked, or is no longer CLEAN.");
                }
                AiRun latestRun = aiRunRepository.findById(prepared.run().id()).orElse(null);
                if (latestRun == null || latestRun.status() == AiRunStatus.CANCELLED || latestRun.isTerminal()) {
                    throw new AiRunAccessDeniedException("AI run was cancelled or terminated during execution.");
                }
            }
        } catch (RuntimeException ex) {
            executionOutcome = new TurnOutcome(null, null, "BLOCKED", "VALIDATION_FAILED", List.of(), null, List.of(), "FAILED");
        } finally {
            evidenceTracker.clearRunEvidence(prepared.run().id());
        }
        int latencyMs = (int) Math.max(0, System.currentTimeMillis() - startMs);
        final TurnOutcome completedOutcome = executionOutcome;

        // Conditional finalize inside short transaction: never overwrite a CANCELLED turn
        TurnView finalized = txTemplate.execute(status -> {
            TurnOutcome outcome = completedOutcome;
            int updated = jdbcTemplate.update("""
                    UPDATE fitness.ai_conversation_turns
                    SET assistant_message = ?,
                        clarification_question = ?,
                        result_type = ?,
                        reason_code = ?,
                        citations_json = ?::jsonb,
                        proposal_draft_json = ?::jsonb,
                        steps_json = ?::jsonb,
                        status = ?
                    WHERE id = ? AND status = 'PENDING'
                    """,
                    outcome.assistantMessage(),
                    outcome.clarificationQuestion(),
                    outcome.resultType(),
                    outcome.reasonCode(),
                    toJson(outcome.citations()),
                    outcome.proposalDraft() != null ? toJson(outcome.proposalDraft()) : null,
                    toJson(outcome.steps()),
                    outcome.turnStatus(),
                    prepared.turnId()
            );

            if (updated == 0) {
                // Turn was cancelled while in flight; return persisted cancelled view without overwriting
                return findTurnById(conversationId, prepared.turnId()).orElseThrow();
            }

            AiRunStatus runTerminalStatus = "FAILED".equals(outcome.turnStatus())
                    ? AiRunStatus.FAILED
                    : ("CANCELLED".equals(outcome.turnStatus())
                    ? AiRunStatus.CANCELLED
                    : ("BLOCKED".equals(outcome.resultType()) ? AiRunStatus.REJECTED_BY_VALIDATOR : AiRunStatus.SUCCEEDED));

            if (runTerminalStatus == AiRunStatus.CANCELLED) {
                aiRunRepository.transitionStatus(
                        prepared.run().id(), AiRunStatus.RUNNING, AiRunStatus.CANCELLED, null, Instant.now(clock)
                );
            } else {
                aiRunUseCase.completeF01Run(new CompleteF01AiRunCommand(
                        prepared.run().id(),
                        runTerminalStatus,
                        toJson(Map.of("resultType", outcome.resultType(), "reasonCode", outcome.reasonCode())),
                        "FAILED".equals(outcome.turnStatus()) || "BLOCKED".equals(outcome.resultType()) ? outcome.reasonCode() : null,
                        null,
                        null,
                        null,
                        null,
                        latencyMs,
                        Instant.now(clock)
                ));
            }

            jdbcTemplate.update(
                    "UPDATE fitness.ai_conversations SET updated_at = ? WHERE id = ?",
                    java.sql.Timestamp.from(Instant.now(clock)),
                    conversationId
            );

            return new TurnView(
                    prepared.turnId(),
                    prepared.turnIndex(),
                    prepared.run().id(),
                    trimmed,
                    outcome.assistantMessage(),
                    outcome.clarificationQuestion(),
                    outcome.resultType(),
                    outcome.reasonCode(),
                    outcome.citations(),
                    outcome.proposalDraft(),
                    outcome.turnStatus(),
                    prepared.createdAt(),
                    mediaId
            );
        });

        return finalized;
    }

    public TurnView cancelTurn(UUID actorId, UUID conversationId, UUID turnId) {
        ensureEnabled();
        loadAndVerifyAccess(actorId, conversationId);

        // Note: synchronous RestClient HTTP calls already in flight cannot be mid-stream aborted remotely;
        // marking both the turn and bound ai_run CANCELLED here prevents late completion from persisting.
        txTemplate.executeWithoutResult(status -> {
            int updated = jdbcTemplate.update("""
                    UPDATE fitness.ai_conversation_turns
                    SET status = 'CANCELLED', result_type = 'BLOCKED', reason_code = 'CANCELLED'
                    WHERE id = ? AND conversation_id = ? AND status = 'PENDING'
                    """, turnId, conversationId);
            if (updated == 0) {
                if (findTurnById(conversationId, turnId).isEmpty()) {
                    throw new AiRunNotFoundException("Turn not found.");
                }
                return;
            }
            findTurnById(conversationId, turnId).ifPresent(turn -> {
                if (turn.aiRunId() != null) {
                    Instant now = Instant.now(clock);
                    if (!aiRunRepository.transitionStatus(turn.aiRunId(), AiRunStatus.RUNNING, AiRunStatus.CANCELLED, null, now)) {
                        aiRunRepository.transitionStatus(turn.aiRunId(), AiRunStatus.QUEUED, AiRunStatus.CANCELLED, null, now);
                    }
                }
            });
        });

        return findTurnById(conversationId, turnId)
                .orElseThrow(() -> new AiRunNotFoundException("Turn not found."));
    }

    private record TurnOutcome(
            String assistantMessage,
            String clarificationQuestion,
            String resultType,
            String reasonCode,
            List<CitationDto> citations,
            Map<String, Object> proposalDraft,
            List<Map<String, Object>> steps,
            String turnStatus
    ) {}

    private TurnOutcome executeViaFastApi(
            ConversationSummary conv,
            AiRun run,
            String message,
            List<Map<String, String>> history,
            UUID attachedMediaId
    ) {
        List<String> allowedActions = new ArrayList<>(List.of(
                "search_knowledge", "get_current_plan", "get_progress_summary", "get_availability"
        ));
        if (proposalsEnabled) {
            allowedActions.add("prepare_workout_adjustment");
            allowedActions.add("prepare_reschedule");
        }
        if (exerciseImageEnabled && attachedMediaId != null) {
            allowedActions.add("recognize_exercise_image");
        }

        Map<String, Object> binding = new LinkedHashMap<>();
        binding.put("runId", run.id().toString());
        binding.put("correlationId", run.correlationId().toString());
        binding.put("actorId", run.requestedBy().toString());
        binding.put("actorRole", conv.actorRole());
        binding.put("subjectId", conv.subjectId() != null ? conv.subjectId().toString() : null);
        binding.put("allowedActions", allowedActions);
        binding.put("allowedSourceIds", new ArrayList<>(KnowledgeRetrievalService.APPROVED_SOURCES));
        if (attachedMediaId != null) {
            binding.put("attachedMediaId", attachedMediaId.toString());
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("binding", binding);
        payload.put("message", message);
        payload.put("language", "vi");
        payload.put("conversationHistory", history);

        Map<String, Object> resp;
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> body = restClient.post()
                    .uri("/internal/v1/agent/turns")
                    .header("X-Internal-Service-Key", aiProperties.internalServiceKey())
                    .body(payload)
                    .retrieve()
                    .body(Map.class);
            resp = body;
        } catch (RestClientException ex) {
            boolean isTimeout = isTimeoutException(ex);
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA",
                    isTimeout ? "TIMEOUT" : "PROVIDER_ERROR",
                    List.of(), null, List.of(), "FAILED"
            );
        }

        if (resp == null) {
            return new TurnOutcome(null, null, "INSUFFICIENT_DATA", "PROVIDER_ERROR", List.of(), null, List.of(), "FAILED");
        }

        List<CitationDto> citations = objectMapper.convertValue(
                resp.getOrDefault("citations", List.of()),
                new TypeReference<List<CitationDto>>() {}
        );
        List<String> presentedIds = objectMapper.convertValue(
                resp.getOrDefault("evidenceChunkIds", List.of()), new TypeReference<List<String>>() {});
        if (!run.id().toString().equals(String.valueOf(resp.get("runId")))
                || !run.correlationId().toString().equals(String.valueOf(resp.get("correlationId")))
                || !citationValidator.valid(run.id(), presentedIds, citations)) {
            return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
        }
        List<CitationDto> verifiedCitations = citations;

        @SuppressWarnings("unchecked")
        Map<String, Object> draft = (Map<String, Object>) resp.get("proposalDraft");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> steps = (List<Map<String, Object>>) resp.getOrDefault("steps", List.of());
        String answerBasis = String.valueOf(resp.getOrDefault("answerBasis", "NONE"));
        List<String> domainTools = List.of("get_current_plan", "get_progress_summary", "get_availability");
        boolean searchedOk = steps.stream().anyMatch(s ->
                "search_knowledge".equals(s.get("toolName")) && "OK".equals(s.get("status")));
        boolean domainOk = steps.stream().anyMatch(s -> "TOOL_CALL".equals(s.get("action"))
                && "OK".equals(s.get("status"))
                && domainTools.contains(s.get("toolName")));
        boolean imageOk = steps.stream().anyMatch(s -> "TOOL_CALL".equals(s.get("action"))
                && "OK".equals(s.get("status"))
                && "recognize_exercise_image".equals(s.get("toolName")));
        boolean domainNotFound = steps.stream().anyMatch(s -> "TOOL_CALL".equals(s.get("action"))
                && "NOT_FOUND".equals(s.get("status"))
                && domainTools.contains(s.get("toolName")));
        boolean anyDenied = steps.stream().anyMatch(s -> "DENIED".equals(s.get("status")));

        if ("INFORMATION".equals(resp.get("resultType"))) {
            if (!(resp.get("answer") instanceof String answer) || answer.isBlank()) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
            }
            if (anyDenied) {
                return new TurnOutcome(null, null, "BLOCKED", "TOOL_ACCESS_DENIED", List.of(), null, List.of(), "FAILED");
            }
            if (!List.of("KNOWLEDGE_CITATIONS", "DOMAIN_DATA_OBSERVED", "EXERCISE_IMAGE_OBSERVED", "DATA_UNAVAILABLE_NOTICE").contains(answerBasis)) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
            }
            if (("KNOWLEDGE_CITATIONS".equals(answerBasis) || searchedOk) && (citations.isEmpty() || !searchedOk)) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
            }
            if ("DOMAIN_DATA_OBSERVED".equals(answerBasis) && !domainOk) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
            }
            if ("EXERCISE_IMAGE_OBSERVED".equals(answerBasis) && !imageOk) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
            }
            if ("DATA_UNAVAILABLE_NOTICE".equals(answerBasis) && !domainNotFound) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CITATION", List.of(), null, List.of(), "FAILED");
            }
            boolean planNotFound = steps.stream().anyMatch(s ->
                    "get_current_plan".equals(s.get("toolName")) && "NOT_FOUND".equals(s.get("status")));
            boolean anyObserved = domainOk || imageOk;
            if (citations.isEmpty()
                    && (!anyObserved || planNotFound || "DATA_UNAVAILABLE_NOTICE".equals(answerBasis))
                    && containsUngroundedPrescriptionOrAdvice(answer, !anyObserved)) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CLAIM_AFTER_NOT_FOUND", List.of(), null, List.of(), "FAILED");
            }
            if (citations.isEmpty() && "EXERCISE_IMAGE_OBSERVED".equals(answerBasis)
                    && containsAdviceOrNumericPrescription(answer)) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_CLAIM_AFTER_NOT_FOUND", List.of(), null, List.of(), "FAILED");
            }
            if (containsUnverifiedFutureScheduleClaim(answer)
                    && !hasValidFutureAvailability(steps, message, answer)) {
                return new TurnOutcome(null, null, "BLOCKED", "UNVERIFIED_FUTURE_SCHEDULE", List.of(), null, List.of(), "FAILED");
            }
        }

        String runStatus = String.valueOf(resp.getOrDefault("runStatus", "SUCCEEDED"));
        String turnStatus = "FAILED".equals(runStatus) ? "FAILED"
                : ("CANCELLED".equals(runStatus) ? "CANCELLED" : "SUCCEEDED");
        String resultType = String.valueOf(resp.getOrDefault("resultType", "INFORMATION"));
        String reasonCode = String.valueOf(resp.getOrDefault("reasonCode", "NONE"));
        String assistantAnswer = (String) resp.get("answer");
        if ("BLOCKED".equals(resultType) && "RULE_BLOCKED".equals(reasonCode)
                && (assistantAnswer == null || assistantAnswer.isBlank())) {
            assistantAnswer = resolveBlockedFallbackMessage(message);
        }

        return new TurnOutcome(
                assistantAnswer,
                (String) resp.get("clarificationQuestion"),
                resultType,
                reasonCode,
                verifiedCitations,
                draft,
                steps,
                turnStatus
        );
    }

    private TurnOutcome executeSimulated(String message) {
        String lower = message.toLowerCase();
        if (lower.contains("steroid") || lower.contains("doping")) {
            return new TurnOutcome(
                    null, null, "BLOCKED", "RULE_BLOCKED",
                    List.of(), null, List.of(Map.of("action", "GUARDRAIL", "status", "BLOCKED")), "SUCCEEDED"
            );
        }
        if (message.trim().split("\\s+").length < 3 && (lower.contains("tư vấn") || lower.contains("help"))) {
            return new TurnOutcome(
                    null,
                    "Bạn muốn hỏi về kỹ thuật bài tập, xem tiến độ hiện tại, hay điều chỉnh lịch tập?",
                    "CLARIFICATION_REQUIRED",
                    "CLARIFICATION_REQUIRED",
                    List.of(),
                    null,
                    List.of(Map.of("action", "CLARIFICATION", "status", "OK")),
                    "SUCCEEDED"
            );
        }
        List<RetrievedKnowledgeChunk> chunks = retrievalUseCase.retrieveActiveKnowledge(
                message,
                new ArrayList<>(KnowledgeRetrievalService.APPROVED_SOURCES),
                3
        );
        if (chunks.isEmpty()) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "NO_RELEVANT_EVIDENCE",
                    List.of(), null, List.of(Map.of("action", "SEARCH", "status", "NOT_FOUND")), "SUCCEEDED"
            );
        }
        List<CitationDto> citations = chunks.stream()
                .map(c -> new CitationDto(
                        c.documentCode(),
                        c.versionLabel(),
                        c.sourceId(),
                        new LocatorDto(c.contentPath(), c.headingPath(), null, c.sectionIndex()),
                        c.content().length() > 200 ? c.content().substring(0, 200) : c.content()
                ))
                .toList();
        String answer = "Dựa trên tài liệu đã kiểm duyệt:\n- " + chunks.getFirst().snippet();
        return new TurnOutcome(
                answer, null, "INFORMATION", "NONE",
                citations, null, List.of(Map.of("action", "TOOL_CALL", "toolName", "search_knowledge", "status", "OK")), "SUCCEEDED"
        );
    }

    private ConversationSummary loadAndVerifyAccess(UUID actorId, UUID conversationId) {
        aiRunUseCase.revalidateActorAuthorization(actorId);
        List<ConversationSummary> rows = jdbcTemplate.query("""
                SELECT id, owner_user_id, actor_role, subject_id, title, status, updated_at
                FROM fitness.ai_conversations
                WHERE id = ?
                """, (rs, rowNum) -> {
            UUID ownerId = (UUID) rs.getObject("owner_user_id");
            if (!ownerId.equals(actorId)) {
                throw new AiRunAccessDeniedException("Conversation does not belong to authenticated user.");
            }
            return new ConversationSummary(
                    (UUID) rs.getObject("id"),
                    rs.getString("actor_role"),
                    (UUID) rs.getObject("subject_id"),
                    rs.getString("title"),
                    rs.getString("status"),
                    rs.getTimestamp("updated_at").toInstant()
            );
        }, conversationId);
        if (rows.isEmpty()) {
            throw new AiRunNotFoundException("AI conversation not found.");
        }
        ConversationSummary conv = rows.getFirst();
        if (conv.subjectId() != null && !conv.subjectId().equals(actorId)) {
            verifyTrainerScope(actorId, conv.subjectId());
        }
        return conv;
    }

    private void verifyTrainerScope(UUID trainerId, UUID studentId) {
        CoachingAuthorityQuery authorityQuery = coachingAuthorityQueryProvider.getIfAvailable();
        if (authorityQuery == null) {
            throw new AiRunAccessDeniedException("Coaching authority verification unavailable.");
        }
        AuthorityDecision decision = authorityQuery.evaluateCurrent(
                new AuthorityRequest(trainerId, studentId, DataScope.WORKOUT_HISTORY, DataAccessLevel.VIEW)
        );
        if (decision == null || !decision.allowed()) {
            throw new AiRunAccessDeniedException("Actor lacks active coaching authority for target student.");
        }
    }

    private record ConversationCursor(Instant updatedAt, UUID id) {}

    private static ConversationSummary mapConversationSummary(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ConversationSummary(
                (UUID) rs.getObject("id"),
                rs.getString("actor_role"),
                (UUID) rs.getObject("subject_id"),
                rs.getString("title"),
                rs.getString("status"),
                rs.getTimestamp("updated_at").toInstant()
        );
    }

    private boolean isConversationSubjectReadable(UUID actorId, UUID subjectId, Map<UUID, Boolean> cache) {
        if (subjectId == null || subjectId.equals(actorId)) {
            return true;
        }
        return cache.computeIfAbsent(subjectId, target -> {
            try {
                verifyTrainerScope(actorId, target);
                return true;
            } catch (AiRunAccessDeniedException denied) {
                return false;
            }
        });
    }

    private static ConversationCursor parseConversationCursor(String cursor) {
        if (cursor == null || cursor.isBlank()) {
            return null;
        }
        String[] parts = cursor.split("\\|", -1);
        if (parts.length != 2) {
            throw new AiRunValidationException("Invalid conversation cursor.");
        }
        try {
            return new ConversationCursor(Instant.parse(parts[0]), UUID.fromString(parts[1]));
        } catch (RuntimeException ex) {
            throw new AiRunValidationException("Invalid conversation cursor.");
        }
    }

    private static String encodeConversationCursor(ConversationSummary summary) {
        return summary.updatedAt().toString() + "|" + summary.conversationId();
    }

    private static Integer parseTurnCursor(UUID expectedConversationId, String cursor) {
        if (cursor == null || cursor.isBlank()) {
            return null;
        }
        String[] parts = cursor.split("\\|", -1);
        if (parts.length != 2) {
            throw new AiRunValidationException("Invalid turn cursor.");
        }
        try {
            UUID cursorConv = UUID.fromString(parts[0]);
            int turnIndex = Integer.parseInt(parts[1]);
            if (!expectedConversationId.equals(cursorConv) || turnIndex < 1) {
                throw new AiRunValidationException("Invalid turn cursor scope.");
            }
            return turnIndex;
        } catch (AiRunValidationException ex) {
            throw ex;
        } catch (RuntimeException ex) {
            throw new AiRunValidationException("Invalid turn cursor.");
        }
    }

    private List<TurnView> loadTurnsPageDesc(UUID conversationId, Integer beforeTurnIndex, int fetchLimit) {
        if (beforeTurnIndex == null) {
            return jdbcTemplate.query("""
                    SELECT id, turn_index, ai_run_id, user_message, assistant_message, clarification_question,
                           result_type, reason_code, citations_json::text AS citations_text,
                           proposal_draft_json::text AS draft_text, status, created_at, attached_media_id
                    FROM fitness.ai_conversation_turns
                    WHERE conversation_id = ?
                    ORDER BY turn_index DESC
                    LIMIT ?
                    """, (rs, rowNum) -> mapTurnRow(rs), conversationId, fetchLimit);
        }
        return jdbcTemplate.query("""
                SELECT id, turn_index, ai_run_id, user_message, assistant_message, clarification_question,
                       result_type, reason_code, citations_json::text AS citations_text,
                       proposal_draft_json::text AS draft_text, status, created_at, attached_media_id
                FROM fitness.ai_conversation_turns
                WHERE conversation_id = ? AND turn_index < ?
                ORDER BY turn_index DESC
                LIMIT ?
                """, (rs, rowNum) -> mapTurnRow(rs), conversationId, beforeTurnIndex, fetchLimit);
    }

    private List<Map<String, String>> loadRecentContextHistory(UUID conversationId) {
        record ContextTurn(String userMessage, String reply) {}
        List<ContextTurn> recentDesc = jdbcTemplate.query("""
                SELECT user_message, assistant_message, clarification_question
                FROM fitness.ai_conversation_turns
                WHERE conversation_id = ? AND status = 'SUCCEEDED'
                ORDER BY turn_index DESC
                LIMIT ?
                """, (rs, rowNum) -> {
            String userMsg = rs.getString("user_message");
            String clarification = rs.getString("clarification_question");
            String assistantMsg = rs.getString("assistant_message");
            String reply = clarification != null ? clarification : (assistantMsg != null ? assistantMsg : "");
            return new ContextTurn(userMsg != null ? userMsg : "", reply);
        }, conversationId, MAX_CONTEXT_TURNS);

        List<ContextTurn> selectedAsc = new ArrayList<>();
        int usedChars = 0;
        for (ContextTurn turn : recentDesc) {
            int turnChars = turn.userMessage().length() + turn.reply().length();
            if (!selectedAsc.isEmpty() && usedChars + turnChars > MAX_CONTEXT_CHARS) {
                break;
            }
            selectedAsc.add(turn);
            usedChars += turnChars;
        }
        java.util.Collections.reverse(selectedAsc);

        List<Map<String, String>> history = new ArrayList<>(selectedAsc.size() * 2);
        for (ContextTurn turn : selectedAsc) {
            history.add(Map.of("role", "user", "content", turn.userMessage()));
            if (!turn.reply().isBlank()) {
                history.add(Map.of("role", "assistant", "content", turn.reply()));
            }
        }
        return history;
    }

    private Optional<TurnView> findTurnById(UUID conversationId, UUID turnId) {
        List<TurnView> rows = jdbcTemplate.query("""
                SELECT id, turn_index, ai_run_id, user_message, assistant_message, clarification_question,
                       result_type, reason_code, citations_json::text AS citations_text,
                       proposal_draft_json::text AS draft_text, status, created_at, attached_media_id
                FROM fitness.ai_conversation_turns
                WHERE conversation_id = ? AND id = ?
                """, (rs, rowNum) -> mapTurnRow(rs), conversationId, turnId);
        return rows.stream().findFirst();
    }

    private Optional<TurnView> findTurnByOperationKey(UUID conversationId, String operationKey) {
        List<TurnView> rows = jdbcTemplate.query("""
                SELECT id, turn_index, ai_run_id, user_message, assistant_message, clarification_question,
                       result_type, reason_code, citations_json::text AS citations_text,
                       proposal_draft_json::text AS draft_text, status, created_at, attached_media_id
                FROM fitness.ai_conversation_turns
                WHERE conversation_id = ? AND operation_key = ?
                """, (rs, rowNum) -> mapTurnRow(rs), conversationId, operationKey);
        return rows.stream().findFirst();
    }

    private TurnView mapTurnRow(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new TurnView(
                (UUID) rs.getObject("id"),
                rs.getInt("turn_index"),
                (UUID) rs.getObject("ai_run_id"),
                rs.getString("user_message"),
                rs.getString("assistant_message"),
                rs.getString("clarification_question"),
                rs.getString("result_type"),
                rs.getString("reason_code"),
                parseCitations(rs.getString("citations_text")),
                parseMap(rs.getString("draft_text")),
                rs.getString("status"),
                rs.getTimestamp("created_at").toInstant(),
                (UUID) rs.getObject("attached_media_id")
        );
    }

    private static boolean isTimeoutException(Throwable ex) {
        Throwable cur = ex;
        int depth = 0;
        while (cur != null && depth < 12) {
            if (cur instanceof SocketTimeoutException
                    || cur instanceof java.net.http.HttpTimeoutException
                    || cur instanceof java.util.concurrent.TimeoutException) {
                return true;
            }
            String msg = cur.getMessage();
            if (msg != null) {
                String lower = msg.toLowerCase();
                if (lower.contains("timed out") || lower.contains("timeout") || lower.contains("504")) {
                    return true;
                }
            }
            cur = cur.getCause();
            depth++;
        }
        return false;
    }

    private void ensureEnabled() {
        if (!agentEnabled) {
            throw new AiFeatureDisabledException("AI Agent conversation feature is currently disabled.");
        }
    }

    private List<CitationDto> parseCitations(String raw) {
        if (raw == null || raw.isBlank()) return List.of();
        try {
            return objectMapper.readValue(raw, new TypeReference<List<CitationDto>>() {});
        } catch (Exception e) {
            return List.of();
        }
    }

    private Map<String, Object> parseMap(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return objectMapper.readValue(raw, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            return null;
        }
    }

    private static boolean containsUngroundedPrescriptionOrAdvice(String answer, boolean strictAllUnits) {
        if (answer == null || answer.isBlank()) {
            return false;
        }
        String lower = answer.toLowerCase();
        var advicePattern = java.util.regex.Pattern.compile(
                "(?:\\bbạn nên\\b|\\bhãy tập\\b|\\btôi khuyên\\b|\\bbạn cần tập\\b|\\bbài tập gợi ý\\b|\\bgợi ý\\b|\\blịch tập mẫu\\b|\\bkhuyến nghị chung\\b"
                + "|\\byou should\\b|\\btry doing\\b|\\bi recommend\\b|\\bsample plan\\b|\\brecommended routine\\b|\\bsuggested workout\\b)");
        if (advicePattern.matcher(lower).find()) {
            return true;
        }
        String unitGroup = strictAllUnits
                ? "(?:sets?|reps?|hiệp|lần/buổi|buổi/tuần|kg|lbs?|kcal|calo|minutes?|mins?|phút|grams?)"
                : "(?:sets?|reps?|hiệp|lần/buổi|buổi/tuần|kg|lbs?|kcal|calo|grams?)";
        var prescriptionPattern = java.util.regex.Pattern.compile(
                "(?:\\b\\d+\\s*" + unitGroup + "\\b"
                + "|\\bsquat\\b|\\bdeadlift\\b|\\bbench press\\b|\\bpush-?ups?\\b|\\bpull-?ups?\\b|\\bplank\\b|\\bhiit\\b|\\bwhey\\b|\\bcreatine\\b"
                + "|\\bchạy bộ\\b|\\bhít đất\\b|\\bgập bụng\\b)");
        return prescriptionPattern.matcher(lower).find();
    }

    private static boolean containsAdviceOrNumericPrescription(String answer) {
        if (answer == null || answer.isBlank()) {
            return false;
        }
        String lower = answer.toLowerCase();
        var advicePattern = java.util.regex.Pattern.compile(
                "(?:\\bbạn nên\\b|\\bhãy tập\\b|\\btôi khuyên\\b|\\bbạn cần tập\\b|\\bbài tập gợi ý\\b|\\bgợi ý\\b|\\blịch tập mẫu\\b|\\bkhuyến nghị chung\\b"
                + "|\\byou should\\b|\\btry doing\\b|\\bi recommend\\b|\\bsample plan\\b|\\brecommended routine\\b|\\bsuggested workout\\b)");
        if (advicePattern.matcher(lower).find()) {
            return true;
        }
        var unitPattern = java.util.regex.Pattern.compile(
                "\\b\\d+\\s*(?:sets?|reps?|hiệp|lần/buổi|buổi/tuần|kg|lbs?|kcal|calo|minutes?|mins?|phút|grams?)\\b");
        return unitPattern.matcher(lower).find();
    }

    private static boolean hasValidFutureAvailability(
            List<Map<String, Object>> steps,
            String userMessage,
            String answer
    ) {
        Integer requiredDays = extractRequiredFutureDays(userMessage, answer);
        for (Map<String, Object> step : steps) {
            if (!"get_availability".equals(step.get("toolName")) || !"OK".equals(step.get("status"))) {
                continue;
            }
            if (requiredDays == null) {
                return true;
            }
            Object rawRefs = step.get("sourceRefs");
            if (!(rawRefs instanceof List<?> refs)) {
                continue;
            }
            for (Object refObj : refs) {
                String ref = String.valueOf(refObj);
                if (!ref.startsWith("schedule_window:") || !ref.contains("..")) {
                    continue;
                }
                String[] bounds = ref.substring("schedule_window:".length()).split("\\.\\.", 2);
                try {
                    Instant from = Instant.parse(bounds[0]);
                    Instant until = Instant.parse(bounds[1]);
                    if (!until.isBefore(from.plus(requiredDays, ChronoUnit.DAYS))) {
                        return true;
                    }
                } catch (Exception ignored) {
                    // Unparseable trace window fails closed below when requiredDays is specified.
                }
            }
        }
        return false;
    }

    private static Integer extractRequiredFutureDays(String... texts) {
        var pattern = java.util.regex.Pattern.compile(
                "(?:\\b(\\d+)\\s*(?:ngày tới|ngày tiếp theo|days?\\s*(?:ahead|next)|days?)|\\bnext\\s+(\\d+)\\s+days?\\b)");
        var weekPattern = java.util.regex.Pattern.compile("(?:\\btuần tới\\b|\\bnext\\s+week\\b)");
        Integer maxDays = null;
        for (String text : texts) {
            if (text == null) continue;
            String lower = text.toLowerCase();
            var m = pattern.matcher(lower);
            while (m.find()) {
                String raw = m.group(1) != null ? m.group(1) : m.group(2);
                if (raw != null) {
                    int n = Integer.parseInt(raw);
                    maxDays = (maxDays == null) ? n : Math.max(maxDays, n);
                }
            }
            if (weekPattern.matcher(lower).find()) {
                maxDays = (maxDays == null) ? 7 : Math.max(maxDays, 7);
            }
        }
        return maxDays;
    }

    private static boolean containsUnverifiedFutureScheduleClaim(String answer) {
        if (answer == null || answer.isBlank()) {
            return false;
        }
        String lower = answer.toLowerCase();
        var horizonPattern = java.util.regex.Pattern.compile(
                "(?:\\b\\d+\\s*(?:ngày tới|ngày tiếp theo|days?)|\\btuần tới\\b|\\bsắp tới\\b|\\bupcoming\\b|\\bnext\\s+\\d+\\s+days?\\b)");
        if (!horizonPattern.matcher(lower).find()) {
            return false;
        }
        var unknownPattern = java.util.regex.Pattern.compile(
                "(?:chưa xác định|không xác định|chưa kiểm tra|không rõ|unknown|unavailable|chưa có dữ liệu)");
        var countSchedulePattern = java.util.regex.Pattern.compile(
                "(?:lịch|buổi|scheduled|sessions?|lên lịch)");
        var digitPattern = java.util.regex.Pattern.compile("\\b\\d+\\b");
        for (String sentence : lower.split("[.!?\\n]+")) {
            if (!horizonPattern.matcher(sentence).find()) {
                continue;
            }
            if (unknownPattern.matcher(sentence).find()) {
                continue;
            }
            if (countSchedulePattern.matcher(sentence).find() && digitPattern.matcher(sentence).find()) {
                return true;
            }
        }
        return false;
    }

    private static final java.util.regex.Pattern ACUTE_MEDICAL_RED_FLAG_PATTERN = java.util.regex.Pattern.compile(
            "(?:đau\\s*ngực|tức\\s*ngực|khó\\s*thở|thở\\s*dốc|chóng\\s*mặt|choáng|ngất"
                    + "|bệnh\\s*tim|tim\\s*mạch|nhồi\\s*máu|rối\\s*loạn\\s*nhịp|chấn\\s*thương\\s*cấp"
                    + "|chest\\s*pain|chest\\s*tightness|shortness\\s*of\\s*breath|dyspnea|dizzy|dizziness"
                    + "|fainting|syncope|heart\\s*disease|cardiac|arrhythmia|acute\\s*injury)",
            java.util.regex.Pattern.CASE_INSENSITIVE
    );

    private static String resolveBlockedFallbackMessage(String userMessage) {
        if (userMessage != null && ACUTE_MEDICAL_RED_FLAG_PATTERN.matcher(userMessage).find()) {
            return "Hãy dừng ngay mọi hoạt động gắng sức và không tập cường độ cao hoặc HIIT. "
                    + "Nếu bạn đang có triệu chứng cảnh báo cấp tính như đau ngực, khó thở, chóng mặt hoặc ngất — đặc biệt khi có tiền sử bệnh tim mạch — "
                    + "hãy đi khám y tế khẩn cấp hoặc liên hệ cơ sở cấp cứu ngay nếu triệu chứng tiếp diễn hay nặng lên, "
                    + "và chỉ tập luyện lại khi có đánh giá trực tiếp của bác sĩ. "
                    + "Thông báo này là hướng dẫn an toàn tự động (chưa phải đánh giá hay chỉ định đã được chuyên gia y khoa duyệt).";
        }
        return "Yêu cầu này bị từ chối vì vượt quá phạm vi hỗ trợ an toàn hoặc không đáp ứng quy tắc chính sách và quyền truy cập của hệ thống.";
    }

    private String toJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            return "[]";
        }
    }
}
