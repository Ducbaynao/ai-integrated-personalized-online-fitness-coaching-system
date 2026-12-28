package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiFeatureDisabledException;
import com.fitnesscoaching.platform.common.exception.AiRunAccessDeniedException;
import com.fitnesscoaching.platform.common.exception.AccountUnavailableException;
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
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CoachingAuthorityQuery;
import com.fitnesscoaching.platform.modules.coaching.application.port.in.CurrentCoachingContextQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.CurrentUserQuery;
import com.fitnesscoaching.platform.modules.user.application.port.in.UserTimePreferencesQuery;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityDecision;
import com.fitnesscoaching.platform.modules.coaching.domain.CoachingSharing.AuthorityRequest;
import com.fitnesscoaching.platform.modules.coaching.domain.DataAccessLevel;
import com.fitnesscoaching.platform.modules.coaching.domain.DataScope;
import com.fitnesscoaching.platform.modules.content.application.port.in.KnowledgeRetrievalUseCase;
import com.fitnesscoaching.platform.modules.content.application.service.KnowledgeRetrievalService;
import com.fitnesscoaching.platform.modules.content.application.service.F01RunEvidenceTracker;
import com.fitnesscoaching.platform.modules.content.domain.RetrievedKnowledgeChunk;
import com.fitnesscoaching.platform.modules.media.application.port.in.ExerciseImageMediaPort;
import com.fitnesscoaching.platform.modules.measurement.application.port.in.InbodyReportCommandPort;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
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
import java.util.Set;
import java.util.UUID;

/**
 * Manages scoped AI Agent conversations, turn execution, history, idempotency, and cancellation.
 * Strictly isolated from Student-Trainer human chat and never holds DB transactions during HTTP I/O.
 */
@Service
public class AiAgentConversationService {
    @org.springframework.beans.factory.annotation.Autowired
    private InternalPilotAccess internalPilot = new InternalPilotAccess(false, "", null);

    @org.springframework.beans.factory.annotation.Autowired
    private PlannerWritePolicy plannerWrites;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlanGraph planGraph;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private PlanTurn planTurn;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private DialogueV6 dialogueV6;
    @org.springframework.beans.factory.annotation.Value("${ai.workflow.nutrition-meal-plan-enabled:false}")
    private boolean mealPlansEnabled;


    private static final int MAX_HISTORY_MESSAGES = 12;
    private static final int MAX_CONTEXT_TURNS = MAX_HISTORY_MESSAGES / 2;
    private static final int MAX_CONTEXT_CHARS = 8_000;
    public static final int DEFAULT_CONVERSATIONS_LIMIT = 20;
    public static final int MAX_CONVERSATIONS_LIMIT = 50;
    public static final int DEFAULT_TURNS_LIMIT = 30;
    public static final int MAX_TURNS_LIMIT = 50;
    // AgentTurnRequest and the InBody extractor accept at most 90s, even when
    // the shared HTTP client allows more time for long plan-generation jobs.
    private static final long MAX_AGENT_REQUEST_MS = 90_000L;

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
    private final boolean inbodyExtractEnabled;
    private final ObjectProvider<ExerciseImageMediaPort> exerciseImageMediaPortProvider;
    private final ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider;
    private final AgentTimeContextResolver timeContextResolver;
    private final AgentDateResolver dateResolver = new AgentDateResolver();
    private final AgentWorkflowRouter workflowRouter;
    private final ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider;
    private final ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider;
    private final ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider;
    private final ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider;
    private final ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider;
    private final ObjectProvider<InbodyExtractionValidatorService> inbodyValidatorProvider;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ObjectProvider<InbodyReportCommandPort> inbodyReportCommandPortProvider;
    private final java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.CompletableFuture<Void>> inFlightRecognitions =
            new java.util.concurrent.ConcurrentHashMap<>();
    private final RestClient restClient;
    private final TransactionTemplate txTemplate;
    private final F01RunEvidenceTracker evidenceTracker;
    private final AgentCitationValidator citationValidator;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ObjectProvider<WorkflowRangeContextBuilder> rangeContextBuilderProvider;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ObjectProvider<PlanRangeGenerationService> planRangeGenerationServiceProvider;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ObjectProvider<WorkflowNutritionContextBuilder> nutritionContextBuilderProvider;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ObjectProvider<NutritionMealPlanService> nutritionMealPlanServiceProvider;
    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private AgentWorkflowRouter springWorkflowRouter;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private HybridPlan hybridPlan;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private DraftInterpreter draftInterpreter;

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    private ContextShadow contextShadow;

    @org.springframework.beans.factory.annotation.Autowired(required=false)
    private ContextPreview contextPreview;

    @org.springframework.beans.factory.annotation.Autowired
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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider,
            ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider,
            ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider,
            ObjectProvider<InbodyExtractionValidatorService> inbodyValidatorProvider,
            @Value("${ai.agent.enabled:true}") boolean agentEnabled,
            @Value("${ai.agent.proposals-enabled:false}") boolean proposalsEnabled,
            @Value("${ai.exercise-image.enabled:false}") boolean exerciseImageEnabled,
            @Value("${ai.workflow.inbody-extract-enabled:false}") boolean inbodyExtractEnabled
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
        this.inbodyExtractEnabled = inbodyExtractEnabled;
        this.exerciseImageMediaPortProvider = exerciseImageMediaPortProvider;
        this.coachingContextQueryProvider = coachingContextQueryProvider;
        this.timeContextResolver = new AgentTimeContextResolver(this.clock, currentUserQueryProvider, timePreferencesQueryProvider);
        this.workflowRouter = new AgentWorkflowRouter(this.dateResolver, fallbackClassifierProvider, this.exerciseImageEnabled, this.inbodyExtractEnabled);
        this.workflowCommandServiceProvider = workflowCommandServiceProvider;
        this.recognitionContextServiceProvider = recognitionContextServiceProvider;
        this.catalogMatcherProvider = catalogMatcherProvider;
        this.workflowDraftServiceProvider = workflowDraftServiceProvider;
        this.planDayPatchServiceProvider = planDayPatchServiceProvider;
        this.inbodyValidatorProvider = inbodyValidatorProvider;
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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider,
            ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider,
            ObjectProvider<PlanDayPatchService> planDayPatchServiceProvider,
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                recognitionContextServiceProvider, catalogMatcherProvider, workflowDraftServiceProvider,
                planDayPatchServiceProvider, null, agentEnabled, proposalsEnabled, exerciseImageEnabled, false);
    }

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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider,
            ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider,
            ObjectProvider<ExerciseCatalogMatcherService> catalogMatcherProvider,
            ObjectProvider<AiWorkflowDraftService> workflowDraftServiceProvider,
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                recognitionContextServiceProvider, catalogMatcherProvider, workflowDraftServiceProvider, null,
                agentEnabled, proposalsEnabled, exerciseImageEnabled);
    }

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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider,
            ObjectProvider<ExerciseRecognitionContextService> recognitionContextServiceProvider,
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider,
                recognitionContextServiceProvider, null, null,
                agentEnabled, proposalsEnabled, exerciseImageEnabled);
    }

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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            ObjectProvider<WorkflowIntentFallbackClassifier> fallbackClassifierProvider,
            ObjectProvider<AiWorkflowCommandService> workflowCommandServiceProvider,
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, fallbackClassifierProvider, workflowCommandServiceProvider, null,
                agentEnabled, proposalsEnabled, exerciseImageEnabled);
    }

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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<UserTimePreferencesQuery> timePreferencesQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, timePreferencesQueryProvider,
                coachingContextQueryProvider, null, null, null, agentEnabled, proposalsEnabled, exerciseImageEnabled);
    }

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
            ObjectProvider<CurrentUserQuery> currentUserQueryProvider,
            ObjectProvider<CurrentCoachingContextQuery> coachingContextQueryProvider,
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, currentUserQueryProvider, null, coachingContextQueryProvider,
                agentEnabled, proposalsEnabled, exerciseImageEnabled);
    }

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
            boolean agentEnabled,
            boolean proposalsEnabled,
            boolean exerciseImageEnabled
    ) {
        this(jdbcTemplate, aiRunUseCase, aiRunRepository, coachingAuthorityQueryProvider, retrievalUseCase,
                aiProperties, objectMapper, clock, transactionManager, evidenceTracker, citationValidator,
                exerciseImageMediaPortProvider, null, null, agentEnabled, proposalsEnabled, exerciseImageEnabled);
    }

    public record ConversationSummary(
            UUID conversationId,
            String actorRole,
            UUID subjectId,
            String title,
            String status,
            Instant updatedAt,
            boolean pinned
    ) {
        public ConversationSummary(UUID conversationId, String actorRole, UUID subjectId, String title,
                                   String status, Instant updatedAt) {
            this(conversationId, actorRole, subjectId, title, status, updatedAt, false);
        }
    }

    public record AnswerFeedback(
            String rating,
            String reason
    ) {}

    public record WorkflowDraftSummary(
            UUID draftId,
            String draftType,
            int revision,
            String status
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
            UUID attachedMediaId,
            AgentTimeContext timeContext,
            WorkflowDraftSummary workflowDraftSummary,
            ExerciseRecognitionContextService.RecognitionSummary recognition,
            String provenance,
            AnswerFeedback feedback
    ) {
        public TurnView(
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
        ) {
            this(turnId, turnIndex, aiRunId, userMessage, assistantMessage, clarificationQuestion,
                    resultType, reasonCode, citations, proposalDraft, status, createdAt, attachedMediaId, null, null, null, null, null);
        }

        public TurnView(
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
                UUID attachedMediaId,
                AgentTimeContext timeContext
        ) {
            this(turnId, turnIndex, aiRunId, userMessage, assistantMessage, clarificationQuestion,
                    resultType, reasonCode, citations, proposalDraft, status, createdAt, attachedMediaId, timeContext, null, null, null, null);
        }

        public TurnView(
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
                UUID attachedMediaId,
                AgentTimeContext timeContext,
                WorkflowDraftSummary workflowDraftSummary
        ) {
            this(turnId, turnIndex, aiRunId, userMessage, assistantMessage, clarificationQuestion,
                    resultType, reasonCode, citations, proposalDraft, status, createdAt, attachedMediaId, timeContext, workflowDraftSummary, null, null, null);
        }
    }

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

        if (internalPilot.enabled()) {
            internalPilot.check(actorId, subjectId == null ? actorId : subjectId, "STUDENT",
                    resolveAuthoritativeCoachingMode(actorId));
        }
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
        boolean batchPinned = parsedCursor != null && parsedCursor.pinned();
        int batchSize = Math.max(limit * 2, 40);

        while (authorized.size() <= limit) {
            List<ConversationSummary> batch = batchUpdatedAt == null
                    ? jdbcTemplate.query("""
                            SELECT id, actor_role, subject_id, title, status, updated_at, pinned
                            FROM fitness.ai_conversations
                            WHERE owner_user_id = ? AND deleted_at IS NULL
                            ORDER BY pinned DESC, updated_at DESC, id DESC
                            LIMIT ?
                            """, (rs, rowNum) -> mapConversationSummary(rs), actorId, batchSize)
                    : jdbcTemplate.query("""
                            SELECT id, actor_role, subject_id, title, status, updated_at, pinned
                            FROM fitness.ai_conversations
                            WHERE owner_user_id = ? AND deleted_at IS NULL
                              AND (pinned, updated_at, id) < (?, ?, ?)
                            ORDER BY pinned DESC, updated_at DESC, id DESC
                            LIMIT ?
                            """, (rs, rowNum) -> mapConversationSummary(rs),
                            actorId, batchPinned, java.sql.Timestamp.from(batchUpdatedAt), batchId, batchSize);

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
            batchPinned = lastScanned.pinned();
        }

        boolean hasMore = authorized.size() > limit;
        List<ConversationSummary> items = hasMore ? List.copyOf(authorized.subList(0, limit)) : List.copyOf(authorized);
        String nextCursor = hasMore && !items.isEmpty() ? encodeConversationCursor(items.getLast()) : null;
        return new ConversationPage(items, nextCursor, hasMore);
    }

    private ConversationSummary lockHistoryItem(UUID actorId, UUID conversationId) {
        ensureEnabled();
        jdbcTemplate.query("""
                SELECT id FROM fitness.ai_conversations
                WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL FOR UPDATE
                """, (rs, i) -> rs.getObject(1), conversationId, actorId);
        return loadAndVerifyAccess(actorId, conversationId);
    }

    private void requireNoPendingTurns(UUID conversationId) {
        if (Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM fitness.ai_conversation_turns WHERE conversation_id = ? AND status = 'PENDING')
                """, Boolean.class, conversationId))) {
            throw new AiRunLifecycleConflictException("Conversation still has a pending turn.");
        }
    }

    public ConversationSummary updateHistory(UUID actorId, UUID conversationId, String title, Boolean pinned, Boolean archived) {
        if (title == null && pinned == null && archived == null) {
            throw new AiRunValidationException("Provide a title, pinned or archived value.");
        }
        String name = title == null ? null : title.strip();
        if (name != null && (name.isBlank() || name.codePointCount(0, name.length()) > 180
                || name.codePoints().anyMatch(Character::isISOControl))) {
            throw new AiRunValidationException("Use a single-line title of up to 180 characters.");
        }
        return txTemplate.execute(tx -> {
            ConversationSummary item = lockHistoryItem(actorId, conversationId);
            if (Boolean.TRUE.equals(archived)) requireNoPendingTurns(conversationId);
            String state = archived == null ? item.status() : (archived ? "ARCHIVED" : "ACTIVE");
            boolean pin = "ACTIVE".equals(state) && (pinned == null ? item.pinned() : pinned);
            return jdbcTemplate.queryForObject("""
                    UPDATE fitness.ai_conversations SET title = COALESCE(?, title), pinned = ?, status = ?
                    WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL
                    RETURNING id, actor_role, subject_id, title, status, updated_at, pinned
                    """, (rs, i) -> mapConversationSummary(rs), name, pin, state, conversationId, actorId);
        });
    }

    public void removeFromHistory(UUID actorId, UUID conversationId) {
        txTemplate.executeWithoutResult(tx -> {
            lockHistoryItem(actorId, conversationId);
            requireNoPendingTurns(conversationId);
            jdbcTemplate.update("""
                    UPDATE fitness.ai_conversations SET deleted_at = now(), pinned = false, status = 'ARCHIVED'
                    WHERE id = ? AND owner_user_id = ? AND deleted_at IS NULL
                    """, conversationId, actorId);
        });
    }

    public AnswerFeedback rateAnswer(UUID actorId, UUID conversationId, UUID turnId, AnswerFeedback feedback) {
        String rating = feedback.rating();
        String reason = feedback.reason() == null || feedback.reason().isBlank() ? null : feedback.reason().strip();
        if ((rating != null && !"UP".equals(rating) && !"DOWN".equals(rating))
                || (reason != null && (rating == null || reason.codePointCount(0, reason.length()) > 500
                || reason.indexOf(0) >= 0))) {
            throw new AiRunValidationException("Invalid rating or feedback reason.");
        }
        return txTemplate.execute(tx -> {
            lockHistoryItem(actorId, conversationId);
            int updated = jdbcTemplate.update("""
                    UPDATE fitness.ai_conversation_turns SET feedback_rating = ?, feedback_reason = ?
                    WHERE conversation_id = ? AND id = ? AND status = 'SUCCEEDED'
                    """, rating, reason, conversationId, turnId);
            if (updated != 1) throw new AiRunNotFoundException("Completed answer not found.");
            return new AnswerFeedback(rating, reason);
        });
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
        return sendTurn(actorId, conversationId, message, requestedTurnId, operationKey, mediaId, () -> {});
    }

    public TurnView sendTurn(
            UUID actorId, UUID conversationId, String message, UUID requestedTurnId,
            String operationKey, UUID mediaId, Runnable onPrepared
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
        if (internalPilot.enabled()) {
            internalPilot.check(actorId, conv.subjectId(), conv.actorRole(), resolveAuthoritativeCoachingMode(actorId));
            if (mediaId != null) {
                throw new AiRunAccessDeniedException("The internal Pilot accepts text only.");
            }
        }

        boolean isInbodyMedia = mediaId != null && (dialogueV6 == null
                ? AgentWorkflowRouter.isInbodyIntent(trimmed, true)
                : exerciseImageMediaPortProvider.getObject().isOwnedCleanMediaWithPurpose(
                        mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE));
        String expectedMediaPurpose = isInbodyMedia
                ? ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE
                : ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE;
        if (mediaId != null) {
            if (isInbodyMedia && !inbodyExtractEnabled) {
                throw new AiFeatureDisabledException("InBody image extraction feature is currently disabled.");
            }
            if (!isInbodyMedia && !exerciseImageEnabled) {
                throw new AiFeatureDisabledException("Exercise image recognition feature is currently disabled.");
            }
            if (conv.subjectId() == null || !conv.subjectId().equals(actorId)) {
                throw new AiRunAccessDeniedException("AI image attachment is restricted to Student-own conversations.");
            }
            ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider.getIfAvailable();
            if (mediaPort == null || !mediaPort.isOwnedCleanMediaWithPurpose(
                    mediaId, actorId, expectedMediaPurpose)) {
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
                Instant createdAt,
                AgentTimeContext timeContext,
                String coachingMode
        ) {}

        PreparedTurn prepared = txTemplate.execute(status -> {
            // Lock conversation row to serialize turn_index allocation and idempotency check
            UUID activeId = jdbcTemplate.queryForObject("""
                    SELECT CASE WHEN status = 'ACTIVE' AND deleted_at IS NULL THEN id END
                    FROM fitness.ai_conversations WHERE id = ? FOR UPDATE
                    """, UUID.class, conversationId);
            if (activeId == null) {
                throw new AiRunLifecycleConflictException("Restore the archived conversation before sending.");
            }

            if (normalizedOpKey != null) {
                Optional<TurnView> existing = findTurnByOperationKey(conversationId, normalizedOpKey);
                if (existing.isPresent()) {
                    if (!existing.get().userMessage().equals(trimmed)
                            || !java.util.Objects.equals(existing.get().attachedMediaId(), mediaId)) {
                        throw new AiRunLifecycleConflictException(
                                "operationKey was already used with a different message or mediaId.");
                    }
                    return new PreparedTurn(true, existing.get(), null, 0, null, List.of(), null, null, null);
                }
            }

            List<Map<String, String>> history = loadRecentContextHistory(conversationId);
            AgentTimeContext resolvedTimeContext = timeContextResolver.resolveForActor(actorId);
            String resolvedCoachingMode = resolveAuthoritativeCoachingMode(conv.subjectId());

            UUID correlationId = UUID.randomUUID();
            // Standalone F01 run metadata requires five characters. Preserve the original chat turn.
            AiRun run = aiRunUseCase.createF01Run(actorId, new CreateF01AiRunCommand(
                    trimmed.length() < 5 ? "Tin nhắn: " + trimmed : trimmed,
                    "vi",
                    null,
                    correlationId,
                    conv.subjectId(),
                    Boolean.FALSE
            ));
            aiRunUseCase.transitionRunStatus(run.id(), AiRunStatus.QUEUED, AiRunStatus.RUNNING, resolvedTimeContext.serverNow(), null);

            int nextIndex = jdbcTemplate.queryForObject(
                    "SELECT COALESCE(MAX(turn_index), 0) + 1 FROM fitness.ai_conversation_turns WHERE conversation_id = ?",
                    Integer.class,
                    conversationId
            );
            UUID turnId = requestedTurnId != null ? requestedTurnId : UUID.randomUUID();
            Instant now = resolvedTimeContext.frozenAt();
            String timeContextJson = serializeTimeContext(resolvedTimeContext);
            jdbcTemplate.update("""
                    INSERT INTO fitness.ai_conversation_turns (id, conversation_id, turn_index, operation_key, ai_run_id, user_message, attached_media_id, time_context_json, status, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), 'PENDING', ?)
                    """, turnId, conversationId, nextIndex, normalizedOpKey, run.id(), trimmed, mediaId, timeContextJson, java.sql.Timestamp.from(now));

            return new PreparedTurn(false, null, turnId, nextIndex, run, history, now, resolvedTimeContext, resolvedCoachingMode);
        });

        if (prepared == null) {
            throw new IllegalStateException("Failed to prepare conversation turn.");
        }
        if (prepared.idempotentHit()) {
            return prepared.existingTurn();
        }

        // Notify only after authorization and the PENDING insert have committed.
        // A detached client must never strand the turn in PENDING.
        try {
            onPrepared.run();
        } catch (RuntimeException ignored) {
            // The final result remains recoverable through conversation history.
        }

        // Execute external AI / retrieval OUTSIDE any DB transaction
        long startMs = System.currentTimeMillis();
        long turnStarted = System.nanoTime();
        long readMs = Math.max(1000L, aiProperties.readTimeoutMs());
        // Clamp all single-call turns to the configured timeout before dispatch.
        WorkflowRouterModels.WorkflowOperationBudget budget = new WorkflowRouterModels.WorkflowOperationBudget(
                5, 1, 8, 1, Math.max(readMs, Math.min(45_000L, 2 * readMs)), turnStarted);
        WorkflowRouterModels.WorkflowRoutingDecision routingDecision = null;
        TurnOutcome executionOutcome;
        ExerciseRecognitionContextService recognitionService = recognitionContextServiceProvider != null
                ? recognitionContextServiceProvider.getIfAvailable()
                : null;
        ExerciseCatalogMatcherService catalogMatcher = catalogMatcherProvider != null
                ? catalogMatcherProvider.getIfAvailable()
                : null;
        AiWorkflowDraftService workflowDraftService = workflowDraftServiceProvider != null
                ? workflowDraftServiceProvider.getIfAvailable()
                : null;
        UUID boundCoachingPeriodId = mediaId != null ? resolveAuthoritativeCoachingPeriodId(conv.subjectId()) : null;
        PendingPlan pendingWrite=null;
        boolean canRemember = planGraph != null && mediaId == null && workflowDraftService != null
                && actorId.equals(conv.subjectId()) && "STUDENT".equals(conv.actorRole())
                && ("SELF_DIRECTED".equals(prepared.coachingMode())
                    // The range builder treats a student with no coaching period as self-directed.
                    // An unavailable authority provider must not enable reusable memory.
                    || (prepared.coachingMode() == null && coachingContextQueryProvider != null
                        && coachingContextQueryProvider.getIfAvailable() != null
                        && coachingContextQueryProvider.getIfAvailable().findEffectiveContext(actorId, false).isEmpty()));
        PlanPreferenceMemory selectedPreference = null;
        final String[] ownFlightKey = new String[1];
        @SuppressWarnings("unchecked")
        final java.util.concurrent.CompletableFuture<Void>[] ownFlightRef = new java.util.concurrent.CompletableFuture[1];
        try {
            if (dialogueV6 != null) {
                // Exclusive path. No text classifier, legacy router or implicit re-dispatch in Spring.
                var ctx = new DialogueExecution(actorId, conv, prepared.turnId(), prepared.run().id(),
                        normalizedOpKey, prepared.timeContext(), budget, workflowDraftService, canRemember);
                var tool = ctx.decide(trimmed, prepared.turnIndex(), prepared.createdAt(),
                        mediaId == null ? "NONE" : isInbodyMedia ? "INBODY" : "EXERCISE");
                routingDecision = ctx.route(tool);
                selectedPreference = ctx.profile19!=null ? ctx.profile19 : tool.preference();
                executionOutcome = switch (tool.action()) {
                    case "KNOWLEDGE" -> executeViaFastApi(conv, prepared.run(), prepared.turnId(), trimmed,
                            prepared.history(), null, prepared.timeContext(), prepared.coachingMode(),
                            AgentResolvedPeriod.noDateExpression(), List.of(), budget, recognitionService);
                    case "EXERCISE" -> executeExerciseRecognitionWithCache(conv, prepared.run(), prepared.turnId(),
                            prepared.history(), prepared.timeContext(), prepared.coachingMode(), trimmed, mediaId,
                            boundCoachingPeriodId, "PROVIDER", false, budget, recognitionService, ownFlightKey, ownFlightRef);
                    case "INBODY" -> executeInbodyExtract(conv, prepared.run(), prepared.turnId(),
                            prepared.timeContext(), mediaId, normalizedOpKey, budget);
                    default -> ctx.execute(tool, trimmed);
                };
                pendingWrite = ctx.pendingWrite;
                executionOutcome = ctx.render(tool, executionOutcome);
            } else {
            var decision5 = mediaId == null ? planNextTurn(actorId, conv, prepared.turnIndex(), prepared.createdAt(),
                    prepared.run().id(), trimmed, prepared.timeContext(), canRemember, workflowDraftService, budget) : null;
            boolean delegated = decision5 != null && !"PASS".equals(decision5.action());
            boolean graphEdit = delegated && "EDIT".equals(decision5.action());
            if (decision5 != null && ("REMEMBER".equals(decision5.action()) && canRemember
                    || "FORGET".equals(decision5.action()))) {
                selectedPreference = decision5.preference();
            } else if (!delegated && (decision5 == null || "UNAVAILABLE".equals(decision5.reason()))) {
                selectedPreference = canRemember ? PlanPreferenceMemory.parse(trimmed) :
                v4Enabled && planGraph!=null && mediaId==null && actorId.equals(conv.subjectId()) && "STUDENT".equals(conv.actorRole())
                && PlanPreferenceMemory.FORGET.equals(PlanPreferenceMemory.parse(trimmed)) ? PlanPreferenceMemory.FORGET : null;
            }
            var preferenceCommand = selectedPreference;
            var edited = preferenceCommand==null && mediaId==null && v4Enabled && (!delegated || graphEdit)
                    ? handleV4(actorId,conv,prepared.run().id(),prepared.turnId(),normalizedOpKey,
                            trimmed,prepared.timeContext(),budget,workflowDraftService) : null;
            if (delegated && "ASK".equals(decision5.action())) {
                executionOutcome = new TurnOutcome(null, decision5.question(), "CLARIFICATION_REQUIRED",
                        "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } else if (edited!=null) {
                executionOutcome=edited;
            } else if (preferenceCommand != null) {
                executionOutcome = new TurnOutcome(preferenceCommand.acknowledgement(),null,
                        "INFORMATION","NONE",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
            } else {
            AgentWorkflowRouter activeRouter = springWorkflowRouter != null ? springWorkflowRouter : workflowRouter;
            var intent = mediaId==null ? PlanTurnBinding.intent(trimmed, prepared.timeContext(), dateResolver, decision5) : null;
            String draftQuestion = null;
            boolean privateMetrics = mediaId==null && DraftInterpreter.privateRequest(trimmed);
            boolean resolvedMealFollowUp = false;
            AgentWorkflowRouter.PlanContent addition = null;
            PendingPlan dialogue = null;
            PendingPlan task = null;
            if (intent!=null && !privateMetrics && workflowDraftService!=null && prepared.turnIndex()>1) {
                var open = loadOpenDraftIds(conversationId,actorId);
                if (open.size() <= 1) {
                    var pending = PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),
                            resolveAuthoritativeCoachingPeriodId(conv.subjectId()),prepared.createdAt());
                    if (open.isEmpty() || pending != null && pending.acceptsCalendarReply(intent,
                            workflowDraftService.getDraft(actorId,open.getFirst(),null).workflowType().name())) {
                        task = pending;
                        if (task!=null && !delegated) dialogue=task.transition(intent,mealPlansEnabled);
                    }
                }
            }
            String draftQuestionReason = "WF_AMBIGUOUS_DRAFT_TARGET";
            if (delegated && !graphEdit) {
                if (!mealPlansEnabled && ("MEALS".equals(decision5.scope()) || "BOTH".equals(decision5.scope()))) {
                    draftQuestion="Thực đơn đang tắt. Bạn muốn chỉ tạo lịch tập không?";
                } else if ("ADD".equals(decision5.action())) {
                    if (dateResolver.resolve(trimmed,prepared.timeContext()).status()!=AgentResolvedPeriod.Status.NO_DATE_EXPRESSION) {
                        draftQuestion="Bạn muốn dùng cùng khoảng ngày với bản nháp hay tạo kế hoạch riêng?";
                    } else {
                        resolvedMealFollowUp=true;
                        addition=AgentWorkflowRouter.PlanContent.valueOf(decision5.scope());
                    }
                } else {
                    dialogue=PlanTurnBinding.bind(decision5, intent, task);
                }
            }
            if (!delegated && !privateMetrics && intent!=null && workflowDraftService!=null && prepared.turnIndex()>1) {
                String text = intent.text().strip().toLowerCase(java.util.Locale.ROOT);
                boolean currentChoice = currentDraftChoice(text);
                boolean reminder = AgentWorkflowRouter.requestsCompanionMeals(text)
                        && dateResolver.resolve(text,prepared.timeContext()).status()==AgentResolvedPeriod.Status.NO_DATE_EXPRESSION;
                if (currentChoice || reminder) {
                    var candidates = loadOpenDraftIds(conversationId,actorId);
                    var draft = candidates.size()==1 ? workflowDraftService.getDraft(actorId,candidates.getFirst(),null) : null;
                    boolean workout = draft!=null && draft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                            && !draft.payload().containsKey("nutritionPlan");
                    boolean pendingMeals = workout && Boolean.TRUE.equals(draft.payload().get("combinedRequested"));
                    boolean answerToTarget = currentChoice && workout && Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                            SELECT EXISTS (SELECT 1 FROM fitness.ai_conversation_turns
                              WHERE conversation_id=? AND turn_index=? AND status='SUCCEEDED'
                              AND reason_code='WF_AMBIGUOUS_DRAFT_TARGET' AND clarification_question=?
                              AND created_at >= (SELECT created_at FROM fitness.ai_workflow_draft_revisions
                                  WHERE draft_id=? AND revision=?))
                            """,Boolean.class,conversationId,prepared.turnIndex()-1,DraftInterpreter.ASK.question(),
                            draft.draftId(),draft.revision()));
                    // Selecting the current draft supplies neither a goal nor an allergy declaration.
                    if (answerToTarget || pendingMeals && (reminder || currentChoice && explicitCurrentChoice(text))) {
                        resolvedMealFollowUp = true;
                        addition = AgentWorkflowRouter.PlanContent.MEALS;
                        if (pendingMeals && draft.clarification()!=null) {
                            String reason = String.valueOf(draft.clarification().get("reasonCode"));
                            // Never treat confirmation of the target as confirmation of a dietary fact.
                            if (currentChoice || text.matches("(?:tôi |mình )?(?:bảo |đã bảo )?(?:lên|tạo|lập) (?:cả )?thực đơn(?: cơ mà)?[.!]*")) {
                                if (Set.of("WF_MISSING_NUTRITION_TARGET","WF_UNKNOWN_ALLERGIES").contains(reason))
                                    draftQuestion=PlanQuestions.reminder(draft.payload(),reason);
                                if (draftQuestion!=null) draftQuestionReason=reason;
                            }
                        }
                    } else if (currentChoice && candidates.size()>1) draftQuestion="Bạn muốn tiếp tục với bản nháp nào?";
                }
            }
            if (!delegated && (decision5==null || budget.usedModelCalls()==0) && dialogue==null && !resolvedMealFollowUp && draftQuestion==null && !privateMetrics && intent!=null && workflowDraftService!=null && draftInterpreter!=null
                    && !ACUTE_MEDICAL_RED_FLAG_PATTERN.matcher(trimmed).find()
                    && draftInterpreter.eligible(intent,task) && budget.hasBudgetForModelCall(false)
                    && budget.remainingDeadlineMs()>=500 && hybridPlan==null) {
                var ids = loadOpenDraftIds(conversationId,actorId);
                var period = resolveAuthoritativeCoachingPeriodId(conv.subjectId());
                var pending = task;
                var draft = ids.size()==1 ? workflowDraftService.getDraft(actorId,ids.getFirst(),null) : null;
                String context = pending!=null ? "PENDING" : ids.isEmpty() ? "EMPTY" : draft==null ? "MULTIPLE"
                        : draft.payload().get("nutritionPlan") instanceof Map<?,?> ? "BOTH"
                        : switch(draft.workflowType()) {
                            case PLAN_RANGE_CREATE -> "WORKOUT";
                            case NUTRITION_MEAL_PLAN -> "MEALS";
                            default -> "MULTIPLE";
                        };
                boolean collecting=draft!=null && draft.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT
                        && draft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                        && !(draft.payload().get("days") instanceof Map<?,?> generated && !generated.isEmpty());
                if ("MULTIPLE".equals(context)) draftQuestion="Bạn muốn bổ sung vào giáo án nào?";
                else if ((draft==null || !MealPlanChatPreferences.reminder(intent.text()) && !PlanFacts.fullGymReply(intent.text()))
                        && (pending==null || !pending.awaitingIntent()) && (draft==null
                        || collecting && intent.action()!=PlanIntent.Action.CREATE
                            && PlanFacts.needsDetailInference(intent,draft.missingData())
                            && !MealPlanChatPreferences.isShortAllergyAnswer(trimmed)
                        || intent.action()!=PlanIntent.Action.CREATE && !intent.reply().relevant()
                        && (!MealPlanChatPreferences.isReply(trimmed) || "WORKOUT".equals(context)
                                && !Boolean.TRUE.equals(draft.payload().get("combinedRequested")))
                        && !MealPlanChatPreferences.isShortAllergyAnswer(trimmed)
                        && MealPlanChatPreferences.goal(trimmed)==null)) {
                    var proposal = draftInterpreter.propose(intent,context,pending,collecting,Math.min(6500,budget.remainingDeadlineMs()),budget);
                    var current = loadAndVerifyAccess(actorId,conversationId);
                    var latest = jdbcTemplate.queryForObject("select max(turn_index) from fitness.ai_conversation_turns where conversation_id=?",Integer.class,conversationId);
                    if (!conv.subjectId().equals(current.subjectId()) || !java.util.Objects.equals(latest,prepared.turnIndex())
                            || !java.util.Objects.equals(period,resolveAuthoritativeCoachingPeriodId(conv.subjectId()))
                            || !ids.equals(loadOpenDraftIds(conversationId,actorId))
                            || (draft!=null && !java.util.Objects.equals(draft.revision(),workflowDraftService.getDraft(actorId,ids.getFirst(),null).revision()))
                            || !java.util.Objects.equals(pending,PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),period,clock.instant()))) {
                        draftQuestion="Kế hoạch vừa thay đổi. Bạn muốn tiếp tục với bản mới nhất không?";
                    } else if (proposal.lane()!=null) {
                        intent=PlanFacts.enrich(intent,proposal.facts());
                        String chosen="CONTINUE".equals(proposal.lane()) ? null : proposal.lane();
                        if (!mealPlansEnabled && chosen!=null && !"WORKOUT".equals(chosen)) {
                            draftQuestion="Thực đơn đang tắt. Bạn muốn chỉ tạo lịch tập không?";
                        } else if (pending!=null) {
                            dialogue=pending.continueWith(trimmed,intent.reply(),chosen);
                        } else if (chosen!=null) {
                            var parsed=PendingPlan.update(null,trimmed,intent.reply()).withContent(chosen);
                            // Leave complex calendar expressions and explicit new-plan dates to the resolver.
                            if (intent.action()!=PlanIntent.Action.CREATE) {
                                dialogue=parsed;
                            } else if (intent.domain().name().equals(chosen) && parsed.duration()==null
                                    && parsed.start()==null && intent.reply().time().months()==null) {
                                dialogue=parsed;
                            }
                        }
                    } else if (collecting && !proposal.facts().isEmpty()) {
                        intent=PlanFacts.enrich(intent,proposal.facts());
                    } else if (proposal.addition()!=null) {
                        if (dateResolver.resolve(trimmed,prepared.timeContext()).status()!=AgentResolvedPeriod.Status.NO_DATE_EXPRESSION)
                            draftQuestion="Bạn muốn dùng cùng khoảng ngày với bản nháp hay tạo kế hoạch riêng?";
                        else addition=proposal.addition();
                    } else if (proposal.question()!=null) {
                        // An unavailable interpreter cannot erase explicit preferences from an answer.
                        if (pending!=null) dialogue=pending;
                        else if (intent.action()!=PlanIntent.Action.CREATE && !(collecting && intent.reply().relevant()))
                            draftQuestion=proposal.question();
                    }
                }
            }
            // Two sequential provider calls share one deadline anchored before routing.
            // Select it before any model call, without resetting usage on continuation.
            boolean dualGeneration = intent != null && workflowDraftService != null && mealPlansEnabled
                    && ((dialogue!=null && "BOTH".equals(dialogue.content())) || (intent.action() == PlanIntent.Action.CREATE && intent.domain() == AgentWorkflowRouter.PlanContent.BOTH)
                    || (prepared.turnIndex() > 1 && !intent.localEdit() && Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM fitness.ai_workflow_drafts d
                        JOIN fitness.ai_workflow_draft_revisions r ON r.draft_id=d.id AND r.revision=d.current_revision
                        WHERE d.conversation_id=? AND d.actor_id=? AND d.status='NEEDS_INPUT'
                          AND d.erased_at IS NULL AND (d.expires_at IS NULL OR d.expires_at>?)
                          AND r.payload_json->>'combinedRequested'='true')
                        """, Boolean.class, conversationId, actorId, java.sql.Timestamp.from(Instant.now(clock))))));
            if (!dualGeneration) budget.limitDeadline(turnStarted, readMs);
            String previewText=null;
            if(!delegated && contextPreview!=null && intent!=null && mediaId==null){
                var originalSubject=conv.subjectId();
                var originalPeriod=resolveAuthoritativeCoachingPeriodId(originalSubject);
                var originalPending=PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,originalSubject,originalPeriod,prepared.createdAt());
                var deadline=System.nanoTime()+java.time.Duration.ofSeconds(contextPreview.previewSeconds()).toNanos();
                previewText=contextPreview.reply(actorId,originalSubject,conversationId,prepared.turnIndex(),prepared.timeContext(),intent,trimmed,()->{
                    var current=loadAndVerifyAccess(actorId,conversationId);
                    return originalSubject.equals(current.subjectId()) && System.nanoTime()<deadline
                        && java.util.Objects.equals(originalPeriod,resolveAuthoritativeCoachingPeriodId(originalSubject))
                        && java.util.Objects.equals(originalPending,PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,originalSubject,originalPeriod,clock.instant()))
                        && aiRunRepository.findById(prepared.run().id()).filter(run->!run.isTerminal()).isPresent()
                        && java.util.Objects.equals(prepared.turnIndex(),jdbcTemplate.queryForObject(
                           "select max(turn_index) from fitness.ai_conversation_turns where conversation_id=?",Integer.class,conversationId));
                });
            }
            boolean observeContext=!delegated && previewText==null && contextShadow!=null && hybridPlan!=null && hybridPlan.mode==HybridPlan.Mode.SHADOW
                    && intent!=null && workflowDraftService!=null && prepared.timeContext()!=null;
            if (observeContext) {
                var parsed=intent;
                var expires=System.nanoTime()+java.time.Duration.ofSeconds(3).toNanos();
                Thread.startVirtualThread(()->{
                    try {
                        if(!conv.subjectId().equals(loadAndVerifyAccess(actorId,conversationId).subjectId())) return;
                        var period=resolveAuthoritativeCoachingPeriodId(conv.subjectId());
                        var ids=loadOpenDraftIds(conversationId,actorId);
                        var revisions=new java.util.HashMap<UUID,Object>();
                        for(var id:ids) revisions.put(id,workflowDraftService.getDraft(actorId,id,null).revision());
                        var pending=PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),period,prepared.createdAt());
                        var facts=new java.util.HashMap<String,List<String>>();
                        if(ids.size()==1){
                            var draft=workflowDraftService.getDraft(actorId,ids.getFirst(),null);
                            if(!java.util.Objects.equals(draft.revision(),revisions.get(ids.getFirst())))return;
                            if(draft.payload().get("preferences") instanceof Map<?,?> preferences){
                                Map.of("preferredDaysPerWeek","frequency","preferredSessionMinutes","minutes",
                                    "preferredTime","time","trainingLocation","location").forEach((name,key)->{
                                    Object value=preferences.get(name);
                                    if(value!=null && value.toString().matches("HOME|GYM|[0-9]{1,3}|[0-2][0-9]:[0-5][0-9]"))
                                        facts.put(key,List.of(value.toString()));
                                });
                            }
                        }
                        if(pending!=null){
                            if(pending.duration()!=null) facts.put("days",List.of(pending.duration().toString()));
                            if(pending.start()!=null) facts.put("start",List.of(pending.start().toString()));
                        }
                        var tc=prepared.timeContext();
                        var snapshot=new ContextShadow.Snapshot(trimmed,tc.localToday().toString(),tc.timezone(),
                                parsed.domain()==null?"UNKNOWN":parsed.domain().name(),parsed.action().name(),
                                parsed.scope().name(),pending==null?null:pending.waitingFor(),pending!=null,ids.size(),Map.copyOf(facts));
                        contextShadow.observe(snapshot,()->{
                            if(System.nanoTime()>=expires || !conv.subjectId().equals(loadAndVerifyAccess(actorId,conversationId).subjectId())
                                || !java.util.Objects.equals(period,resolveAuthoritativeCoachingPeriodId(conv.subjectId()))
                                || !ids.equals(loadOpenDraftIds(conversationId,actorId)))return false;
                            for(var id:ids) if(!java.util.Objects.equals(revisions.get(id),workflowDraftService.getDraft(actorId,id,null).revision()))return false;
                            if(!java.util.Objects.equals(pending,PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),period,clock.instant())))return false;
                            var latest=jdbcTemplate.queryForObject("select max(turn_index) from fitness.ai_conversation_turns where conversation_id=?",Integer.class,conversationId);
                            return java.util.Objects.equals(latest,prepared.turnIndex()) && System.nanoTime()<expires
                                && aiRunRepository.findById(prepared.run().id()).filter(run->!run.isTerminal()).isPresent();
                        });
                    } catch(RuntimeException ignored) {
                        // Observation fails closed. No exception text or request content in telemetry.
                    }
                });
            }
            String hybridQuestion=draftQuestion;
            boolean hybridCreate=false;
            if (!delegated && dialogue==null && !resolvedMealFollowUp && previewText==null && !observeContext && intent!=null && hybridPlan!=null && hybridPlan.mode!=HybridPlan.Mode.OFF && workflowDraftService!=null) {
                var ids=loadOpenDraftIds(conversationId,actorId);
                var period=resolveAuthoritativeCoachingPeriodId(conv.subjectId());
                var pending=PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),period,prepared.createdAt());
                var only=ids.size()==1 ? workflowDraftService.getDraft(actorId,ids.getFirst(),null) : null;
                Map<String,Object> confirmed=new java.util.LinkedHashMap<>();
                if(pending!=null) confirmed.putAll(pending.slots());
                if(only!=null && only.payload().get("preferences") instanceof Map<?,?> prefs)
                    prefs.forEach((k,v)->confirmed.put(k.toString(),v));
                var context=new HybridPlan.Context(ids.size(),pending!=null,
                    only!=null && "DRAFT_READY".equals(only.status().name()),
                    pending!=null?pending.content():only==null?"UNKNOWN":only.workflowType().name(),Map.copyOf(confirmed),pending==null?null:pending.waitingFor());
                long availableMs=budget.hasBudgetForModelCall(false)?budget.remainingDeadlineMs():0;
                if (hybridPlan.mode==HybridPlan.Mode.SHADOW) {
                    var snapshot=intent;
                    Thread.startVirtualThread(() -> hybridPlan.interpret(snapshot,context,availableMs,()->true));
                } else {
                    var decision=hybridPlan.interpret(intent,context,availableMs,()->{
                    loadAndVerifyAccess(actorId,conversationId);
                    var latest=aiRunRepository.findById(prepared.run().id()).orElse(null);
                    if(latest==null || latest.isTerminal())throw new AiRunAccessDeniedException("Run no longer active");
                    return java.util.Objects.equals(period,resolveAuthoritativeCoachingPeriodId(conv.subjectId()))
                        && ids.equals(loadOpenDraftIds(conversationId,actorId))
                        && java.util.Objects.equals(pending,PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),period,prepared.createdAt()))
                        && (only==null || java.util.Objects.equals(only.revision(),workflowDraftService.getDraft(actorId,ids.getFirst(),null).revision()));
                });

                    if(decision.called())budget.recordModelUsage(1,0,0,0,1,0,null,null,null);
                    intent=decision.intent();
                    hybridQuestion=decision.question();
                    hybridCreate=decision.candidate();
                }
            }
            String wording=intent==null ? trimmed : intent.text();
            boolean readOnly=intent!=null && intent.action()==PlanIntent.Action.READ;
            var input = intent==null || readOnly ? null : intent.reply();
            boolean ambiguous=dialogue==null && intent!=null && intent.action()==PlanIntent.Action.UNKNOWN && intent.clarification()!=null;
            boolean cancelPlan=wording.toLowerCase(java.util.Locale.ROOT).matches("huỷ|hủy(?: yêu cầu| giáo án này)?[.!]?");
            if(hybridQuestion!=null || privateMetrics) ambiguous=true;
            // An unbound reply cannot select a draft or start an unrelated knowledge lookup.
            if (input!=null && workflowDraftService!=null && !ambiguous && intent.action()==PlanIntent.Action.UNKNOWN
                    && !wording.endsWith("?") && (loadOpenDraftIds(conversationId,actorId).size()>1
                        || PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),
                            resolveAuthoritativeCoachingPeriodId(conv.subjectId()),prepared.createdAt())!=null)
                    && Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM fitness.ai_conversation_turns prior
                            JOIN fitness.ai_conversation_turns curr ON curr.conversation_id=prior.conversation_id
                                AND curr.turn_index=prior.turn_index+1
                            WHERE curr.id=? AND curr.conversation_id=? AND prior.status='SUCCEEDED'
                                AND prior.reason_code='WF_AMBIGUOUS_DRAFT_TARGET')
                        """, Boolean.class,prepared.turnId(),conversationId))) {
                ambiguous=true;
            }
            PendingPlan continuation=dialogue!=null ? dialogue : hybridCreate ? PendingPlan.update(null,wording,input) : null;
            if (!delegated && continuation==null && previewText==null && workflowDraftService!=null && input!=null && !ambiguous && intent.action()!=PlanIntent.Action.CREATE
                    && !trimmed.endsWith("?") && (input.relevant() || cancelPlan)
                    && !trimmed.toLowerCase(java.util.Locale.ROOT).matches(".*(?:inbody|phiếu|thêm bài|thực đơn|là gì).*")) {
                var old=PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),
                        resolveAuthoritativeCoachingPeriodId(conv.subjectId()),prepared.createdAt());
                if (old!=null) {
                    if (!intent.localEdit() && loadOpenDraftIds(conversationId,actorId).isEmpty()) continuation=PendingPlan.update(old,wording,input);
                    else ambiguous=true;
                }
            }
            // A description of weekly availability is evidence, not a command to add an exercise.
            if (workflowDraftService!=null && input!=null && previewText==null && !ambiguous
                    && continuation==null && intent.action()==PlanIntent.Action.CREATE
                    && intent.domain()!=AgentWorkflowRouter.PlanContent.MEALS
                    && loadOpenDraftIds(conversationId,actorId).isEmpty()) {
                var prior=PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),
                        resolveAuthoritativeCoachingPeriodId(conv.subjectId()),prepared.createdAt());
                if (prior!=null && prior.awaitingIntent()) {
                    continuation=PendingPlan.update(prior.withContent(intent.domain().name()),wording,input);
                }
            }
            var choice = AgentWorkflowRouter.scopeChoice(wording);
            boolean workoutChoice = choice.orElse(null) == AgentWorkflowRouter.PlanContent.WORKOUT;
            boolean bothChoice = mealPlansEnabled && choice.orElse(null) == AgentWorkflowRouter.PlanContent.BOTH;
            if ((workoutChoice || bothChoice) && input!=null && !readOnly && !ambiguous && continuation==null
                    && loadOpenDraftIds(conversationId,actorId).isEmpty()) {
                var prior=PendingPlan.load(jdbcTemplate,objectMapper,actorId,conversationId,conv.subjectId(),
                        resolveAuthoritativeCoachingPeriodId(conv.subjectId()),prepared.createdAt());
                if (prior!=null && "SCOPE".equals(prior.content())) continuation=PendingPlan.update(prior,wording,input);
            }
            if (continuation!=null && mealPlansEnabled && "SCOPE".equals(continuation.content())
                    && bothChoice)
                continuation=new PendingPlan("BOTH",continuation.duration(),continuation.start(),continuation.slots(),
                        continuation.waitingFor(),false);
            if (continuation!=null && workoutChoice && "SCOPE".equals(continuation.content()))
                continuation=new PendingPlan("WORKOUT",continuation.duration(),continuation.start(),continuation.slots(),
                        continuation.waitingFor(),false);
            if (continuation!=null && continuation.cancelled()) pendingWrite=continuation;
            TurnOutcome continuedDraftOutcome = privateMetrics
                    ? new TurnOutcome("Mình không thể truy vấn số đo của người khác. Học viên có thể chủ động chia sẻ qua tin nhắn.",null,
                        "BLOCKED","RULE_BLOCKED",List.of(),null,buildRouterSteps(budget),"SUCCEEDED")
                    : previewText!=null
                    ? new TurnOutcome(previewText,null,"INFORMATION","NONE",List.of(),null,buildRouterSteps(budget),"SUCCEEDED")
                    : ambiguous ? new TurnOutcome(null,hybridQuestion!=null?hybridQuestion:intent.clarification()!=null?intent.clarification():"Bạn muốn tiếp tục yêu cầu hay giáo án đang có?",
                    "CLARIFICATION_REQUIRED",draftQuestionReason,List.of(),null,buildRouterSteps(budget),"SUCCEEDED")
                    : continuation!=null && continuation.cancelled()
                    ? new TurnOutcome("Đã hủy yêu cầu.",null,"INFORMATION","NONE",List.of(),null,buildRouterSteps(budget),"SUCCEEDED")
                    : (mediaId == null && !readOnly && continuation==null)
                    ? tryContinuePendingDraftFromChat(
                            actorId, conv, prepared.turnId(), prepared.timeContext(),
                            intent, normalizedOpKey, budget, workflowDraftService, prepared.run().id(), addition)
                    : null;
            // A graph-directed update must never fall through to a new full-plan generation.
            if (delegated && continuedDraftOutcome==null && continuation==null) {
                continuedDraftOutcome = new TurnOutcome(null,
                        "Mình chưa xác định được phần cần chỉnh. Bạn muốn sửa ngày, buổi hoặc bữa nào? Bản nháp vẫn giữ nguyên.",
                        "CLARIFICATION_REQUIRED","WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
            }
            if (continuedDraftOutcome==null && input!=null && workflowDraftService!=null
                    && (continuation!=null && continuation.awaitingIntent()
                        || continuation==null && intent.action()==PlanIntent.Action.UPDATE
                        && input.values().containsKey("preferredDaysPerWeek")
                        && !intent.localEdit() && !wording.endsWith("?")
                        && loadOpenDraftIds(conversationId,actorId).isEmpty())) {
                String question="Bạn muốn tạo giáo án mới hay chỉnh lịch đang có?";
                var plan=continuation!=null ? continuation : PendingPlan.update(null,wording,input);
                pendingWrite=new PendingPlan(PendingPlan.INTENT,plan.duration(),plan.start(),plan.slots(),question,false);
                continuedDraftOutcome=new TurnOutcome(null,question,"CLARIFICATION_REQUIRED","WF_CONTEXT_NEEDS_INPUT",
                        List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
            }
            boolean scopePending=continuation!=null && "SCOPE".equals(continuation.content());
            if (continuedDraftOutcome==null && workflowDraftService!=null && input!=null && (scopePending ||
                    intent.action()==PlanIntent.Action.CREATE && intent.domain()==AgentWorkflowRouter.PlanContent.BOTH)
                    && plannerWrites.range()) {
                boolean foodEnabled=mealPlansEnabled;
                if (scopePending || !foodEnabled || continuation==null && !wording.matches(".*(?:tập và ăn|ăn uống|bữa ăn|thực đơn|dinh dưỡng).*")) {
                    String question=foodEnabled ? "Bạn muốn chỉ tập hay tập kèm thực đơn?"
                            : "Thực đơn đang tắt. Bạn muốn chỉ tập không? Chọn “Chỉ tập” để tiếp tục.";
                    var plan=continuation!=null ? continuation : PendingPlan.update(null,wording,input);
                    pendingWrite=new PendingPlan("SCOPE",plan.duration(),plan.start(),plan.slots(),question,false);
                    continuedDraftOutcome=new TurnOutcome(null,question,"CLARIFICATION_REQUIRED","WF_PLAN_SCOPE",
                            List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
                }
            }
            if (continuedDraftOutcome != null) {
                executionOutcome = continuedDraftOutcome;
                routingDecision = new WorkflowRouterModels.WorkflowRoutingDecision(
                        WorkflowRouterModels.WorkflowRoute.DRAFT_COMMAND, null,
                        WorkflowRouterModels.ResolutionMethod.CODE,
                        WorkflowRouterModels.WorkflowCapabilityStatus.SUPPORTED,
                        prepared.timeContext() != null ? AgentResolvedPeriod.noDateExpression() : null,
                        null,
                        continuedDraftOutcome.existingDraftSummary() != null
                                ? continuedDraftOutcome.existingDraftSummary().draftId() : null,
                        continuedDraftOutcome.existingDraftSummary() != null
                                ? continuedDraftOutcome.existingDraftSummary().revision() : null,
                        continuedDraftOutcome.reasonCode(),
                        continuedDraftOutcome.assistantMessage(),
                        continuedDraftOutcome.clarificationQuestion(),
                        WorkflowRouterModels.WorkflowStepMetric.codeStep(
                                1, WorkflowRouterModels.WorkflowRoute.DRAFT_COMMAND,
                                WorkflowRouterModels.ResolutionMethod.CODE, 0L, "OK",
                                continuedDraftOutcome.reasonCode())
                );
            } else {
            routingDecision = continuation!=null ? AgentWorkflowRouter.resumePlan(continuation,prepared.timeContext()) : activeRouter.route(
                    wording, mediaId != null, prepared.timeContext(), budget,
                    () -> loadOpenDraftIds(conversationId, actorId));
            budget.addStep(routingDecision.stepMetric());
            // A classifier call can outlive consent. Re-check before any downstream retrieval.
            if (routingDecision.resolutionMethod() == WorkflowRouterModels.ResolutionMethod.LLM) {
                loadAndVerifyAccess(actorId, conversationId);
            }
            org.slf4j.LoggerFactory.getLogger(AiAgentConversationService.class).info(
                    "stage=ROUTE route={} method={} reason={} durationDays={} correlationId={} turnIndex={} dateStatus={}",
                    routingDecision.route(), routingDecision.resolutionMethod(), routingDecision.reasonCode(),
                    routingDecision.resolvedPeriod() == null ? null : routingDecision.resolvedPeriod().totalDays(),
                    prepared.run().correlationId(), prepared.turnIndex(),
                    routingDecision.resolvedPeriod() == null ? null : routingDecision.resolvedPeriod().status());

            ExerciseRecognitionContextService.ReferenceResolution refResolution =
                    (mediaId == null && recognitionService != null && recognitionService.isExerciseReferencePhrase(trimmed))
                            ? recognitionService.resolveExerciseReference(actorId, conv.subjectId(), conversationId, trimmed)
                            : null;

            String localReply = mediaId == null && routingDecision.route() == WorkflowRouterModels.WorkflowRoute.KNOWLEDGE_QUERY
                    ? localTextReply(trimmed) : null;
            if (routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.FEATURE_DISABLED) {
                executionOutcome = new TurnOutcome(
                        routingDecision.message(), null, "BLOCKED", routingDecision.reasonCode(),
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } else if (localReply != null) {
                executionOutcome = new TurnOutcome(localReply, null, "INFORMATION", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } else if (refResolution != null
                    && refResolution.status() != ExerciseRecognitionContextService.ReferenceResolutionStatus.NOT_REFERENCED
                    && refResolution.status() != ExerciseRecognitionContextService.ReferenceResolutionStatus.RESOLVED) {
                if (refResolution.status() == ExerciseRecognitionContextService.ReferenceResolutionStatus.AMBIGUOUS
                        && routingDecision.route() == WorkflowRouterModels.WorkflowRoute.PLAN_DAY_PATCH
                        && catalogMatcher != null
                        && planDayPatchServiceProvider != null && planDayPatchServiceProvider.getIfAvailable() != null
                        && workflowDraftService != null) {
                    executionOutcome = buildAmbiguousRecognizedExerciseDraft(
                            conv, prepared.turnId(), prepared.run().id(), prepared.timeContext(),
                            routingDecision, refResolution, normalizedOpKey, budget);
                } else {
                    executionOutcome = new TurnOutcome(
                            null, refResolution.clarificationQuestion(), "CLARIFICATION_REQUIRED",
                            refResolution.reasonCode(), List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
                }
            } else if (routingDecision.route() == WorkflowRouterModels.WorkflowRoute.PLAN_DAY_PATCH
                    && catalogMatcher != null
                    && (refResolution == null || refResolution.status() == ExerciseRecognitionContextService.ReferenceResolutionStatus.RESOLVED)) {
                ExerciseRecognitionContextService.RecognitionSummary resolvedRec =
                        refResolution != null ? refResolution.resolved() : null;
                executionOutcome = executePlanDayPatchMatch(
                        actorId, conv, prepared.turnId(), prepared.run().id(), prepared.timeContext(), prepared.coachingMode(),
                        routingDecision, resolvedRec, trimmed, normalizedOpKey, budget, catalogMatcher);
            } else if (routingDecision.route() == WorkflowRouterModels.WorkflowRoute.NEEDS_CLARIFICATION
                    && routingDecision.secondaryRoute() == WorkflowRouterModels.WorkflowRoute.PLAN_DAY_PATCH
                    && "MISSING_TARGET_DATE".equals(routingDecision.reasonCode())
                    && catalogMatcher != null
                    && planDayPatchServiceProvider != null && planDayPatchServiceProvider.getIfAvailable() != null
                    && workflowDraftService != null) {
                ExerciseRecognitionContextService.RecognitionSummary resolvedRec =
                        refResolution != null ? refResolution.resolved() : null;
                executionOutcome = buildPlanDayPatchMissingDateDraft(
                        conv, prepared.turnId(), prepared.run().id(), prepared.timeContext(),
                        resolvedRec, trimmed, normalizedOpKey, budget, catalogMatcher);
            } else if (refResolution != null
                    && refResolution.status() == ExerciseRecognitionContextService.ReferenceResolutionStatus.RESOLVED
                    && routingDecision.route() == WorkflowRouterModels.WorkflowRoute.PLAN_DAY_PATCH
                    && routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.NOT_IMPLEMENTED) {
                ExerciseRecognitionContextService.RecognitionSummary resolvedRec = refResolution.resolved();
                executionOutcome = new TurnOutcome(
                        routingDecision.message() + " Bài tập tham chiếu: " + resolvedRec.predictedLabel() + ".",
                        null, "INSUFFICIENT_DATA", routingDecision.reasonCode(),
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", resolvedRec);
            } else if (refResolution != null
                    && refResolution.status() == ExerciseRecognitionContextService.ReferenceResolutionStatus.RESOLVED
                    && routingDecision.route() == WorkflowRouterModels.WorkflowRoute.EXERCISE_IDENTIFY) {
                ExerciseRecognitionContextService.RecognitionSummary resolvedRec = refResolution.resolved();
                executionOutcome = new TurnOutcome(
                        "Bài tập đã nhận diện trong hội thoại là: " + resolvedRec.predictedLabel()
                                + " (" + resolvedRec.observedExercise() + ").",
                        null, "INFORMATION", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", resolvedRec);
            } else if (routingDecision.route() == WorkflowRouterModels.WorkflowRoute.NEEDS_CLARIFICATION
                    || routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.NEEDS_USER_DATA) {
                if (workflowDraftService!=null && input!=null && routingDecision.secondaryRoute()==WorkflowRouterModels.WorkflowRoute.PLAN_RANGE_CREATE) {
                    pendingWrite=continuation!=null ? continuation : PendingPlan.update(null,wording,input);
                    if (planGraph != null && pendingWrite.duration() == null && input.question() == null
                            && Set.of("BOTH", "WORKOUT", "MEALS").contains(pendingWrite.content())) {
                        var question = planGraph.duration(actorId, conv.subjectId(),
                                resolveAuthoritativeCoachingPeriodId(conv.subjectId()), prepared.turnId(),
                                normalizedOpKey, pendingWrite.content());
                        pendingWrite = new PendingPlan(pendingWrite.content(), null, pendingWrite.start(),
                                pendingWrite.slots(), question, false);
                    }
                }
                executionOutcome = new TurnOutcome(
                        null,
                        pendingWrite!=null && pendingWrite.waitingFor()!=null ? pendingWrite.waitingFor() :
                        routingDecision.clarificationQuestion() != null
                                ? routingDecision.clarificationQuestion()
                                : routingDecision.message(),
                        "CLARIFICATION_REQUIRED",
                        routingDecision.reasonCode(),
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } else if (routingDecision.route() == WorkflowRouterModels.WorkflowRoute.DRAFT_COMMAND) {
                executionOutcome = executeCodeOnlyDraftCommand(
                        actorId, prepared.turnId(), normalizedOpKey, routingDecision, budget);
            } else if (routingDecision.route() == WorkflowRouterModels.WorkflowRoute.PLAN_RANGE_CREATE
                    && workflowDraftService != null
                    && routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.NOT_IMPLEMENTED) {
                boolean both = continuation != null ? "BOTH".equals(continuation.content()) :
                        intent.domain() == AgentWorkflowRouter.PlanContent.BOTH;
                var slots = continuation != null ? continuation.slots() : input.values();
                var joint = new JointGeneration();
                if (canRemember && (!slots.containsKey("preferredDaysPerWeek")
                        || !slots.containsKey("preferredSessionMinutes"))
                        && loadOpenDraftIds(conversationId,actorId).isEmpty()) {
                    var preference = PlanPreferenceMemory.load(jdbcTemplate, actorId,
                            resolveAuthoritativeCoachingPeriodId(actorId), prepared.createdAt());
                    if (preference != null) {
                        var filled = preference.supply(slots);
                        joint.remembered.addAll(filled.keySet());
                        joint.remembered.removeAll(slots.keySet());
                        slots = filled;
                    }
                }
                executionOutcome = executePlanRangeContextPreparation(
                        actorId, conv, prepared.turnId(), prepared.run().id(),
                        prepared.timeContext(), routingDecision, normalizedOpKey, budget, slots, both, joint);
                if (both && executionOutcome.pendingDraftCommand() != null) {
                    var training = executionOutcome.pendingDraftCommand();
                    var food = joint.meals != null ? joint.meals
                            : training.initialStatus() == AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                            ? executeNutritionMealPlan(actorId, conv, prepared.turnId(), prepared.run().id(),
                                    prepared.timeContext(), routingDecision, normalizedOpKey, budget, Map.of(),
                                    planGraph != null ? slots : continuation==null ? Map.of() : continuation.slots(),
                                    true, prepared.turnId(), 0) : null;
                    if (food != null && "BLOCKED".equals(food.resultType())) executionOutcome = food;
                    else executionOutcome = combinedProposal(executionOutcome, food, budget);
                }
            } else if (routingDecision.route() == WorkflowRouterModels.WorkflowRoute.NUTRITION_MEAL_PLAN
                    && routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.SUPPORTED) {
                executionOutcome = executeNutritionMealPlan(
                        actorId, conv, prepared.turnId(), prepared.run().id(),
                        prepared.timeContext(), routingDecision, normalizedOpKey, budget, Map.of(),
                        continuation==null ? Map.of() : continuation.slots(), false, prepared.turnId(), 0);
            } else if (routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.NOT_IMPLEMENTED) {
                executionOutcome = new TurnOutcome(
                        routingDecision.message(), null, "INSUFFICIENT_DATA", routingDecision.reasonCode(),
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } else if (mediaId != null
                    && routingDecision.route() == WorkflowRouterModels.WorkflowRoute.INBODY_EXTRACT
                    && routingDecision.capabilityStatus() == WorkflowRouterModels.WorkflowCapabilityStatus.SUPPORTED) {
                executionOutcome = executeInbodyExtract(
                        conv, prepared.run(), prepared.turnId(), prepared.timeContext(),
                        mediaId, normalizedOpKey, budget);
            } else if (mediaId != null
                    && routingDecision.route() == WorkflowRouterModels.WorkflowRoute.EXERCISE_IDENTIFY
                    && recognitionService != null) {
                String expectedSource = "http".equalsIgnoreCase(aiProperties.mode()) ? "PROVIDER" : "SIMULATED";
                boolean bypassCache = recognitionService.isReRecognizeRequest(trimmed);
                executionOutcome = executeExerciseRecognitionWithCache(
                        conv, prepared.run(), prepared.turnId(), prepared.history(),
                        prepared.timeContext(), prepared.coachingMode(), trimmed, mediaId, boundCoachingPeriodId,
                        expectedSource, bypassCache, budget, recognitionService, ownFlightKey, ownFlightRef);
            } else if (!budget.hasBudgetForModelCall(mediaId != null)) {
                executionOutcome = new TurnOutcome(
                        null, null, "INSUFFICIENT_DATA", "WF_BUDGET_EXCEEDED",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } else {
                AgentResolvedPeriod resolvedPeriod = routingDecision.resolvedPeriod() != null
                        ? routingDecision.resolvedPeriod()
                        : AgentResolvedPeriod.noDateExpression();
                List<ExerciseRecognitionContextService.RecognitionSummary> recentRecs =
                        refResolution != null && refResolution.resolved() != null
                                ? List.of(refResolution.resolved())
                                : List.of();
                if ("http".equalsIgnoreCase(aiProperties.mode())) {
                    executionOutcome = executeViaFastApi(conv, prepared.run(), prepared.turnId(), trimmed, prepared.history(), mediaId,
                            prepared.timeContext(), prepared.coachingMode(), resolvedPeriod, recentRecs, budget, recognitionService);
                } else {
                    budget.markSimulated();
                    executionOutcome = executeSimulated(trimmed);
                }
            }
            }
            }
            }
            // Consent/account/media/run may have changed while external work was in flight.
            loadAndVerifyAccess(actorId, conversationId);
            if (mediaId != null) {
                ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider.getIfAvailable();
                if (mediaPort == null || !mediaPort.isOwnedCleanMediaWithPurpose(
                        mediaId, actorId, expectedMediaPurpose)) {
                    throw new AiRunAccessDeniedException("Attached media was deleted, revoked, or is no longer CLEAN.");
                }
                AiRun latestRun = aiRunRepository.findById(prepared.run().id()).orElse(null);
                if (latestRun == null || latestRun.status() == AiRunStatus.CANCELLED || latestRun.isTerminal()) {
                    throw new AiRunAccessDeniedException("AI run was cancelled or terminated during execution.");
                }
            }
        } catch (AiRunAccessDeniedException | AccountUnavailableException denied) {
            // Revoke the whole late result: no model text, citations, recognition or draft may survive.
            executionOutcome = new TurnOutcome(
                    null, null, "BLOCKED", "WF_ACCESS_DENIED", List.of(), null, buildRouterSteps(budget), "FAILED");
        } catch (RuntimeException ex) {
            executionOutcome = new TurnOutcome(
                    "Không thể xử lý yêu cầu lúc này. Vui lòng thử lại sau.",
                    null, "INSUFFICIENT_DATA", "PROCESSING_ERROR", List.of(), null, buildRouterSteps(budget), "FAILED");
        } finally {
            evidenceTracker.clearRunEvidence(prepared.run().id());
        }
        int latencyMs = (int) Math.max(0, System.currentTimeMillis() - startMs);
        final PlanPreferenceMemory preferenceCommand = selectedPreference;
        final PendingPlan pendingState=pendingWrite;
        final TurnOutcome completedOutcome = executionOutcome;
        final WorkflowRouterModels.WorkflowTurnMetrics turnMetrics = budget.toSummary(
                routingDecision != null ? routingDecision.route() : WorkflowRouterModels.WorkflowRoute.UNKNOWN,
                routingDecision != null ? routingDecision.resolutionMethod() : WorkflowRouterModels.ResolutionMethod.CODE,
                routingDecision != null ? routingDecision.capabilityStatus() : WorkflowRouterModels.WorkflowCapabilityStatus.NEEDS_USER_DATA,
                false,
                completedOutcome.reasonCode()
        );

        // Conditional finalize inside short transaction: never overwrite a CANCELLED turn
        TurnView finalized;
        try {
            finalized = txTemplate.execute(status -> {
            TurnOutcome outcome = completedOutcome;
            if (preferenceCommand!=null || pendingState!=null || dialogueV6!=null && outcome.pendingDraftCommand()!=null || outcome.pendingDraftCommand()!=null &&
                    outcome.pendingDraftCommand().workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE) {
                jdbcTemplate.queryForObject("SELECT id FROM fitness.ai_conversations WHERE id=? FOR UPDATE", UUID.class,conversationId);
                Integer latest=jdbcTemplate.queryForObject(
                        "SELECT max(turn_index) FROM fitness.ai_conversation_turns WHERE conversation_id=?",Integer.class,conversationId);
                if (!java.util.Objects.equals(latest,prepared.turnIndex())) {
                    outcome=new TurnOutcome("Yêu cầu đã thay đổi. Vui lòng thử lại.",null,"INSUFFICIENT_DATA",
                            "WF_LATE_COMPLETION_DISCARDED",List.of(),null,buildRouterSteps(budget),"FAILED");
                }
            }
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
                    toJson(budget.trace == null ? outcome.steps() : budget.trace.appendTo(outcome.steps())),
                    outcome.turnStatus(),
                    prepared.turnId()
            );

            if (updated == 0) {
                // Turn was cancelled while in flight; return persisted cancelled view without overwriting
                return findTurnById(conversationId, prepared.turnId()).orElseThrow();
            }

            if (v4Enabled) org.slf4j.LoggerFactory.getLogger(AiAgentConversationService.class).info(
                    "stage=V4_TURN runId={} result={} reason={} modelCalls={} attempts={} elapsedMs={}",
                    prepared.run().id(),outcome.resultType(),outcome.reasonCode(),budget.usedModelCalls(),
                    budget.providerAttempts(),(System.nanoTime()-turnStarted)/1_000_000);
            if (preferenceCommand != null && "SUCCEEDED".equals(outcome.turnStatus())
                    && "INFORMATION".equals(outcome.resultType())) {
                preferenceCommand.commit(jdbcTemplate, workflowDraftService, actorId, conversationId, prepared.turnId());
            }
            ExerciseRecognitionContextService.RecognitionSummary persistedRec = outcome.recognition();
            if (persistedRec != null && mediaId != null && recognitionService != null) {
                persistedRec = recognitionService.recordRecognitionInCurrentTx(
                        actorId, conv.subjectId(), boundCoachingPeriodId, persistedRec);
            }

            if (pendingState!=null && workflowDraftService!=null && "SUCCEEDED".equals(outcome.turnStatus())) {
                workflowDraftService.recordConversationContext(actorId,new AiWorkflowDraftModels.RecordConversationContextCommand(
                        conversationId,prepared.turnId(),AiWorkflowDraftModels.ConversationContextType.PLAN_SOURCE,
                        null,null,null,null,PendingPlan.SCHEMA,
                        objectMapper.convertValue(pendingState,new TypeReference<Map<String,Object>>() {})));
            }
            WorkflowDraftSummary createdDraftSummary = outcome.existingDraftSummary();
            if (outcome.pendingDraftCommand() != null && workflowDraftService != null) {
                AiWorkflowDraftModels.WorkflowDraftView createdDraft =
                        workflowDraftService.createDraft(actorId, outcome.pendingDraftCommand());
                jdbcTemplate.update(
                        "UPDATE fitness.ai_conversation_turns SET workflow_draft_id = ? WHERE id = ?",
                        createdDraft.draftId(),
                        prepared.turnId()
                );
                createdDraftSummary = new WorkflowDraftSummary(
                        createdDraft.draftId(),
                        createdDraft.workflowType().name(),
                        createdDraft.revision(),
                        createdDraft.status().name()
                );
            } else if (createdDraftSummary != null) {
                jdbcTemplate.update(
                        "UPDATE fitness.ai_conversation_turns SET workflow_draft_id = ? WHERE id = ?",
                        createdDraftSummary.draftId(),
                        prepared.turnId()
                );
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
                Map<String, Object> runPayload = new LinkedHashMap<>();
                if (budget.provenance()!=null) runPayload.put("provenance",budget.provenance());
                runPayload.put("resultType", outcome.resultType());
                runPayload.put("reasonCode", outcome.reasonCode());
                runPayload.put("route", turnMetrics.route().name());
                runPayload.put("resolutionMethod", turnMetrics.resolutionMethod().name());
                runPayload.put("capabilityStatus", turnMetrics.capabilityStatus().name());
                runPayload.put("modelCalls", turnMetrics.modelCalls());
                runPayload.put("visionCalls", turnMetrics.visionCalls());
                runPayload.put("toolCalls", turnMetrics.toolCalls());
                runPayload.put("cacheHits", turnMetrics.cacheHits());
                runPayload.put("providerAttempts", turnMetrics.providerAttempts());
                runPayload.put("visionAttempts", turnMetrics.visionAttempts());
                runPayload.put("retryCount", turnMetrics.retryCount());
                runPayload.put("tokensComplete", turnMetrics.tokensComplete());
                if (persistedRec != null) {
                    runPayload.put("recognitionId", persistedRec.recognitionId().toString());
                    runPayload.put("recognitionDecision", persistedRec.decision());
                    runPayload.put("recognitionSource", persistedRec.resultSource());
                }
                aiRunUseCase.completeF01Run(new CompleteF01AiRunCommand(
                        prepared.run().id(),
                        runTerminalStatus,
                        toJson(runPayload),
                        "FAILED".equals(outcome.turnStatus()) || "BLOCKED".equals(outcome.resultType()) ? outcome.reasonCode() : null,
                        null,
                        turnMetrics.inputTokens(),
                        turnMetrics.outputTokens(),
                        turnMetrics.totalTokens(),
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
                    mediaId,
                    prepared.timeContext(),
                    createdDraftSummary,
                    persistedRec, budget.provenance(), null
            );
        });
        } finally {
            if (ownFlightRef[0] != null) {
                inFlightRecognitions.remove(ownFlightKey[0], ownFlightRef[0]);
                ownFlightRef[0].complete(null);
            }
        }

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
            String turnStatus,
            ExerciseRecognitionContextService.RecognitionSummary recognition,
            AiWorkflowDraftModels.CreateWorkflowDraftCommand pendingDraftCommand,
            WorkflowDraftSummary existingDraftSummary
    ) {
        private TurnOutcome(
                String assistantMessage,
                String clarificationQuestion,
                String resultType,
                String reasonCode,
                List<CitationDto> citations,
                Map<String, Object> proposalDraft,
                List<Map<String, Object>> steps,
                String turnStatus
        ) {
            this(assistantMessage, clarificationQuestion, resultType, reasonCode, citations, proposalDraft, steps, turnStatus, null, null, null);
        }

        private TurnOutcome(
                String assistantMessage,
                String clarificationQuestion,
                String resultType,
                String reasonCode,
                List<CitationDto> citations,
                Map<String, Object> proposalDraft,
                List<Map<String, Object>> steps,
                String turnStatus,
                ExerciseRecognitionContextService.RecognitionSummary recognition
        ) {
            this(assistantMessage, clarificationQuestion, resultType, reasonCode, citations, proposalDraft, steps, turnStatus, recognition, null, null);
        }

        private TurnOutcome(
                String assistantMessage,
                String clarificationQuestion,
                String resultType,
                String reasonCode,
                List<CitationDto> citations,
                Map<String, Object> proposalDraft,
                List<Map<String, Object>> steps,
                String turnStatus,
                ExerciseRecognitionContextService.RecognitionSummary recognition,
                AiWorkflowDraftModels.CreateWorkflowDraftCommand pendingDraftCommand
        ) {
            this(assistantMessage, clarificationQuestion, resultType, reasonCode, citations, proposalDraft, steps, turnStatus, recognition, pendingDraftCommand, null);
        }
    }

    private TurnOutcome executePlanDayPatchMatch(
            UUID actorId,
            ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            String coachingMode,
            WorkflowRouterModels.WorkflowRoutingDecision routingDecision,
            ExerciseRecognitionContextService.RecognitionSummary resolvedRec,
            String trimmedMessage,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget,
            ExerciseCatalogMatcherService catalogMatcher
    ) {
        AgentResolvedPeriod resolvedPeriod = routingDecision.resolvedPeriod() != null
                ? routingDecision.resolvedPeriod()
                : AgentResolvedPeriod.noDateExpression();

        ExerciseCatalogMatcherService.ExerciseMatchResult matchResult;
        if (resolvedRec != null) {
            matchResult = catalogMatcher.matchFromRecognition(resolvedRec);
        } else {
            String query = catalogMatcher.extractExerciseQueryFromPatchMessage(trimmedMessage);
            matchResult = catalogMatcher.matchByQuery(query, null, null);
        }

        if (matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.ERROR) {
            return new TurnOutcome(
                    null, null, "BLOCKED", matchResult.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "FAILED", resolvedRec);
        }
        if (matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.NEEDS_INPUT) {
            return new TurnOutcome(
                    null, matchResult.clarificationQuestion(), "CLARIFICATION_REQUIRED", matchResult.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED", resolvedRec);
        }

        String targetDate = resolvedPeriod.startDate() != null ? resolvedPeriod.startDate().toString() : null;
        Map<String, Object> payload = new LinkedHashMap<>();
        if (targetDate != null) {
            payload.put("targetDate", targetDate);
        }
        payload.put("matchStatus", matchResult.status().name());
        payload.put("matchQuery", matchResult.query());
        if (matchResult.sourceRecognitionId() != null) {
            payload.put("sourceRecognitionId", matchResult.sourceRecognitionId().toString());
        }
        if (matchResult.sourceMediaId() != null) {
            payload.put("sourceMediaId", matchResult.sourceMediaId().toString());
        }
        if (matchResult.recognitionTurnId() != null) {
            payload.put("recognitionTurnId", matchResult.recognitionTurnId().toString());
        }

        String draftOpKey = operationKey != null ? "wf11-draft:" + operationKey : null;

        ExerciseCatalogMatcherService.ExerciseReference effectiveRef =
                matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.MATCHED
                        ? matchResult.resolvedExerciseRef()
                        : (matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.UNMATCHED
                                ? matchResult.proposedCustomRef()
                                : null);

        if (effectiveRef != null) {
            payload.put("resolvedExerciseRef", effectiveRef.toMap());
            PlanDayPatchService patchService = planDayPatchServiceProvider != null
                    ? planDayPatchServiceProvider.getIfAvailable()
                    : null;
            if (patchService != null && resolvedPeriod.startDate() != null) {
                UUID seedDraftId = UUID.nameUUIDFromBytes(
                        (conv.conversationId() + ":" + turnId).getBytes(java.nio.charset.StandardCharsets.UTF_8));
                PlanDayPatchService.PatchOutcome outcome = patchService.autoSelectSourceAndPatch(
                        actorId, seedDraftId, conv.subjectId(), coachingMode, 1,
                        resolvedPeriod.startDate(), timeContext, payload, trimmedMessage);
                AiWorkflowDraftModels.WorkflowDraftStatus draftStatus = outcome.ready()
                        ? AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                        : AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
                AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                        conv.conversationId(),
                        AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH,
                        draftStatus,
                        draftOpKey,
                        turnId,
                        aiRunId,
                        timeContext,
                        resolvedPeriod,
                        outcome.sourceVersions(),
                        outcome.payload(),
                        outcome.message(),
                        outcome.missingData(),
                        outcome.clarification(),
                        List.of(),
                        Map.of(),
                        null
                );
                if (outcome.ready()) {
                    String answer = buildPlanDayPatchProposalAnswer(outcome, effectiveRef, resolvedPeriod.startDate());
                    return new TurnOutcome(
                            answer,
                            null,
                            "PROPOSAL_DRAFT",
                            outcome.noOp() ? "WF_PLAN_DAY_PATCH_NO_OP" : "NONE",
                            List.of(),
                            null,
                            buildRouterSteps(budget),
                            "SUCCEEDED",
                            resolvedRec,
                            draftCmd
                    );
                }
                String clarQ = outcome.clarification() != null && outcome.clarification().get("question") != null
                        ? String.valueOf(outcome.clarification().get("question"))
                        : outcome.message();
                return new TurnOutcome(
                        null,
                        clarQ,
                        "CLARIFICATION_REQUIRED",
                        "WF_PLAN_DAY_PATCH_INPUT_REQUIRED",
                        List.of(),
                        null,
                        buildRouterSteps(budget),
                        "SUCCEEDED",
                        resolvedRec,
                        draftCmd
                );
            }
            Map<String, Object> clarification = new LinkedHashMap<>();
            clarification.put("nextStep", "WF_PLAN_PATCH_NOT_IMPLEMENTED");
            AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                    conv.conversationId(),
                    AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH,
                    AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                    draftOpKey,
                    turnId,
                    aiRunId,
                    timeContext,
                    resolvedPeriod,
                    Map.of(),
                    payload,
                    "Đã đối chiếu bài tập \"" + effectiveRef.displayName() + "\" cho ngày " + targetDate
                            + "; bước ghép vào giáo án sẽ triển khai ở WF-12.",
                    List.of("planPatch"),
                    clarification,
                    List.of(),
                    Map.of(),
                    null
            );
            String msg = "Đã khớp bài tập \"" + effectiveRef.displayName()
                    + "\" cho ngày " + (targetDate != null ? targetDate : "đã chọn")
                    + ". Chức năng thêm bài vào giáo án chưa được mở trong phiên bản này (thuộc WF-12); chưa thêm hay lưu vào lịch/kho.";
            return new TurnOutcome(
                    msg, null, "INSUFFICIENT_DATA", "WF_PLAN_PATCH_NOT_IMPLEMENTED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED", resolvedRec, draftCmd);
        }

        // AMBIGUOUS -> minimal NEEDS_INPUT draft with SELECT_EXERCISE_MATCH options
        List<Map<String, Object>> optionMaps = matchResult.candidates().stream()
                .map(ExerciseCatalogMatcherService.MatchCandidate::toOptionMap)
                .toList();
        if (matchResult.proposedCustomRef() != null) {
            payload.put("proposedCustomRef", matchResult.proposedCustomRef().toMap());
        }
        Map<String, Object> clarification = new LinkedHashMap<>();
        clarification.put("clarificationType", "SELECT_EXERCISE_MATCH");
        clarification.put("question", matchResult.clarificationQuestion());
        clarification.put("options", optionMaps);

        AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conv.conversationId(),
                AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH,
                AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                draftOpKey,
                turnId,
                aiRunId,
                timeContext,
                resolvedPeriod,
                Map.of(),
                payload,
                matchResult.reason(),
                List.of("exerciseMatch"),
                clarification,
                List.of(),
                Map.of(),
                null
        );
        return new TurnOutcome(
                null,
                matchResult.clarificationQuestion(),
                "CLARIFICATION_REQUIRED",
                matchResult.reasonCode(),
                List.of(),
                null,
                buildRouterSteps(budget),
                "SUCCEEDED",
                resolvedRec,
                draftCmd
        );
    }

    @SuppressWarnings("unchecked")
    private static String buildPlanDayPatchProposalAnswer(
            PlanDayPatchService.PatchOutcome outcome,
            ExerciseCatalogMatcherService.ExerciseReference ref,
            java.time.LocalDate targetDate
    ) {
        if (outcome.noOp()) {
            return "Ngày " + targetDate + " đã có bài \"" + ref.displayName()
                    + "\" trong bản nguồn nên không thêm trùng; toàn bộ thông số hiện có được giữ nguyên.";
        }
        Map<String, Object> diff = outcome.payload().get("diff") instanceof Map<?, ?> d
                ? (Map<String, Object>) d : Map.of();
        List<?> addedList = diff.get("addedExercises") instanceof List<?> l ? l : List.of();
        Map<?, ?> item = (!addedList.isEmpty() && addedList.getFirst() instanceof Map<?, ?> m) ? m : Map.of();

        String time = item.get("time") != null ? String.valueOf(item.get("time")).trim() : "";
        String sets = item.get("sets") != null ? String.valueOf(item.get("sets")).trim() : "";
        String count = item.get("count") != null ? String.valueOf(item.get("count")).trim() : "";
        String kind = item.get("kind") != null ? String.valueOf(item.get("kind")).trim() : "reps";
        String load = item.get("load") != null ? String.valueOf(item.get("load")).trim() : "";
        String loadGuidance = item.get("loadGuidance") != null ? String.valueOf(item.get("loadGuidance")).trim() : "";
        Object restObj = item.get("restSeconds");

        String customTag = "CUSTOM".equalsIgnoreCase(ref.source()) ? " (Bài ngoài thư viện)" : "";
        StringBuilder sb = new StringBuilder();
        sb.append("Đã chuẩn bị đề xuất thêm bài \"").append(ref.displayName()).append("\"").append(customTag)
                .append(" vào ngày ").append(targetDate);
        if (!time.isEmpty()) {
            sb.append(" lúc ").append(time);
        }
        sb.append(": ");
        if (!sets.isEmpty() && !count.isEmpty()) {
            sb.append(sets).append(" hiệp × ").append(count)
                    .append("seconds".equalsIgnoreCase(kind) ? " giây" : " lần");
        }
        if (!load.isEmpty()) {
            sb.append(", mức tạ ").append(load).append(" kg");
        } else if (!loadGuidance.isEmpty()) {
            sb.append(", ").append(loadGuidance);
        }
        if (restObj instanceof Number n) {
            sb.append(", nghỉ ").append(n.intValue()).append(" giây");
        }
        sb.append(". Đề xuất chưa được lưu vào kho hay áp dụng vào lịch đang dùng — bạn hãy xem và bấm \"Xác nhận lưu vào kho\".");
        return sb.toString();
    }

    private TurnOutcome buildAmbiguousRecognizedExerciseDraft(
            ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            WorkflowRouterModels.WorkflowRoutingDecision routingDecision,
            ExerciseRecognitionContextService.ReferenceResolution refResolution,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget
    ) {
        AgentResolvedPeriod period = routingDecision.resolvedPeriod() != null
                ? routingDecision.resolvedPeriod()
                : AgentResolvedPeriod.noDateExpression();
        List<Map<String, Object>> optionMaps = new ArrayList<>();
        for (ExerciseRecognitionContextService.RecognitionSummary c : refResolution.candidates()) {
            Map<String, Object> opt = new LinkedHashMap<>();
            opt.put("optionId", "rec:" + c.recognitionId());
            opt.put("source", "RECOGNIZED");
            opt.put("displayName", c.predictedLabel());
            opt.put("observedExercise", c.observedExercise());
            opt.put("recognitionId", c.recognitionId().toString());
            if (c.mediaId() != null) opt.put("mediaId", c.mediaId().toString());
            if (c.turnId() != null) opt.put("turnId", c.turnId().toString());
            optionMaps.add(opt);
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        if (period.startDate() != null) {
            payload.put("targetDate", period.startDate().toString());
        }
        payload.put("matchStatus", "AMBIGUOUS");
        Map<String, Object> clarification = new LinkedHashMap<>();
        clarification.put("clarificationType", "SELECT_EXERCISE_MATCH");
        clarification.put("pendingReason", "AMBIGUOUS_RECOGNIZED_EXERCISE");
        clarification.put("question", "Bạn muốn lên đề xuất cho bài nào?");
        clarification.put("options", optionMaps);

        String draftOpKey = operationKey != null ? "wf11-draft:" + operationKey : null;
        AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conv.conversationId(),
                AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH,
                AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                draftOpKey,
                turnId,
                aiRunId,
                timeContext,
                period,
                Map.of(),
                payload,
                "Bạn muốn lên đề xuất cho bài nào?",
                List.of("exerciseMatch"),
                clarification,
                List.of(),
                Map.of(),
                null
        );
        return new TurnOutcome(
                null,
                "Bạn muốn lên đề xuất cho bài nào?",
                "CLARIFICATION_REQUIRED",
                refResolution.reasonCode(),
                List.of(),
                null,
                buildRouterSteps(budget),
                "SUCCEEDED",
                null,
                draftCmd
        );
    }

    private TurnOutcome buildPlanDayPatchMissingDateDraft(
            ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            ExerciseRecognitionContextService.RecognitionSummary resolvedRec,
            String trimmedMessage,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget,
            ExerciseCatalogMatcherService catalogMatcher
    ) {
        ExerciseCatalogMatcherService.ExerciseMatchResult matchResult = resolvedRec != null
                ? catalogMatcher.matchFromRecognition(resolvedRec)
                : catalogMatcher.matchByQuery(catalogMatcher.extractExerciseQueryFromPatchMessage(trimmedMessage), null, null);
        if (matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.ERROR) {
            return new TurnOutcome(
                    null, null, "BLOCKED", matchResult.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "FAILED", resolvedRec);
        }
        if (matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.NEEDS_INPUT) {
            return new TurnOutcome(
                    null, matchResult.clarificationQuestion(), "CLARIFICATION_REQUIRED", matchResult.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED", resolvedRec);
        }

        ExerciseCatalogMatcherService.ExerciseReference effectiveRef =
                matchResult.status() == ExerciseCatalogMatcherService.MatchStatus.MATCHED
                        ? matchResult.resolvedExerciseRef()
                        : matchResult.proposedCustomRef();

        java.time.LocalDate today = timeContext != null ? timeContext.localToday() : java.time.LocalDate.now(clock);
        java.time.LocalDate tomorrow = today.plusDays(1);
        List<AgentResolvedPeriod.ClarificationOption> dateOpts = List.of(
                new AgentResolvedPeriod.ClarificationOption("TODAY", "Hôm nay (" + today + ")", today, today.plusDays(1), today, 1, false),
                new AgentResolvedPeriod.ClarificationOption("TOMORROW", "Ngày mai (" + tomorrow + ")", tomorrow, tomorrow.plusDays(1), tomorrow, 1, false)
        );
        String exLabel = effectiveRef != null ? effectiveRef.displayName() : "bài tập này";
        String question = "Bạn muốn tập \"" + exLabel + "\" vào ngày nào?";
        AgentResolvedPeriod periodNeedsDate = AgentResolvedPeriod.needsClarification(
                "", "MISSING_TARGET_DATE", "MISSING_TARGET_DATE", question, dateOpts);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("matchStatus", matchResult.status().name());
        payload.put("matchQuery", matchResult.query());
        if (effectiveRef != null) {
            payload.put("resolvedExerciseRef", effectiveRef.toMap());
        } else if (matchResult.proposedCustomRef() != null) {
            payload.put("proposedCustomRef", matchResult.proposedCustomRef().toMap());
        }
        Map<String, Object> clarification = new LinkedHashMap<>();
        clarification.put("clarificationType", "SELECT_PERIOD");
        clarification.put("pendingReason", "MISSING_TARGET_DATE");
        clarification.put("question", question);
        clarification.put("options", List.of(
                Map.of("optionId", "TODAY", "label", "Hôm nay", "startDate", today.toString()),
                Map.of("optionId", "TOMORROW", "label", "Ngày mai", "startDate", tomorrow.toString())
        ));

        String draftOpKey = operationKey != null ? "wf11-draft:" + operationKey : null;
        AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conv.conversationId(),
                AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH,
                AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                draftOpKey,
                turnId,
                aiRunId,
                timeContext,
                periodNeedsDate,
                Map.of(),
                payload,
                question,
                List.of("targetDate"),
                clarification,
                List.of(),
                Map.of(),
                null
        );
        return new TurnOutcome(
                null,
                question,
                "CLARIFICATION_REQUIRED",
                "MISSING_TARGET_DATE",
                List.of(),
                null,
                buildRouterSteps(budget),
                "SUCCEEDED",
                resolvedRec,
                draftCmd
        );
    }

    @org.springframework.beans.factory.annotation.Autowired
    private PlanRangeDomainValidator planEditValidator;

    /** Resolve a bounded edit against an isolated copy. No provider or library write. */
    @SuppressWarnings("unchecked")
    private TurnOutcome editProposedPlan(UUID actor, ConversationSummary conv, UUID runId, String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget, AiWorkflowDraftService service,
            AiWorkflowDraftModels.WorkflowDraftView active, String message) {
        if (!plannerWrites.permits(active.workflowType())) return new TurnOutcome(
                "Tính năng chỉnh sửa giáo án đang tắt. Bạn vẫn có thể xem lại.",null,
                "INSUFFICIENT_DATA","WF_FEATURE_DISABLED",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        var period = active.resolvedPeriod();
        var invalid = new TurnOutcome(null, active.payload().get("days") instanceof Map<?,?> existing && !existing.isEmpty()
                ? "Bạn muốn chỉnh món hoặc buổi tập nào, vào ngày nào? Hãy kiểm tra giờ trùng."
                : "Chưa có lịch chi tiết để chỉnh. Bạn hãy hoàn tất thông tin tạo giáo án trước.",
                "CLARIFICATION_REQUIRED", "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        if (period == null || period.startDate() == null || period.endExclusive() == null
                || !(active.payload().get("validatedRevision") instanceof Number rev) || rev.intValue() != active.revision()) return invalid;
        var payload = objectMapper.readValue(objectMapper.writeValueAsString(active.payload()),
                new tools.jackson.core.type.TypeReference<Map<String,Object>>() {});
        int nextRevision = active.revision() + 1;
        boolean range = active.workflowType() == AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE;
        if (!range && active.workflowType() != AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN) return null;
        Map<String,Object> menu = range ? (Map<String,Object>) payload.get("nutritionPlan") : payload;
        if (range && !"PASSED".equals(payload.get("validationStatus"))) return invalid;
        if (menu != null && (!(menu.get("validatedRevision") instanceof Number nr) || nr.intValue() != active.revision()
                || !Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(menu.get("validationStatus"))))) return invalid;
        Map<?,?> previous=payload.get("editReference") instanceof Map<?,?> ref
                && Integer.valueOf(active.revision()).equals(ref.get("revision"))
                && jdbcTemplate.queryForList("""
                    SELECT prior.workflow_draft_id FROM fitness.ai_conversation_turns prior
                    JOIN fitness.ai_conversation_turns current_turn ON current_turn.conversation_id=prior.conversation_id
                    WHERE prior.conversation_id=? AND current_turn.ai_run_id=? AND prior.turn_index<current_turn.turn_index
                      AND prior.workflow_draft_id IS NOT NULL
                    ORDER BY prior.turn_index DESC LIMIT 1
                    """, UUID.class,conv.conversationId(),runId).contains(active.draftId()) ? ref : Map.of();
        Map<String,Object> reference=new LinkedHashMap<>();
        var batch = PlanEditBatch.parse(message, previous);
        if (PlanEditBatch.multiple(message) && (batch == null || !range || menu == null)) return invalid;
        message = batch == null ? PlanEditBatch.resolveDay(message, previous) : batch.meal();
        if (message.contains("ngày đó") || message.contains("cùng ngày")
                || planGraph != null && (message.contains("hôm đó") || message.contains("hôm ấy"))) return invalid;
        String editDay = batch == null ? PlanEditBatch.dayOf(message) : batch.day();
        if (editDay != null) reference.put("day", editDay);
        boolean undo=message.matches("(?:thôi )?(?:đổi lại như cũ|hoàn tác thao tác vừa rồi|giữ lại món cũ đi)");
        boolean undoBoth=undo && "both".equals(previous.get("kind"));
        boolean undoFood=undo && ("meal".equals(previous.get("kind")) || undoBoth);
        if (undo) {
            if (previous.isEmpty() || active.revision()<2 || message.contains("món") && !undoFood) return invalid;
            var prior=service.getDraft(actor,active.draftId(),active.revision()-1);
            if (!prior.sourceVersions().equals(active.sourceVersions()) || !prior.resolvedPeriod().equals(period)) return invalid;
            if (undoBoth) {
                if (!range || menu == null || message.contains("món")) return invalid;
                payload.put("days",objectMapper.readValue(objectMapper.writeValueAsString(prior.payload().get("days")),Map.class));
            }
            var old=undoFood && range ? (Map<?,?>)prior.payload().get("nutritionPlan") : prior.payload();
            if (old==null || old.get("days")==null || undoFood && menu==null) return invalid;
            (undoFood?menu:payload).put("days",objectMapper.readValue(objectMapper.writeValueAsString(old.get("days")),Map.class));
        }
        var food = java.util.regex.Pattern.compile("(?:đổi|thay) (?!buổi |giờ |bữa )(?:món )?(.+?) ngày (?:thứ )?([0-9]{1,2}|hai|ba|tư|năm|sáu|bảy) (?:thành|sang|bằng) (.{1,100}?)").matcher(message.replaceFirst(",? giữ nguyên lịch tập$", ""));
        var reschedule = SessionReschedule.parse(message);
        String newTime=(String)PlanTime.parse(reschedule == null ? message : reschedule.clock(),
                active.timeContext(),dateResolver).slots().get("preferredTime");
        boolean changeMeal=message.matches(".*bữa (sáng|trưa|tối|phụ).*") || ScopedMealEdit.isItemEdit(message);
        boolean foodSwap=food.matches() && !message.matches("(?:thay|đổi) bài .*") && !changeMeal;
        if ((changeMeal || foodSwap) && menu==null) return invalid;
        var snack = java.util.regex.Pattern.compile("thêm (?:một )?bữa phụ sau khi tập(?: ngày (?:thứ )?([1-9][0-9]?))?(?: gồm ([1-9][0-9]{0,3}) ?g (.{1,100}))?").matcher(message);
        if ((undoFood || foodSwap || snack.matches() || changeMeal) && menu != null) {
            reference.put("kind","meal");
            if (!(menu.get("days") instanceof Map<?,?> raw)) return invalid;
            if (undoFood) {
                // The restored days still go through the current nutrition validator.
            } else if (message.startsWith("thêm bữa ") && !snack.matches()) {
                if (!ScopedPlanEdit.addMeal(message,period.startDate(),raw,
                        range ? (Map<String,Object>)payload.get("days") : null,newTime,reference)) {
                    return new TurnOutcome(null, "Bạn muốn thêm bữa vào ngày nào, lúc mấy giờ, gồm món gì và bao nhiêu gam?",
                            "CLARIFICATION_REQUIRED", "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
                }
            } else if (changeMeal && !snack.matches() && ScopedMealEdit.isItemEdit(message)) {
                if (!ScopedMealEdit.edit(message,period.startDate(),raw,reference,previous)) return invalid;
            } else if (changeMeal && !snack.matches()) {
                if (!ScopedPlanEdit.mealTime(message,period.startDate(),raw,
                        range ? (Map<String,Object>)payload.get("days") : null,newTime)) return invalid;
            } else if (snack.matches()) {
                if (!range || !(payload.get("days") instanceof Map<?,?> schedule)) return invalid;
                var candidates = period.startDate().datesUntil(period.endExclusive())
                        .filter(date -> snack.group(1) == null || date.equals(period.startDate().plusDays(Integer.parseInt(snack.group(1))-1L)))
                        .filter(date -> schedule.get(date.toString()) instanceof Map<?,?> day
                                && day.get("exercises") instanceof List<?> exercises && !exercises.isEmpty()).toList();
                if (candidates.size() != 1 || snack.group(2) == null) {
                    return new TurnOutcome(null, "Bạn muốn thêm bữa phụ sau buổi tập ngày thứ mấy, gồm món gì và bao nhiêu gam?",
                            "CLARIFICATION_REQUIRED", "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
                }
                String key = candidates.getFirst().toString();
                if (!(raw.get(key) instanceof Map<?,?> day) || !(day.get("meals") instanceof List<?> meals)) return invalid;
                var workout = (Map<?,?>) schedule.get(key);
                var times = ((List<?>) workout.get("exercises")).stream().map(e -> ((Map<?,?>) e).get("time"))
                        .filter(java.util.Objects::nonNull).map(Object::toString).filter(v -> v.matches("(?:[01][0-9]|2[0-3]):[0-5][0-9]"))
                        .distinct().toList();
                if (times.size() != 1 || !(workout.get("estimatedDurationMinutes") instanceof Number duration)) return invalid;
                long minute = java.time.LocalTime.parse(times.getFirst()).toSecondOfDay()/60L + duration.longValue() + 15;
                var occupied = new java.util.HashSet<String>();
                for (var meal : meals) if (meal instanceof Map<?,?> row) {
                    occupied.add(String.valueOf(row.get("time")));
                    occupied.add(String.valueOf(row.get("suggestedTime")));
                }
                while (minute < 1440 && occupied.contains(java.time.LocalTime.ofSecondOfDay(minute*60).toString())) minute += 15;
                if (minute >= 1440) return invalid;
                String id = "snack-" + nextRevision;
                ((List<Object>)meals).add(Map.of("mealId",id,"mealSlot","SNACK","title","Bữa phụ sau tập",
                        "suggestedTime",java.time.LocalTime.ofSecondOfDay(minute*60).toString(),"timeStatus","SUGGESTED",
                        "items",List.of(Map.of("itemId",id+"-1","sequenceNumber",1,"basis","GRAM",
                                "quantity",Integer.parseInt(snack.group(2)),"foodNameQuery",snack.group(3)))));
            } else {
                var date = period.startDate().plusDays(ScopedPlanEdit.number(food.group(2)) - 1L);
                if (!(raw.get(date.toString()) instanceof Map<?,?> day) || !(day.get("meals") instanceof List<?> meals)) return invalid;
                List<Map<String,Object>> matches = new ArrayList<>();
                for (var meal : meals) {
                    if (!(meal instanceof Map<?,?> row) || !(row.get("items") instanceof List<?> items)) continue;
                    for (var item : items) if (item instanceof Map<?,?> value && List.of("catalogFoodName","foodNameQuery","foodName")
                            .stream().anyMatch(key -> food.group(1).equalsIgnoreCase(String.valueOf(value.get(key))))) {
                        reference.put("meal",row.get("mealId"));
                        matches.add((Map<String,Object>) value);
                    }
                }
                if (matches.size() != 1) return invalid;
                var item = matches.getFirst();
                item.keySet().retainAll(Set.of("itemId","quantity","basis","portionLabel","sequenceNumber"));
                var portion = java.util.regex.Pattern.compile("([1-9][0-9]{0,3}) *(g|ml) (.{1,80})").matcher(food.group(3));
                if (portion.matches()) {
                    item.remove("portionLabel");
                    item.put("quantity",Integer.parseInt(portion.group(1)));
                    item.put("basis","g".equals(portion.group(2))?"GRAM":"MILLILITRE");
                    item.put("foodNameQuery",portion.group(3));
                } else {
                    if (food.group(3).matches("^(?:[0-9].*|(?:một|nửa) (?:bát|quả|hộp|phần) .*)")) return invalid;
                    item.put("foodNameQuery",food.group(3));
                }
                if (reference.get("meal")!=null && item.get("itemId")!=null) {
                    reference.put("date",date.toString());
                    reference.put("item",item.get("itemId"));
                }
            }
            var context = nutritionContextBuilderProvider.getObject().build(
                    new com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest(
                            actor,conv.actorRole(),conv.subjectId(),active.timeContext(),period,true,
                            menu.get("dietaryProfile") instanceof Map<?,?> profile ? MealPlanChatPreferences.merge("",profile) : Map.of()));
            // Re-evaluate the original declaration, not the previous validator's fallback.
            // The effective type still comes solely from the current schedule context.
            for (Object entry : raw.values()) {
                if (entry instanceof Map<?,?> day && day.get("llmDeclaredDayType") instanceof String declared) {
                    ((Map<String,Object>)day).put("dayType", declared);
                }
            }
            var result = nutritionMealPlanServiceProvider.getObject().revalidateEditedDraft(context,
                    (Map<String,Object>) raw, "Điều chỉnh món", List.of(),List.of(),List.of(),List.of(),List.of());
            if (!Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(result.validationStatus()))
                    || !PlanGenerationGuard.completeMeals(result.daysByIsoDate(),period)) return invalid;
            menu.put("days",result.daysByIsoDate());
            menu.put("validationStatus",result.validationStatus());
            menu.put("fullyValidated",result.fullyValidated());
            menu.put("findings",result.findings());
            menu.put("totalsComplete",result.totalsComplete());
            menu.put("unresolvedItems",result.unresolvedItems());
        } else if (batch != null) return invalid;
        if (range && (batch != null || undoBoth || !"meal".equals(reference.get("kind")))) {
            if (batch != null) {
                message = batch.workout();
                var move = SessionReschedule.parse(message);
                newTime = (String) PlanTime.parse(move == null ? message : move.clock(),
                        active.timeContext(),dateResolver).slots().get("preferredTime");
            }
            var days = (Map<String,Object>) payload.get("days");
            reference.put("kind","workout");
            if (message.equals("bỏ bài tập ngày chủ nhật")) {
                var sundays = period.startDate().datesUntil(period.endExclusive()).filter(date -> date.getDayOfWeek() == java.time.DayOfWeek.SUNDAY).toList();
                if (sundays.size() != 1) return invalid;
                String key = sundays.getFirst().toString();
                days.put(key, Map.of("date",key,"isRestDay",true,"exercises",List.of()));
            }
            var context = rangeContextBuilderProvider.getObject().build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                    actor,conv.actorRole(),conv.subjectId(),"PLAN_RANGE_CREATE",active.timeContext(),period,
                    payload.get("preferences") instanceof Map<?,?> prefs ? (Map<String,Object>) prefs : Map.of(),false));
            if (!context.planDecisionAuthorized() || context.readiness() != WorkflowRangeContextModels.ReadinessStatus.READY) return invalid;
            if (message.matches("(?:chuyển|dời) buổi (?:tập )?đầu(?: tiên)? sang ngày mai")) {
                long offset = java.time.temporal.ChronoUnit.DAYS.between(period.startDate(), active.timeContext().localToday().plusDays(1));
                if (offset < 0 || offset >= period.totalDays()) return invalid;
                message = "chuyển buổi đầu sang ngày " + (offset + 1);
            }
            if (!undo && !message.equals("bỏ bài tập ngày chủ nhật") && !ScopedPlanEdit.workout(message,
                    period.startDate(),days,menu,newTime,name->planRangeGenerationServiceProvider.getObject()
                            .editCandidate(context,name),reference,previous)) return invalid;
            if (!PlanSchedule.valid(days,payload.get("preferences"))) return invalid;
            var report = planEditValidator.validate(context,days,List.of(),payload,active.sourceVersions());
            if (!report.passed()) return invalid;
            payload.put("validationReport",report);
        } else if (!"meal".equals(reference.get("kind"))) return invalid;
        if (batch != null) {
            // Carry a day across turns only when the resolved workout and meal coincide.
            if (editDay == null && reference.get("date") instanceof String date) {
                String mealDay = PlanEditBatch.dayOf(batch.meal());
                if (mealDay != null && period.startDate().plusDays(ScopedPlanEdit.number(mealDay)-1L).toString().equals(date))
                    editDay = mealDay;
            }
            reference.clear();
            reference.put("kind","both");
            if (editDay != null) reference.put("day",editDay);
        }
        payload.put("validatedRevision",nextRevision);
        if (undo) payload.remove("editReference");
        else {
            reference.put("revision",nextRevision);
            payload.put("editReference",reference);
        }
        if (menu != null) menu.put("validatedRevision", nextRevision);
        if (range && Boolean.TRUE.equals(payload.get("combinedRequested")) &&
                (menu==null || !PlanGenerationGuard.completeMeals(menu.get("days"),period))) return invalid;
        var status = range || "VALIDATED".equals(payload.get("validationStatus"))
                ? AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY : AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
        var saved = service.commitRevision(actor,new AiWorkflowDraftModels.CommitRevisionCommand(active.draftId(),
                active.revision(),active.status(),status,operationKey,runId,active.timeContext(),period,active.sourceVersions(),
                payload,"Đã chỉnh giáo án theo yêu cầu.",active.missingData(),active.clarification(),active.warnings(),active.references()));
        return new TurnOutcome(undoBoth ? "Đã hoàn tác cả lịch tập và thực đơn trong bản nháp." :
                batch == null ? "Đã cập nhật đề xuất." :
                "Đã chỉnh cả lịch tập và thực đơn trong cùng bản nháp. Các phần khác được giữ nguyên.",
                null,"PROPOSAL_DRAFT","NONE",List.of(),null,buildRouterSteps(budget),
                "SUCCEEDED",null,null,new WorkflowDraftSummary(saved.draftId(),saved.workflowType().name(),saved.revision(),saved.status().name()));
    }

    @SuppressWarnings("unchecked")
    @Value("${ai.agent.v4.enabled:false}")
    private boolean v4Enabled;

    /** Request-local executor. The graph chooses the operation and supplies typed inputs.
     * Targets, versions, access checks, transaction keys and persistence always come from Spring. */
    private final class DialogueExecution {
        private final UUID actor;
        private final ConversationSummary conv;
        private final UUID turn;
        private final UUID run;
        private final String key;
        private final AgentTimeContext time;
        private final WorkflowRouterModels.WorkflowOperationBudget budget;
        private final AiWorkflowDraftService drafts;
        private final boolean remember;
        private AiWorkflowDraftModels.WorkflowDraftView active;
        private PendingPlan pending;
        private PendingPlan pendingWrite;
        private UUID periodId;

        DialogueExecution(UUID actor, ConversationSummary conv, UUID turn, UUID run, String key,
                          AgentTimeContext time, WorkflowRouterModels.WorkflowOperationBudget budget,
                          AiWorkflowDraftService drafts, boolean remember) {
            this.actor = actor;
            this.conv = conv;
            this.turn = turn;
            this.run = run;
            this.key = key == null ? turn.toString() : key;
            this.time = time;
            this.budget = budget;
            this.drafts = drafts;
            this.remember = remember;
        }

        private PlanPreferenceMemory profile19;

        private List<String> fields(List<String> missing, Map<String,Object> clarification) {
            var codes = new java.util.LinkedHashSet<String>();
            if (missing != null) codes.addAll(missing);
            if (clarification != null) {
                for (String field : List.of("graphAction", "reasonCode", "clarificationType"))
                    if (clarification.get(field) instanceof String code) codes.add(code);
            }
            return codes.stream().filter(x -> x != null && x.matches("[A-Za-z][A-Za-z0-9_]{0,63}")).limit(24).toList();
        }

        DialogueV6.Decision decide(String text, int index, Instant at, String media) {
            var id = conv.conversationId();
            boolean owner = actor.equals(conv.subjectId()) && "STUDENT".equals(conv.actorRole());
            periodId = resolveAuthoritativeCoachingPeriodId(conv.subjectId());
            boolean planning = owner && drafts != null && "NONE".equals(media);
            var ids = planning ? loadOpenDraftIds(id, actor) : List.<UUID>of();
            active = ids.size() == 1 ? drafts.getDraft(actor, ids.getFirst(), null) : null;
            if (planning && ids.isEmpty() && index > 1)
                pending = PendingPlan.load(jdbcTemplate, objectMapper, actor, id, conv.subjectId(), periodId, at);
            var state = PlanTurnBinding.State.from(ids.size(), active, pending);
            var missing = active == null ? state.missing() : fields(active.missingData(), active.clarification());
            var date = active == null ? null : active.resolvedPeriod();
            Integer days = pending == null ? null : pending.duration();
            if (date != null && date.startDate() != null) days = date.totalDays();
            Integer frequency = active != null && active.payload().get("preferences") instanceof Map<?,?> prefs
                    && prefs.get("preferredDaysPerWeek") instanceof Number value && !prefs.containsKey("pendingExclusions")
                    && value.intValue()>0 && value.intValue()<=7 ? value.intValue() : null;
            Map<String,Object> memory = dialogueV6.v7Enabled && planning && ids.size()<=1
                    ? DialogueContextV7.memory(jdbcTemplate,actor,id,index,active,pending) : null;
            if (PlanPreferenceMemory.enabled19() && remember && owner && "NONE".equals(media))
                profile19 = PlanPreferenceMemory.extended(text);
            var decision = profile19!=null
                    ? new DialogueV6.Decision("REMEMBER","WORKOUT",null,null,
                        Map.of("preferredDaysPerWeek",profile19.sessions(),"preferredSessionMinutes",profile19.minutes()),
                        profile19.acknowledgement())
                    : dialogueV6.decide(new DialogueV6.Request(text, time.localToday(), state.context(),
                    state.collecting() && !editableMenuPreview(active), missing, state.pendingScope(), remember, budget.hasBudgetForModelCall(false),
                    owner ? "STUDENT" : "TRAINER", media, days,
                    pending != null ? pending.start() : date == null ? null : date.startDate(),frequency,memory), budget);
            var current = loadAndVerifyAccess(actor, id);
            if (!conv.subjectId().equals(current.subjectId()) || !conv.actorRole().equals(current.actorRole())
                    || !java.util.Objects.equals(periodId, resolveAuthoritativeCoachingPeriodId(conv.subjectId()))
                    || !java.util.Objects.equals(index, jdbcTemplate.queryForObject(
                            "select max(turn_index) from fitness.ai_conversation_turns where conversation_id=?",Integer.class,id))
                    || planning && !ids.equals(loadOpenDraftIds(id, actor))
                    || active != null && active.revision() != drafts.getDraft(actor, active.draftId(), null).revision()
                    || planning && ids.isEmpty() && index > 1 && !java.util.Objects.equals(pending,
                            PendingPlan.load(jdbcTemplate, objectMapper, actor, id, conv.subjectId(), periodId, clock.instant()))
                    || aiRunRepository.findById(run).filter(r -> !r.isTerminal()).isEmpty())
                throw new AiRunAccessDeniedException("Stale dialogue turn");
            if (!owner && !Set.of("BLOCK","INFO","ASK","KNOWLEDGE").contains(decision.action())
                    || "REMEMBER".equals(decision.action()) && !remember
                    || Set.of("EXERCISE","INBODY").contains(decision.action()) && !decision.action().equals(media))
                throw new AiRunAccessDeniedException("Dialogue tool outside authorized scope");
            if (active!=null && owner && ExerciseTaskV33.v34()
                    && decision.slots().get("exerciseTask") instanceof ExerciseTaskV33.Pending waiting) {
                new ExerciseTaskV33(jdbcTemplate,actor,id,active.draftId(),active.revision()).waitFor(waiting);
                return new DialogueV6.Decision("ASK",null,null,null,Map.of(),decision.reply());
            }
            return decision;
        }

        private WorkflowRouterModels.WorkflowRoutingDecision route(DialogueV6.Decision d) {
            var type = switch (d.action()) {
                case "KNOWLEDGE", "INFO", "BLOCK" -> WorkflowRouterModels.WorkflowRoute.KNOWLEDGE_QUERY;
                case "ASK" -> WorkflowRouterModels.WorkflowRoute.NEEDS_CLARIFICATION;
                case "INBODY" -> WorkflowRouterModels.WorkflowRoute.INBODY_EXTRACT;
                case "EXERCISE" -> WorkflowRouterModels.WorkflowRoute.EXERCISE_IDENTIFY;
                case "CREATE", "CONTINUE", "ADD", "RETRY" -> "MEALS".equals(d.scope())
                        ? WorkflowRouterModels.WorkflowRoute.NUTRITION_MEAL_PLAN : WorkflowRouterModels.WorkflowRoute.PLAN_RANGE_CREATE;
                default -> WorkflowRouterModels.WorkflowRoute.DRAFT_COMMAND;
            };
            var period = active == null ? null : active.resolvedPeriod();
            if (d.startDate()!=null && d.durationDays()!=null)
                period = AgentResolvedPeriod.resolved(d.startDate(),d.startDate().plusDays(d.durationDays()),time,"","DIALOGUE_V6");
            return new WorkflowRouterModels.WorkflowRoutingDecision(type,null,
                    budget.usedModelCalls()>0 ? WorkflowRouterModels.ResolutionMethod.LLM : WorkflowRouterModels.ResolutionMethod.CODE,
                    WorkflowRouterModels.WorkflowCapabilityStatus.SUPPORTED,
                    period == null ? AgentResolvedPeriod.noDateExpression() : period,null,
                    active == null ? null : active.draftId(),active == null ? null : active.revision(),"NONE","",null,null);
        }

        private TurnOutcome result(String type, String reason, String detail, WorkflowDraftSummary summary) {
            boolean ask = "CLARIFICATION_REQUIRED".equals(type);
            return new TurnOutcome(ask ? null : detail, ask ? detail : null,type,reason,List.of(),null,
                    buildRouterSteps(budget),"SUCCEEDED",null,null,summary);
        }

        private TurnOutcome ask(String detail) {
            return result("CLARIFICATION_REQUIRED","WF_CONTEXT_NEEDS_INPUT",detail,null);
        }

        private TurnOutcome execute(DialogueV6.Decision d, String text) {
            try {
                return switch(d.action()) {
                    case "INFO","REMEMBER","FORGET" -> result("INFORMATION","NONE",d.reply(),null);
                    case "BLOCK" -> result("BLOCKED","RULE_BLOCKED",d.reply(),null);
                    case "ASK" -> active!=null && d.reply()!=null && d.reply().startsWith("Để thêm bài, ")
                            && Boolean.parseBoolean(System.getenv("AI_AGENT_V28_ENABLED"))
                            ? remindPlan(active,budget,d.reply()) : ask(d.reply());
                    case "CANCEL_PENDING" -> {
                        if (pending == null || active != null) yield ask(null);
                        pendingWrite = new PendingPlan("",null,null,Map.of(),"",true);
                        yield result("INFORMATION","NONE",d.reply(),null);
                    }
                    case "CREATE", "CONTINUE" -> active == null ? create(d) : update(d);
                    case "ADD", "RESCHEDULE", "RETRY", "SHOW", "ACCEPT", "REJECT", "CANCEL" -> update(d);
                    case "EDIT","UNDO" -> {
                        if (active == null || planGraph == null) yield ask(null);
                        var outcome = editVerified(actor,conv,run,turn,key,text,time,budget,drafts,active,"UNDO".equals(d.action()),d.patch());
                        yield outcome == null ? remindPlan(active,budget,
                                "UNDO".equals(d.action()) ? "PATCH_ERR:UNDO" : "PATCH_ERR:ACTION") : outcome;
                    }
                    default -> ask(null);
                };
            } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
                if ("WF_CONTEXT_QUERY_FAILED".equals(ex.getErrorCode()) && Boolean.parseBoolean(System.getenv("AI_AGENT_V29_ENABLED")))
                    return result("CLARIFICATION_REQUIRED",ex.getErrorCode(),"Chưa thể kiểm tra trạng thái giáo án. Bạn vui lòng gửi lại yêu cầu.",null);
                return result("BLOCKED",ex.getErrorCode(),null,null);
            }
        }

        private TurnOutcome create(DialogueV6.Decision d) {
            if (drafts == null || d.scope() == null || !plannerWrites.range() && !"MEALS".equals(d.scope())
                    || !mealPlansEnabled && !"WORKOUT".equals(d.scope()))
                return result("BLOCKED","WF_FEATURE_DISABLED",null,null);
            boolean resume = "CONTINUE".equals(d.action());
            if (resume && pending == null) return ask(null);
            var slots = resume ? PlanReply.merge(pending.slots(),d.slots()) : d.slots();
            if (d.durationDays() == null || d.startDate() == null || d.reply()!=null && !d.reply().isBlank()) {
                pendingWrite = new PendingPlan(d.scope(),d.durationDays(),d.startDate(),slots,d.reply(),false);
                return ask(d.reply());
            }
            var routing = route(d);
            if ("MEALS".equals(d.scope())) {
                if (remember && PlanPreferenceMemory.enabled19()) {
                    var pref=PlanPreferenceMemory.load(jdbcTemplate,actor,periodId,time.frozenAt());
                    if (pref!=null) slots=pref.supply19(slots,false,true);
                }
                return executeNutritionMealPlan(actor,conv,turn,run,time,routing,key,budget,Map.of(),slots,false,turn,0);
            }
            boolean both = "BOTH".equals(d.scope());
            var joint = new JointGeneration();
            if (remember) {
                var pref = PlanPreferenceMemory.load(jdbcTemplate,actor,periodId,time.frozenAt());
                if (pref != null) {
                    var filled = pref.supply19(slots,true,both);
                    joint.remembered.addAll(filled.keySet());
                    joint.remembered.removeAll(slots.keySet());
                    slots = filled;
                }
            }
            var training = executePlanRangeContextPreparation(actor,conv,turn,run,time,routing,key,budget,slots,both,joint);
            if (!both || training.pendingDraftCommand()==null) return training;
            var food = joint.meals;
            if (food == null && training.pendingDraftCommand().initialStatus()==AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY)
                food = executeNutritionMealPlan(actor,conv,turn,run,time,routing,key,budget,Map.of(),slots,true,turn,0);
            return food!=null && "BLOCKED".equals(food.resultType()) ? food : combinedProposal(training,food,budget);
        }

        private TurnOutcome update(DialogueV6.Decision d) {
            if (active == null || !plannerWrites.permits(active.workflowType())) return ask(null);
            var commands = workflowCommandServiceProvider.getObject();
            var id = active.draftId();
            int rev = active.revision();
            var type = active.workflowType();
            boolean range = type == AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE;
            boolean nutrition = type == AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN;
            var payload = active.payload();
            var commandKey = "chat:" + key;
            if ("SHOW".equals(d.action())) return snapshot(active);
            if (Set.of("ACCEPT","REJECT","CANCEL").contains(d.action())) {
                var action = AiWorkflowCommandModels.DecisionAction.valueOf(d.action());
                var receipt = commands.decideDraft(actor,id,new AiWorkflowCommandModels.WorkflowDecisionRequest(
                        rev,commandKey,action,"ACCEPT".equals(d.action()) ? "SAVE_AS_NEW_TEMPLATE" : null,null));
                return result("INFORMATION","NONE",null,new WorkflowDraftSummary(id,type.name(),receipt.revision(),receipt.status().name()));
            }
            if (!range && !nutrition) return ask(null);
            boolean retry = "RETRY".equals(d.action());
            if (retry && (active.status()==AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY || editableMenuPreview(active)))
                return snapshot(active);
            if (range && retry && Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED"))
                    && active.missingData() != null && active.missingData().contains("WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN")) {
                var receipt = commands.clarifyDraft(actor,id,new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                        rev,commandKey,"REVALIDATE_PLAN_RANGE",Map.of()), active.timeContext(),null,budget);
                return snapshot(drafts.getDraft(actor,id,receipt.revision()));
            }
            boolean add = "ADD".equals(d.action());
            boolean rangeReady = range && "PASSED".equals(payload.get("validationStatus"));
            boolean pendingFood = Boolean.TRUE.equals(payload.get("combinedRequested"))
                    && !(payload.get("nutritionPlan") instanceof Map<?,?>);
            boolean foodOnly = d.slots().keySet().stream().allMatch(k -> Set.of("temporaryGoal",
                    "dietaryPreferences","foodRestrictions","noAllergiesReported","allergies").contains(k));
            if (Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED")) && range && !rangeReady
                    && active.missingData()!=null && active.missingData().contains("WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN")
                    && foodOnly && !d.slots().isEmpty() && !d.slots().containsKey("temporaryGoal")
                    && d.durationDays()==null && d.startDate()==null) return snapshot(active);
            if (add && (range != "MEALS".equals(d.scope()) || !mealPlansEnabled
                    || range && payload.containsKey("nutritionPlan"))) return ask(null);
            if (range && !rangeReady && add) {
                if (active.status()!=AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT || !foodOnly) return ask(null);
                var updated = new LinkedHashMap<>(payload);
                updated.put("combinedRequested",true);
                updated.put("pendingMealProfile",diet(active,d.slots()));
                return snapshot(drafts.commitCombinedRevision(actor,new AiWorkflowDraftModels.CommitRevisionCommand(
                        id,rev,active.status(),active.status(),key,run,active.timeContext(),active.resolvedPeriod(),
                        active.sourceVersions(),updated,active.explanation(),active.missingData(),active.clarification(),
                        active.warnings(),active.references())));
            }
            if (AgentRecovery.enabled() && range && pendingFood && rangeReady && (retry || add)
                    && d.slots().isEmpty() && Boolean.TRUE.equals(AgentRecovery.current(payload,rev).get("stopped")))
                return snapshot(active);
            if (add || pendingFood && rangeReady && foodOnly && (retry || !d.slots().isEmpty())) {
                if (!(payload.get("validatedRevision") instanceof Number version) || version.intValue()!=rev
                        || active.resolvedPeriod()==null || active.resolvedPeriod().startDate()==null) return ask(null);
                return appendComponent(actor,conv,turn,run,key,budget,drafts,active,range,retry,d.slots());
            }
            if (!retry && d.slots().isEmpty() && d.durationDays()==null && d.startDate()==null) return ask(null);
            var patch = new LinkedHashMap<>(d.slots());
            AgentResolvedPeriod requested = null;
            if (range) {
                if (d.startDate()!=null || d.durationDays()!=null) {
                    var period = active.resolvedPeriod();
                    if (period==null || period.startDate()==null) return ask(null);
                    var from = d.startDate()==null ? period.startDate() : d.startDate();
                    int days = d.durationDays()==null ? period.totalDays() : d.durationDays();
                    requested = AgentResolvedPeriod.resolved(from,from.plusDays(days),time,"","DIALOGUE_V6");
                }
            } else {
                if (!foodOnly) return ask(null);
                patch = new LinkedHashMap<>(diet(active,d.slots()));
                if (payload.get("days") instanceof Map<?,?> days && !days.isEmpty()) patch.put("regenerateMeals",true);
            }
            var receipt = commands.clarifyDraft(actor,id,new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                    rev,commandKey,range ? "PROVIDE_RANGE_PREFERENCES" : "PROVIDE_DIETARY_PREFERENCES",patch),
                    retry ? active.timeContext() : time,requested,budget);
            return snapshot(drafts.getDraft(actor,id,receipt.revision()));
        }

        private TurnOutcome snapshot(AiWorkflowDraftModels.WorkflowDraftView draft) {
            var summary = new WorkflowDraftSummary(draft.draftId(),draft.workflowType().name(),draft.revision(),draft.status().name());
            return draft.status()==AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                    ? result("PROPOSAL_DRAFT","NONE",null,summary)
                    : result("CLARIFICATION_REQUIRED","WF_CONTEXT_NEEDS_INPUT",null,summary);
        }

        TurnOutcome render(DialogueV6.Decision d, TurnOutcome out) {
            if ("KNOWLEDGE".equals(d.action()) && (!"BLOCKED".equals(out.resultType())
                    || out.assistantMessage()!=null && !out.assistantMessage().isBlank())
                    || Set.of("INFO","ASK","BLOCK","EXERCISE","INBODY").contains(d.action())
                    || d.reply()!=null && !d.reply().isBlank() && out.pendingDraftCommand()==null
                    && out.existingDraftSummary()==null && !"BLOCKED".equals(out.resultType())) return out;
            var cmd = out.pendingDraftCommand();
            var summary = out.existingDraftSummary();
            var view = summary == null || Set.of("ACCEPT","REJECT","CANCEL").contains(d.action()) ? null
                    : drafts.getDraft(actor,summary.draftId(),summary.revision());
            var period = cmd!=null ? cmd.resolvedPeriod() : view==null ? null : view.resolvedPeriod();
            var payload = cmd!=null ? cmd.payload() : view==null ? Map.<String,Object>of() : view.payload();
            var clarification = cmd!=null ? cmd.clarification() : view==null ? null : view.clarification();
            var missing = fields(cmd!=null ? cmd.missingData() : view==null ? null : view.missingData(),clarification);
            var menu = payload.get("nutritionPlan") instanceof Map<?,?> m ? m : payload;
            boolean workout = "PASSED".equals(payload.get("validationStatus")) && payload.get("days") instanceof Map<?,?> w && !w.isEmpty();
            boolean meals = period!=null && period.startDate()!=null && Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(menu.get("validationStatus")))
                    && PlanGenerationGuard.completeMeals(menu.get("days"),period);
            if (meals && "UNVERIFIED".equals(menu.get("validationStatus"))) {
                missing = new java.util.ArrayList<>(missing);
                missing.addFirst("UNVERIFIED_MENU");
            }
            String detail = null;
            if (Set.of("EDIT","UNDO").contains(d.action()))
                detail = out.clarificationQuestion()!=null ? out.clarificationQuestion() : out.assistantMessage();
            else if (clarification!=null && clarification.containsKey("graphAction") && clarification.get("message") instanceof String msg)
                detail = msg;
            boolean combined = Boolean.TRUE.equals(payload.get("combinedRequested")) || "BOTH".equals(d.scope());
            Map<String,Object> audit = dialogueV6.v7Enabled
                    ? DialogueContextV7.audit(payload,combined ? "BOTH" : d.scope(),workout,meals) : null;
            if (budget.trace != null && audit != null && "PROPOSAL_DRAFT".equals(out.resultType())
                    && (combined || "WORKOUT".equals(d.scope()) || "MEALS".equals(d.scope()))) {
                budget.trace.review(audit, combined ? "BOTH" : d.scope(),
                        period == null || period.startDate() == null ? 0 : period.totalDays(), workout, meals);
            }
            String reply = dialogueV6.render(new DialogueV6.Render(d.action(),d.scope(),out.resultType(),out.reasonCode(),
                    missing,period==null || period.startDate()==null ? null : period.totalDays(),workout,meals,
                    combined,detail!=null && detail.length()<=500 ? detail : null,audit),budget);
            if (reply==null || reply.isBlank()) {
                if ((detail==null || !detail.startsWith("PATCH_"))
                        && (out.assistantMessage()!=null || out.clarificationQuestion()!=null)
                        && (budget.trace == null || !budget.trace.needsReview())) return out;
                reply = "Không tải được phản hồi. Hãy kiểm tra trạng thái hiện tại trước khi thử lại.";
            }
            if (budget.trace != null && "PROPOSAL_DRAFT".equals(out.resultType()))
                reply = budget.trace.annotate(reply);
            if (Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED")) && workout
                    && Set.of("SHOW","RETRY").contains(d.action())
                    && payload.get("validationReport") instanceof Map<?,?> report
                    && report.get("findings") instanceof List<?> findings) {
                var checked = new java.util.ArrayList<String>();
                for (Object entry : findings) {
                    if (entry instanceof Map<?,?> f && "WF24_BEFORE_EXISTING".equals(f.get("reasonCode"))
                            && f.get("message") instanceof String msg && checked.size()<4) checked.add(msg);
                }
                if (!checked.isEmpty()) reply = "Theo lần kiểm tra bản nháp, các buổi sau dự kiến kết thúc trước giờ tập cũ. "
                        + String.join("; ",checked) + ". " + reply;
            }
            if (Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED")) && missing.contains("WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN")
                    && "CLARIFICATION_REQUIRED".equals(out.resultType())) {
                reply = "Chưa thể loại trừ trùng giờ với buổi tập cũ. Mình chưa đổi lịch. Bạn muốn đổi giờ hay ngày tập? Sau khi xử lý lịch, bạn hãy xác nhận lại thông tin dị ứng.";
            }
            if (AgentRecovery.enabled() && view!=null && "CLARIFICATION_REQUIRED".equals(out.resultType())) {
                var recovery = AgentRecovery.current(payload,view.revision());
                if (!recovery.isEmpty()) reply = AgentRecovery.message(recovery);
            }
            boolean ask = "CLARIFICATION_REQUIRED".equals(out.resultType());
            return new TurnOutcome(ask ? null : reply,ask ? reply : null,out.resultType(),out.reasonCode(),
                    out.citations(),out.proposalDraft(),out.steps(),out.turnStatus(),out.recognition(),cmd,summary);
        }
    }

    private Map<String,Object> diet(AiWorkflowDraftModels.WorkflowDraftView draft, Map<String,Object> patch) {
        var payload = draft.payload();
        var menu = payload.get("nutritionPlan") instanceof Map<?,?> nested ? nested : payload;
        var profile = menu.get("dietaryProfile") instanceof Map<?,?> saved ? saved
                : payload.get("pendingMealProfile") instanceof Map<?,?> pending ? pending
                : payload.get("preferences") instanceof Map<?,?> prefs ? prefs : Map.of();
        var data = MealPlanChatPreferences.fromProfile(PlanReply.merge(MealPlanChatPreferences.fromProfile(profile),patch));
        data.put("useChatGoal",true);
        return data;
    }

    private TurnOutcome appendComponent(UUID actorId, ConversationSummary conv, UUID turnId, UUID runId,
            String operationKey, WorkflowRouterModels.WorkflowOperationBudget budget, AiWorkflowDraftService workflowDraftService,
            AiWorkflowDraftModels.WorkflowDraftView active, boolean range, boolean retry, Map<String,Object> slots) {
        var route = new WorkflowRouterModels.WorkflowRoutingDecision(
                range ? WorkflowRouterModels.WorkflowRoute.NUTRITION_MEAL_PLAN : WorkflowRouterModels.WorkflowRoute.PLAN_RANGE_CREATE,
                null, WorkflowRouterModels.ResolutionMethod.CODE, WorkflowRouterModels.WorkflowCapabilityStatus.SUPPORTED,
                active.resolvedPeriod(), null, active.draftId(), active.revision(), "NONE", "", null, null);
        var existing = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(conv.conversationId(), active.workflowType(),
                active.status(), operationKey, turnId, runId, active.timeContext(), active.resolvedPeriod(),
                active.sourceVersions(), active.payload(), active.explanation(), active.missingData(), active.clarification(),
                active.warnings(), active.references(), active.expiresAt());
        var previous = new TurnOutcome(null, null, "PROPOSAL_DRAFT", "NONE", List.of(), null,
                buildRouterSteps(budget), "SUCCEEDED", null, existing);
        var generated = range ? executeNutritionMealPlan(actorId, conv, turnId, runId, active.timeContext(), route, operationKey, budget,
                retry && slots.isEmpty()
                        && Integer.valueOf(active.revision()).equals(active.payload().get("partialRevision"))
                        && active.payload().get("partialMealDays") instanceof Map<?, ?> days ? days : Map.of(),
                dialogueV6==null ? Map.of() : diet(active,slots), true, PlanGraph.cycle(active), active.revision())
                : executePlanRangeContextPreparation(actorId, conv, turnId, runId, active.timeContext(), route, operationKey, budget,slots, false, new JointGeneration());
        boolean failedMeal = AgentRecovery.enabled() && range && generated.pendingDraftCommand()==null
                && !"BLOCKED".equals(generated.resultType()) && AgentRecovery.category(generated.reasonCode())!=null;
        if (!failedMeal && generated.pendingDraftCommand() == null && (!range || "BLOCKED".equals(generated.resultType())
                || active.payload().containsKey("partialMealDays"))) return generated;
        var result = range ? combinedProposal(previous, generated, budget) : combinedProposal(generated, previous, budget);
        var next = result.pendingDraftCommand();
        var payload = new LinkedHashMap<>(next.payload());
        if (range && Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED"))
                && generated.pendingDraftCommand()==null && "WF_PROVIDER_INVALID_OUTPUT".equals(generated.reasonCode())
                && !payload.containsKey("nutritionPlan") && !slots.isEmpty()) {
            var prior = active.payload().get("pendingMealProfile") instanceof Map<?,?> saved ? saved
                    : active.payload().get("preferences") instanceof Map<?,?> prefs ? prefs : Map.of();
            payload.put("pendingMealProfile", MealPlanChatPreferences.forRetry(prior,slots));
        }
        var clarification = next.clarification();
        if (failedMeal) {
            var prior = AgentRecovery.current(active.payload(),active.revision());
            var prefs = diet(active,slots);
            boolean changed = !prefs.equals(diet(active,Map.of()));
            var cp = AgentRecovery.failure(prior,active.revision()+1,generated.reasonCode(),changed);
            payload.put("agentRecovery",cp);
            payload.put("pendingMealProfile",MealPlanChatPreferences.fromProfile(prefs));
            if (!changed && Integer.valueOf(active.revision()).equals(active.payload().get("partialRevision"))
                    && active.payload().get("partialMealDays") instanceof Map<?,?>) {
                payload.put("partialRevision",active.revision()+1);
            } else {
                payload.remove("partialMealDays");
                payload.remove("partialRevision");
            }
            clarification = Map.of("graphAction","RETRY","reasonCode",generated.reasonCode(),
                    "message",AgentRecovery.message(cp),"clarificationType","PROVIDE_DIETARY_PREFERENCES");
        } else {
            payload.remove("agentRecovery");
            payload.remove("partialMealDays");
            payload.remove("partialRevision");
        }
        if ("PASSED".equals(payload.get("validationStatus"))) payload.put("validatedRevision", active.revision() + 1);
        if (payload.get("nutritionPlan") instanceof Map<?,?> mealPayload) {
            Map<String,Object> nutrition = new LinkedHashMap<>();
            mealPayload.forEach((k,v) -> nutrition.put(k.toString(), v));
            nutrition.put("validatedRevision", active.revision() + 1);
            payload.put("nutritionPlan", nutrition);
        }
        AiWorkflowDraftModels.WorkflowDraftView committed;
        try {
            committed = workflowDraftService.commitCombinedRevision(actorId, new AiWorkflowDraftModels.CommitRevisionCommand(
                active.draftId(), active.revision(), active.status(), next.initialStatus(), operationKey, runId,
                active.timeContext(), active.resolvedPeriod(), next.sourceVersions(), payload, next.explanation(),
                next.missingData(), clarification, next.warnings(), next.references()));
        } catch (AiRunLifecycleConflictException conflict) {
            var latest = workflowDraftService.getDraft(actorId,active.draftId(),null);
            if (latest.status() == AiWorkflowDraftModels.WorkflowDraftStatus.CANCELLED) {
                return new TurnOutcome(null, null, "BLOCKED", "CANCELLED", List.of(), null, buildRouterSteps(budget), "FAILED");
            }
            if (latest.revision()!=active.revision()) {
                return new TurnOutcome(null, "Đề xuất đã thay đổi. Vui lòng xem lại bản mới nhất.",
                        "CLARIFICATION_REQUIRED", "WF_REVISION_CONFLICT", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            }
            throw conflict;
        }
        return new TurnOutcome(result.assistantMessage(), result.clarificationQuestion(), result.resultType(), result.reasonCode(),
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, new WorkflowDraftSummary(
                committed.draftId(), committed.workflowType().name(), committed.revision(), committed.status().name()));
    }

    private PlanTurn.Decision planNextTurn(UUID actor, ConversationSummary conv, int index, Instant at,
            UUID runId, String text, AgentTimeContext time, boolean remember, AiWorkflowDraftService drafts,
            WorkflowRouterModels.WorkflowOperationBudget budget) {
        if (planTurn == null || !v4Enabled || planGraph == null || drafts == null
                || !actor.equals(conv.subjectId()) || !"STUDENT".equals(conv.actorRole())
                || DraftInterpreter.privateRequest(text)) return null;
        var period = resolveAuthoritativeCoachingPeriodId(conv.subjectId());
        var conversation = conv.conversationId();
        var ids = loadOpenDraftIds(conversation, actor);
        var draft = ids.size() == 1 ? drafts.getDraft(actor, ids.getFirst(), null) : null;
        var pending = ids.size() <= 1 && index > 1
                ? PendingPlan.load(jdbcTemplate, objectMapper, actor, conversation, conv.subjectId(), period, at) : null;
        boolean answeringCalendar = draft != null && pending != null && pending.acceptsCalendarReply(
                PlanIntent.parse(text,time,dateResolver),draft.workflowType().name());
        var state = answeringCalendar ? PlanTurnBinding.State.from(0,null,pending)
                : PlanTurnBinding.State.from(ids.size(),draft,ids.isEmpty() ? pending : null);
        var decision = planTurn.decide(text, state.context(), state.collecting(), state.missing(),
                state.pendingScope(), remember, budget);
        // Never let an inference that raced a new turn, revision, cancellation or revocation choose a write target.
        var current = loadAndVerifyAccess(actor, conversation);
        if (!conv.subjectId().equals(current.subjectId())
                || !java.util.Objects.equals(period, resolveAuthoritativeCoachingPeriodId(conv.subjectId()))
                || !java.util.Objects.equals(index, jdbcTemplate.queryForObject(
                        "select max(turn_index) from fitness.ai_conversation_turns where conversation_id=?",
                        Integer.class, conversation))
                || !ids.equals(loadOpenDraftIds(conversation, actor))
                || draft != null && !java.util.Objects.equals(draft.revision(), drafts.getDraft(actor, ids.getFirst(), null).revision())
                || ids.size() <= 1 && index > 1 && !java.util.Objects.equals(pending, PendingPlan.load(
                        jdbcTemplate, objectMapper, actor, conversation, conv.subjectId(), period, clock.instant()))
                || aiRunRepository.findById(runId).filter(run -> !run.isTerminal()).isEmpty()) {
            return PlanTurn.ask("TARGET");
        }
        return decision;
    }

    private TurnOutcome handleV4(UUID actor, ConversationSummary conv, UUID runId, UUID turnId, String operationKey,
            String message, AgentTimeContext time, WorkflowRouterModels.WorkflowOperationBudget budget,
            AiWorkflowDraftService drafts) {
        if (!v4Enabled || planGraph==null || drafts==null || DraftInterpreter.privateRequest(message)) return null;
        String lower=message.toLowerCase(java.util.Locale.ROOT).strip();
        if (lower.matches("(?U)(?:(?:xin )?chào|xin chao|chao|hello|hi|hey|hé[ -]?(?:lu|lô|lù)|he[ -]?(?:lu|lo)|hí)(?: (?:bạn|ban|gymstar|coach|bot))?[ !.,?👋]*")) {
            return new TurnOutcome("Chào bạn! Bạn muốn mình giúp lên lịch tập, gợi ý thực đơn hay giải đáp câu hỏi về tập luyện?",
                    null,"INFORMATION","NONE",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        }
        if (!actor.equals(conv.subjectId()) || !"STUDENT".equals(conv.actorRole())) return null;
        var ids=loadOpenDraftIds(conv.conversationId(),actor);
        if (ids.size()!=1) return null;
        var active=drafts.getDraft(actor,ids.getFirst(),null);
        if (active.workflowType()!=AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                || active.status()!=AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY) return null;
        return editVerified(actor,conv,runId,turnId,operationKey,message,time,budget,drafts,active,null,null);
    }

    // Evidence may be incomplete even when every meal exists. Keep the original evidence gate.
    private static boolean editableMenuPreview(AiWorkflowDraftModels.WorkflowDraftView view) {
        if (view==null || view.workflowType()!=AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN
                || view.status()!=AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT
                || view.resolvedPeriod()==null || view.resolvedPeriod().startDate()==null) return false;
        var menu=view.payload();
        return "UNVERIFIED".equals(menu.get("validationStatus"))
                && Boolean.FALSE.equals(menu.get("mealPlanValidationPending"))
                && menu.get("validatedRevision") instanceof Number rev && rev.intValue()==view.revision()
                && PlanGenerationGuard.completeMeals(menu.get("days"),view.resolvedPeriod());
    }

    private TurnOutcome editVerified(UUID actor, ConversationSummary conv, UUID runId, UUID turnId, String operationKey,
            String message, AgentTimeContext time, WorkflowRouterModels.WorkflowOperationBudget budget,
            AiWorkflowDraftService drafts, AiWorkflowDraftModels.WorkflowDraftView active, Boolean graphUndo,
                                     PlanPatch.Decision plannedPatch) {
        boolean mealOnly=graphUndo!=null && active.workflowType()==AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN;
        boolean preview=mealOnly && editableMenuPreview(active);
        if ((!mealOnly && active.workflowType()!=AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE)
                || (!preview && active.status()!=AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY)) return null;
        var period=active.resolvedPeriod();
        if (period==null || period.startDate()==null || period.endExclusive()==null) return null;
        var original=active.payload();
        var ref=original.get("editReference") instanceof Map<?,?> r && Integer.valueOf(active.revision()).equals(r.get("revision"))
                && Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                  SELECT workflow_draft_id=? FROM fitness.ai_conversation_turns
                  WHERE conversation_id=? AND id<>? ORDER BY turn_index DESC LIMIT 1
                  """,Boolean.class,active.draftId(),conv.conversationId(),turnId)) ? r : Map.of();
        String reference=ref.get("date") instanceof String d ? d : null;
        if (reference==null && ref.get("day") instanceof String day && day.matches("[1-9][0-9]?"))
            reference=period.startDate().plusDays(Integer.parseInt(day)-1L).toString();
        String lower = graphUndo == null ? message.toLowerCase(java.util.Locale.ROOT).strip() : "";
        boolean undo=graphUndo != null ? graphUndo : lower.matches("(?:thôi )?(?:hoàn tác(?: thao tác vừa rồi)?|đổi lại như cũ|giữ nguyên như cũ)[.!]*")
                && Boolean.TRUE.equals(ref.get("verifiedPatch")) && active.revision()>1;
        if (undo && (!Boolean.TRUE.equals(ref.get("verifiedPatch")) || active.revision()<=1)) return null;
        var dates = graphUndo != null && original.get("days") instanceof Map<?,?> calendar
                ? calendar.entrySet().stream().filter(e -> e.getValue() instanceof Map<?,?> day
                        && day.get("exercises") instanceof List<?> rows && !rows.isEmpty())
                    .map(e -> e.getKey().toString()).sorted().toList() : null;
        var decision=undo ? null : plannedPatch!=null ? plannedPatch
                : planGraph.edit(message,time,period,reference,budget,dates);
        if (graphUndo!=null && !undo && "PASS".equals(decision.action())) return null;
        if (!undo && "PASS".equals(decision.action())) {
            // A date in a negative/unsupported edit must never become a new start date.
            String folded=PlanAvailability.fold(lower);
            if (folded.matches("(?s).*\\b(?:mai|ngay kia|hom nay|hom do|hom ay|ngay \\d{1,2})\\b.*")
                    && folded.matches("(?s).*\\b(?:xoa|bo|huy|nghi|k tap|ko tap|khong tap)\\b.*")
                    && !folded.contains("bo bai") && !folded.contains("bo mon"))
                return remindPlan(active,budget,"Bạn muốn nghỉ tập, bỏ thực đơn hay cả hai vào ngày nào? Bản nháp vẫn giữ nguyên.");
            return null;
        }
        if (!undo && !"PATCH".equals(decision.action())) return remindPlan(active,budget,decision.question());
        boolean validated=mealOnly ? Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(original.get("validationStatus")))
                : "PASSED".equals(original.get("validationStatus"));
        if (!plannerWrites.permits(active.workflowType()) || !validated
                || !(original.get("validatedRevision") instanceof Number rev) || rev.intValue()!=active.revision())
            return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:STALE" : "Bản nháp chưa sẵn sàng để sửa. Bạn kiểm tra lại bản mới nhất nhé.");
        try {
            var w=mealOnly ? Map.<String,Object>of() : PlanPatch.map(original.get("days"));
            var menu=mealOnly ? new LinkedHashMap<>(original) : original.get("nutritionPlan")==null ? null : new LinkedHashMap<>(PlanPatch.map(original.get("nutritionPlan")));
            var m=menu==null ? Map.<String,Object>of() : PlanPatch.map(menu.get("days"));
            if (menu!=null && (!(menu.get("validatedRevision") instanceof Number n) || n.intValue()!=active.revision()
                    || !Boolean.FALSE.equals(menu.get("mealPlanValidationPending"))))
                return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:STALE" : "Thực đơn đã thay đổi. Bạn kiểm tra lại phiên bản hiện tại nhé.");
            PlanPatch.Result patch;
            if (undo) {
                var prior=drafts.getDraft(actor,active.draftId(),active.revision()-1);
                if (!prior.sourceVersions().equals(active.sourceVersions()) || !prior.resolvedPeriod().equals(period))
                    return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:UNDO" : "Dữ liệu đã thay đổi, mình chưa thể hoàn tác an toàn.");
                var ow=mealOnly ? Map.<String,Object>of() : PlanPatch.map(prior.payload().get("days"));
                var om=mealOnly ? PlanPatch.map(prior.payload().get("days")) : menu==null ? Map.<String,Object>of() : PlanPatch.map(PlanPatch.map(prior.payload().get("nutritionPlan")).get("days"));
                patch=new PlanPatch.Result(ow,om,!ow.equals(w),!om.equals(m),false,null,"hoàn tác lần sửa gần nhất");
            } else {
                if (ExerciseTaskV33.v36() && decision.operations()!=null
                        && decision.operations().stream().anyMatch(op -> "SKIP_WORKOUT".equals(op.kind()))) {
                    var pending=new ExerciseTaskV33(jdbcTemplate,actor,conv.conversationId(),active.draftId(),active.revision()).pending();
                    if (graphUndo==null || mealOnly || decision.swap()!=null || decision.operations().size()!=1
                            || pending==null || !pending.valid() || !"REST_CONFIRM".equals(pending.missing())
                            || !pending.date().equals(String.valueOf(decision.operations().getFirst().date())))
                        return remindPlan(active,budget,"PATCH_ERR:STALE");
                }
                if (decision.swap()!=null) {
                    var swap=decision.swap();
                    if (graphUndo==null || decision.operations()==null || !decision.operations().isEmpty()
                            || swap.date()==null || swap.date().isBefore(time.localToday())
                            || swap.date().isBefore(period.startDate()) || !swap.date().isBefore(period.endExclusive()))
                        throw new PlanPatch.Invalid("Yêu cầu thay thế không hợp lệ.");
                    patch=PlanPatch.replace(w,m,swap,name->{
                        var context=rangeContextBuilderProvider.getObject().build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                                actor,conv.actorRole(),conv.subjectId(),"PLAN_RANGE_CREATE",active.timeContext(),period,
                                PlanPatch.map(original.get("preferences")),false));
                        return context.planDecisionAuthorized() && context.readiness()==WorkflowRangeContextModels.ReadinessStatus.READY
                                ? planRangeGenerationServiceProvider.getObject().editCandidate(context,name) : null;
                    });
                } else if (decision.operations().size()==1 && decision.operations().getFirst().dayEdit()) {
                    var op=decision.operations().getFirst();
                    if (graphUndo==null || mealOnly || op.destination()==null || op.destination().isBefore(time.localToday()))
                        throw PlanPatch.dayError(false);
                    patch=WorkoutDayEdit.apply(w,m,op);
                } else if (ExerciseTaskV33.v35() && decision.operations().size()==1
                        && "CANCEL_SESSION".equals(decision.operations().getFirst().kind())) {
                    if (graphUndo==null || mealOnly) throw PlanPatch.exerciseError();
                    var op=decision.operations().getFirst();
                    var state=new ExerciseTaskV33(jdbcTemplate,actor,conv.conversationId(),active.draftId(),active.revision()).pending();
                    if (state==null || !"SESSION_CONFIRM".equals(state.missing()) || !state.valid()
                            || !state.date().equals(op.date().toString()) || !state.refs().getFirst().equals(op.time())
                            || !ExerciseTaskV33.v36() && !Set.of("dong y","xac nhan","xac nhan huy buoi").contains(PlanAvailability.fold(message).trim()))
                        return remindPlan(active,budget,"PATCH_ERR:STALE");
                    patch=ExerciseEdit.cancelSession(w,m,op);
                } else if (ExerciseTaskV33.batch(decision.operations())) {
                    if (graphUndo==null || mealOnly) throw PlanPatch.exerciseError();
                    var task=new ExerciseTaskV33(jdbcTemplate,actor,conv.conversationId(),active.draftId(),active.revision());
                    var first=decision.operations().getFirst().exercise();
                    boolean confirm=first.startsWith("V33:YES:");
                    if (first.startsWith("V33:NO:"))
                        return remindPlan(active,budget,task.consume(first.substring(7))
                                ? "Đã hủy đề xuất thêm bài. Bản nháp giữ nguyên." : "PATCH_ERR:STALE");
                    var old=task.current();
                    if (ExerciseTaskV33.v35() && !confirm && old!=null)
                        return remindPlan(active,budget,"Bạn có đề xuất chưa xác nhận. Hãy xác nhận hoặc hủy đề xuất trước khi thêm bài khác.");
                    if (confirm && (old==null || !first.substring(8).equals(old.receipt())
                            || old.items().size()!=decision.operations().size()))
                        return remindPlan(active,budget,"PATCH_ERR:STALE");
                    if (confirm && ExerciseTaskV33.v36() && Boolean.parseBoolean(System.getenv("AI_AGENT_V361_ENABLED"))
                            && !ExerciseTaskV33.verifiedGear(old, message))
                        return remindPlan(active,budget,"Bạn cần xác nhận đồng ý thêm bài và có đủ dụng cụ. Bản nháp giữ nguyên.");
                    var prefs=PlanPatch.map(original.get("preferences"));
                    var ctx=rangeContextBuilderProvider.getObject().build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                            actor,conv.actorRole(),conv.subjectId(),"PLAN_RANGE_CREATE",active.timeContext(),period,prefs,false));
                    if (!ctx.planDecisionAuthorized() || ctx.readiness()!=WorkflowRangeContextModels.ReadinessStatus.READY)
                        throw PlanPatch.exerciseError();
                    int idx=jdbcTemplate.queryForObject("SELECT turn_index FROM fitness.ai_conversation_turns WHERE id=?",Integer.class,turnId);
                    var images=EntityMemoryV30.images(jdbcTemplate,actor,conv.conversationId(),idx);
                    var items=new java.util.ArrayList<ExerciseTaskV33.Item>();
                    var days=w;
                    var summary=new java.util.StringJoiner(", ");
                    for (var op:decision.operations()) {
                        String date=op.date().toString();
                        if (op.date().isBefore(time.localToday()) || !days.containsKey(date)) throw PlanPatch.exerciseError();
                        if (!confirm && !op.exercise().startsWith("V33:ADD:")) throw PlanPatch.exerciseError();
                        var saved=confirm?old.items().get(items.size()):null;
                        String itemRef=confirm?saved.ref():op.exercise().substring(8);
                        String name=EntityMemoryV30.name(itemRef.matches("T[0-9]+")?images.get(itemRef):itemRef);
                        if (name==null || confirm && (!op.exercise().equals(first) || !saved.date().equals(date) || !saved.name().equals(name)))
                            return remindPlan(active,budget,"PATCH_ERR:STALE");
                        var titles=EntityMemoryV30.titles(Map.of(date,days.get(date)),"exercises","displayName").getOrDefault(date,List.of());
                        if (titles.stream().anyMatch(t->ExerciseEdit.canonical(t).equalsIgnoreCase(name)))
                            return remindPlan(active,budget,"Ngày "+date+" đã có "+name+". Chưa thêm bài nào. Bạn muốn đổi đề xuất không?");
                        var add=new PlanPatch.Op("ADD_EXERCISE",op.date(),null,null,null,null,name,1,null,
                                "Pull Up".equals(name)?1:null,"Pull Up".equals(name)?"REPS":null);
                        // A user-skipped day has no existing session. Preview the new one explicitly.
                        String newStart=ExerciseTaskV33.v35() && PlanPatch.skipped(days.get(date)) ? "10:00" : null;
                        if (newStart!=null) summary.add("buổi mới lúc "+newStart+" (giữ các bài cũ ở trạng thái đã bỏ)");
                        days=ExerciseEdit.apply(days,m,add,message,prefs,
                                candidate->planRangeGenerationServiceProvider.getObject().editCandidate(ctx,candidate),newStart,true).days();
                        items.add(new ExerciseTaskV33.Item(date,itemRef,name));
                        var detail="";
                        if (ExerciseTaskV33.v35()) {
                            var list=(List<?>)PlanPatch.map(days.get(date)).get("exercises");
                            for (var el:list) {
                                var exercise=PlanPatch.map(el);
                                if (name.equals(exercise.get("displayName")) && "CUSTOM".equals(exercise.get("source"))
                                        && !exercise.containsKey("difficulty"))
                                    detail=" ngoài thư viện, chưa xác minh dụng cụ và độ khó, "+exercise.get("count")
                                            +("REPS".equals(exercise.get("kind"))?" lần":" giây");
                            }
                        }
                        summary.add(name+" ("+date+")"+detail);
                    }
                    if (!confirm) {
                        task.save(items);
                        String equipment=(summary.toString().contains("Jump Rope")?" và có dây nhảy":"")
                                +(summary.toString().contains("Pull Up")?" và có xà đơn":"");
                        return remindPlan(active,budget,"Bạn đồng ý thêm "+summary+", mỗi bài 1 hiệp"+equipment+" không?");
                    }
                    if (!task.consume(old.receipt())) return remindPlan(active,budget,"PATCH_ERR:STALE");
                    patch=new PlanPatch.Result(days,m,true,false,false,items.getLast().date(),"thêm "+summary);
                } else if (decision.operations().size()==1 && decision.operations().getFirst().exerciseEdit()) {
                    if (graphUndo==null || mealOnly) throw PlanPatch.exerciseError();
                    var prefs=PlanPatch.map(original.get("preferences"));
                    var ctx=rangeContextBuilderProvider.getObject().build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                            actor,conv.actorRole(),conv.subjectId(),"PLAN_RANGE_CREATE",active.timeContext(),period,prefs,false));
                    if (!ctx.planDecisionAuthorized() || ctx.readiness()!=WorkflowRangeContextModels.ReadinessStatus.READY)
                        throw PlanPatch.exerciseError();
                    var exerciseOp=decision.operations().getFirst();
                    var target=exerciseOp.date().toString();
                    boolean confirmedImage=false;
                    if (EntityMemoryV30.enabled() && exerciseOp.exercise().matches("(?:OK)?T[0-9]+")) {
                        if (!"ADD_EXERCISE".equals(exerciseOp.kind()) || exerciseOp.time()!=null || exerciseOp.sets()!=null
                                || exerciseOp.amount()!=null || exerciseOp.date().isBefore(time.localToday()) || !w.containsKey(target))
                            throw PlanPatch.exerciseError();
                        var refId=exerciseOp.exercise().replaceFirst("^OK","");
                        int idx=jdbcTemplate.queryForObject("SELECT turn_index FROM fitness.ai_conversation_turns WHERE id=?",Integer.class,turnId);
                        var name=EntityMemoryV30.name(EntityMemoryV30.images(jdbcTemplate,actor,conv.conversationId(),idx).get(refId));
                        if (name==null) return remindPlan(active,budget,"PATCH_ERR:IMAGE_REFERENCE");
                        if (Boolean.TRUE.equals(PlanPatch.map(w.get(target)).get("isRestDay")))
                            return remindPlan(active,budget,"PATCH_ERR:REST_DAY");
                        String question=EntityMemoryV30.question(active.revision(),refId,name,exerciseOp.date());
                        if (!exerciseOp.exercise().startsWith("OK") && EntityMemoryV30.v32()) {
                            var titles=EntityMemoryV30.titles(w,"exercises","displayName").getOrDefault(target,List.of());
                            if (titles.stream().anyMatch(t->ExerciseEdit.canonical(t).equalsIgnoreCase(name)))
                                return remindPlan(active,budget,"Ngày "+target+" đã có "+name+". Bạn có muốn điều chỉnh số hiệp của bài này không?");
                            var probe=new PlanPatch.Op("ADD_EXERCISE",exerciseOp.date(),null,null,null,null,name,1,null,
                                    "Pull Up".equals(name)?1:null,"Pull Up".equals(name)?"REPS":null);
                            ExerciseEdit.apply(w,m,probe,message,prefs,
                                    candidate -> planRangeGenerationServiceProvider.getObject().editCandidate(ctx,candidate),null,true);
                        }
                        if (!exerciseOp.exercise().startsWith("OK")) return remindPlan(active,budget,question);
                        if (!Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                            SELECT EXISTS(SELECT 1 FROM fitness.ai_conversation_turns WHERE conversation_id=? AND turn_index=?
                              AND status='SUCCEEDED' AND workflow_draft_id=? AND clarification_question=?)
                            """,Boolean.class,conv.conversationId(),idx-1,active.draftId(),question)))
                            return remindPlan(active,budget,"PATCH_ERR:STALE");
                        confirmedImage=true;
                        exerciseOp=new PlanPatch.Op("ADD_EXERCISE",exerciseOp.date(),null,null,null,null,name,1,null,
                                "Pull Up".equals(name)?1:null,"Pull Up".equals(name)?"REPS":null);
                    }
                    String soloTime=null;
                    if (Boolean.parseBoolean(System.getenv("AI_AGENT_V29_ENABLED")) && w.containsKey(target)
                            && Boolean.TRUE.equals(PlanPatch.map(w.get(target)).get("isRestDay"))) {
                        if (!PlanPatch.skipped(w.get(target)) || !Set.of("ADD_EXERCISE","ADD_SESSION").contains(exerciseOp.kind()))
                            return remindPlan(active,budget,"PATCH_ERR:REST_DAY");
                        if (active.revision()<2) return remindPlan(active,budget,"PATCH_ERR:NO_ACTIVE_SESSION");
                        var prior=drafts.getDraft(actor,active.draftId(),active.revision()-1);
                        if (!prior.sourceVersions().equals(active.sourceVersions()) || !prior.resolvedPeriod().equals(period))
                            return remindPlan(active,budget,"PATCH_ERR:STALE");
                        var previous=PlanPatch.map(prior.payload().get("days")).get(target);
                        if (!(previous instanceof Map<?,?> oldDay) || !(oldDay.get("exercises") instanceof List<?> oldRows)
                                || oldRows.isEmpty()) return remindPlan(active,budget,"PATCH_ERR:NO_ACTIVE_SESSION");
                        String clock=exerciseOp.time()!=null?exerciseOp.time():String.valueOf(PlanPatch.map(oldRows.getFirst()).get("time"));
                        var prompt="Ngày nghỉ (bản "+active.revision()+") "+exerciseOp.date().format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy"))
                                +": chỉ tập "+exerciseOp.exercise()+" lúc "+clock
                                +(exerciseOp.sets()!=null?" "+exerciseOp.sets()+" hiệp":"")
                                +(exerciseOp.amount()!=null?" "+exerciseOp.amount()+("REPS".equals(exerciseOp.unit())?" lần":" giây"):"")
                                +" (1), hay khôi phục buổi cũ và thêm bài (2)? Bạn cũng có thể hủy.";
                        var choice=PlanAvailability.fold(message).trim();
                        boolean only=Set.of("1","chi tap bai moi","chi nhay day","chi tap nhay day","chi them nhay day").contains(choice);
                        boolean restore=Set.of("2","khoi phuc buoi cu va them bai","khoi phuc buoi cu va them nhay day").contains(choice);
                        if (!(only || restore) || !Boolean.TRUE.equals(jdbcTemplate.queryForObject("""
                                SELECT workflow_draft_id=? AND clarification_question=? AND status='SUCCEEDED'
                                FROM fitness.ai_conversation_turns WHERE conversation_id=? AND id<>?
                                ORDER BY turn_index DESC LIMIT 1
                                """, Boolean.class,active.draftId(),prompt,conv.conversationId(),turnId)))
                            return remindPlan(active,budget,prompt);
                        if (only) soloTime=clock;
                        else {
                            w=new LinkedHashMap<>(w);
                            w.put(target,previous);
                        }
                    }
                    patch=ExerciseEdit.apply(w,m,exerciseOp,message,prefs,
                            name -> planRangeGenerationServiceProvider.getObject().editCandidate(ctx,name),soloTime,confirmedImage);
                } else patch=PlanPatch.apply(w,m,decision.operations(),period.startDate(),period.endExclusive());
                if (decision.operations().stream().anyMatch(op->op.date().isBefore(time.localToday())))
                    return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:PAST" : "Ngày này đã qua. Bạn muốn chỉnh ngày nào sắp tới?");
            }
            if (!patch.trainingChanged() && !patch.mealsChanged())
                return new TurnOutcome(graphUndo!=null ? "PATCH_ERR:NO_CHANGE" : "Bản nháp đã đúng yêu cầu này. Mình giữ nguyên các ngày còn lại.",null,"INFORMATION","NONE",
                        List.of(),null,buildRouterSteps(budget),"SUCCEEDED",null,null,
                        new WorkflowDraftSummary(active.draftId(),active.workflowType().name(),active.revision(),active.status().name()));
            var payload=new LinkedHashMap<>(original);
            int next=active.revision()+1;
            List<String> missing=List.of();
            Map<String,Object> clarification=Map.of();
            if (patch.trainingChanged()) {
                var context=rangeContextBuilderProvider.getObject().build(new WorkflowRangeContextModels.BuildRangeContextRequest(
                    actor,conv.actorRole(),conv.subjectId(),"PLAN_RANGE_CREATE",active.timeContext(),period,
                    PlanPatch.map(original.get("preferences")),false));
                if (!context.planDecisionAuthorized() || context.readiness()!=WorkflowRangeContextModels.ReadinessStatus.READY
                        || !PlanSchedule.valid(patch.days(),original.get("preferences")))
                    return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:VALIDATION" : "Lịch sau khi sửa chưa khớp điều kiện hiện tại. Mình giữ nguyên bản nháp.");
                payload.put("days",patch.days());
                var report=planEditValidator.validate(context,patch.days(),List.of(),payload,active.sourceVersions());
                if (!report.passed()) {
                    if (!Set.of("NEEDS_INPUT","UNVERIFIED").contains(report.status().name()))
                        return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:VALIDATION" : "Thay đổi chưa vượt qua kiểm tra lịch tập. Mình giữ nguyên bản nháp.");
                    missing=report.findings().stream().filter(f->Set.of("NEEDS_INPUT","UNVERIFIED").contains(f.severity().name()))
                            .map(f->f.reasonCode()).distinct().toList();
                    if (missing.isEmpty()) return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:VALIDATION" : "Bạn kiểm tra lại điều kiện tập nhé.");
                    clarification=Map.of("clarificationType","REVALIDATE_PLAN_RANGE","wf22ValidationPending",true,
                            "validationLevel","WF22_DOMAIN_VALIDATED","validationStatus",report.status().name());
                }
                payload.remove("referenceReview");
                payload.put("validationReport",report);
                payload.put("validationStatus",report.status().name());
                payload.put("wf22ValidationPending",!report.passed());
            }
            if (menu!=null) {
                if (patch.mealsChanged()) {
                    var context=nutritionContextBuilderProvider.getObject().build(
                        new com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest(
                        actor,conv.actorRole(),conv.subjectId(),active.timeContext(),period,true,
                        menu.get("dietaryProfile") instanceof Map<?,?> profile ? MealPlanChatPreferences.fromProfile(profile) : Map.of()));
                    var result=nutritionMealPlanServiceProvider.getObject().revalidateEditedDraft(context,patch.food(),
                            "Điều chỉnh thực đơn",List.of(),List.of(),List.of(),List.of(),List.of());
                    if (!Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(result.validationStatus()))
                            || !PlanGenerationGuard.completeMeals(result.daysByIsoDate(),period))
                        return remindPlan(active,budget,graphUndo!=null ? "PATCH_ERR:VALIDATION" : "Thực đơn chưa vượt qua bước kiểm tra. Mình giữ nguyên cả lịch và thực đơn.");
                    var edited=new LinkedHashMap<>(patch.food());
                    for (String key:edited.keySet()) {
                        if (!java.util.Objects.equals(m.get(key),edited.get(key)) && !PlanPatch.skipped(edited.get(key))) {
                            var day=new LinkedHashMap<>(PlanPatch.map(result.daysByIsoDate().get(key)));
                            // Validation may normalize nutritional metadata but never rewrite the requested meals.
                            day.put("meals",PlanPatch.map(edited.get(key)).get("meals"));
                            edited.put(key,day);
                        }
                    }
                    menu.put("days",edited);
                    menu.put("validationStatus",result.validationStatus());
                    menu.put("fullyValidated",result.fullyValidated());
                    menu.put("findings",result.findings());
                    menu.put("totalsComplete",result.totalsComplete());
                    menu.put("unresolvedItems",result.unresolvedItems());
                }
                if (!PlanGenerationGuard.completeMeals(menu.get("days"),period)) throw new PlanPatch.Invalid("Thực đơn chưa đủ ngày.");
                menu.put("validatedRevision",next);
                if (mealOnly) payload.putAll(menu);
                else payload.put("nutritionPlan",menu);
            }
            if (!undo) {
                var savedWorkouts=mealOnly ? w : PlanPatch.map(payload.get("days"));
                var savedMeals=menu==null ? m : PlanPatch.map(menu.get("days"));
                if (decision.swap()==null && decision.operations().stream().noneMatch(op->op.exerciseEdit() || op.dayEdit())) PlanPatch.verifyDelta(decision.operations(),w,m,savedWorkouts,savedMeals);
                else if (!patch.days().equals(savedWorkouts) || !patch.food().keySet().equals(savedMeals.keySet())
                        || savedMeals.entrySet().stream().anyMatch(e->!java.util.Objects.equals(
                                PlanPatch.map(e.getValue()).get("meals"),PlanPatch.map(patch.food().get(e.getKey())).get("meals"))))
                    throw new PlanPatch.Invalid("Nội dung sau kiểm tra đã thay đổi.");
                var link=new LinkedHashMap<String,Object>();
                link.put("verifiedPatch",true);
                if (decision.swap()==null && decision.operations().size()==1) {
                    var operation=decision.operations().getFirst();
                    if ("MOVE_MEAL".equals(operation.kind())) link.put("mealSlot",operation.slot());
                    if ("MOVE_WORKOUT".equals(operation.kind())) link.put("kind","WORKOUT");
                }
                link.put("revision",next);
                if (patch.reference()!=null) {
                    link.put("date",patch.reference());
                    link.put("day",String.valueOf(period.startDate().until(java.time.LocalDate.parse(patch.reference()),java.time.temporal.ChronoUnit.DAYS)+1));
                }
                payload.put("editReference",link);
            } else payload.remove("editReference");
            payload.put("validatedRevision",next);
            boolean review=mealOnly && "UNVERIFIED".equals(payload.get("validationStatus"));
            if (review) {
                missing=active.missingData()==null ? List.of() : active.missingData();
                clarification=Map.of("clarificationType","INSUFFICIENT_VERIFICATION_EVIDENCE",
                        "validationStatus","UNVERIFIED","fullyValidated",false,"genericUserConfirmationAllowed",false,
                        "reasonCode","WF_MEAL_PLAN_UNVERIFIED_EVIDENCE",
                        "totalsComplete",Boolean.TRUE.equals(payload.get("totalsComplete")));
            }
            var nextStatus=missing.isEmpty() && !review ? AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                    : AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
            var saved=drafts.commitVerifiedEdit(actor,new AiWorkflowDraftModels.CommitRevisionCommand(active.draftId(),active.revision(),
                    active.status(),nextStatus,operationKey,runId,active.timeContext(),period,active.sourceVersions(),payload,
                    patch.summary(),missing,clarification,active.warnings(),active.references()));
            boolean ready=missing.isEmpty() || review;
            String text=graphUndo!=null ? PlanPatch.detail(decision,undo) : "Đã cập nhật bản nháp, "+patch.summary()+". Lịch cá nhân chưa thay đổi.";
            org.slf4j.LoggerFactory.getLogger(AiAgentConversationService.class).info("stage=V4_VERIFIED revision={} workout={} meals={} ready={}",
                    saved.revision(),patch.trainingChanged(),patch.mealsChanged(),ready);
            return new TurnOutcome(ready?text:null,ready?null:graphUndo!=null ? "PATCH_ERR:NEEDS_REVIEW" : text+" Vui lòng xem lại lưu ý về vận động trên thẻ trước khi lưu.",
                    ready?"PROPOSAL_DRAFT":"CLARIFICATION_REQUIRED",ready?"NONE":"WF_CONTEXT_NEEDS_INPUT",List.of(),null,
                    buildRouterSteps(budget),"SUCCEEDED",null,null,new WorkflowDraftSummary(saved.draftId(),saved.workflowType().name(),
                    saved.revision(),saved.status().name()));
        } catch (PlanPatch.Invalid rejected) {
            return remindPlan(active,budget,graphUndo!=null ? rejected.code() : rejected.getMessage());
        }
    }

    private TurnOutcome remindPlan(AiWorkflowDraftModels.WorkflowDraftView draft,
            WorkflowRouterModels.WorkflowOperationBudget budget,String question) {
        String prompt = question;
        if (prompt==null && draft.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT) {
            prompt=PlanQuestions.next(draft.payload(),draft.missingData(),draft.clarification(),null);
        }
        if (prompt==null) prompt="Bạn muốn tiếp tục với phần nào của giáo án?";
        return new TurnOutcome(null,prompt,"CLARIFICATION_REQUIRED","WF_CONTEXT_NEEDS_INPUT",
                List.of(),null,buildRouterSteps(budget),"SUCCEEDED",null,null,
                new WorkflowDraftSummary(draft.draftId(),draft.workflowType().name(),draft.revision(),draft.status().name()));
    }

    static boolean explicitCurrentChoice(String text) {
        return text.matches("(?:(?:thêm|ghép|bổ sung) )?(?:vào |trên |dùng |chọn )?(?:bản(?: nháp)?|lịch(?: tập)?|giáo án) (?:hiện tại|này|đang có)(?: nhé| đi)?[.!]*");
    }

    static boolean currentDraftChoice(String text) {
        return explicitCurrentChoice(text) || text.matches("(?:đúng rồi|cái đó|làm tiếp đi|tiếp tục đi|vào đó|ừ|ok)[.!]*");
    }

    private TurnOutcome tryContinuePendingDraftFromChat(
            UUID actorId,
            ConversationSummary conv,
            UUID turnId,
            AgentTimeContext timeContext,
            PlanIntent semantic,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget,
            AiWorkflowDraftService workflowDraftService, UUID runId, AgentWorkflowRouter.PlanContent addition
    ) {
        String trimmedMessage=semantic.text();
        if (trimmedMessage == null || trimmedMessage.isBlank() || workflowDraftService == null) {
            return null;
        }
        AiWorkflowCommandService commandService = workflowCommandServiceProvider != null
                ? workflowCommandServiceProvider.getIfAvailable()
                : null;
        if (commandService == null) {
            return null;
        }
        List<UUID> openDraftIds = loadOpenDraftIds(conv.conversationId(), actorId);
        org.slf4j.LoggerFactory.getLogger(AiAgentConversationService.class).debug(
                "stage=DRAFT_LOOKUP runId={} openDraftCount={}", runId, openDraftIds.size());
        if (openDraftIds.isEmpty()) {
            if (semantic.action()==PlanIntent.Action.RESUME || semantic.action()==PlanIntent.Action.CANCEL)
                return new TurnOutcome(null,"Không có đề xuất đang chờ. Bạn muốn tạo giáo án mới?",
                        "CLARIFICATION_REQUIRED","WF_CONTEXT_NEEDS_INPUT",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
            return null;
        }
        String lower = trimmedMessage.toLowerCase(java.util.Locale.ROOT).trim();
        if (openDraftIds.size()==1 && lower.matches("(?:là sao|ý là sao|nghĩa là sao|tôi chưa hiểu|mình chưa hiểu|còn thiếu gì)[.!?]*")) {
            var active = workflowDraftService.getDraft(actorId,openDraftIds.getFirst(),null);
            if (active.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                    && active.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT) {
                var missing=active.missingData();
                if (missing!=null && missing.contains("equipment")) {
                    String question = "Mình cần biết bạn có dụng cụ nào để chọn bài phù hợp. "
                            + "Nếu tập tay không, bạn có thể nhắn “Chỉ tập không dụng cụ”.";
                    if (missing.contains("preferredDaysPerWeek") || missing.contains("preferredSessionMinutes"))
                        question += " Hãy cho mình biết thêm số buổi mỗi tuần và số phút mỗi buổi.";
                    return remindPlan(active,budget,question);
                }
                return remindPlan(active,budget,null);
            }
        }
        if (semantic.action()==PlanIntent.Action.CANCEL || lower.matches("hủy giáo án(?: này)?[.!]?")) lower="hủy";
        if (lower.matches(".*(?:là gì|có nên|có phù hợp|có được không|tại sao|như thế nào).*")
                && !AgentWorkflowRouter.createsPlan(trimmedMessage)) return null;
        if (AgentWorkflowRouter.explicitDayPatch(lower)) return null;
        // Only bind a preference answer to the immediately preceding training question.
        // Never infer a save, cancellation or edit target from recency.
        if (openDraftIds.size()==2 && semantic.action()==PlanIntent.Action.UNKNOWN && !semantic.localEdit()
                && !lower.endsWith("?") && (semantic.reply().relevant() || lower.matches("[0-9]{1,3}")
                    || MealPlanChatPreferences.denial(lower))) {
            var views = openDraftIds.stream().map(id -> workflowDraftService.getDraft(actorId,id,null)).toList();
            var workout = views.stream().filter(v -> v.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                    && v.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT).findFirst();
            if (workout.isPresent() && views.stream().anyMatch(v -> v.workflowType()==AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN)
                    && !lastDraftQuestion(turnId,workout.get().draftId()).isBlank()) {
                openDraftIds=List.of(workout.get().draftId());
            }
        }
        var reply = contextualReply(semantic, openDraftIds, workflowDraftService, actorId, timeContext, turnId);
        boolean denial = MealPlanChatPreferences.denial(lower);
        if (openDraftIds.size()==1 && (denial || planGraph != null && MealPlanChatPreferences.isShortAllergyAnswer(lower))) {
            var task=workflowDraftService.getDraft(actorId,openDraftIds.getFirst(),null);
            if (task.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT) {
                boolean allergy=task.clarification()!=null && "WF_UNKNOWN_ALLERGIES".equals(task.clarification().get("reasonCode"));
                boolean injury=denial && task.missingData()!=null && (task.missingData().contains("WF22_LIMITATIONS_UNKNOWN")
                        || v4Enabled && task.missingData().contains("limitations"));
                if (allergy || injury) {
                    String asked=lastDraftQuestion(turnId,task.draftId());
                    if (planGraph != null && allergy && "ASK_ALLERGY".equals(task.clarification().get("graphAction"))
                            && task.clarification().get("message") instanceof String prompt) {
                        // A chip can advance the draft without a chat turn. A later unrelated topic
                        // invalidates that implicit binding for short answers such as “ko” or “tôm”.
                        var previous = jdbcTemplate.query("""
                                SELECT prev.created_at FROM fitness.ai_conversation_turns prev
                                JOIN fitness.ai_conversation_turns curr ON curr.conversation_id=prev.conversation_id
                                    AND curr.turn_index=prev.turn_index+1
                                WHERE curr.id=? AND curr.conversation_id=?
                                """, (rs,n) -> rs.getTimestamp(1).toInstant(), turnId, task.conversationId());
                        if (!previous.isEmpty())
                            asked = PlanQuestions.latest(asked, previous.getFirst(), prompt, task.updatedAt());
                    }
                    if (allergy && (!asked.contains("dị ứng") || asked.contains("chấn thương")))
                        return remindPlan(task,budget,PlanQuestions.meal("WF_UNKNOWN_ALLERGIES"));
                    if (injury) {
                        if (!asked.contains("chấn thương") || asked.contains("dị ứng"))
                            return remindPlan(task,budget,"Bạn có chấn thương hay hạn chế vận động nào cần lưu ý không?");
                        reply=PlanReply.parse("không chấn thương",timeContext,dateResolver);
                    }
                }
            }
        }
        final var boundReply=reply;
        var correctedDay = java.util.regex.Pattern.compile("(?:à )?nhầm,? ngày (?:thứ )?([1-9][0-9]?|hai|ba|tư|năm|sáu|bảy)[.!]?").matcher(lower);
        if (correctedDay.matches() && openDraftIds.size()==1) {
            var prior = jdbcTemplate.queryForList("""
                    SELECT prior.user_message FROM fitness.ai_conversation_turns prior
                    JOIN fitness.ai_conversation_turns now_turn ON prior.conversation_id=now_turn.conversation_id
                        AND prior.turn_index=now_turn.turn_index-1
                    WHERE now_turn.ai_run_id=? AND prior.conversation_id=? AND prior.result_type='CLARIFICATION_REQUIRED'
                        AND prior.reason_code='WF_AMBIGUOUS_DRAFT_TARGET'
                    """,String.class,runId,conv.conversationId());
            if (prior.size()==1 && prior.getFirst()!=null) {
                var incomplete = java.util.regex.Pattern.compile("đổi bữa (sáng|trưa|tối|phụ) ngày (?:thứ )?(?:[1-9][0-9]?|hai|ba|tư|năm|sáu|bảy)[.!]?")
                        .matcher(prior.getFirst().strip().toLowerCase(java.util.Locale.ROOT));
                var target = workflowDraftService.getDraft(actorId,openDraftIds.getFirst(),null);
                int day = ScopedPlanEdit.number(correctedDay.group(1));
                if (incomplete.matches() && target.resolvedPeriod()!=null && target.resolvedPeriod().startDate()!=null
                        && day>=1 && day<=target.resolvedPeriod().totalDays()) {
                    return new TurnOutcome(null, "Bạn muốn đổi bữa "+incomplete.group(1)+" ngày thứ "+day+" thành món gì, bao nhiêu gam?",
                            "CLARIFICATION_REQUIRED","WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
                }
            }
            return new TurnOutcome(null, "Bạn muốn chỉnh nội dung nào? Nếu đã sửa, bạn có thể hoàn tác bước vừa rồi.",
                    "CLARIFICATION_REQUIRED","WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        }
        if (lower.matches("(?:sửa|tiếp tục|quay lại) (?:giáo án|thực đơn) (?:thứ hai|ban đầu)[.!]?")) {
            var ordered=jdbcTemplate.queryForList("""
                    SELECT d.id FROM fitness.ai_workflow_drafts d
                    JOIN fitness.ai_conversation_turns t ON t.id=d.source_turn_id
                    WHERE d.conversation_id=? AND d.actor_id=? AND d.erased_at IS NULL
                    ORDER BY t.turn_index
                    """,UUID.class,conv.conversationId(),actorId);
            int ordinal=lower.contains("thứ hai")?1:0;
            if (ordered.size()>ordinal && openDraftIds.contains(ordered.get(ordinal))) {
                var selected=workflowDraftService.getDraft(actorId,ordered.get(ordinal),null);
                if (lower.contains("thực đơn") ? selected.workflowType()==AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN
                        : selected.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE)
                    return remindPlan(selected,budget,null);
            }
            return new TurnOutcome(null,"Bạn muốn tiếp tục giáo án nào?","CLARIFICATION_REQUIRED",
                    "WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        }
        if (semantic.action()==PlanIntent.Action.RESUME && reply.values().containsKey("temporaryGoal")) {
            var matches=openDraftIds.stream().filter(id -> workflowDraftService.getDraft(actorId,id,null)
                    .payload().get("preferences") instanceof Map<?,?> prefs &&
                    boundReply.values().get("temporaryGoal").equals(prefs.get("temporaryGoal"))).toList();
            if (matches.size()!=1) return new TurnOutcome(null,"Bạn muốn tiếp tục giáo án nào?",
                    "CLARIFICATION_REQUIRED","WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
            openDraftIds=matches;
        }
        if (semantic.action()==PlanIntent.Action.RESUME && openDraftIds.size()==1) {
            var target=workflowDraftService.getDraft(actorId,openDraftIds.getFirst(),null);
            if (target.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                    || target.workflowType()==AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN)
                return remindPlan(target,budget,null);
        }
        // An undated meal request can complete the open workout, even when parsed as CREATE.
        boolean companionMeals = addition==AgentWorkflowRouter.PlanContent.MEALS || AgentWorkflowRouter.requestsCompanionMeals(lower)
                && dateResolver.resolve(trimmedMessage,timeContext).status()==AgentResolvedPeriod.Status.NO_DATE_EXPRESSION;
        if (semantic.action()==PlanIntent.Action.CREATE && !lower.startsWith("tập ") && !companionMeals) {
            if (openDraftIds.size()==1 && reply.values().containsKey("temporaryGoal") && !lower.contains("khác") && !lower.contains("mới")) {
                var existing=workflowDraftService.getDraft(actorId,openDraftIds.getFirst(),null);
                if (existing.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                        && Boolean.TRUE.equals(existing.payload().get("combinedRequested"))
                        && AgentWorkflowRouter.planContent(trimmedMessage)==AgentWorkflowRouter.PlanContent.BOTH
                        && existing.payload().get("preferences") instanceof Map<?,?> prefs
                        && reply.values().get("temporaryGoal").equals(prefs.get("temporaryGoal"))
                        && reply.time().start()==null && reply.time().days()!=null
                        && reply.time().days().equals(existing.resolvedPeriod().totalDays())) {
                    return remindPlan(existing,budget,null);
                }
            }
            return null;
        }
        if (lower.matches("(?:đổi|thay) .+ (?:thành|bằng) [0-9]+ *(?:g|ml) .+") && !lower.contains("ngày") && !lower.contains("bữa ")) {
            return new TurnOutcome(null, "Bạn muốn thay món trong bữa nào, ngày nào?",
                    "CLARIFICATION_REQUIRED","WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        }
        if (lower.matches("(?:cho tôi )?(?:thêm|bớt|giảm) (?:một |nửa |1 |1/2 )(?:nửa |quả |hộp |bát |chén |phần ).+")
                || lower.matches(".*(?:thay các bài|thay những bài|thay bài dùng|thay các động tác).*")) {
            return new TurnOutcome(null, lower.contains("thay ")
                    ? "Bạn muốn thay bài nào, ở buổi nào và bằng bài gì?"
                    : "Bạn cho biết ngày, bữa ăn và khẩu phần theo gam hoặc ml nhé.",
                    "CLARIFICATION_REQUIRED","WF_AMBIGUOUS_DRAFT_TARGET",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        }
        if (planGraph != null) lower = PlanEditBatch.normalizeClocks(lower);
        if (ScopedPlanEdit.requested(lower) || lower.matches("(?s)^(đổi món |đổi buổi tập |đổi giờ tập ngày |bỏ bài tập ngày |thêm (?:một )?bữa phụ).*")) {
            if (openDraftIds.size() != 1) return new TurnOutcome(null, "Bạn muốn chỉnh giáo án nào?", "CLARIFICATION_REQUIRED",
                    "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            return editProposedPlan(actorId,conv,runId,operationKey,budget,workflowDraftService,
                    workflowDraftService.getDraft(actorId,openDraftIds.getFirst(),null),lower.replaceFirst("[.!?]+$", ""));
        }
        boolean addFood = companionMeals || lower.matches("(?s).*(thêm|bổ sung).*(thực đơn|chế độ ăn|ăn uống).*");
        boolean addTraining = addition==AgentWorkflowRouter.PlanContent.WORKOUT || lower.matches("(?s).*(thêm|bổ sung).*(lịch tập|chương trình tập).*");
        boolean mealGoalReply = MealPlanChatPreferences.goal(trimmedMessage) != null && openDraftIds.size() == 1
                && "WF_MISSING_NUTRITION_TARGET".equals(java.util.Optional.ofNullable(
                        workflowDraftService.getDraft(actorId, openDraftIds.getFirst(), null).clarification())
                        .map(c -> c.get("reasonCode")).orElse(null));
        boolean retryFood = mealGoalReply || lower.contains("thử lại") || MealPlanChatPreferences.isShortAllergyAnswer(trimmedMessage)
                || MealPlanChatPreferences.isReply(trimmedMessage);
        if (addFood && !mealPlansEnabled) return new TurnOutcome(
                "Thực đơn đang tắt. Lịch tập của bạn được giữ nguyên.",null,
                "INSUFFICIENT_DATA","WF_FEATURE_DISABLED",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        if ((addTraining || addFood) && openDraftIds.size() > 1) {
            return new TurnOutcome(null, "Bạn muốn bổ sung vào giáo án nào?", "CLARIFICATION_REQUIRED",
                    "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        if (openDraftIds.size() == 1 && (addFood || addTraining || retryFood || MealPlanChatPreferences.reminder(lower))) {
            var active = workflowDraftService.getDraft(actorId, openDraftIds.getFirst(), null);
            boolean range = active.workflowType() == AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE;
            if (range && Boolean.TRUE.equals(active.payload().get("combinedRequested"))
                    && !active.payload().containsKey("nutritionPlan") && MealPlanChatPreferences.reminder(lower)
                    && !"PASSED".equals(active.payload().get("validationStatus"))) {
                var waiting=PlanQuestions.next(active.payload(),active.missingData(),active.clarification(),
                        "Cần hoàn tất bước kiểm tra lịch tập trước khi tạo thực đơn.");
                return remindPlan(active,budget,"Mình đang giữ cả yêu cầu ăn uống. "+waiting);
            }
            if (range && companionMeals && active.payload().get("nutritionPlan") instanceof Map<?,?> menu
                    && menu.get("days") instanceof Map<?,?> days && !days.isEmpty()) {
                return remindPlan(active,budget,"Giáo án đã có thực đơn. Bạn muốn chỉnh món nào hay tạo thực đơn mới?");
            }
            if (range && !"PASSED".equals(active.payload().get("validationStatus"))
                    && (addFood || lower.startsWith("giữ nguyên thực đơn"))) {
                if (Boolean.TRUE.equals(active.payload().get("combinedRequested"))) return remindPlan(active,budget,null);
                if (addFood && active.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT) {
                    var updated=new LinkedHashMap<>(active.payload());
                    updated.put("combinedRequested",true);
                    updated.put("pendingMealProfile",MealPlanChatPreferences.merge(trimmedMessage,Map.of()));
                    var saved=workflowDraftService.commitCombinedRevision(actorId,new AiWorkflowDraftModels.CommitRevisionCommand(
                            active.draftId(),active.revision(),active.status(),active.status(),operationKey,runId,
                            active.timeContext(),active.resolvedPeriod(),active.sourceVersions(),updated,active.explanation(),
                            active.missingData(),active.clarification(),active.warnings(),active.references()));
                    return remindPlan(saved,budget,null);
                }
            }
            if (range && Boolean.TRUE.equals(active.payload().get("combinedRequested"))
                    && active.clarification()!=null && "PROVIDE_DIETARY_PREFERENCES".equals(active.clarification().get("clarificationType"))
                    && MealPlanChatPreferences.reminder(lower)) {
                String reason=String.valueOf(active.clarification().get("reasonCode"));
                if (Set.of("WF_MISSING_NUTRITION_TARGET","WF_UNKNOWN_ALLERGIES").contains(reason))
                    return remindPlan(active,budget,PlanQuestions.reminder(active.payload(),reason));
            }
            boolean retry = retryFood && (mealGoalReply || reply.retry() || reply.values().containsKey("allergies")
                    || reply.values().containsKey("foodRestrictions") || reply.values().containsKey("noAllergiesReported")
                    || MealPlanChatPreferences.isShortAllergyAnswer(trimmedMessage))
                    && Boolean.TRUE.equals(active.payload().get("combinedRequested"))
                    && active.status() == AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
            if ((range && (addFood || retry) && "PASSED".equals(active.payload().get("validationStatus")))
                    || (addTraining && active.workflowType() == AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN
                    && Set.of("VALIDATED", "UNVERIFIED").contains(String.valueOf(active.payload().get("validationStatus"))))) {
                if (!(active.payload().get("validatedRevision") instanceof Number rev) || rev.intValue() != active.revision()
                        || active.resolvedPeriod() == null || active.resolvedPeriod().startDate() == null) {
                    return new TurnOutcome(null, "Cần kiểm tra lại giáo án trước khi bổ sung.", "CLARIFICATION_REQUIRED",
                            "WF_VALIDATION_STALE", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
                }
                return appendComponent(actorId,conv,turnId,runId,operationKey,budget,workflowDraftService,
                        active,range,retry && reply.retry(),reply.values());
            }
        }
        // Meal preferences and allergy answers continue the same draft, using its latest revision.
        // Do not reuse the generic workout form/decision flow for nutrition.
        if ((mealGoalReply || MealPlanChatPreferences.isReply(trimmedMessage) || MealPlanChatPreferences.isShortAllergyAnswer(trimmedMessage))
                && dateResolver.resolve(trimmedMessage, timeContext).status() == AgentResolvedPeriod.Status.NO_DATE_EXPRESSION) {
            var meals = openDraftIds.stream().map(id -> workflowDraftService.getDraft(actorId, id, null))
                    .filter(d -> d.workflowType() == AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN).toList();
            if (meals.size() == 1) {
                var meal = meals.getFirst();
                boolean shortAnswer = MealPlanChatPreferences.isShortAllergyAnswer(trimmedMessage);
                boolean awaitingAllergy = meal.clarification() != null
                        && "WF_UNKNOWN_ALLERGIES".equals(meal.clarification().get("reasonCode"));
                if (shortAnswer && !awaitingAllergy) return null;
                Map<?, ?> profile = meal.payload().get("dietaryProfile") instanceof Map<?, ?> p ? p : Map.of();
                Map<String, Object> selection = MealPlanChatPreferences.merge(shortAnswer
                        ? MealPlanChatPreferences.expandAllergyAnswer(trimmedMessage) : trimmedMessage, profile);
                if (meal.payload().containsKey("mealGoal") || mealGoalReply) selection.put("useChatGoal", true);
                if (meal.payload().get("days") instanceof Map<?, ?> days && !days.isEmpty()) {
                    selection.put("regenerateMeals", true);
                }
                try {
                    var response = commandService.clarifyDraft(actorId, meal.draftId(),
                            new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(meal.revision(),
                                    "chat:" + (operationKey==null ? turnId : operationKey), "PROVIDE_DIETARY_PREFERENCES", selection),
                            planGraph == null ? null : timeContext, null, budget);
                    String validation = String.valueOf(response.payload().get("validationStatus"));
                    boolean hasDays = response.payload().get("days") instanceof Map<?, ?> days && !days.isEmpty()
                            && ("VALIDATED".equals(validation) || "UNVERIFIED".equals(validation));
                    String question = hasDays ? null : mealChatQuestion(response.clarification(), response.explanation());
                    return new TurnOutcome(hasDays ? "Đã cập nhật thực đơn theo yêu cầu của bạn. Bạn có thể xem và lưu bản tham khảo." : null,
                            question, hasDays ? "PROPOSAL_DRAFT" : "CLARIFICATION_REQUIRED", "NONE",
                            List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null,
                            new WorkflowDraftSummary(response.draftId(), response.workflowType().name(), response.revision(), response.status().name()));
                } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
                    if ("NO_PUBLISHED_FOODS".equals(ex.getErrorCode())) {
                        return new TurnOutcome("Danh mục thực phẩm chưa có dữ liệu để lập thực đơn. Cần bổ sung thực phẩm trước khi tiếp tục.",
                                null, "INSUFFICIENT_DATA", ex.getErrorCode(), List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
                    }
                    return mapDraftContinueException(ex, budget);
                }
            }
            if (meals.size() > 1) {
                return new TurnOutcome(null, "Bạn muốn chỉnh thực đơn nào trong các đề xuất đang chờ?",
                        "CLARIFICATION_REQUIRED", "WF_AMBIGUOUS_DRAFT_TARGET", List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            }
        }
        // Explicit new topics or knowledge questions never get hijacked into a pending draft
        if (lower.contains("inbody") || lower.contains("phiếu")
                || lower.contains("đây là bài gì") || lower.contains("bài này tên gì")
                || lower.contains("thực đơn") || lower.contains("meal plan")
                || (lower.endsWith("?") && (lower.contains("có phù hợp") || lower.contains("có nên")
                || lower.contains("có bị") || lower.contains("tại sao") || lower.contains("bao nhiêu")
                || lower.contains("là gì") || lower.contains("như thế nào")))) {
            return null;
        }
        if ((lower.contains("lập giáo án") || lower.contains("tạo giáo án") || lower.contains("lên giáo án"))
                && (lower.contains("ngày") || lower.contains("tháng") || lower.contains("tuần"))) {
            return null;
        }

        boolean containsExerciseOrPlanCommand = lower.contains("bài")
                || lower.contains("động tác")
                || lower.contains("giáo án")
                || lower.contains("lịch")
                || lower.contains("thêm")
                || lower.contains("bổ sung")
                || lower.contains("chèn")
                || lower.contains("tập")
                || lower.contains("muốn")
                || lower.startsWith("cho ")
                || lower.startsWith("đưa ")
                || lower.startsWith("xếp ")
                || lower.startsWith("gắn ");
        boolean looksLikeShortPref = lower.matches("^\\d{1,2}\\s*(?:buổi|ngày/tuần|buổi/tuần).*")
                || lower.matches("^\\d{2,3}\\s*(?:phút|min).*")
                || lower.contains("tạ đơn") || lower.contains("dây kháng lực")
                || lower.contains("chỉ bodyweight") || lower.contains("không có hạn chế");
        boolean looksLikeDateReply = !containsExerciseOrPlanCommand
                && trimmedMessage.split("\\s+").length <= 6
                && (dateResolver.resolve(trimmedMessage, timeContext).status() == AgentResolvedPeriod.Status.RESOLVED
                        || parseInbodyMeasuredAtReply(trimmedMessage, timeContext) != null);
        boolean looksLikeTimeReply = lower.matches("^(?:lúc\\s+)?\\d{1,2}[:h]\\d{0,2}(?:\\s*(?:sáng|chiều|tối))?$");
        boolean looksLikeExplicitDecision = lower.equals("xác nhận lưu vào kho") || lower.equals("lưu vào kho")
                || lower.equals("bỏ đề xuất") || lower.equals("hủy đề xuất") || lower.equals("huỷ đề xuất")
                || lower.equals("hủy") || lower.equals("huỷ");

        if (openDraftIds.size() > 1) {
            if (lower.equals("đồng ý") || reply.relevant() || looksLikeShortPref || looksLikeDateReply || looksLikeTimeReply || looksLikeExplicitDecision) {
                return new TurnOutcome(
                        null,
                        "Hiện có nhiều đề xuất đang chờ trong cuộc trò chuyện. Bạn muốn tiếp tục đề xuất nào?",
                        "CLARIFICATION_REQUIRED",
                        "WF_AMBIGUOUS_DRAFT_TARGET",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            }
            return null;
        }

        AiWorkflowDraftModels.WorkflowDraftView activeDraft = workflowDraftService.getDraft(actorId, openDraftIds.getFirst(), null);
        org.slf4j.LoggerFactory.getLogger(AiAgentConversationService.class).debug(
                "stage=DRAFT_SELECTED runId={} revision={} status={} pending={} missingCount={}",
                runId, activeDraft.revision(), activeDraft.status(),
                activeDraft.clarification() != null && activeDraft.clarification().containsKey("clarificationType"),
                activeDraft.missingData() == null ? 0 : activeDraft.missingData().size());
        String cmdKey = "chat:" + (operationKey != null ? operationKey : turnId.toString());

        // Availability alone is not consent to regenerate an existing schedule.
        if (activeDraft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                && activeDraft.payload().get("days") instanceof Map<?,?> existing && !existing.isEmpty()
                && lower.matches("(?Us).*\\b(?:bận|rảnh|không rảnh|không thể tập)\\b.*")
                && !lower.matches("(?Us).*\\b(?:đổi|chuyển|dời|sửa|thay|xếp|lên lịch|tạo|lập|cập nhật|hủy|bỏ|thêm)\\b.*")) {
            return remindPlan(activeDraft,budget,"Bạn muốn giữ nguyên lịch hay điều chỉnh buổi nào?");
        }
        if (planGraph != null && activeDraft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                && activeDraft.payload().get("preferences") instanceof Map<?,?> preferences
                && activeDraft.payload().get("days") instanceof Map<?,?> readyDays && !readyDays.isEmpty()) {
            reply = PlanSupervisor.resolveExclusion(lower, preferences, reply);
        }
        boolean planReply = activeDraft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                && reply.relevant() && !lower.endsWith("?") && !looksLikeExplicitDecision
                && !lower.matches(".*(?:thêm bài|bài này|là gì|có nên|tại sao|bao nhiêu calo).*");
        if (activeDraft.workflowType()==AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                && semantic.localEdit()) return remindPlan(activeDraft,budget,semantic.scope()==PlanIntent.Scope.FIRST_SESSION
                        ? "Bạn muốn đổi riêng buổi đầu tiên vào ngày nào?" : "Bạn muốn chỉnh phần nào vào ngày nào?");
        if (planReply && activeDraft.payload().get("days") instanceof Map<?,?> scheduled && !scheduled.isEmpty()
                && reply.values().containsKey("preferredTime")
                && lower.matches("^(?:chuyển|dời|đổi)(?: giờ)? (?:sang|đến|thành) .*")) {
            return remindPlan(activeDraft,budget,"Bạn muốn đổi giờ cho buổi nào hay tất cả các buổi?");
        }
        if (planReply && lower.matches(".*(?:buổi đầu|buổi thứ|ngày thứ).*") && reply.values().containsKey("preferredTime")) {
            return remindPlan(activeDraft,budget,"Bạn muốn đổi giờ cho buổi tập ngày nào?");
        }
        if (planReply && (reply.resume() || reply.question()!=null)) return remindPlan(activeDraft,budget,reply.question());
        if (activeDraft.status() == AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY && !planReply) {
            if (!looksLikeExplicitDecision) {
                return null;
            }
            AiWorkflowCommandModels.DecisionAction action = (lower.contains("bỏ"))
                    ? AiWorkflowCommandModels.DecisionAction.REJECT
                    : ((lower.contains("hủy") || lower.contains("huỷ"))
                            ? AiWorkflowCommandModels.DecisionAction.CANCEL
                            : AiWorkflowCommandModels.DecisionAction.ACCEPT);
            try {
                var resp = commandService.decideDraft(actorId, activeDraft.draftId(),
                        new AiWorkflowCommandModels.WorkflowDecisionRequest(
                                activeDraft.revision(), cmdKey, action,
                                action == AiWorkflowCommandModels.DecisionAction.ACCEPT ? "SAVE_AS_NEW_TEMPLATE" : null,
                                null));
                WorkflowDraftSummary summary = new WorkflowDraftSummary(
                        resp.draftId(), resp.workflowType().name(), resp.revision(), resp.status().name());
                String msg = switch (action) {
                    case ACCEPT -> "Đã lưu đề xuất vào kho giáo án (lịch đang sử dụng chưa thay đổi).";
                    case REJECT -> "Đã bỏ đề xuất này.";
                    case CANCEL -> "Đã hủy đề xuất này.";
                };
                return new TurnOutcome(
                        msg, null, "INFORMATION", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, summary);
            } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
                return mapDraftContinueException(ex, budget);
            }
        }

        if (!planReply && activeDraft.status() != AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT) {
            return null;
        }

        if (lower.equals("hủy") || lower.equals("huỷ") || lower.equals("hủy đề xuất") || lower.equals("huỷ đề xuất")) {
            try {
                var resp = commandService.decideDraft(actorId, activeDraft.draftId(),
                        new AiWorkflowCommandModels.WorkflowDecisionRequest(
                                activeDraft.revision(), cmdKey, AiWorkflowCommandModels.DecisionAction.CANCEL, null, null));
                WorkflowDraftSummary summary = new WorkflowDraftSummary(
                        resp.draftId(), resp.workflowType().name(), resp.revision(), resp.status().name());
                return new TurnOutcome(
                        "Đã hủy đề xuất này.", null, "INFORMATION", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, summary);
            } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
                return mapDraftContinueException(ex, budget);
            }
        }

        String clarType = activeDraft.clarification() != null && activeDraft.clarification().get("clarificationType") != null
                ? String.valueOf(activeDraft.clarification().get("clarificationType"))
                : "";
        if ((planReply || clarType.isBlank()) && activeDraft.workflowType() == AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE) {
            clarType = "PROVIDE_RANGE_PREFERENCES";
        }

        try {
            AiWorkflowCommandModels.WorkflowCommandResponse resp = null;
            if ("SELECT_PERIOD".equals(clarType)) {
                AgentResolvedPeriod period = dateResolver.resolve(trimmedMessage, timeContext);
                if (period.status() == AgentResolvedPeriod.Status.RESOLVED && period.startDate() != null) {
                    String optionId = "EXPLICIT_DATE";
                    if (activeDraft.resolvedPeriod() != null && activeDraft.resolvedPeriod().clarificationOptions() != null) {
                        for (var opt : activeDraft.resolvedPeriod().clarificationOptions()) {
                            if (period.startDate().equals(opt.startDate())) {
                                optionId = opt.optionId();
                                break;
                            }
                        }
                    }
                    resp = commandService.clarifyDraft(actorId, activeDraft.draftId(),
                            new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                                    activeDraft.revision(), cmdKey, "SELECT_PERIOD",
                                    Map.of("optionId", optionId, "startDate", period.startDate().toString())));
                }
            } else if ("SELECT_EXERCISE_MATCH".equals(clarType)) {
                List<?> opts = activeDraft.clarification().get("options") instanceof List<?> l ? l : List.of();
                Map<?, ?> matchedOpt = matchOptionFromText(opts, trimmedMessage);
                if (matchedOpt != null) {
                    Map<String, Object> selection = new LinkedHashMap<>();
                    selection.put("optionId", matchedOpt.get("optionId"));
                    if (matchedOpt.get("source") != null) {
                        selection.put("source", matchedOpt.get("source"));
                    }
                    if ("CUSTOM".equals(String.valueOf(matchedOpt.get("source"))) && matchedOpt.get("displayName") != null) {
                        selection.put("displayName", matchedOpt.get("displayName"));
                    }
                    resp = commandService.clarifyDraft(actorId, activeDraft.draftId(),
                            new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                                    activeDraft.revision(), cmdKey, "SELECT_EXERCISE_MATCH", selection));
                }
            } else if ("PROVIDE_MISSING_TIME".equals(clarType)) {
                String parsedTime = new PlanDayPatchParameterAdvisor().parseUserDeclaredParams(trimmedMessage).time();
                if (parsedTime != null) {
                    resp = commandService.clarifyDraft(actorId, activeDraft.draftId(),
                            new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                                    activeDraft.revision(), cmdKey, "PROVIDE_MISSING_TIME", Map.of("time", parsedTime)));
                }
            } else if ("PROVIDE_INBODY_MEASURED_AT".equals(clarType)) {
                String parsedMeasuredAt = parseInbodyMeasuredAtReply(trimmedMessage, timeContext);
                if (parsedMeasuredAt != null) {
                    resp = commandService.clarifyDraft(actorId, activeDraft.draftId(),
                            new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                                    activeDraft.revision(), cmdKey, "PROVIDE_INBODY_MEASURED_AT",
                                    Map.of("measuredAt", parsedMeasuredAt)));
                }
            } else if ("PROVIDE_RANGE_PREFERENCES".equals(clarType)) {
                Map<String, Object> parsedPrefs = reply.values();
                if (planReply) {
                    PlanRangeGenerationService gen = planRangeGenerationServiceProvider != null
                            ? planRangeGenerationServiceProvider.getIfAvailable() : null;
                    if (gen == null || !gen.isEnabled()) {
                        WorkflowDraftSummary summary = new WorkflowDraftSummary(
                                activeDraft.draftId(), activeDraft.workflowType().name(),
                                activeDraft.revision(), activeDraft.status().name());
                        return new TurnOutcome(
                                "Tính năng tạo giáo án nhiều ngày hiện đang tắt trên máy chủ. Đề xuất đã được giữ lại.",
                                null, "BLOCKED", "WF_FEATURE_DISABLED",
                                List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, summary);
                    }
                    resp = commandService.clarifyDraft(actorId, activeDraft.draftId(),
                            new AiWorkflowCommandModels.ClarifyWorkflowDraftRequest(
                                    activeDraft.revision(), cmdKey, "PROVIDE_RANGE_PREFERENCES", parsedPrefs),
                            reply.retry() ? activeDraft.timeContext() : timeContext,
                            reply.time().start()==null && reply.time().days()==null ? null :
                                    reply.time().resolve(timeContext,activeDraft.resolvedPeriod()), budget);
                }
            }

            if (resp == null) {
                return null;
            }
            WorkflowDraftSummary updatedSummary = new WorkflowDraftSummary(
                    resp.draftId(), resp.workflowType().name(), resp.revision(), resp.status().name());
            if (resp.status() == AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                    && resp.workflowType() == AiWorkflowDraftModels.WorkflowType.PLAN_DAY_PATCH) {
                Map<String, Object> refMap = resp.payload().get("resolvedExerciseRef") instanceof Map<?, ?> rm
                        ? (Map<String, Object>) rm : Map.of();
                String refName = refMap.get("displayName") != null ? String.valueOf(refMap.get("displayName")) : "bài tập";
                String refSource = refMap.get("source") != null ? String.valueOf(refMap.get("source")) : "CATALOG";
                String customTag = "CUSTOM".equalsIgnoreCase(refSource) ? " (Bài ngoài thư viện)" : "";
                String targetDateStr = resp.payload().get("targetDate") != null ? String.valueOf(resp.payload().get("targetDate")) : "";
                return new TurnOutcome(
                        "Đã chuẩn bị đề xuất cho bài \"" + refName + "\"" + customTag + " vào ngày " + targetDateStr
                                + ". Bạn hãy xem và bấm \"Xác nhận lưu vào kho\".",
                        null, "PROPOSAL_DRAFT", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, updatedSummary);
            }
            if (resp.status() == AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                    && resp.workflowType() == AiWorkflowDraftModels.WorkflowType.INBODY_EXTRACT) {
                long validMetricCount = countValidInbodyMetrics(resp.payload().get("mergedFields"));
                return new TurnOutcome(
                        "Đã đọc được " + validMetricCount + " chỉ số InBody.",
                        null, "PROPOSAL_DRAFT", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, updatedSummary);
            }
            if (resp.status() == AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY) {
                if (resp.workflowType() == AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                        && resp.payload().get("nutritionPlan") instanceof Map<?,?> menu) {
                    String message = combinedSummary(resp.resolvedPeriod().totalDays(), menu);
                    if (planGraph != null && resp.payload().get("scheduleEdit") instanceof Map<?,?> edit
                            && "EXCLUDE_WEEKDAY".equals(edit.get("kind")) && Boolean.TRUE.equals(edit.get("mealsPreserved"))
                            && edit.get("revision") instanceof Number r && r.intValue()==resp.revision()) {
                        message = "Mình đã điều chỉnh lịch còn 6 buổi mỗi tuần và giữ nguyên thực đơn cùng các buổi tập còn lại.";
                    }
                    return new TurnOutcome(message,
                            null, "PROPOSAL_DRAFT", "NONE", List.of(), null, buildRouterSteps(budget),
                            "SUCCEEDED", null, null, updatedSummary);
                }
                return new TurnOutcome(
                        resp.message() != null ? resp.message() : "Đề xuất đã sẵn sàng để bạn xem và xác nhận.",
                        null, "PROPOSAL_DRAFT", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, updatedSummary);
            }
            String nextQ = v4Enabled && resp.missingData()!=null && resp.missingData().contains("WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW")
                    ? "Mình đã ghi nhận hạn chế vận động. Hãy xem các lưu ý trên thẻ giáo án trước khi xác nhận."
                    : resp.clarification() != null && resp.clarification().get("question") != null
                    ? String.valueOf(resp.clarification().get("question"))
                    : (resp.clarification() != null && resp.clarification().get("prompts") instanceof List<?> ps && !ps.isEmpty()
                            && ps.getFirst() instanceof Map<?, ?> pm && pm.get("question") != null
                            ? String.valueOf(pm.get("question"))
                            : (resp.missingData() != null && resp.missingData().contains("WF22_LIMITATIONS_UNKNOWN")
                                    ? "Bạn có chấn thương hay hạn chế vận động nào cần lưu ý không?"
                                    : "Bạn vui lòng bổ sung thông tin tiếp theo."));
            if (resp.clarification() != null
                    && "PROVIDE_DIETARY_PREFERENCES".equals(resp.clarification().get("clarificationType"))
                    && resp.clarification().get("message") instanceof String mealQuestion && !mealQuestion.isBlank()) {
                nextQ = mealQuestion;
            }
            if (planReply && resp.missingData()!=null && resp.missingData().size() == 1 && resp.missingData().contains("equipment")
                    && resp.payload().get("preferences") instanceof Map<?,?> prefs && "HOME".equals(prefs.get("trainingLocation"))) {
                nextQ="Bạn có dụng cụ nào ở nhà? Nếu không có, bạn có thể nhắn “tập tay không”.";
            }
            if (planReply) nextQ=PlanQuestions.next(resp.payload(),resp.missingData(),resp.clarification(),nextQ);
            return new TurnOutcome(
                    null, nextQ, "CLARIFICATION_REQUIRED", planReply ? "WF_CONTEXT_NEEDS_INPUT" : "WF_PLAN_DAY_PATCH_INPUT_REQUIRED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, null, updatedSummary);
        } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
            return mapDraftContinueException(ex, budget);
        }
    }

    private TurnOutcome mapDraftContinueException(
            com.fitnesscoaching.platform.common.exception.AiWorkflowException ex,
            WorkflowRouterModels.WorkflowOperationBudget budget
    ) {
        if (ex.getStatus()!=HttpStatus.FORBIDDEN && ex.getErrorCode()!=null &&
                (ex.getErrorCode().startsWith("WF_PROVIDER_") || "WF_GENERATOR_OUTPUT_INVALID".equals(ex.getErrorCode()))) {
            return new TurnOutcome(null,"WF_PROVIDER_INVALID_OUTPUT".equals(ex.getErrorCode())
                    && ex.getMessage()!=null && ex.getMessage().startsWith("Chưa tạo được giáo án vì ")
                    ? ex.getMessage() : "Chưa tạo được giáo án. Bạn có thể sửa thông tin hoặc nhắn “Thử lại”.",
                    "CLARIFICATION_REQUIRED",ex.getErrorCode(),List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        }
        if (ex.getStatus() == HttpStatus.FORBIDDEN || ex.getStatus() == HttpStatus.SERVICE_UNAVAILABLE) {
            return new TurnOutcome(
                    ex.getMessage(), null, "BLOCKED", ex.getErrorCode(),
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        return new TurnOutcome(
                null, ex.getMessage(), "CLARIFICATION_REQUIRED", ex.getErrorCode(),
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
    }

    private static Map<?, ?> matchOptionFromText(List<?> opts, String rawText) {
        if (opts == null || opts.isEmpty() || rawText == null) return null;
        String t = rawText.trim().toLowerCase(java.util.Locale.ROOT);
        if (t.matches("[1-9]")) {
            int idx = Integer.parseInt(t) - 1;
            if (idx >= 0 && idx < opts.size() && opts.get(idx) instanceof Map<?, ?> m) {
                return m;
            }
        }
        for (Object o : opts) {
            if (!(o instanceof Map<?, ?> m)) continue;
            String dn = m.get("displayName") != null ? String.valueOf(m.get("displayName")).trim().toLowerCase(java.util.Locale.ROOT) : "";
            String lbl = m.get("label") != null ? String.valueOf(m.get("label")).trim().toLowerCase(java.util.Locale.ROOT) : "";
            if ((!dn.isEmpty() && (t.equals(dn) || t.contains(dn) || dn.contains(t)))
                    || (!lbl.isEmpty() && (t.equals(lbl) || t.contains(lbl)))) {
                return m;
            }
        }
        return null;
    }

    private String parseInbodyMeasuredAtReply(String rawText, AgentTimeContext timeContext) {
        if (rawText == null || rawText.isBlank()) {
            return null;
        }
        String trimmed = rawText.trim();
        var isoTimeMatcher = java.util.regex.Pattern.compile("(\\d{4}-\\d{2}-\\d{2})(?:[T\\s]+(\\d{1,2}:\\d{2}))?").matcher(trimmed);
        if (isoTimeMatcher.find()) {
            try {
                java.time.LocalDate d = java.time.LocalDate.parse(isoTimeMatcher.group(1));
                String hm = isoTimeMatcher.group(2);
                if (hm != null) {
                    String[] parts = hm.split(":");
                    var ldt = java.time.LocalDateTime.of(d.getYear(), d.getMonthValue(), d.getDayOfMonth(),
                            Integer.parseInt(parts[0]), Integer.parseInt(parts[1]));
                    return String.format("%04d-%02d-%02dT%02d:%02d",
                            ldt.getYear(), ldt.getMonthValue(), ldt.getDayOfMonth(), ldt.getHour(), ldt.getMinute());
                }
                return d + "T00:00";
            } catch (RuntimeException ignored) {
                return null;
            }
        }
        var dmyMatcher = java.util.regex.Pattern.compile("\\b(\\d{1,2})[/-](\\d{1,2})[/-](\\d{4})(?:[T\\s]+(\\d{1,2}):(\\d{2}))?\\b").matcher(trimmed);
        if (dmyMatcher.find()) {
            try {
                int day = Integer.parseInt(dmyMatcher.group(1));
                int month = Integer.parseInt(dmyMatcher.group(2));
                int year = Integer.parseInt(dmyMatcher.group(3));
                int hour = dmyMatcher.group(4) != null ? Integer.parseInt(dmyMatcher.group(4)) : 0;
                int minute = dmyMatcher.group(5) != null ? Integer.parseInt(dmyMatcher.group(5)) : 0;
                var ldt = java.time.LocalDateTime.of(year, month, day, hour, minute);
                return String.format("%04d-%02d-%02dT%02d:%02d",
                        ldt.getYear(), ldt.getMonthValue(), ldt.getDayOfMonth(), ldt.getHour(), ldt.getMinute());
            } catch (RuntimeException ignored) {
                return null;
            }
        }
        if (trimmed.split("\\s+").length <= 6) {
            AgentResolvedPeriod resolved = dateResolver.resolve(trimmed, timeContext);
            if (resolved.status() == AgentResolvedPeriod.Status.RESOLVED && resolved.startDate() != null) {
                return resolved.startDate() + "T00:00";
            }
        }
        return null;
    }

    private static long countValidInbodyMetrics(Object mergedFieldsObj) {
        if (!(mergedFieldsObj instanceof Map<?, ?> map)) {
            return 0;
        }
        return map.entrySet().stream()
                .filter(e -> e.getKey() != null && !"measuredAt".equals(String.valueOf(e.getKey())))
                .filter(e -> e.getValue() != null && !String.valueOf(e.getValue()).isBlank())
                .count();
    }

    private List<UUID> loadOpenDraftIds(UUID conversationId, UUID actorId) {
        return jdbcTemplate.query(
                """
                SELECT id FROM fitness.ai_workflow_drafts
                WHERE conversation_id = ? AND actor_id = ? AND erased_at IS NULL
                  AND status IN ('NEEDS_INPUT', 'DRAFT_READY') AND (expires_at IS NULL OR expires_at>?)
                ORDER BY updated_at DESC
                """,
                (rs, n) -> (UUID) rs.getObject(1),
                conversationId, actorId, java.sql.Timestamp.from(Instant.now(clock)));
    }

    private List<Map<String, Object>> buildRouterSteps(WorkflowRouterModels.WorkflowOperationBudget budget) {
        return budget.steps().stream()
                .map(s -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("step", s.stepIndex());
                    m.put("action", s.stepType().name());
                    m.put("route", s.route().name());
                    m.put("resolutionMethod", s.resolutionMethod().name());
                    m.put("modelCalls", s.modelCalls());
                    m.put("visionCalls", s.visionCalls());
                    m.put("providerAttempts", s.providerAttempts());
                    m.put("status", s.status());
                    m.put("stopReason", s.stopReason());
                    return m;
                })
                .toList();
    }

    private TurnOutcome executeCodeOnlyDraftCommand(
            UUID actorId,
            UUID turnId,
            String opKey,
            WorkflowRouterModels.WorkflowRoutingDecision routing,
            WorkflowRouterModels.WorkflowOperationBudget budget
    ) {
        if (routing.draftCommandAction() == AiWorkflowCommandModels.DecisionAction.ACCEPT) {
            return new TurnOutcome(
                    routing.message(), null, "INSUFFICIENT_DATA", "WF_DOMAIN_HANDLER_NOT_IMPLEMENTED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        AiWorkflowCommandService cmdService = workflowCommandServiceProvider != null
                ? workflowCommandServiceProvider.getIfAvailable()
                : null;
        if (cmdService != null && routing.targetDraftId() != null && routing.targetRevision() != null) {
            String cmdKey = v4Enabled ? "chat:" + (opKey!=null ? opKey : turnId) : opKey != null ? opKey : "chat-" + turnId;
            try {
                var res = cmdService.decideDraft(actorId, routing.targetDraftId(),
                        new AiWorkflowCommandModels.WorkflowDecisionRequest(
                                routing.targetRevision(), cmdKey, routing.draftCommandAction(), null));
                return new TurnOutcome(
                        "Đã cập nhật bản nháp sang trạng thái " + res.status() + ".",
                        null, "INFORMATION", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
                return new TurnOutcome(
                        ex.getMessage(), null, "BLOCKED", ex.getErrorCode(),
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            }
        }
        return new TurnOutcome(
                routing.message(), null, "INSUFFICIENT_DATA", "WF_AMBIGUOUS_CONFIRMATION",
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
    }

    // Local to one turn. Never share mutable plan data between users or requests.
    private static final class JointGeneration {
        final Set<String> remembered = new java.util.HashSet<>();
        TurnOutcome meals;
    }

    private TurnOutcome executePlanRangeContextPreparation(UUID actorId, ConversationSummary conv, UUID turnId,
            UUID runId, AgentTimeContext clock, WorkflowRouterModels.WorkflowRoutingDecision routing,
            String key, WorkflowRouterModels.WorkflowOperationBudget budget, Map<String,Object> slots, boolean both, JointGeneration joint) {
        if (!plannerWrites.range()) return new TurnOutcome("Tính năng tạo giáo án đang tắt.",null,
                "INSUFFICIENT_DATA","WF_FEATURE_DISABLED",List.of(),null,buildRouterSteps(budget),"SUCCEEDED");
        var result=prepareRange(actorId,conv,turnId,runId,clock,routing,key,budget,slots,both,joint);
        var base=result.pendingDraftCommand();
        if (base==null || slots.isEmpty()) return result;
        var payload=new LinkedHashMap<>(base.payload());
        Map<String,Object> previous=new LinkedHashMap<>();
        if (payload.get("preferences") instanceof Map<?,?> map) map.forEach((k,v)->previous.put(k.toString(),v));
        payload.put("preferences",PlanReply.merge(previous,slots));
        Map<String,Object> sources=new LinkedHashMap<>();
        if (payload.get("preferenceSources") instanceof Map<?,?> map) map.forEach((k,v)->sources.put(k.toString(),v));
        slots.keySet().forEach(k->sources.put(k,joint.remembered.contains(k) ? "USER_REMEMBERED" : "REQUEST_PROVIDED"));
        payload.put("preferenceSources",sources);
        var cmd=new AiWorkflowDraftModels.CreateWorkflowDraftCommand(base.conversationId(),base.workflowType(),
                base.initialStatus(),base.creationOperationKey(),base.sourceTurnId(),base.sourceAiRunId(),
                base.timeContext(),base.resolvedPeriod(),base.sourceVersions(),payload,base.explanation(),
                base.missingData(),base.clarification(),base.warnings(),base.references(),base.expiresAt());
        String prompt=dialogueV6!=null ? result.clarificationQuestion() : PlanQuestions.next(payload,base.missingData(),base.clarification(),result.clarificationQuestion());
        return new TurnOutcome(result.assistantMessage(),prompt,result.resultType(),result.reasonCode(),
                result.citations(),result.proposalDraft(),result.steps(),result.turnStatus(),result.recognition(),cmd);
    }

    private TurnOutcome prepareRange(
            UUID actorId,
            ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            WorkflowRouterModels.WorkflowRoutingDecision routing,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget, Map<String,Object> slots, boolean both, JointGeneration joint
    ) {
        WorkflowRangeContextBuilder builder = rangeContextBuilderProvider != null
                ? rangeContextBuilderProvider.getIfAvailable()
                : null;
        if (builder == null) {
            return new TurnOutcome(
                    routing.message(), null, "INSUFFICIENT_DATA", routing.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope = builder.build(
                new WorkflowRangeContextModels.BuildRangeContextRequest(
                        actorId,
                        conv.actorRole(),
                        conv.subjectId(),
                        "PLAN_RANGE_CREATE",
                        timeContext,
                        routing.resolvedPeriod(),
                        PlanSchedule.forChat(slots),
                        false
                )
        );
        if (envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.RESTRICTED) {
            return new TurnOutcome(
                    null, null, "BLOCKED", "WF_COACHING_AUTHORITY_DENIED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        if (envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.ERROR) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_CONTEXT_QUERY_FAILED",
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }

        boolean parallel = planGraph != null && both && mealPlansEnabled
                && actorId.equals(conv.subjectId()) && "STUDENT".equals(conv.actorRole())
                && envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY
                && "SELF_DIRECTED".equals(envelope.coachingMode())
                && budget.remainingModelCalls() >= 2 && budget.tokensComplete() && budget.remainingDeadlineMs() > 5000
                && (budget.trace == null || budget.trace.allowsParallel())
                && PlanSupervisor.independent(slots, envelope.requestedPeriod().totalDays());
        var step = planGraph == null ? null : planGraph.workout(envelope, turnId, operationKey, true, 0, both,
                slots, false, parallel);
        if (envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.NEEDS_INPUT || step != null && step.ask()) {
            AiWorkflowDraftModels.CreateWorkflowDraftCommand needsInputDraftCmd = buildPlanRangeDraftCommand(
                    conv.conversationId(), turnId, aiRunId, timeContext, operationKey, envelope, step);
            String question = step != null ? step.question() : envelope.clarifications().stream()
                    .map(WorkflowRangeContextModels.ClarificationPrompt::question)
                    .filter(q -> q != null && !q.isBlank())
                    .collect(java.util.stream.Collectors.joining(" "));
            return new TurnOutcome(
                    null,
                    question.isBlank() ? routing.clarificationQuestion() : question,
                    "CLARIFICATION_REQUIRED",
                    "WF_CONTEXT_NEEDS_INPUT",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, needsInputDraftCmd);
        }

        PlanRangeGenerationService genService = planRangeGenerationServiceProvider != null
                ? planRangeGenerationServiceProvider.getIfAvailable()
                : null;
        if (genService != null && genService.isEnabled()) {
            PlanRangeGenerationService.GenerationOutcome outcome;
            if (step != null && "GENERATE_BOTH".equals(step.action())) {
                var pair = PlanSupervisor.run(budget,
                        workoutBudget -> genService.generateAndValidate(envelope, List.of(), workoutBudget, PlanGraph.workoutInput(slots)),
                        mealBudget -> executeNutritionMealPlan(actorId, conv, turnId, aiRunId, timeContext, routing,
                                operationKey, mealBudget, Map.of(), slots, true, turnId, 0, true),
                        v4Enabled ? PlanRangeGenerationService.GenerationOutcome.nonGenerated("ERROR","WF_PROVIDER_TIMEOUT",
                                "Chưa kết nối được bộ tạo lịch tập.") : null,
                        v4Enabled ? new TurnOutcome(null,"Mình chưa nhận được thực đơn. Bạn có thể nhắn “thử lại” để tiếp tục.",
                                "CLARIFICATION_REQUIRED","WF_PROVIDER_TIMEOUT",List.of(),null,List.of(),"SUCCEEDED") : null);
                outcome = pair.workout();
                joint.meals = pair.meals();
                var menu = joint.meals.pendingDraftCommand();
                boolean mealComplete = menu != null && Set.of("VALIDATED","UNVERIFIED")
                        .contains(String.valueOf(menu.payload().get("validationStatus")))
                        && PlanGenerationGuard.completeMeals(menu.payload().get("days"),envelope.requestedPeriod());
                boolean valid = "GENERATED".equals(outcome.status()) && outcome.validationReport() != null
                        && outcome.validationReport().passed();
                planGraph.parallelFinished(step, valid, mealComplete);
            } else {
                outcome = genService.generateAndValidate(
                        envelope, List.of(), budget, planGraph == null ? slots : PlanGraph.workoutInput(slots));
                if (step != null) planGraph.workoutFinished(step, outcome);
            }
            if ("GENERATED".equals(outcome.status())) {
                var report = outcome.validationReport();
                boolean passed = report != null
                        && report.status() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus.PASSED;
                AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = buildPlanRangeGeneratedDraftCommand(
                        conv.conversationId(), turnId, aiRunId, timeContext, operationKey, envelope, outcome);
                if (passed) {
                    return new TurnOutcome(
                            outcome.summary(),
                            null, "PROPOSAL_DRAFT", "NONE",
                            List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, draftCmd);
                }
                String clarifyMsg = report != null && !report.findings().isEmpty()
                        ? report.findings().stream()
                                .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.NEEDS_INPUT
                                        || f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.UNVERIFIED)
                                .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::message)
                                .findFirst().orElse("Giáo án cần bổ sung hoặc xác nhận thêm thông tin.")
                        : "Giáo án cần bổ sung hoặc xác nhận thêm thông tin.";
                return new TurnOutcome(
                        outcome.summary(),
                        clarifyMsg, "CLARIFICATION_REQUIRED", "WF22_NEEDS_INPUT",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, draftCmd);
            }
            var retry = step == null ? null : step.retryWorkout(outcome.reasonCode());
            AiWorkflowDraftModels.CreateWorkflowDraftCommand failedDraftCmd = buildPlanRangeDraftCommand(
                    conv.conversationId(), turnId, aiRunId, timeContext, operationKey, envelope, retry);
            if (retry != null) {
                return new TurnOutcome(null, "WF_PROVIDER_INVALID_OUTPUT".equals(outcome.reasonCode())
                        ? outcome.message() : retry.question(), "CLARIFICATION_REQUIRED", outcome.reasonCode(),
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, failedDraftCmd);
            }
            return new TurnOutcome(
                    outcome.message(), null, "INSUFFICIENT_DATA", outcome.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "FAILED", null, failedDraftCmd);
        }

        AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = buildPlanRangeDraftCommand(
                conv.conversationId(), turnId, aiRunId, timeContext, operationKey, envelope);

        return new TurnOutcome(
                routing.message() + " Ngữ cảnh cá nhân hóa đã sẵn sàng cho giai đoạn "
                        + envelope.requestedPeriod().startDate() + " đến "
                        + envelope.requestedPeriod().inclusiveEndDate() + ".",
                null, "INSUFFICIENT_DATA", routing.reasonCode(),
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, draftCmd);
    }

    // Match the entire message. Any accompanying question still requires normal routing and grounding.
    static String localTextReply(String message) {
        String text = message.strip().toLowerCase(java.util.Locale.ROOT).replaceAll("(?U)\\s+", " ");
        if (text.matches("(?:(?:xin )?chào|xin chao|chao|hello|hi|hey|này|bạn ơi)(?: (?:bạn|ban|gymstar|coach|bot))?[ !.,?👋]*")) {
            return "Chào bạn! Bạn muốn mình giúp lên lịch tập, gợi ý thực đơn hay giải đáp câu hỏi về tập luyện?";
        }
        if (text.matches("(?:cảm ơn|cám ơn|cam on|thanks|thank you)(?: (?:bạn|ban|gymstar|coach|bot))?[ !.]*")) {
            return "Không có gì! Mình sẵn sàng giúp khi bạn cần.";
        }
        return WorkoutNote.equipment(message);
    }

    private String lastDraftQuestion(UUID turnId,UUID draftId) {
        var last=jdbcTemplate.queryForList("""
                SELECT prev.clarification_question FROM fitness.ai_conversation_turns prev
                JOIN fitness.ai_conversation_turns curr ON curr.conversation_id=prev.conversation_id
                    AND curr.turn_index=prev.turn_index+1
                WHERE curr.id=? AND prev.workflow_draft_id=? AND prev.status='SUCCEEDED'
                """,String.class,turnId,draftId);
        return last.isEmpty() || last.getFirst()==null ? "" : last.getFirst().toLowerCase(java.util.Locale.ROOT);
    }

    private PlanReply contextualReply(PlanIntent intent, List<UUID> ids, AiWorkflowDraftService drafts,
                                      UUID actor, AgentTimeContext time, UUID turnId) {
        boolean fullGym=PlanFacts.fullGymReply(intent.text());
        if (ids.size()!=1 || (!fullGym && !intent.text().strip().matches("[0-9]{1,3}"))) return intent.reply();
        var draft = drafts.getDraft(actor, ids.getFirst(), null);
        if (draft.workflowType() != AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE
                || draft.status() != AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT
                || draft.missingData() == null) return intent.reply();
        if (fullGym) {
            if (draft.missingData().contains("equipment") && draft.payload().get("preferences") instanceof Map<?,?> prefs
                    && "GYM".equals(prefs.get("trainingLocation")) && !prefs.containsKey("excludedEquipment")
                    && lastDraftQuestion(turnId,draft.draftId()).contains("tạ đơn, tạ đòn, ghế và máy cáp"))
                return PlanReply.parse("gym đủ đồ",time,dateResolver);
            return intent.reply();
        }
        int number = Integer.parseInt(intent.text().strip());
        if (number >= 1 && number <= 7 && draft.missingData().contains("preferredDaysPerWeek"))
            return PlanIntent.parse(number + " buổi mỗi tuần", time, dateResolver).reply();
        if (number >= 15 && number <= 180 && draft.missingData().contains("preferredSessionMinutes"))
            return PlanIntent.parse(number + " phút mỗi buổi", time, dateResolver).reply();
        return intent.reply();
    }

    private static String combinedSummary(int days, Map<?,?> menu) {
        return "Đã tạo bản nháp lịch tập và thực đơn " + days
                + " ngày. Bạn có thể đổi bài, thay món hoặc chỉnh khẩu phần trước khi lưu.";
    }

    private TurnOutcome combinedProposal(TurnOutcome workout, TurnOutcome food,
            WorkflowRouterModels.WorkflowOperationBudget budget) {
        var base = workout.pendingDraftCommand();
        var meal = food == null ? null : food.pendingDraftCommand();
        var payload = new LinkedHashMap<>(base.payload());
        payload.put("combinedRequested", true);
        var sources = new LinkedHashMap<>(base.sourceVersions());
        boolean complete = "PASSED".equals(payload.get("validationStatus")) && meal != null && meal.resolvedPeriod()!=null && meal.resolvedPeriod().startDate().equals(base.resolvedPeriod().startDate())
                && meal.resolvedPeriod().endExclusive().equals(base.resolvedPeriod().endExclusive())
                && Set.of("VALIDATED", "UNVERIFIED").contains(String.valueOf(meal.payload().get("validationStatus")))
                && PlanGenerationGuard.completeMeals(meal.payload().get("days"),base.resolvedPeriod());
        if (meal != null && meal.payload().get("dietaryProfile") != null) {
            payload.put("pendingMealProfile", meal.payload().get("dietaryProfile"));
        }
        if (meal != null && meal.resolvedPeriod()!=null
                && meal.resolvedPeriod().startDate().equals(base.resolvedPeriod().startDate())
                && meal.resolvedPeriod().endExclusive().equals(base.resolvedPeriod().endExclusive())
                && Set.of("VALIDATED","UNVERIFIED").contains(String.valueOf(meal.payload().get("validationStatus")))
                && PlanGenerationGuard.completeMeals(meal.payload().get("days"),base.resolvedPeriod())) {
            payload.remove("pendingMealProfile");
            payload.put("nutritionPlan", PlanRevision.scheduleMeals(payload, meal.payload()));
            sources.put("nutritionSources", meal.sourceVersions());
        }
        boolean workoutReady = "PASSED".equals(payload.get("validationStatus"));
        var question = !workoutReady || food == null ? workout.clarificationQuestion() : food.clarificationQuestion();
        if (!complete && question == null) question = workoutReady
                ? "Đã giữ phần tập. Bạn muốn thử lại phần ăn không?" : "Bạn tập với thiết bị nào?";
        if (dialogueV6==null && !workoutReady) question=PlanQuestions.next(payload,base.missingData(),base.clarification(),question);
        if (v4Enabled && !complete && workoutReady && meal==null)
            question="Đã giữ lịch tập. Mình chưa nhận được thực đơn. Bạn có thể nhắn “thử lại” để tiếp tục phần ăn.";
        var command = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(base.conversationId(), base.workflowType(),
                complete ? AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY : AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                base.creationOperationKey(), base.sourceTurnId(), base.sourceAiRunId(), base.timeContext(), base.resolvedPeriod(),
                sources, payload, base.explanation(), base.missingData(), complete ? Map.of() : meal == null || !workoutReady ? base.clarification() : meal.clarification(),
                base.warnings(), base.references(), base.expiresAt());
        return new TurnOutcome(complete ? combinedSummary(base.resolvedPeriod().totalDays(), meal.payload()) : null,
                complete ? null : question, complete ? "PROPOSAL_DRAFT" : "CLARIFICATION_REQUIRED",
                complete ? "NONE" : food == null || !workoutReady ? workout.reasonCode() : food.reasonCode(),
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, command);
    }

    private TurnOutcome executeNutritionMealPlan(
            UUID actorId,
            ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            WorkflowRouterModels.WorkflowRoutingDecision routing,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget
    ) {
        return executeNutritionMealPlan(actorId, conv, turnId, aiRunId, timeContext, routing, operationKey, budget, Map.of());
    }

    private TurnOutcome executeNutritionMealPlan(
            UUID actorId,
            ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            WorkflowRouterModels.WorkflowRoutingDecision routing,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget, Map<?, ?> retained
    ) {
        return executeNutritionMealPlan(actorId,conv,turnId,aiRunId,timeContext,routing,operationKey,budget,retained,Map.of(),false,turnId,0);
    }

    private TurnOutcome executeNutritionMealPlan(
            UUID actorId, ConversationSummary conv,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            WorkflowRouterModels.WorkflowRoutingDecision routing,
            String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget, Map<?, ?> retained, Map<?, ?> dialogueSlots,
            boolean combined, UUID cycle, int revision
    ) {
        return executeNutritionMealPlan(actorId, conv, turnId, aiRunId, timeContext, routing, operationKey,
                budget, retained, dialogueSlots, combined, cycle, revision, false);
    }

    private TurnOutcome executeNutritionMealPlan(
            UUID actorId, ConversationSummary conv, UUID turnId, UUID aiRunId, AgentTimeContext timeContext,
            WorkflowRouterModels.WorkflowRoutingDecision routing, String operationKey,
            WorkflowRouterModels.WorkflowOperationBudget budget, Map<?, ?> retained, Map<?, ?> dialogueSlots,
            boolean combined, UUID cycle, int revision, boolean dispatchedTogether
    ) {
        WorkflowNutritionContextBuilder nutritionBuilder = nutritionContextBuilderProvider != null
                ? nutritionContextBuilderProvider.getIfAvailable()
                : null;
        NutritionMealPlanService mealPlanService = nutritionMealPlanServiceProvider != null
                ? nutritionMealPlanServiceProvider.getIfAvailable()
                : null;
        if (nutritionBuilder == null || mealPlanService == null || !mealPlanService.isEnabled()) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_FEATURE_DISABLED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        var envelope = nutritionBuilder.build(
                new com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest(
                        actorId,
                        conv.actorRole(),
                        conv.subjectId(),
                        timeContext,
                        routing.resolvedPeriod(),
                        true,
                        mealRequestPreferences(actorId, conv.conversationId(), turnId, dialogueSlots)
                )
        );
        NutritionMealPlanService.MealPlanOutcome outcome;
        var periodForRepair = routing.resolvedPeriod();
        var gaps = retained.isEmpty() ? List.<java.time.LocalDate>of() : periodForRepair.startDate()
                .datesUntil(periodForRepair.endExclusive()).filter(day -> !retained.containsKey(day.toString())).toList();
        var mealStep = planGraph == null || dispatchedTogether ? null : planGraph.meals(envelope, cycle, operationKey, true, revision, combined);
        var graphQuestion = PlanGraph.mealQuestion(mealStep);
        if (graphQuestion != null) {
            outcome = graphQuestion;
        } else if (!gaps.isEmpty()) {
            var date = gaps.getFirst();
            var repairEnd = gaps.getLast().plusDays(1);
            var repair = nutritionBuilder.build(new com.fitnesscoaching.platform.modules.ai.domain.WorkflowNutritionContextModels.BuildNutritionContextRequest(
                    actorId, conv.actorRole(), conv.subjectId(), timeContext,
                    AgentResolvedPeriod.resolved(date, repairEnd, timeContext, "", "MEAL_DAY_REPAIR"),
                    true, mealRequestPreferences(actorId, conv.conversationId(), turnId, dialogueSlots)));
            var patch = mealPlanService.proposeAndCompute(repair, budget);
            if (Set.of("VALIDATED", "UNVERIFIED").contains(String.valueOf(patch.validationStatus()))
                    && PlanGenerationGuard.completeMeals(patch.daysByIsoDate(), repair.resolvedPeriod())) {
                Map<String,Object> merged = new LinkedHashMap<>();
                retained.forEach((key,value) -> merged.put(key.toString(), value));
                // Non-contiguous holes share one bounded call. Never replace known days in the span.
                for (var gap : gaps) merged.put(gap.toString(), patch.daysByIsoDate().get(gap.toString()));
                outcome = mealPlanService.revalidateEditedDraft(envelope, merged, "Thực đơn", List.of(),
                        List.of(), List.of(), List.of(), List.of());
            } else if ("BLOCKED".equals(patch.status())) {
                outcome = patch;
            } else {
                return new TurnOutcome("Chưa khôi phục được ngày thiếu. Bạn có thể thử lại.", null,
                        "INSUFFICIENT_DATA", patch.reasonCode(), List.of(), null, buildRouterSteps(budget), "FAILED");
            }
        } else {
            outcome = mealPlanService.proposeAndCompute(envelope, budget);
        }
        if (mealStep != null) planGraph.mealsFinished(mealStep, outcome, periodForRepair);
        if ("BLOCKED".equals(outcome.status())) {
            return new TurnOutcome(
                    null, null, "BLOCKED", outcome.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        if ("ERROR".equals(outcome.status()) || "PROVIDER_ERROR".equals(outcome.status())
                || "VALIDATION_FAILED".equals(outcome.status()) || "BUDGET_EXCEEDED".equals(outcome.status())) {
            return new TurnOutcome(
                    outcome.message(), null, "INSUFFICIENT_DATA", outcome.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }
        if ("INSUFFICIENT_DATA".equals(outcome.status()) && !"NO_PUBLISHED_FOODS".equals(outcome.reasonCode())) {
            return new TurnOutcome(
                    outcome.message(), null, "INSUFFICIENT_DATA", outcome.reasonCode(),
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }

        boolean ready = "VALIDATED_READY".equals(outcome.status()) && outcome.fullyValidated();
        boolean needsPreInput = "NEEDS_INPUT".equals(outcome.status());
        boolean unverified = "UNVERIFIED".equals(outcome.status());
        Map<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("wfO02Scope", "CHAT_MEAL_SUGGESTIONS");
        payload.put("calculationAuthority", "NONE");
        payload.put("totalsComplete", outcome.totalsComplete());
        payload.put("validationStatus", outcome.validationStatus());
        payload.put("fullyValidated", outcome.fullyValidated());
        payload.put("mealPlanValidationPending", false);
        payload.put("validatedRevision", 1);
        payload.put("genericUserConfirmationCannotVerify", true);
        payload.put("dietaryProfile", envelope.dietaryProfile());
        payload.put("mealGoal", envelope.nutritionTarget().goalTypeName());
        payload.put("days", outcome.daysByIsoDate());
        payload.put("summary", outcome.summary());
        payload.put("suggestions", outcome.suggestions());
        payload.put("usedData", outcome.usedData());
        payload.put("missingData", outcome.missingData());
        payload.put("assumptions", outcome.assumptions());
        payload.put("limitations", outcome.limitations());
        payload.put("findings", outcome.findings());
        payload.put("unresolvedItems", outcome.unresolvedItems());
        payload.put("acceptHandlerStatus", "NOT_IMPLEMENTED_PENDING_STANDALONE_MEAL_PLAN_CONTRACT");

        Map<String, Object> clarification;
        if (ready) {
            clarification = Map.of(
                    "validationStatus", "VALIDATED",
                    "fullyValidated", true,
                    "totalsComplete", outcome.totalsComplete()
            );
        } else if (needsPreInput) {
            String missingField = "WF_MISSING_NUTRITION_TARGET".equals(outcome.reasonCode())
                    ? "mealGoal"
                    : ("MISSING_OR_UNRESOLVED_PERIOD".equals(outcome.reasonCode()) ? "period" : "allergies");
            clarification = Map.of(
                    "clarificationType", "PROVIDE_DIETARY_PREFERENCES",
                    "validationStatus", outcome.validationStatus(),
                    "reasonCode", outcome.reasonCode(),
                    "prompts", List.of(Map.of(
                            "field", missingField,
                            "question", outcome.message() != null ? outcome.message()
                                    : "Vui lòng bổ sung thông tin bắt buộc trước khi lập thực đơn."
                    ))
            );
        } else if (unverified) {
            clarification = Map.of(
                    "clarificationType", "INSUFFICIENT_VERIFICATION_EVIDENCE",
                    "validationStatus", "UNVERIFIED",
                    "fullyValidated", false,
                    "totalsComplete", outcome.totalsComplete(),
                    "genericUserConfirmationAllowed", false,
                    "reasonCode", outcome.reasonCode(),
                    "message", outcome.message() != null ? outcome.message()
                            : "Hãy kiểm tra thành phần, dị ứng và khẩu phần trong thực đơn gợi ý trước khi lưu."
            );
        } else {
            clarification = Map.of(
                    "clarificationType", "RESOLVE_MEAL_PLAN_FINDINGS",
                    "validationStatus", outcome.validationStatus(),
                    "fullyValidated", false,
                    "totalsComplete", outcome.totalsComplete(),
                    "reasonCode", outcome.reasonCode(),
                    "message", outcome.message() != null ? outcome.message()
                            : "Thực đơn có xung đột hoặc mục chưa đối chiếu được cần chỉnh sửa."
            );
        }
        if (graphQuestion != null) clarification = PlanGraph.mealPrompt(clarification, graphQuestion);
        AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conv.conversationId(),
                AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN,
                ready ? AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY : AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                operationKey,
                turnId,
                aiRunId,
                timeContext,
                envelope.resolvedPeriod(),
                envelope.sourceVersions(),
                payload,
                outcome.summary() != null ? outcome.summary() : outcome.message(),
                envelope.missingData().stream().map(WorkflowRangeContextModels.MissingDataItem::field).toList(),
                clarification,
                envelope.warnings(),
                Map.of("sourceWatermarks", envelope.sourceWatermarks()),
                null
        );
        if (ready) {
            return new TurnOutcome(
                    outcome.summary(), null, "PROPOSAL_DRAFT", "NONE",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, draftCmd);
        }
        return new TurnOutcome(
                outcome.summary(),
                mealChatQuestion(clarification, outcome.message()),
                needsPreInput ? "CLARIFICATION_REQUIRED" : "CLARIFICATION_REQUIRED",
                outcome.reasonCode(),
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, draftCmd);
    }

    private static String mealChatQuestion(Map<String, Object> clarification, String fallback) {
        if (clarification != null && clarification.containsKey("graphAction")
                && clarification.get("message") instanceof String message) return message;
        String reason = clarification != null ? String.valueOf(clarification.get("reasonCode")) : "";
        if ("WF_UNKNOWN_ALLERGIES".equals(reason)) return "Bạn có dị ứng thực phẩm nào không?";
        if ("NO_PUBLISHED_FOODS".equals(reason)) return "Tôi đã ghi nhận yêu cầu ăn uống của bạn. Danh mục thực phẩm chưa có dữ liệu để lập thực đơn; cần bổ sung thực phẩm trước khi tiếp tục.";
        if ("WF_MISSING_NUTRITION_TARGET".equals(reason)) return MealPlanChatPreferences.GOAL_QUESTION;
        return fallback != null ? fallback : "Bạn muốn điều chỉnh thực đơn như thế nào?";
    }

    private Map<String, Object> mealRequestPreferences(UUID actorId, UUID conversationId, UUID turnId, Map<?, ?> dialogueSlots) {
        if (dialogueV6 != null) {
            var values = MealPlanChatPreferences.fromProfile(dialogueSlots);
            values.put("useChatGoal",true);
            return values;
        }
        // Reuse only authorized drafts from this conversation, never another user's preferences.
        Map<?, ?> previous = MealPlanChatPreferences.fromProfile(dialogueSlots);
        boolean awaitingAllergy = false;
        if (workflowDraftServiceProvider != null && workflowDraftServiceProvider.getIfAvailable() != null) {
            var drafts = loadOpenDraftIds(conversationId, actorId).stream()
                    .map(id -> workflowDraftServiceProvider.getIfAvailable().getDraft(actorId, id, null))
                    .filter(d -> d.workflowType() == AiWorkflowDraftModels.WorkflowType.NUTRITION_MEAL_PLAN
                            || Boolean.TRUE.equals(d.payload().get("combinedRequested"))).toList();
            if (drafts.size() == 1) {
                var current = drafts.getFirst();
                awaitingAllergy = current.status()==AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT && current.clarification() != null
                        && "WF_UNKNOWN_ALLERGIES".equals(current.clarification().get("reasonCode"));
                var menu = current.payload().get("nutritionPlan") instanceof Map<?,?> nested ? nested : current.payload();
                if (menu.get("dietaryProfile") instanceof Map<?,?> profile) previous = profile;
                else if (current.payload().get("pendingMealProfile") instanceof Map<?,?> pending) previous = pending;
                else if (current.payload().get("preferences") instanceof Map<?,?> saved && saved.containsKey("dietaryPreferences"))
                    previous=MealPlanChatPreferences.fromProfile(saved);
                else if (current.sourceTurnId() != null) {
                    var request = jdbcTemplate.queryForObject("SELECT user_message FROM fitness.ai_conversation_turns WHERE id=? AND conversation_id=?",
                            String.class,current.sourceTurnId(),conversationId);
                    previous = MealPlanChatPreferences.merge(request,Map.of());
                }
            }
        }
        String message = jdbcTemplate.queryForObject("SELECT user_message FROM fitness.ai_conversation_turns WHERE id = ? AND conversation_id = ?",
                String.class, turnId, conversationId);
        String answer = message != null ? message : "";
        if (awaitingAllergy && MealPlanChatPreferences.isShortAllergyAnswer(answer)) {
            answer = MealPlanChatPreferences.expandAllergyAnswer(answer);
        }
        var preferences = MealPlanChatPreferences.merge(answer, previous);
        preferences.put("useChatGoal", true);
        return preferences;
    }

    private AiWorkflowDraftModels.CreateWorkflowDraftCommand buildPlanRangeGeneratedDraftCommand(
            UUID conversationId,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            String operationKey,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope,
            PlanRangeGenerationService.GenerationOutcome outcome
    ) {
        if (workflowDraftServiceProvider == null || workflowDraftServiceProvider.getIfAvailable() == null) {
            return null;
        }
        AiWorkflowDraftModels.CreateWorkflowDraftCommand base = buildPlanRangeDraftCommand(
                conversationId, turnId, aiRunId, timeContext, operationKey, envelope);
        Map<String, Object> payload = new LinkedHashMap<>(base.payload());
        var report = outcome.validationReport();
        boolean passed = report != null
                && report.status() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus.PASSED;
        AiWorkflowDraftModels.WorkflowDraftStatus targetStatus = passed
                ? AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY
                : AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;

        payload.put("days", outcome.daysByIsoDate());
        payload.put("summary", outcome.summary());
        payload.put("reasoning", outcome.reasoning());
        payload.put("usedData", outcome.usedData());
        payload.put("missingData", outcome.missingData());
        payload.put("assumptions", outcome.assumptions());
        payload.put("limitations", outcome.limitations());
        payload.put("validationLevel", "WF22_DOMAIN_VALIDATED");
        payload.put("wf22ValidationPending", !passed);
        payload.put("validationStatus", report != null ? report.status().name() : "UNVERIFIED");
        if (report != null) {
            payload.put("validationReport", report);
            payload.put("validatedRevision", 1);
        }
        payload.put("generationProvider", outcome.providerSource());
        if (outcome.model() != null) {
            payload.put("generationModel", outcome.model());
        }
        if (outcome.promptVersion() != null) {
            payload.put("promptVersion", outcome.promptVersion());
        }
        payload.remove("nextStep");

        List<String> draftMissing = passed || report == null ? List.of() : report.findings().stream()
                .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.NEEDS_INPUT
                        || f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.UNVERIFIED)
                .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::reasonCode)
                .distinct()
                .toList();

        Map<String, Object> clarification = new LinkedHashMap<>();
        clarification.put("validationLevel", "WF22_DOMAIN_VALIDATED");
        clarification.put("wf22ValidationPending", !passed);
        clarification.put("validationStatus", report != null ? report.status().name() : "UNVERIFIED");
        String draftOpKey = operationKey != null ? "wf20-range-draft:" + operationKey : null;
        return new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conversationId,
                AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE,
                targetStatus,
                draftOpKey,
                turnId,
                aiRunId,
                timeContext,
                envelope.requestedPeriod(),
                envelope.sourceVersions(),
                payload,
                outcome.summary(),
                draftMissing,
                clarification,
                envelope.warnings(),
                Map.of(),
                null
        );
    }

    private AiWorkflowDraftModels.CreateWorkflowDraftCommand buildPlanRangeDraftCommand(
            UUID conversationId,
            UUID turnId,
            UUID aiRunId,
            AgentTimeContext timeContext,
            String operationKey,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope
    ) {
        return buildPlanRangeDraftCommand(conversationId, turnId, aiRunId, timeContext, operationKey, envelope, null);
    }

    private AiWorkflowDraftModels.CreateWorkflowDraftCommand buildPlanRangeDraftCommand(
            UUID conversationId, UUID turnId, UUID aiRunId, AgentTimeContext timeContext, String operationKey,
            WorkflowRangeContextModels.WorkflowRangeContextEnvelope envelope, PlanGraph.Step step
    ) {
        if (workflowDraftServiceProvider == null || workflowDraftServiceProvider.getIfAvailable() == null) {
            return null;
        }
        Map<String, Object> prefsMap = new LinkedHashMap<>();
        Map<String, String> prefSources = new LinkedHashMap<>();
        var prefs = envelope.preferences();
        if (prefs != null) {
            if (prefs.preferredDaysPerWeek() != null) {
                prefsMap.put("preferredDaysPerWeek", prefs.preferredDaysPerWeek());
            }
            prefSources.put("preferredDaysPerWeek", prefs.daysPerWeekSource().name());
            if (prefs.preferredSessionMinutes() != null) {
                prefsMap.put("preferredSessionMinutes", prefs.preferredSessionMinutes());
            }
            prefSources.put("preferredSessionMinutes", prefs.sessionMinutesSource().name());
            if (!prefs.equipment().isEmpty()) {
                prefsMap.put("equipment", prefs.equipment());
            }
            if (prefs.bodyweightOnly() != null) {
                prefsMap.put("bodyweightOnly", prefs.bodyweightOnly());
            }
            if (prefs.allowBodyweight() != null) {
                prefsMap.put("allowBodyweight", prefs.allowBodyweight());
            }
            prefSources.put("equipment", prefs.equipmentSource().name());
            if (!prefs.limitations().isEmpty()) {
                prefsMap.put("limitations", prefs.limitations());
            }
            prefSources.put("limitations", prefs.limitationsSource().name());
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("contextReadiness", envelope.readiness().name());
        payload.put("preferences", prefsMap);
        payload.put("preferenceSources", prefSources);
        payload.put("contextBuiltAt", envelope.builtAt().toString());
        payload.put("consistencyNote", envelope.consistencyNote());
        if (envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY) {
            payload.put("nextStep", "GENERATOR_NOT_IMPLEMENTED");
        }

        List<String> requiredMissing = envelope.missingData().stream()
                .filter(m -> "REQUIRED".equals(m.severity()))
                .map(WorkflowRangeContextModels.MissingDataItem::field)
                .toList();

        Map<String, Object> clarification = new LinkedHashMap<>();
        clarification.put("clarificationType", "PROVIDE_RANGE_PREFERENCES");
        clarification.put("prompts", envelope.clarifications().stream().map(c -> {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("field", c.field());
            m.put("reasonCode", c.reasonCode());
            m.put("question", c.question());
            return m;
        }).toList());
        clarification.put("fieldDefinitions", Map.of(
                "preferredDaysPerWeek", Map.of("type", "integer", "min", 1, "max", 7),
                "preferredSessionMinutes", Map.of("type", "integer", "min", 15, "max", 180),
                "equipment", Map.of("type", "string_list"),
                "bodyweightOnly", Map.of("type", "boolean"),
                "allowBodyweight", Map.of("type", "boolean"),
                "limitations", Map.of("type", "string_list"),
                "noLimitations", Map.of("type", "boolean"),
                "includeNutrition", Map.of("type", "boolean")
        ));
        if (envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY) {
            clarification.put("nextStep", "GENERATOR_NOT_IMPLEMENTED");
        }

        if (step != null && step.ask()) {
            requiredMissing = new ArrayList<>(requiredMissing);
            step.apply(requiredMissing, clarification);
            payload.remove("nextStep");
        }
        String summary = step != null ? step.question() : envelope.readiness() == WorkflowRangeContextModels.ReadinessStatus.READY
                ? "Ngữ cảnh lập giáo án đã sẵn sàng; chờ bộ sinh giáo án WF-21."
                : "Chờ người dùng bổ sung thông tin lập giáo án.";
        String draftOpKey = operationKey != null ? "wf20-range-draft:" + operationKey : null;
        return new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conversationId,
                AiWorkflowDraftModels.WorkflowType.PLAN_RANGE_CREATE,
                AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT,
                draftOpKey,
                turnId,
                aiRunId,
                timeContext,
                envelope.requestedPeriod(),
                envelope.sourceVersions(),
                payload,
                summary,
                requiredMissing,
                clarification,
                envelope.warnings(),
                Map.of(),
                null
        );
    }

    private TurnOutcome executeInbodyExtract(
            ConversationSummary conv,
            AiRun run,
            UUID turnId,
            AgentTimeContext timeContext,
            UUID mediaId,
            String opKey,
            WorkflowRouterModels.WorkflowOperationBudget budget
    ) {
        UUID actorId = run.requestedBy();
        if (!inbodyExtractEnabled) {
            return new TurnOutcome(
                    "Tính năng trích xuất ảnh phiếu InBody hiện đang tắt.",
                    null, "BLOCKED", "WF_FEATURE_DISABLED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }
        ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider != null
                ? exerciseImageMediaPortProvider.getIfAvailable()
                : null;
        if (mediaPort == null) {
            throw new AiRunAccessDeniedException("Media verification port is unavailable.");
        }
        ExerciseImageMediaPort.UploadedExerciseImage mediaMeta = mediaPort.findOwnedCleanMediaMetadata(
                        mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_INBODY_IMAGE)
                .orElseThrow(() -> new AiRunAccessDeniedException("Attached InBody media is missing, revoked, or not CLEAN."));

        InbodyExtractionValidatorService validator = inbodyValidatorProvider != null
                ? inbodyValidatorProvider.getIfAvailable()
                : null;
        if (validator == null) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_INBODY_VALIDATOR_UNAVAILABLE",
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }

        if (!budget.hasBudgetForModelCall(true)) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_BUDGET_EXCEEDED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }

        Map<String, Object> rawResp;
        if ("http".equalsIgnoreCase(aiProperties.mode())) {
            Map<String, Object> reqBody = new LinkedHashMap<>();
            reqBody.put("runId", run.id());
            reqBody.put("correlationId", run.correlationId());
            reqBody.put("actorId", actorId);
            reqBody.put("subjectId", conv.subjectId());
            reqBody.put("mediaId", mediaId);
            reqBody.put("remainingModelCalls", budget.remainingModelCalls());
            reqBody.put("remainingVisionCalls", budget.remainingVisionCalls());
            reqBody.put("remainingRetries", budget.remainingRetries());
            reqBody.put("remainingDeadlineMs", Math.min(MAX_AGENT_REQUEST_MS, budget.remainingDeadlineMs()));
            try {
                @SuppressWarnings("unchecked")
                Map<String, Object> body = restClient.post()
                        .uri("/internal/v1/workflows/inbody/extract")
                        .header("X-Internal-Service-Key", aiProperties.internalServiceKey())
                        .body(reqBody)
                        .retrieve()
                        .body(Map.class);
                rawResp = body;
            } catch (RestClientException ex) {
                boolean isTimeout = isTimeoutException(ex);
                return new TurnOutcome(
                        null, null, "INSUFFICIENT_DATA",
                        isTimeout ? "WF_PROVIDER_TIMEOUT" : "WF_PROVIDER_ERROR",
                        List.of(), null, buildRouterSteps(budget), "FAILED");
            }
        } else {
            // Simulated mode (0 HTTP/provider calls)
            rawResp = Map.of(
                    "status", "SUCCEEDED",
                    "measuredAtRaw", "2026-12-06 09:15",
                    "rawModelOutput", Map.of(
                            "status", "SUCCEEDED",
                            "measuredAtRaw", "2026-12-06 09:15",
                            "fields", Map.of(
                                    "measuredAt", Map.of("rawText", "2026-12-06 09:15", "rawUnit", "", "origin", "EXTRACTED"),
                                    "device", Map.of("rawText", "InBody 270", "rawUnit", "", "origin", "EXTRACTED"),
                                    "weightKg", Map.of("rawText", "72.4", "rawUnit", "kg", "origin", "EXTRACTED"),
                                    "skeletalMuscleKg", Map.of("rawText", "33.1", "rawUnit", "kg", "origin", "EXTRACTED"),
                                    "bodyFatPercent", Map.of("rawText", "16.8", "rawUnit", "%", "origin", "EXTRACTED")
                            ),
                            "history", List.of(),
                            "unreadableFields", List.of(),
                            "warnings", List.of()
                    ),
                    "provider", "simulated_vision",
                    "model", "simulated/inbody-v1",
                    "promptVersion", "inbody-vision-extract-v1",
                    "schemaVersion", "inbody_extract_v1",
                    "imageSha256", mediaMeta.sha256(),
                    "usage", Map.of(
                            "modelCalls", 0, "visionCalls", 0, "toolCalls", 0, "cacheHits", 0,
                            "providerAttempts", 0, "visionAttempts", 0, "retryCount", 0,
                            "tokensComplete", false, "latencyMs", 0
                    )
            );
        }

        if (rawResp == null) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_PROVIDER_ERROR",
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }

        String rawStatus = rawResp.get("status") != null ? String.valueOf(rawResp.get("status")) : "OPERATIONAL_ERROR";
        String errCode = rawResp.get("errorCode") != null ? String.valueOf(rawResp.get("errorCode")) : "WF_PROVIDER_ERROR";
        recordInbodyUsageIntoBudget(
                rawResp.get("usage"),
                budget,
                "OPERATIONAL_ERROR".equals(rawStatus) ? "FAILED" : "SUCCEEDED",
                "OPERATIONAL_ERROR".equals(rawStatus) ? errCode : "NONE"
        );
        if ("OPERATIONAL_ERROR".equals(rawStatus)) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", errCode,
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }

        InbodyExtractionContract.ExtractionInput extractionInput;
        try {
            Object rawModelOut = rawResp.get("rawModelOutput");
            if (rawModelOut == null) {
                throw new IllegalArgumentException("rawModelOutput is missing.");
            }
            extractionInput = objectMapper.convertValue(rawModelOut, InbodyExtractionContract.ExtractionInput.class);
        } catch (RuntimeException ex) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_VALIDATION_FAILED",
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }

        InbodyExtractionContract.ServerProvenance provenance = new InbodyExtractionContract.ServerProvenance(
                mediaId,
                mediaMeta.sha256(),
                actorId,
                conv.subjectId(),
                conv.conversationId(),
                turnId,
                rawResp.get("provider") != null ? String.valueOf(rawResp.get("provider")) : "unknown",
                rawResp.get("model") != null ? String.valueOf(rawResp.get("model")) : "unknown",
                rawResp.get("promptVersion") != null ? String.valueOf(rawResp.get("promptVersion")) : "inbody-vision-extract-v1",
                rawResp.get("schemaVersion") != null ? String.valueOf(rawResp.get("schemaVersion")) : "inbody_extract_v1",
                Instant.now(clock)
        );

        InbodyExtractionContract.NormalizedExtractionResult normalized;
        InbodyExtractionContract.InbodyDraftPayload draftPayloadObj;
        try {
            normalized = validator.normalizeAndValidate(extractionInput, provenance);
            draftPayloadObj = validator.buildAndValidateDraftPayload(
                    normalized,
                    InbodyExtractionContract.InbodySaveMode.INBODY_NEW_VERSION,
                    null,
                    Map.of(),
                    Set.of(),
                    false
            );
        } catch (com.fitnesscoaching.platform.common.exception.AiWorkflowException ex) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", ex.getErrorCode(),
                    List.of(), null, buildRouterSteps(budget), "FAILED");
        }

        Map<String, Object> payloadMap = objectMapper.convertValue(
                draftPayloadObj, new TypeReference<Map<String, Object>>() {});
        AiWorkflowDraftModels.WorkflowDraftStatus draftStatus;
        List<String> missingData = new ArrayList<>();
        Map<String, Object> clarification = null;
        String assistantMsg = null;
        String clarifyMsg = null;
        String resultType = "PROPOSAL_DRAFT";
        String reasonCode = "NONE";

        long validMetricCount = normalized.extractedFields() != null
                ? normalized.extractedFields().keySet().stream().filter(k -> !"measuredAt".equals(k)).count()
                : 0;
        switch (normalized.status()) {
            case SUCCEEDED, PARTIAL -> {
                if (validMetricCount == 0) {
                    draftStatus = AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
                    missingData.add("inbodyImage");
                    clarifyMsg = "Ảnh chưa đủ rõ để đọc chỉ số. Bạn gửi lại ảnh rõ hơn nhé.";
                    clarification = Map.of(
                            "clarificationType", "REUPLOAD_INBODY_IMAGE",
                            "pendingReason", "NO_VALID_METRICS",
                            "question", clarifyMsg
                    );
                    resultType = "CLARIFICATION_REQUIRED";
                    reasonCode = "WF_NEEDS_BETTER_IMAGE";
                } else if (normalized.measuredAt() == null || normalized.measuredAt().isBlank()) {
                    draftStatus = AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
                    missingData.add("measuredAt");
                    clarifyMsg = "Phiếu này đo ngày nào?";
                    clarification = Map.of(
                            "clarificationType", "PROVIDE_INBODY_MEASURED_AT",
                            "pendingReason", "MISSING_MEASURED_AT",
                            "question", clarifyMsg
                    );
                    resultType = "CLARIFICATION_REQUIRED";
                    reasonCode = "WF_INBODY_MISSING_MEASURED_AT";
                } else {
                    draftStatus = AiWorkflowDraftModels.WorkflowDraftStatus.DRAFT_READY;
                    assistantMsg = "Đã đọc được " + validMetricCount + " chỉ số InBody.";
                }
            }
            case NEEDS_BETTER_IMAGE -> {
                draftStatus = AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
                missingData.add("inbodyImage");
                clarifyMsg = "Ảnh chưa đủ rõ để đọc chỉ số. Bạn gửi lại ảnh rõ hơn nhé.";
                clarification = Map.of(
                        "clarificationType", "REUPLOAD_INBODY_IMAGE",
                        "pendingReason", "NEEDS_BETTER_IMAGE",
                        "question", clarifyMsg
                );
                resultType = "CLARIFICATION_REQUIRED";
                reasonCode = "WF_NEEDS_BETTER_IMAGE";
            }
            case NOT_INBODY_REPORT -> {
                draftStatus = AiWorkflowDraftModels.WorkflowDraftStatus.NEEDS_INPUT;
                missingData.add("inbodyImage");
                clarifyMsg = "Ảnh vừa gửi không phải phiếu đo thành phần cơ thể InBody. Vui lòng gửi đúng ảnh phiếu InBody.";
                clarification = Map.of(
                        "clarificationType", "REUPLOAD_INBODY_IMAGE",
                        "pendingReason", "NOT_INBODY_REPORT",
                        "question", clarifyMsg
                );
                resultType = "CLARIFICATION_REQUIRED";
                reasonCode = "WF_NOT_INBODY_REPORT";
            }
            default -> {
                return new TurnOutcome(
                        null, null, "INSUFFICIENT_DATA", "WF_PROVIDER_ERROR",
                        List.of(), null, buildRouterSteps(budget), "FAILED");
            }
        }

        Map<String, Object> sourceVersions = new LinkedHashMap<>();
        InbodyReportCommandPort reportPort = inbodyReportCommandPortProvider != null
                ? inbodyReportCommandPortProvider.getIfAvailable()
                : null;
        if (reportPort != null) {
            try {
                InbodyReportCommandPort.InbodyReportSnapshot latest = reportPort.latestReport(actorId);
                sourceVersions.put("inbodyReportVersion", latest.version());
                if (latest.id() != null) {
                    sourceVersions.put("inbodyReportId", latest.id().toString());
                }
                String priorMeasuredAt = latest.fields() != null ? latest.fields().get("measuredAt") : null;
                if (priorMeasuredAt != null && priorMeasuredAt.length() >= 10) {
                    sourceVersions.put("inbodyMeasuredDate", priorMeasuredAt.substring(0, 10));
                }
                if (latest.version() > 0) {
                    sourceVersions.put("inbodyPriorReport", Map.of(
                            "reportId", latest.id() != null ? latest.id().toString() : "",
                            "version", latest.version(),
                            "measuredAt", priorMeasuredAt != null ? priorMeasuredAt : "",
                            "fields", latest.fields() != null ? latest.fields() : Map.of()
                    ));
                }
            } catch (RuntimeException ignored) {
                // Keep empty sourceVersions if report port rejects inactive actor; post-checks still guard turn
            }
        }

        String draftOpKey = "inbody:" + (opKey != null ? opKey : turnId.toString());
        AiWorkflowDraftModels.CreateWorkflowDraftCommand draftCmd = new AiWorkflowDraftModels.CreateWorkflowDraftCommand(
                conv.conversationId(),
                AiWorkflowDraftModels.WorkflowType.INBODY_EXTRACT,
                draftStatus,
                draftOpKey,
                turnId,
                run.id(),
                timeContext,
                null,
                sourceVersions,
                payloadMap,
                assistantMsg != null ? assistantMsg : clarifyMsg,
                missingData,
                clarification,
                normalized.warnings().stream().map(w -> w.code() + ": " + w.message()).toList(),
                Map.of("mediaIds", List.of(mediaId.toString())),
                null
        );

        return new TurnOutcome(
                assistantMsg, clarifyMsg, resultType, reasonCode,
                List.of(), null, buildRouterSteps(budget), "SUCCEEDED", null, draftCmd);
    }

    private void recordInbodyUsageIntoBudget(
            Object rawUsageObj,
            WorkflowRouterModels.WorkflowOperationBudget budget,
            String stepStatus,
            String stopReason
    ) {
        if (!(rawUsageObj instanceof Map<?, ?> u)) {
            return;
        }
        int modelCalls = u.get("modelCalls") instanceof Number n ? n.intValue() : 0;
        int visionCalls = u.get("visionCalls") instanceof Number n ? n.intValue() : 0;
        int providerAttempts = u.get("providerAttempts") instanceof Number n ? n.intValue() : 0;
        int visionAttempts = u.get("visionAttempts") instanceof Number n ? n.intValue() : 0;
        int retryCount = u.get("retryCount") instanceof Number n ? n.intValue() : 0;
        Integer inTok = u.get("inputTokens") instanceof Number n ? n.intValue() : null;
        Integer outTok = u.get("outputTokens") instanceof Number n ? n.intValue() : null;
        Integer totTok = u.get("totalTokens") instanceof Number n ? n.intValue() : null;
        int latencyMs = u.get("latencyMs") instanceof Number n ? n.intValue() : 0;
        budget.recordModelUsage(
                modelCalls, visionCalls, 0, 0,
                providerAttempts, visionAttempts, retryCount,
                inTok, outTok, totTok
        );
        budget.addStep(new WorkflowRouterModels.WorkflowStepMetric(
                budget.steps().size() + 1,
                WorkflowRouterModels.WorkflowStepType.LLM_VISION,
                WorkflowRouterModels.WorkflowRoute.INBODY_EXTRACT,
                WorkflowRouterModels.ResolutionMethod.CODE,
                modelCalls, visionCalls, 0, 0,
                providerAttempts, retryCount,
                inTok, outTok, totTok,
                Math.max(0L, latencyMs), null,
                stepStatus, stopReason
        ));
    }

    private TurnOutcome executeExerciseRecognitionWithCache(
            ConversationSummary conv,
            AiRun run,
            UUID turnId,
            List<Map<String, String>> history,
            AgentTimeContext timeContext,
            String coachingMode,
            String message,
            UUID mediaId,
            UUID coachingPeriodId,
            String expectedSource,
            boolean bypassCache,
            WorkflowRouterModels.WorkflowOperationBudget budget,
            ExerciseRecognitionContextService recognitionService,
            String[] ownFlightKey,
            java.util.concurrent.CompletableFuture<Void>[] ownFlightRef
    ) {
        UUID actorId = run.requestedBy();
        ExerciseImageMediaPort mediaPort = exerciseImageMediaPortProvider != null
                ? exerciseImageMediaPortProvider.getIfAvailable()
                : null;
        if (mediaPort == null) {
            throw new AiRunAccessDeniedException("Media verification port is unavailable.");
        }
        ExerciseImageMediaPort.UploadedExerciseImage mediaMeta = mediaPort.findOwnedCleanMediaMetadata(
                        mediaId, actorId, ExerciseImageMediaPort.PURPOSE_AI_EXERCISE_IMAGE)
                .orElseThrow(() -> new AiRunAccessDeniedException("Attached media is missing, revoked, or not CLEAN."));

        if (!bypassCache) {
            Optional<ExerciseRecognitionContextService.RecognitionSummary> cached = recognitionService.findReusableCacheHit(
                    actorId, conv.subjectId(), coachingPeriodId, mediaId, expectedSource);
            if (cached.isEmpty()) {
                String inflightKey = actorId + ":" + conv.subjectId() + ":" + mediaMeta.sha256();
                java.util.concurrent.CompletableFuture<Void> candidateFlight = new java.util.concurrent.CompletableFuture<>();
                java.util.concurrent.CompletableFuture<Void> existingFlight =
                        inFlightRecognitions.putIfAbsent(inflightKey, candidateFlight);
                if (existingFlight != null) {
                    long waitMs = Math.max(0L, Math.min(budget.remainingDeadlineMs(), 5000L));
                    if (waitMs > 0) {
                        try {
                            existingFlight.get(waitMs, java.util.concurrent.TimeUnit.MILLISECONDS);
                        } catch (InterruptedException ie) {
                            Thread.currentThread().interrupt();
                        } catch (Exception ignored) {
                            // Fall through to cache check / normal execution if peer failed or timed out
                        }
                        cached = recognitionService.findReusableCacheHit(
                                actorId, conv.subjectId(), coachingPeriodId, mediaId, expectedSource);
                    }
                } else {
                    ownFlightKey[0] = inflightKey;
                    ownFlightRef[0] = candidateFlight;
                    cached = recognitionService.findReusableCacheHit(
                            actorId, conv.subjectId(), coachingPeriodId, mediaId, expectedSource);
                }
            }
            if (cached.isPresent()) {
                ExerciseRecognitionContextService.RecognitionSummary hit = cached.get();
                ExerciseRecognitionContextService.RecognitionSummary cacheView =
                        new ExerciseRecognitionContextService.RecognitionSummary(
                                UUID.randomUUID(), conv.conversationId(), turnId, mediaId, mediaMeta.sha256(),
                                hit.decision(), hit.predictedLabel(), hit.observedExercise(), hit.reasoningBrief(),
                                hit.askReason(), hit.outOfScopeDetail(), "CACHE", hit.recognitionId(),
                                hit.modelVersion(), hit.promptVersion(), hit.schemaVersion(), false, Instant.now(clock));
                budget.recordModelUsage(0, 0, 0, 1, 0, 0, 0, null, null, null);
                String answer = "Bài tập trong ảnh là: " + hit.predictedLabel()
                        + " (" + hit.observedExercise() + "). [Tái sử dụng kết quả đã nhận diện]";
                return new TurnOutcome(
                        answer, null, "INFORMATION", "NONE",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED", cacheView);
            }
        }

        if (!budget.hasBudgetForModelCall(true)) {
            return new TurnOutcome(
                    null, null, "INSUFFICIENT_DATA", "WF_BUDGET_EXCEEDED",
                    List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
        }

        AgentResolvedPeriod resolvedPeriod = AgentResolvedPeriod.noDateExpression();
        if ("http".equalsIgnoreCase(aiProperties.mode())) {
            return executeViaFastApi(conv, run, turnId, message, history, mediaId,
                    timeContext, coachingMode, resolvedPeriod, List.of(), budget, recognitionService);
        }
        return executeSimulated(message);
    }

    private TurnOutcome executeViaFastApi(
            ConversationSummary conv,
            AiRun run,
            UUID turnId,
            String message,
            List<Map<String, String>> history,
            UUID attachedMediaId,
            AgentTimeContext timeContext,
            String coachingMode,
            AgentResolvedPeriod resolvedPeriod,
            List<ExerciseRecognitionContextService.RecognitionSummary> recentRecognitions,
            WorkflowRouterModels.WorkflowOperationBudget budget,
            ExerciseRecognitionContextService recognitionService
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
        if (coachingMode != null) {
            binding.put("coachingMode", coachingMode);
        }
        binding.put("allowedActions", allowedActions);
        binding.put("allowedSourceIds", new ArrayList<>(KnowledgeRetrievalService.APPROVED_SOURCES));
        if (attachedMediaId != null) {
            binding.put("attachedMediaId", attachedMediaId.toString());
        }
        if (timeContext != null) {
            binding.put("timeContext", timeContext.toBindingMap());
        }
        if (resolvedPeriod != null && resolvedPeriod.status() == AgentResolvedPeriod.Status.RESOLVED) {
            binding.put("resolvedPeriod", resolvedPeriod.toBindingMap());
        }
        if (recentRecognitions != null && !recentRecognitions.isEmpty()) {
            List<Map<String, Object>> recRefs = new ArrayList<>(recentRecognitions.size());
            for (ExerciseRecognitionContextService.RecognitionSummary r : recentRecognitions) {
                Map<String, Object> ref = new LinkedHashMap<>();
                ref.put("recognitionId", r.recognitionId().toString());
                if (r.mediaId() != null) {
                    ref.put("mediaId", r.mediaId().toString());
                }
                ref.put("decision", r.decision());
                if (r.predictedLabel() != null) {
                    ref.put("predictedLabel", r.predictedLabel());
                }
                if (r.observedExercise() != null) {
                    ref.put("observedExercise", r.observedExercise());
                }
                recRefs.add(ref);
            }
            binding.put("recentRecognitions", recRefs);
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("binding", binding);
        payload.put("message", message);
        payload.put("language", "vi");
        payload.put("conversationHistory", history);
        if (budget != null) {
            long remainingMs = Math.min(MAX_AGENT_REQUEST_MS, budget.remainingDeadlineMs());
            if (!budget.hasBudgetForModelCall(false) || remainingMs <= 0) {
                return new TurnOutcome(
                        null, null, "INSUFFICIENT_DATA", "WF_BUDGET_EXCEEDED",
                        List.of(), null, buildRouterSteps(budget), "SUCCEEDED");
            }
            payload.put("remainingModelCalls", budget.remainingModelCalls());
            payload.put("remainingVisionCalls", budget.remainingVisionCalls());
            payload.put("remainingRetries", budget.remainingRetries());
            payload.put("remainingDeadlineMs", remainingMs);
            payload.put("maxModelTurns", Math.max(1, Math.min(8, budget.remainingModelCalls())));
            payload.put("maxToolCalls", Math.max(1, Math.min(12, budget.remainingToolCalls())));
            payload.put("deadlineSeconds", Math.max(1.0, remainingMs / 1000.0));
        }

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

        if (budget!=null && "simulated".equalsIgnoreCase(String.valueOf(resp.get("provider")))) budget.markSimulated();
        if (budget != null && resp.get("usage") instanceof Map<?, ?> usageMap) {
            int mc = usageMap.get("modelCalls") instanceof Number n ? n.intValue() : 0;
            int vc = usageMap.get("visionCalls") instanceof Number n ? n.intValue() : 0;
            int tc = usageMap.get("toolCalls") instanceof Number n ? n.intValue() : 0;
            int ch = usageMap.get("cacheHits") instanceof Number n ? n.intValue() : 0;
            int pa = usageMap.get("providerAttempts") instanceof Number n ? n.intValue() : 0;
            int va = usageMap.get("visionAttempts") instanceof Number n ? n.intValue() : 0;
            int rc = usageMap.get("retryCount") instanceof Number n ? n.intValue() : 0;
            boolean complete = Boolean.TRUE.equals(usageMap.get("tokensComplete"));
            Integer inTok = complete && usageMap.get("inputTokens") instanceof Number n ? n.intValue() : null;
            Integer outTok = complete && usageMap.get("outputTokens") instanceof Number n ? n.intValue() : null;
            Integer totTok = complete && usageMap.get("totalTokens") instanceof Number n ? n.intValue() : null;
            budget.recordModelUsage(mc, vc, tc, ch, pa, va, rc, inTok, outTok, totTok);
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
            if (dialogueV6==null) assistantAnswer = resolveBlockedFallbackMessage(message);
        }

        ExerciseRecognitionContextService.RecognitionSummary recognition = null;
        if (resp.get("recognition") instanceof Map<?, ?> rawRec && attachedMediaId != null && recognitionService != null) {
            @SuppressWarnings("unchecked")
            Map<String, Object> typedRec = (Map<String, Object>) rawRec;
            recognition = recognitionService.validateAndNormalizeFastApiRecognition(
                    run.requestedBy(), conv.conversationId(), turnId, attachedMediaId, typedRec);
        }

        return new TurnOutcome(
                assistantAnswer,
                (String) resp.get("clarificationQuestion"),
                resultType,
                reasonCode,
                verifiedCitations,
                draft,
                steps,
                turnStatus,
                recognition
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
                SELECT id, owner_user_id, actor_role, subject_id, title, status, updated_at, pinned
                FROM fitness.ai_conversations
                WHERE id = ? AND deleted_at IS NULL
                """, (rs, rowNum) -> {
            UUID ownerId = (UUID) rs.getObject("owner_user_id");
            if (!ownerId.equals(actorId)) {
                throw new AiRunAccessDeniedException("Conversation does not belong to authenticated user.");
            }
            return mapConversationSummary(rs);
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

    private record ConversationCursor(Instant updatedAt, UUID id, boolean pinned) {}

    private static ConversationSummary mapConversationSummary(java.sql.ResultSet rs) throws java.sql.SQLException {
        return new ConversationSummary(
                (UUID) rs.getObject("id"),
                rs.getString("actor_role"),
                (UUID) rs.getObject("subject_id"),
                rs.getString("title"),
                rs.getString("status"),
                rs.getTimestamp("updated_at").toInstant(), rs.getBoolean("pinned")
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
        if (parts.length != 2 && !(parts.length == 3 && "pin".equals(parts[2]))) {
            throw new AiRunValidationException("Invalid conversation cursor.");
        }
        try {
            return new ConversationCursor(Instant.parse(parts[0]), UUID.fromString(parts[1]), parts.length == 3);
        } catch (RuntimeException ex) {
            throw new AiRunValidationException("Invalid conversation cursor.");
        }
    }

    private static String encodeConversationCursor(ConversationSummary summary) {
        return summary.updatedAt().toString() + "|" + summary.conversationId() + (summary.pinned() ? "|pin" : "");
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
                    SELECT t.id, t.turn_index, t.ai_run_id, t.feedback_rating, t.feedback_reason,
                       (SELECT r.output_payload->>'provenance' FROM fitness.ai_runs r WHERE r.id=t.ai_run_id) AS provenance,
                       t.user_message, t.assistant_message, t.clarification_question,
                           t.result_type, t.reason_code, t.citations_json::text AS citations_text,
                           t.proposal_draft_json::text AS draft_text, t.status, t.created_at, t.attached_media_id,
                           t.time_context_json::text AS time_context_text,
                           d.id AS workflow_draft_id, d.workflow_type AS workflow_draft_type,
                           d.current_revision AS workflow_draft_revision, d.status AS workflow_draft_status,
                           rec.id AS rec_id, rec.media_id AS rec_media_id, rec.media_sha256 AS rec_media_sha256,
                           rec.source_model_version AS rec_model_version, rec.source_prompt_version AS rec_prompt_version,
                           rec.source_schema_version AS rec_schema_version, rec.context_json::text AS rec_context_text,
                           rec.created_at AS rec_created_at
                    FROM fitness.ai_conversation_turns t
                    LEFT JOIN fitness.ai_workflow_drafts d
                      ON d.id = t.workflow_draft_id AND d.erased_at IS NULL
                    LEFT JOIN LATERAL (
                        SELECT c.id, c.media_id, c.media_sha256, c.source_model_version,
                               c.source_prompt_version, c.source_schema_version, c.context_json, c.created_at
                        FROM fitness.ai_conversation_contexts c
                        WHERE c.conversation_id = t.conversation_id
                          AND c.turn_id = t.id
                          AND c.context_type = 'EXERCISE_RECOGNITION'
                        ORDER BY c.created_at DESC, c.id DESC
                        LIMIT 1
                    ) rec ON true
                    WHERE t.conversation_id = ?
                    ORDER BY t.turn_index DESC
                    LIMIT ?
                    """, (rs, rowNum) -> mapTurnRow(rs, conversationId), conversationId, fetchLimit);
        }
        return jdbcTemplate.query("""
                SELECT t.id, t.turn_index, t.ai_run_id, t.feedback_rating, t.feedback_reason,
                       (SELECT r.output_payload->>'provenance' FROM fitness.ai_runs r WHERE r.id=t.ai_run_id) AS provenance,
                       t.user_message, t.assistant_message, t.clarification_question,
                       t.result_type, t.reason_code, t.citations_json::text AS citations_text,
                       t.proposal_draft_json::text AS draft_text, t.status, t.created_at, t.attached_media_id,
                       t.time_context_json::text AS time_context_text,
                       d.id AS workflow_draft_id, d.workflow_type AS workflow_draft_type,
                       d.current_revision AS workflow_draft_revision, d.status AS workflow_draft_status,
                       rec.id AS rec_id, rec.media_id AS rec_media_id, rec.media_sha256 AS rec_media_sha256,
                       rec.source_model_version AS rec_model_version, rec.source_prompt_version AS rec_prompt_version,
                       rec.source_schema_version AS rec_schema_version, rec.context_json::text AS rec_context_text,
                       rec.created_at AS rec_created_at
                FROM fitness.ai_conversation_turns t
                LEFT JOIN fitness.ai_workflow_drafts d
                  ON d.id = t.workflow_draft_id AND d.erased_at IS NULL
                LEFT JOIN LATERAL (
                    SELECT c.id, c.media_id, c.media_sha256, c.source_model_version,
                           c.source_prompt_version, c.source_schema_version, c.context_json, c.created_at
                    FROM fitness.ai_conversation_contexts c
                    WHERE c.conversation_id = t.conversation_id
                      AND c.turn_id = t.id
                      AND c.context_type = 'EXERCISE_RECOGNITION'
                    ORDER BY c.created_at DESC, c.id DESC
                    LIMIT 1
                ) rec ON true
                WHERE t.conversation_id = ? AND t.turn_index < ?
                ORDER BY t.turn_index DESC
                LIMIT ?
                """, (rs, rowNum) -> mapTurnRow(rs, conversationId), conversationId, beforeTurnIndex, fetchLimit);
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
                SELECT t.id, t.turn_index, t.ai_run_id, t.feedback_rating, t.feedback_reason,
                       (SELECT r.output_payload->>'provenance' FROM fitness.ai_runs r WHERE r.id=t.ai_run_id) AS provenance,
                       t.user_message, t.assistant_message, t.clarification_question,
                       t.result_type, t.reason_code, t.citations_json::text AS citations_text,
                       t.proposal_draft_json::text AS draft_text, t.status, t.created_at, t.attached_media_id,
                       t.time_context_json::text AS time_context_text,
                       d.id AS workflow_draft_id, d.workflow_type AS workflow_draft_type,
                       d.current_revision AS workflow_draft_revision, d.status AS workflow_draft_status,
                       rec.id AS rec_id, rec.media_id AS rec_media_id, rec.media_sha256 AS rec_media_sha256,
                       rec.source_model_version AS rec_model_version, rec.source_prompt_version AS rec_prompt_version,
                       rec.source_schema_version AS rec_schema_version, rec.context_json::text AS rec_context_text,
                       rec.created_at AS rec_created_at
                FROM fitness.ai_conversation_turns t
                LEFT JOIN fitness.ai_workflow_drafts d
                  ON d.id = t.workflow_draft_id AND d.erased_at IS NULL
                LEFT JOIN LATERAL (
                    SELECT c.id, c.media_id, c.media_sha256, c.source_model_version,
                           c.source_prompt_version, c.source_schema_version, c.context_json, c.created_at
                    FROM fitness.ai_conversation_contexts c
                    WHERE c.conversation_id = t.conversation_id
                      AND c.turn_id = t.id
                      AND c.context_type = 'EXERCISE_RECOGNITION'
                    ORDER BY c.created_at DESC, c.id DESC
                    LIMIT 1
                ) rec ON true
                WHERE t.conversation_id = ? AND t.id = ?
                """, (rs, rowNum) -> mapTurnRow(rs, conversationId), conversationId, turnId);
        return rows.stream().findFirst();
    }

    private Optional<TurnView> findTurnByOperationKey(UUID conversationId, String operationKey) {
        List<TurnView> rows = jdbcTemplate.query("""
                SELECT t.id, t.turn_index, t.ai_run_id, t.feedback_rating, t.feedback_reason,
                       (SELECT r.output_payload->>'provenance' FROM fitness.ai_runs r WHERE r.id=t.ai_run_id) AS provenance,
                       t.user_message, t.assistant_message, t.clarification_question,
                       t.result_type, t.reason_code, t.citations_json::text AS citations_text,
                       t.proposal_draft_json::text AS draft_text, t.status, t.created_at, t.attached_media_id,
                       t.time_context_json::text AS time_context_text,
                       d.id AS workflow_draft_id, d.workflow_type AS workflow_draft_type,
                       d.current_revision AS workflow_draft_revision, d.status AS workflow_draft_status,
                       rec.id AS rec_id, rec.media_id AS rec_media_id, rec.media_sha256 AS rec_media_sha256,
                       rec.source_model_version AS rec_model_version, rec.source_prompt_version AS rec_prompt_version,
                       rec.source_schema_version AS rec_schema_version, rec.context_json::text AS rec_context_text,
                       rec.created_at AS rec_created_at
                FROM fitness.ai_conversation_turns t
                LEFT JOIN fitness.ai_workflow_drafts d
                  ON d.id = t.workflow_draft_id AND d.erased_at IS NULL
                LEFT JOIN LATERAL (
                    SELECT c.id, c.media_id, c.media_sha256, c.source_model_version,
                           c.source_prompt_version, c.source_schema_version, c.context_json, c.created_at
                    FROM fitness.ai_conversation_contexts c
                    WHERE c.conversation_id = t.conversation_id
                      AND c.turn_id = t.id
                      AND c.context_type = 'EXERCISE_RECOGNITION'
                    ORDER BY c.created_at DESC, c.id DESC
                    LIMIT 1
                ) rec ON true
                WHERE t.conversation_id = ? AND t.operation_key = ?
                """, (rs, rowNum) -> mapTurnRow(rs, conversationId), conversationId, operationKey);
        return rows.stream().findFirst();
    }

    private TurnView mapTurnRow(java.sql.ResultSet rs, UUID conversationId) throws java.sql.SQLException {
        UUID turnId = (UUID) rs.getObject("id");
        UUID workflowDraftId = (UUID) rs.getObject("workflow_draft_id");
        WorkflowDraftSummary draftSummary = workflowDraftId != null
                ? new WorkflowDraftSummary(
                        workflowDraftId,
                        rs.getString("workflow_draft_type"),
                        rs.getInt("workflow_draft_revision"),
                        rs.getString("workflow_draft_status"))
                : null;
        ExerciseRecognitionContextService.RecognitionSummary recognition = mapTurnRecognition(rs, conversationId, turnId);
        return new TurnView(
                turnId,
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
                (UUID) rs.getObject("attached_media_id"),
                parseTimeContext(rs.getString("time_context_text")),
                draftSummary,
                recognition, rs.getString("provenance"),
                rs.getString("feedback_rating") == null ? null :
                        new AnswerFeedback(rs.getString("feedback_rating"), rs.getString("feedback_reason"))
        );
    }

    private ExerciseRecognitionContextService.RecognitionSummary mapTurnRecognition(
            java.sql.ResultSet rs,
            UUID conversationId,
            UUID turnId
    ) throws java.sql.SQLException {
        UUID recId = (UUID) rs.getObject("rec_id");
        if (recId == null) {
            return null;
        }
        Map<String, Object> ctx = parseMap(rs.getString("rec_context_text"));
        if (ctx == null) {
            ctx = Map.of();
        }
        String decision = ctx.get("decision") != null ? String.valueOf(ctx.get("decision")) : "ASK";
        UUID originId = null;
        if (ctx.get("originContextId") != null) {
            try {
                originId = UUID.fromString(String.valueOf(ctx.get("originContextId")));
            } catch (IllegalArgumentException ignored) {
                originId = null;
            }
        }
        java.sql.Timestamp recTs = rs.getTimestamp("rec_created_at");
        return new ExerciseRecognitionContextService.RecognitionSummary(
                recId,
                conversationId,
                turnId,
                (UUID) rs.getObject("rec_media_id"),
                rs.getString("rec_media_sha256"),
                decision,
                "SUPPORTED".equals(decision) && ctx.get("predictedLabel") != null
                        ? String.valueOf(ctx.get("predictedLabel"))
                        : null,
                ctx.get("observedExercise") != null ? String.valueOf(ctx.get("observedExercise")) : null,
                ctx.get("reasoningBrief") != null ? String.valueOf(ctx.get("reasoningBrief")) : null,
                ctx.get("askReason") != null ? String.valueOf(ctx.get("askReason")) : null,
                ctx.get("outOfScopeDetail") != null ? String.valueOf(ctx.get("outOfScopeDetail")) : null,
                ctx.get("resultSource") != null ? String.valueOf(ctx.get("resultSource")) : "PROVIDER",
                originId,
                rs.getString("rec_model_version"),
                rs.getString("rec_prompt_version"),
                rs.getString("rec_schema_version"),
                false,
                recTs != null ? recTs.toInstant() : null
        );
    }

    private UUID resolveAuthoritativeCoachingPeriodId(UUID subjectId) {
        if (subjectId == null || coachingContextQueryProvider == null) {
            return null;
        }
        CurrentCoachingContextQuery query = coachingContextQueryProvider.getIfAvailable();
        if (query == null) {
            return null;
        }
        return query.findEffectiveContext(subjectId, false)
                .map(CurrentCoachingContextQuery.CurrentCoachingContext::periodId)
                .orElse(null);
    }

    private String resolveAuthoritativeCoachingMode(UUID subjectId) {
        if (subjectId == null || coachingContextQueryProvider == null) {
            return null;
        }
        CurrentCoachingContextQuery query = coachingContextQueryProvider.getIfAvailable();
        if (query == null) {
            return null;
        }
        return query.findEffectiveContext(subjectId, false)
                .map(ctx -> ctx.mode() != null ? ctx.mode().name() : null)
                .orElse(null);
    }

    private String serializeTimeContext(AgentTimeContext timeContext) {
        if (timeContext == null) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(timeContext.toBindingMap());
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to serialize TimeContext.", ex);
        }
    }

    private AgentTimeContext parseTimeContext(String raw) {
        if (raw == null) {
            // Legacy turn created before V84: absence of snapshot is intentional compatibility.
            return null;
        }
        if (raw.isBlank()) {
            throw new IllegalStateException("CORRUPT_TIME_CONTEXT: persisted time_context_json is blank.");
        }
        try {
            Map<String, Object> map = objectMapper.readValue(raw, new TypeReference<Map<String, Object>>() {});
            Object serverNowRaw = map.get("serverNow");
            Object timezoneRaw = map.get("timezone");
            Object localTodayRaw = map.get("localToday");
            Object weekStartsOnRaw = map.get("weekStartsOn");
            Object frozenAtRaw = map.get("frozenAt");
            if (!(serverNowRaw instanceof String sNow)
                    || !(timezoneRaw instanceof String tz)
                    || !(localTodayRaw instanceof String lToday)
                    || !(weekStartsOnRaw instanceof String weekStart)
                    || !(frozenAtRaw instanceof String fAt)) {
                throw new IllegalStateException(
                        "CORRUPT_TIME_CONTEXT: persisted time_context_json has missing or non-string fields.");
            }
            return new AgentTimeContext(
                    Instant.parse(sNow),
                    tz,
                    java.time.LocalDate.parse(lToday),
                    weekStart,
                    Instant.parse(fAt)
            );
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException(
                    "CORRUPT_TIME_CONTEXT: persisted time_context_json is malformed or inconsistent.", ex);
        }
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
