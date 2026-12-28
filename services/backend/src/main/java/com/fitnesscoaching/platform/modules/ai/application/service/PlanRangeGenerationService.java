package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.adapter.out.client.AiServiceProperties;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.ResolutionMethod;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowRoute;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowStepMetric;
import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowStepType;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.PlanRangeValidationReport;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.EquipmentStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.ReadinessStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseEquipment;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseMuscle;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * WF-21 Range-based workout plan generator orchestration:
 * - Bounded candidate projection (server-assigned candidateKeys, never leaking internal UUIDs to LLM)
 * - FastAPI call outside DB transactions
 * - Minimum WF-21 validation before allowing draft persistence as DRAFT_READY
 */
@Service
public class PlanRangeGenerationService {
    @org.springframework.beans.factory.annotation.Autowired
    private InternalPilotAccess internalPilot = new InternalPilotAccess(false, "", null);


    private static final int MAX_SEARCH_ITEMS = 15;
    @org.springframework.beans.factory.annotation.Value("${AI_AGENT_V2_ENABLED:false}")
    private boolean agentV2Enabled;
    @Value("${AI_AGENT_V21_ENABLED:false}")
    private boolean workoutV21Enabled;
    private static final int MAX_DETAIL_ITEMS = 10;
    private static final int MAX_CANDIDATE_VARIATIONS = 25;
    private static final int DEFAULT_MAX_COMPLETION_TOKENS = 2500;
    private static final int MIN_VIABLE_COMPLETION_TOKENS = 200;
    private static final Set<String> FORBIDDEN_OUTPUT_KEYS = Set.of(
            "accepted", "accept", "authority", "role", "actorId", "studentId", "trainerId", "decision"
    );

    private final ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider;
    private final PlanRangeDomainValidator domainValidator;
    private final RestClient restClient;
    private final AiServiceProperties aiProperties;
    private final boolean planRangeGenerateEnabled;
    private final int configuredMaxCompletionTokens;

    public PlanRangeGenerationService(
            ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider,
            AiServiceProperties aiProperties,
            boolean planRangeGenerateEnabled
    ) {
        this(exerciseCatalogProvider, null, aiProperties, planRangeGenerateEnabled, DEFAULT_MAX_COMPLETION_TOKENS);
    }

    public PlanRangeGenerationService(
            ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider,
            AiServiceProperties aiProperties,
            boolean planRangeGenerateEnabled,
            int configuredMaxCompletionTokens
    ) {
        this(exerciseCatalogProvider, null, aiProperties, planRangeGenerateEnabled, configuredMaxCompletionTokens);
    }

    @Autowired
    public PlanRangeGenerationService(
            ObjectProvider<ExerciseCatalogUseCase> exerciseCatalogProvider,
            PlanRangeDomainValidator domainValidator,
            AiServiceProperties aiProperties,
            @Value("${ai.workflow.plan-range-generate-enabled:false}") boolean planRangeGenerateEnabled,
            @Value("${ai.workflow.plan-range-max-completion-tokens:2500}") int configuredMaxCompletionTokens
    ) {
        this.exerciseCatalogProvider = exerciseCatalogProvider;
        this.domainValidator = domainValidator != null
                ? domainValidator
                : new PlanRangeDomainValidator(exerciseCatalogProvider, Clock.systemUTC());
        this.aiProperties = aiProperties;
        this.planRangeGenerateEnabled = planRangeGenerateEnabled;
        this.configuredMaxCompletionTokens = Math.max(0, configuredMaxCompletionTokens);

        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Math.max(1000, aiProperties.connectTimeoutMs()));
        rf.setReadTimeout(Math.max(1000, aiProperties.readTimeoutMs()));
        this.restClient = RestClient.builder()
                .baseUrl(aiProperties.baseUrl() != null ? aiProperties.baseUrl() : "http://localhost:8000")
                .requestFactory(rf)
                .build();
    }

    public boolean isEnabled() {
        return planRangeGenerateEnabled;
    }

    public record ImageExerciseConstraintInput(
            String displayName,
            String source, // CATALOG | CUSTOM
            UUID catalogExerciseId,
            UUID catalogVariationId,
            boolean required,
            String confirmationState,
            LocalDate targetDate,
            LocalDate targetRangeStart,
            LocalDate targetRangeEndExclusive,
            List<String> equipment,
            String difficulty
    ) {
        public ImageExerciseConstraintInput(
                String displayName,
                String source,
                UUID catalogExerciseId,
                UUID catalogVariationId,
                boolean required
        ) {
            this(displayName, source, catalogExerciseId, catalogVariationId, required,
                    null, null, null, null, List.of(), null);
        }
    }

    public record CandidateTarget(
            String candidateKey,
            UUID catalogExerciseId,
            UUID catalogVariationId,
            String exerciseName,
            String variationName
    ) {}

    public record GenerationOutcome(
            String status, // GENERATED | FEATURE_DISABLED | NEEDS_INPUT | INSUFFICIENT_DATA | BUDGET_EXCEEDED | VALIDATION_FAILED | VALIDATION_ERROR | PROVIDER_ERROR
            String reasonCode,
            String message,
            String providerSource,
            String model,
            String promptVersion,
            Map<String, Object> daysByIsoDate,
            String summary,
            List<String> reasoning,
            List<String> usedData,
            List<String> missingData,
            List<String> assumptions,
            List<String> limitations,
            int modelCalls,
            int providerAttempts,
            int retryCount,
            Integer inputTokens,
            Integer outputTokens,
            Integer totalTokens,
            boolean tokensComplete,
            PlanRangeValidationReport validationReport
    ) {
        public static GenerationOutcome nonGenerated(String status, String reasonCode, String message) {
            return new GenerationOutcome(
                    status, reasonCode, message, null, null, null,
                    Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                    0, 0, 0, null, null, null, true, null
            );
        }
    }

    public GenerationOutcome generateAndValidate(
            WorkflowRangeContextEnvelope envelope,
            List<ImageExerciseConstraintInput> imageConstraints,
            WorkflowOperationBudget budget
    ) {
        return generateAndValidate(envelope,imageConstraints,budget,Map.of());
    }

    GenerationOutcome generateAndValidate(WorkflowRangeContextEnvelope envelope,
            List<ImageExerciseConstraintInput> imageConstraints, WorkflowOperationBudget budget, Map<String,Object> slots) {
        long t0 = System.nanoTime();
        if (!planRangeGenerateEnabled) {
            return GenerationOutcome.nonGenerated("FEATURE_DISABLED", "WF_FEATURE_DISABLED",
                    "Tính năng sinh giáo án theo khoảng ngày hiện đang tắt.");
        }
        if (envelope == null || envelope.readiness() != ReadinessStatus.READY
                || envelope.requestedPeriod() == null
                || envelope.requestedPeriod().startDate() == null
                || envelope.requestedPeriod().endExclusive() == null) {
            return GenerationOutcome.nonGenerated("NEEDS_INPUT", "WF_CONTEXT_NEEDS_INPUT",
                    "Ngữ cảnh chưa sẵn sàng để sinh giáo án.");
        }
        if (budget != null && !budget.hasBudgetForModelCall(false)) {
            return GenerationOutcome.nonGenerated("BUDGET_EXCEEDED", "WF_BUDGET_EXCEEDED",
                    "Đã hết ngân sách hoặc thời gian xử lý cho thao tác sinh giáo án.");
        }

        // Output completion token budget (per-attempt/operation output cap; not input+output because no local tokenizer).
        // If prior steps in the same operation recorded known outputTokens, subtract them; if prior usage is unknown,
        // keep configuredMaxCompletionTokens as per-attempt cap without claiming cumulative completeness.
        int effectiveCompletionTokenBudget = budget == null ? configuredMaxCompletionTokens
                : budget.outputAllowance(configuredMaxCompletionTokens);
        if (effectiveCompletionTokenBudget < MIN_VIABLE_COMPLETION_TOKENS) {
            return GenerationOutcome.nonGenerated("BUDGET_EXCEEDED", "WF_INSUFFICIENT_TOKEN_BUDGET",
                    "Ngân sách output token không đủ để sinh giáo án hợp lệ.");
        }

        // 1. Bounded candidate projection
        List<Map<String, Object>> candidatePayload = new ArrayList<>();
        Map<String, CandidateTarget> candidateMap = new LinkedHashMap<>();
        List<Map<String, Object>> imageConstraintPayload = new ArrayList<>();
        Set<String> confirmedCustomNames = new LinkedHashSet<>();

        projectCandidates(envelope, imageConstraints != null ? imageConstraints : List.of(),
                candidatePayload, candidateMap, imageConstraintPayload, confirmedCustomNames,
                String.valueOf(slots.get("temporaryGoal")));

        if (candidatePayload.isEmpty() && confirmedCustomNames.isEmpty()) {
            return GenerationOutcome.nonGenerated("INSUFFICIENT_DATA", "NO_SUITABLE_EXERCISE_CANDIDATES",
                    "Không tìm thấy bài tập phù hợp với thiết bị và ràng buộc hiện tại.");
        }

        // 2. Build sanitized request for FastAPI
        var period = envelope.requestedPeriod();
        Map<String, Object> reqBody = new LinkedHashMap<>();
        reqBody.put("requestedPeriod", Map.of(
                "startDate", period.startDate().toString(),
                "endExclusive", period.endExclusive().toString(),
                "inclusiveEndDate", period.inclusiveEndDate().toString(),
                "totalDays", period.totalDays()
        ));
        Map<String,Object> projection = new tools.jackson.databind.ObjectMapper().convertValue(
                envelope.toModelContext(),new tools.jackson.core.type.TypeReference<Map<String,Object>>() {});
        for (String key : List.of("temporaryGoal","trainingLocation","preferredTime","preferredWeekdays",
                "unavailableWeekdays","excludedEquipment","dumbbellQuantity","weightPerDumbbellKg")) {
            if (slots.containsKey(key)) projection.put(key,slots.get(key));
        }
        // Transient generation hint only. Never write an inferred preference into user memory.
        var schedule = envelope.futureSchedule();
        if (Boolean.parseBoolean(System.getenv("AI_AGENT_V24_ENABLED")) && projection.get("preferredTime")==null
                && schedule!=null && schedule.firstStarts()!=null && !schedule.firstStarts().isEmpty()
                && schedule.firstStarts().keySet().containsAll(schedule.upcomingWorkoutDates())
                && envelope.preferences()!=null && envelope.preferences().preferredSessionMinutes()!=null) {
            int minutes = envelope.preferences().preferredSessionMinutes();
            var first = java.util.Collections.min(schedule.firstStarts().values());
            int candidate = Math.min(22*60, (first.toSecondOfDay()/60-minutes)/30*30);
            if (minutes>0 && candidate>=360)
                projection.put("preferredTime",java.time.LocalTime.ofSecondOfDay(candidate*60L).toString());
        }
        reqBody.put("modelContext",projection);
        reqBody.put("candidates", candidatePayload);
        reqBody.put("imageConstraints", imageConstraintPayload);
        reqBody.put("budget", Map.of(
                "maxModelCalls", budget != null ? Math.min(1, budget.remainingModelCalls()) : 1,
                "maxCompletionTokensBudget", effectiveCompletionTokenBudget,
                "remainingRetries", budget != null ? budget.remainingRetries() : 1,
                "remainingDeadlineMs", budget != null ? Math.min(120_000L, budget.remainingDeadlineMs()) : 25_000L
        ));

        internalPilot.check(envelope.actorId(), envelope.studentId(), envelope.actorRole(), envelope.coachingMode());
        // 3. Call FastAPI generator
        Map<?, ?> rawResp;
        try {
            rawResp = restClient.post()
                    .uri("/internal/v1/workflows/plan-range/generate")
                    .contentType(MediaType.APPLICATION_JSON)
                    .header("X-Internal-Service-Key", aiProperties.internalServiceKey() != null ? aiProperties.internalServiceKey() : "")
                    .headers(headers -> {
                        if (internalPilot.enabled()) {
                            headers.set("X-Internal-Pilot-Student", envelope.actorId().toString());
                        }
                    })
                    .body(reqBody)
                    .retrieve()
                    .body(Map.class);
        } catch (RuntimeException ex) {
            String failure=PlanGenerationGuard.providerFailure(ex);
            org.slf4j.LoggerFactory.getLogger(getClass()).warn("stage=GENERATION reason={} elapsedMs={}",failure,elapsedMs(t0));
            if (budget != null) {
                budget.recordModelUsage(1, 0, 0, 0, 1, 0, null, null, null);
                budget.addStep(new WorkflowStepMetric(
                        budget.steps().size() + 1, WorkflowStepType.LLM_GENERATOR, WorkflowRoute.PLAN_RANGE_CREATE,
                        ResolutionMethod.CODE, 1, 0, 0, 0, 1, 0, null, null, null,
                        elapsedMs(t0), null, "FAILED", failure
                ));
            }
            return GenerationOutcome.nonGenerated("PROVIDER_ERROR", "WF_PROVIDER_ERROR",
                    switch (failure) {
                        case "RATE_LIMITED" -> "Bộ tạo giáo án đang bận. Vui lòng thử lại sau.";
                        case "PROVIDER_TIMEOUT" -> "Tạo giáo án quá thời gian. Bạn có thể thử lại.";
                        default -> "Chưa thể tạo giáo án. Bạn có thể thử lại.";
                    });
        }

        if (rawResp == null) {
            return GenerationOutcome.nonGenerated("PROVIDER_ERROR", "WF_PROVIDER_EMPTY_RESPONSE",
                    "Bộ sinh giáo án trả về dữ liệu rỗng.");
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
        boolean tokensComplete = true;
        if (rawResp.get("usage") instanceof Map<?, ?> u) {
            modelCalls = toInt(u.get("modelCalls"), 0);
            attempts = toInt(u.get("providerAttempts"), 0);
            retries = toInt(u.get("retryCount"), 0);
            inTok = toNullableInt(u.get("inputTokens"));
            outTok = toNullableInt(u.get("outputTokens"));
            totTok = toNullableInt(u.get("totalTokens"));
            tokensComplete = Boolean.TRUE.equals(u.get("tokensComplete"));
        }
        String finish = String.valueOf(rawResp.get("finishReason"));
        if (!Set.of("stop","length","content_filter","tool_calls").contains(finish)) finish = "unknown";
        if (org.slf4j.LoggerFactory.getLogger(PlanRangeGenerationService.class).isDebugEnabled()) {
            org.slf4j.LoggerFactory.getLogger(PlanRangeGenerationService.class).debug(
                    "stage=provider_response scope=workout days={} finish={} retries={} responseBytes={} elapsedMs={}",
                    period.totalDays(), finish, retries, new tools.jackson.databind.ObjectMapper().writeValueAsBytes(rawResp).length, elapsedMs(t0));
        }
        if (budget != null) {
            budget.recordModelUsage(modelCalls, 0, 0, 0, attempts, retries, inTok, outTok, totTok);
            if (budget.trace != null) budget.trace.model("WORKOUT", model, promptVersion,
                    modelCalls, inTok, outTok, elapsedMs(t0), respStatus);
            if (budget.trace != null) budget.trace.recovery("WORKOUT", retries,
                    str(rawResp.get("reviewCode")), "GENERATED".equals(respStatus));
            budget.addStep(new WorkflowStepMetric(
                    budget.steps().size() + 1, WorkflowStepType.LLM_GENERATOR, WorkflowRoute.PLAN_RANGE_CREATE,
                    ResolutionMethod.CODE, modelCalls, 0, 0, 0, attempts, retries,
                    inTok, outTok, totTok, elapsedMs(t0), null,
                    "GENERATED".equals(respStatus) ? "SUCCEEDED" : "FAILED",
                    str(rawResp.get("errorCode"))
            ));
        }

        if ("INSUFFICIENT_DATA".equals(respStatus)) {
            return GenerationOutcome.nonGenerated("INSUFFICIENT_DATA", "WF_CONTEXT_NEEDS_INPUT",
                    str(rawResp.get("summary")));
        }
        if (!"GENERATED".equals(respStatus)) {
            String errCode = str(rawResp.get("errorCode"));
            return new GenerationOutcome(
                    "PROVIDER_ERROR",
                    errCode != null ? errCode : "WF_PROVIDER_ERROR",
                    workoutFailure(errCode, str(rawResp.get("errorMessage"))),
                    providerSource, model, promptVersion,
                    Map.of(), null, List.of(), List.of(), List.of(), List.of(), List.of(),
                    modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete, null
            );
        }

        // 4. Minimum WF-21 validation & materialization (CATALOG candidateKey -> UUIDs, CUSTOM -> confirmed only)
        return validateAndMaterializePlan(
                slots, envelope,
                imageConstraints != null ? imageConstraints : List.of(),
                candidateMap,
                confirmedCustomNames,
                rawResp,
                providerSource,
                model,
                promptVersion,
                modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete
        );
    }

    CandidateTarget editCandidate(WorkflowRangeContextEnvelope envelope, String name) {
        if (name.isBlank() || name.length()>90) return null;
        var catalog=exerciseCatalogProvider.getIfAvailable();
        if (catalog==null) return null;
        var page=catalog.search(new ExerciseCatalogQuery(name,null,null,null,null,null,null,0,MAX_SEARCH_ITEMS));
        // Never assume a unique match when additional catalog pages were not inspected.
        if (page.totalItems() > page.items().size() || page.totalPages() > 1) return null;
        CandidateTarget found=null;
        for (var item:page.items()) {
            var detail=catalog.getDetail(item.id());
            if (!detail.name().equalsIgnoreCase(name)) continue;
            for (var v:detail.variations()) {
                if (!compatibleCandidate(envelope,detail,v)) continue;
                if (found!=null) return null;
                found=new CandidateTarget("",detail.id(),v.id(),detail.name(),v.name());
            }
        }
        return found;
    }

    private void projectCandidates(
            WorkflowRangeContextEnvelope envelope,
            List<ImageExerciseConstraintInput> imageConstraints,
            List<Map<String, Object>> candidatePayload,
            Map<String, CandidateTarget> candidateMap,
            List<Map<String, Object>> imageConstraintPayload,
            Set<String> confirmedCustomNames,
            String goal
    ) {
        ExerciseCatalogUseCase catalog = exerciseCatalogProvider != null
                ? exerciseCatalogProvider.getIfAvailable()
                : null;
        int idx = 1;
        Set<UUID> seenVariationIds = new LinkedHashSet<>();

        // Image constraints first
        for (ImageExerciseConstraintInput ic : imageConstraints) {
            if (ic == null || ic.displayName() == null || ic.displayName().isBlank()) {
                continue;
            }
            if ("CUSTOM".equalsIgnoreCase(ic.source())) {
                confirmedCustomNames.add(ic.displayName().trim());
                imageConstraintPayload.add(Map.of(
                        "displayName", ic.displayName().trim(),
                        "source", "CUSTOM",
                        "required", ic.required()
                ));
            } else if ("CATALOG".equalsIgnoreCase(ic.source()) && ic.catalogExerciseId() != null && catalog != null) {
                try {
                    ExerciseCatalogDetail detail = catalog.getDetail(ic.catalogExerciseId());
                    ExerciseVariation picked = pickVariation(detail, ic.catalogVariationId());
                    if (picked != null && seenVariationIds.add(picked.id())) {
                        String key = "cand-" + (idx++);
                        addCandidate(key, detail, picked, candidatePayload, candidateMap);
                        imageConstraintPayload.add(Map.of(
                                "displayName", detail.name(),
                                "source", "CATALOG",
                                "candidateKey", key,
                                "required", ic.required()
                        ));
                    }
                } catch (Exception ignored) {
                    // Missing or inaccessible catalog ID is not fabricated
                }
            }
        }

        if (catalog == null) {
            return;
        }
        List<String> equipmentFilter = null;
        if (envelope.preferences() != null) {
            if (envelope.preferences().equipmentStatus() == EquipmentStatus.BODYWEIGHT_ONLY) {
                equipmentFilter = List.of("BODYWEIGHT");
            } else if (envelope.preferences().equipmentStatus() == EquipmentStatus.EXPLICIT
                    && !envelope.preferences().equipment().isEmpty()) {
                List<String> eq = new ArrayList<>(envelope.preferences().equipment());
                if (Boolean.TRUE.equals(envelope.preferences().allowBodyweight()) && !eq.contains("BODYWEIGHT")) {
                    eq.add("BODYWEIGHT");
                }
                equipmentFilter = List.copyOf(eq);
            }
        }

        List<ExerciseCatalogItem> items = agentV2Enabled
                ? WorkoutCandidateSelector.select(catalog, equipmentFilter, goal)
                : catalog.search(new ExerciseCatalogQuery(
                        null, null, null, equipmentFilter, null, null, null, 0, MAX_SEARCH_ITEMS)).items();
        // Keep recovery candidates in the bounded projection on dense weeks.
        if (agentV2Enabled && workoutV21Enabled && envelope.preferences() != null
                && envelope.preferences().preferredDaysPerWeek() != null
                && envelope.preferences().preferredDaysPerWeek() >= 5) {
            items = new ArrayList<>(items);
            Set<String> light = Set.of("MOBILITY", "CORE_STABILITY", "BALANCE", "LOCOMOTION");
            items.subList(Math.min(8, items.size()), items.size()).sort(
                    java.util.Comparator.comparing(item -> !light.contains(String.valueOf(item.movementPattern()))));
        }
        int detailsLoaded = 0;
        for (ExerciseCatalogItem item : items) {
            if (detailsLoaded >= (agentV2Enabled ? 32 : MAX_DETAIL_ITEMS)
                    || candidatePayload.size() >= (agentV2Enabled ? 18 : MAX_CANDIDATE_VARIATIONS)) {
                break;
            }
            detailsLoaded++;
            try {
                ExerciseCatalogDetail detail = catalog.getDetail(item.id());
                for (ExerciseVariation v : detail.variations()) {
                    if (candidatePayload.size() >= MAX_CANDIDATE_VARIATIONS) {
                        break;
                    }
                    if (compatibleCandidate(envelope, detail, v) && seenVariationIds.add(v.id())) {
                        String key = "cand-" + (idx++);
                        addCandidate(key, detail, v, candidatePayload, candidateMap);
                        if (agentV2Enabled) break;
                    }
                }
            } catch (Exception ignored) {
                // Skip unreadable catalog item
            }
        }
    }

    private static ExerciseVariation pickVariation(ExerciseCatalogDetail detail, UUID preferredVariationId) {
        if (detail.variations().isEmpty()) {
            return null;
        }
        if (preferredVariationId != null) {
            for (ExerciseVariation v : detail.variations()) {
                if (preferredVariationId.equals(v.id())) {
                    return v;
                }
            }
        }
        return detail.variations().stream()
                .filter(ExerciseVariation::defaultVariation)
                .findFirst()
                .orElse(detail.variations().getFirst());
    }

    /** Catalog search matches an exercise if ANY variation matches ANY equipment.
     * The generator needs each chosen variation to satisfy ALL its requirements. */
    private static boolean compatibleCandidate(WorkflowRangeContextEnvelope envelope, ExerciseCatalogDetail detail, ExerciseVariation variation) {
        var prefs = envelope.preferences();
        if (prefs == null) return false;
        Set<String> available = new LinkedHashSet<>();
        prefs.equipment().forEach(e -> available.add(e.trim().toUpperCase(Locale.ROOT)));
        if (Boolean.TRUE.equals(prefs.bodyweightOnly()) || Boolean.TRUE.equals(prefs.allowBodyweight())
                || prefs.equipmentStatus() == EquipmentStatus.BODYWEIGHT_ONLY) available.add("BODYWEIGHT");
        List<String> alternatives = new ArrayList<>();
        boolean required = false;
        for (ExerciseEquipment eq : variation.equipment()) {
            String requirement = eq.requirement() == null ? "REQUIRED" : eq.requirement().trim().toUpperCase(Locale.ROOT);
            String code = eq.code().trim().toUpperCase(Locale.ROOT);
            if ("REQUIRED".equals(requirement)) {
                required = true;
                if (!available.contains(code)) return false;
            } else if ("ALTERNATIVE".equals(requirement)) alternatives.add(code);
        }
        if (!alternatives.isEmpty() && alternatives.stream().noneMatch(available::contains)) return false;
        if (!required && alternatives.isEmpty() && !available.contains("BODYWEIGHT")) return false;
        String difficulty = variation.difficulty() != null ? variation.difficulty() : detail.difficulty();
        if ((prefs.trainingExperienceLevel() == null || "BEGINNER".equalsIgnoreCase(prefs.trainingExperienceLevel())) && difficulty != null
                && !"BEGINNER".equalsIgnoreCase(difficulty)) return false;
        return !"INTERMEDIATE".equalsIgnoreCase(prefs.trainingExperienceLevel()) || !"ADVANCED".equalsIgnoreCase(difficulty);
    }

    private static void addCandidate(
            String key,
            ExerciseCatalogDetail detail,
            ExerciseVariation v,
            List<Map<String, Object>> candidatePayload,
            Map<String, CandidateTarget> candidateMap
    ) {
        Map<String, Object> c = new LinkedHashMap<>();
        c.put("candidateKey", key);
        c.put("exerciseName", detail.name());
        c.put("variationName", v.name());
        c.put("difficulty", v.difficulty() != null ? v.difficulty() : detail.difficulty());
        c.put("requiredEquipment", v.equipment().stream()
                .filter(eq -> eq.requirement() == null || "REQUIRED".equalsIgnoreCase(eq.requirement()))
                .map(ExerciseEquipment::code).toList());
        c.put("muscleGroups", v.muscles().stream().map(ExerciseMuscle::code).toList());
        c.put("movementPattern", detail.movementPattern());
        candidatePayload.add(c);
        candidateMap.put(key, new CandidateTarget(key, detail.id(), v.id(), detail.name(), v.name()));
    }

    @SuppressWarnings("unchecked")
    private GenerationOutcome validateAndMaterializePlan(
            Map<String,Object> slots,
            WorkflowRangeContextEnvelope envelope,
            List<ImageExerciseConstraintInput> imageConstraints,
            Map<String, CandidateTarget> candidateMap,
            Set<String> confirmedCustomNames,
            Map<?, ?> rawResp,
            String providerSource,
            String model,
            String promptVersion,
            int modelCalls, int attempts, int retries,
            Integer inTok, Integer outTok, Integer totTok, boolean tokensComplete
    ) {
        if (containsForbiddenKeys(rawResp)) {
            return invalid("AUTHORITY", envelope.requestedPeriod().totalDays(), -1,
                    "Generated output contains forbidden authority/decision keys.");
        }

        Object rawDaysObj = rawResp.get("days");
        if (!(rawDaysObj instanceof List<?> rawDays) || rawDays.isEmpty()) {
            String reason = rawDaysObj == null ? "DAYS_MISSING"
                    : rawDaysObj instanceof List<?> ? "DAYS_EMPTY" : "DAYS_TYPE";
            return invalid(reason, envelope.requestedPeriod().totalDays(),
                    rawDaysObj instanceof List<?> list ? list.size() : -1,
                    "Generated output must contain non-empty days list.");
        }

        LocalDate start = envelope.requestedPeriod().startDate();
        LocalDate endExcl = envelope.requestedPeriod().endExclusive();
        Set<LocalDate> expectedDates = new LinkedHashSet<>();
        for (LocalDate d = start; d.isBefore(endExcl); d = d.plusDays(1)) {
            expectedDates.add(d);
        }
        if (rawDays.size() != expectedDates.size()) {
            return invalid("DAYS_COUNT_MISMATCH", envelope.requestedPeriod().totalDays(), rawDays.size(),
                    "Generated days count (" + rawDays.size() + ") does not match requested range (" + expectedDates.size() + ").");
        }

        Map<String, Object> materializedDays = new LinkedHashMap<>();
        Set<String> usedCandidateKeys = new LinkedHashSet<>();
        Set<String> usedCustomNamesLower = new LinkedHashSet<>();

        for (Object dayObj : rawDays) {
            if (!(dayObj instanceof Map<?, ?> dayMap)) {
                return invalid("DAY_TYPE", envelope.requestedPeriod().totalDays(), rawDays.size(),
                        "Each day entry must be an object.");
            }
            String dateStr = str(dayMap.get("date"));
            LocalDate parsedDate;
            try {
                parsedDate = dateStr != null ? LocalDate.parse(dateStr) : null;
            } catch (Exception ex) {
                parsedDate = null;
            }
            if (parsedDate == null || !expectedDates.contains(parsedDate) || materializedDays.containsKey(dateStr)) {
                String reason = parsedDate == null ? "DATE_INVALID"
                        : !expectedDates.contains(parsedDate) ? "DATE_OUTSIDE" : "DATE_DUPLICATE";
                return invalid(reason, envelope.requestedPeriod().totalDays(), rawDays.size(),
                        "Invalid, duplicate, or out-of-range day date: " + dateStr);
            }

            if (!parsedDate.equals(start.plusDays(materializedDays.size())))
                return invalid("DATE_ORDER",expectedDates.size(),rawDays.size(),"Thứ tự ngày không hợp lệ.");
            if (!(dayMap.get("isRestDay") instanceof Boolean) || !(dayMap.get("exercises") instanceof List<?>))
                return invalid("INVALID_SCHEMA",expectedDates.size(),rawDays.size(),"Thiếu dữ liệu buổi tập.");
            boolean isRestDay = Boolean.TRUE.equals(dayMap.get("isRestDay"));
            List<?> rawExercises = dayMap.get("exercises") instanceof List<?> list ? list : List.of();
            if (isRestDay && !rawExercises.isEmpty()) {
                return invalid("REST_EXERCISES", envelope.requestedPeriod().totalDays(), rawDays.size(),
                        "Rest day must not contain exercises: " + dateStr);
            }
            if (!isRestDay && rawExercises.isEmpty()) {
                return invalid("TRAINING_EMPTY", envelope.requestedPeriod().totalDays(), rawDays.size(),
                        "Workout day must contain at least one exercise: " + dateStr);
            }

            List<Map<String, Object>> matExercises = new ArrayList<>();
            for (Object exObj : rawExercises) {
                if (!(exObj instanceof Map<?, ?> exMap)) {
                    return invalid("EXERCISE_TYPE", envelope.requestedPeriod().totalDays(), rawDays.size(),
                            "Exercise entry must be an object.");
                }
                int sets = toInt(exMap.get("sets"), -1);
                int count = toInt(exMap.get("count"), -1);
                int rest = toInt(exMap.get("restSeconds"), 60);
                String kind = str(exMap.get("kind")) != null ? str(exMap.get("kind")) : "REPS";
                if (sets < 1 || sets > 20 || count < 1 || count > 3600 || rest < 0 || rest > 600
                        || (!"REPS".equals(kind) && !"DURATION".equals(kind))) {
                    return invalid("PARAMETERS", envelope.requestedPeriod().totalDays(), rawDays.size(),
                            "Invalid exercise sets/count/rest parameters on " + dateStr);
                }

                String candKey = str(exMap.get("candidateKey"));
                String customName = str(exMap.get("customDisplayName"));
                Map<String, Object> matEx = new LinkedHashMap<>();
                if (candKey != null && !candKey.isBlank()) {
                    CandidateTarget target = candidateMap.get(candKey);
                    if (target == null) {
                        return invalid("UNKNOWN_CANDIDATE", envelope.requestedPeriod().totalDays(), rawDays.size(),
                                "Unknown candidateKey returned by generator: " + candKey);
                    }
                    usedCandidateKeys.add(candKey);
                    matEx.put("source", "CATALOG");
                    matEx.put("catalogExerciseId", target.catalogExerciseId().toString());
                    matEx.put("catalogVariationId", target.catalogVariationId().toString());
                    matEx.put("displayName", target.exerciseName());
                    matEx.put("variationName", target.variationName());
                } else if (customName != null && !customName.isBlank()) {
                    boolean confirmed = confirmedCustomNames.stream()
                            .anyMatch(c -> c.equalsIgnoreCase(customName.trim()));
                    if (!confirmed) {
                        return invalid("UNCONFIRMED_CUSTOM", envelope.requestedPeriod().totalDays(), rawDays.size(),
                                "Unconfirmed CUSTOM exercise returned by generator: " + customName);
                    }
                    usedCustomNamesLower.add(customName.trim().toLowerCase(Locale.ROOT));
                    matEx.put("source", "CUSTOM");
                    matEx.put("catalogExerciseId", null);
                    matEx.put("catalogVariationId", null);
                    matEx.put("displayName", customName.trim());
                } else {
                    return invalid("REFERENCE_MISSING", envelope.requestedPeriod().totalDays(), rawDays.size(),
                            "Exercise must reference a valid candidateKey or confirmed CUSTOM name.");
                }
                int seq = toInt(exMap.get("sequenceNumber"), matExercises.size() + 1);
                matEx.put("itemId", str(exMap.get("itemId")) != null ? str(exMap.get("itemId")) : ("wf21-" + dateStr + "-" + seq));
                // The range generator contract describes one workout per day.
                matEx.put("sessionId","range-"+dateStr);
                matEx.put("sequenceNumber", seq);
                matEx.put("sets", sets);
                matEx.put("kind", kind);
                matEx.put("count", count);
                matEx.put("restSeconds", rest);
                if (exMap.get("time")!=null && !PlanGenerationGuard.validTime(exMap.get("time")))
                    return invalid("WORKOUT_TIME_INVALID",expectedDates.size(),rawDays.size(),"Giờ tập không hợp lệ.");
                String exTime = str(exMap.get("time"));
                if (exTime != null && exTime.matches("([01][0-9]|2[0-3]):[0-5][0-9]")) {
                    matEx.put("time", exTime);
                }
                // A quantity or a combined weight is not evidence of a load per dumbbell.
                boolean unknownLoad = slots.containsKey("dumbbellQuantity") && !slots.containsKey("weightPerDumbbellKg");
                if (!unknownLoad && str(exMap.get("load")) != null) {
                    matEx.put("load", str(exMap.get("load")));
                }
                if (str(exMap.get("notes")) != null) {
                    matEx.put("notes", str(exMap.get("notes")));
                }
                matExercises.add(matEx);
            }

            Map<String, Object> matDay = new LinkedHashMap<>();
            matDay.put("date", dateStr);
            matDay.put("isRestDay", isRestDay);
            if (str(dayMap.get("focus")) != null) {
                matDay.put("focus", str(dayMap.get("focus")));
            }
            if (dayMap.get("estimatedDurationMinutes") instanceof Number n) {
                matDay.put("estimatedDurationMinutes", n.intValue());
            }
            if (str(dayMap.get("notes")) != null) {
                matDay.put("notes", str(dayMap.get("notes")));
            }
            matDay.put("exercises", matExercises);
            materializedDays.put(dateStr, matDay);
        }

        List<String> limitations = new ArrayList<>(toStringList(rawResp.get("limitations")));
        if (envelope.trainingContinuity() != null
                && "PROLONGED_INACTIVITY".equals(envelope.trainingContinuity().continuityState())) {
            // Server-owned guidance belongs to the proposal and survives revision validation.
            String guidance = "Sau thời gian gián đoạn, hãy tập làm quen lại, không dùng ngay mức tạ cũ.";
            if (!limitations.contains(guidance)) limitations.addFirst(guidance);
        }
        List<String> missingData = toStringList(rawResp.get("missingData"));
        List<String> assumptions = toStringList(rawResp.get("assumptions"));
        String summary = str(rawResp.get("summary"));

        Map<String, Object> draftMetadata = new LinkedHashMap<>();
        draftMetadata.put("summary", summary != null ? summary : "");
        draftMetadata.put("limitations", limitations);
        draftMetadata.put("assumptions", assumptions);

        if (!PlanSchedule.valid(materializedDays,slots)) {
            return GenerationOutcome.nonGenerated("VALIDATION_FAILED","WF_GENERATOR_OUTPUT_INVALID",
                    "Lịch không khớp ngày nghỉ hoặc số buổi đã chọn. Hãy điều chỉnh lịch.");
        }
        PlanRangeValidationReport validationReport = domainValidator.validate(
                envelope,
                Map.copyOf(materializedDays),
                imageConstraints != null ? imageConstraints : List.of(),
                draftMetadata,
                null
        );

        if (validationReport.status() == ValidationOutcomeStatus.ERROR) {
            String errReason = validationReport.findings().stream()
                    .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.ERROR)
                    .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::reasonCode)
                    .findFirst().orElse("WF22_VALIDATION_ERROR");
            String errMsg = validationReport.findings().stream()
                    .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.ERROR)
                    .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::message)
                    .findFirst().orElse("Lỗi kiểm chứng giáo án.");
            return new GenerationOutcome(
                    "VALIDATION_ERROR",
                    errReason,
                    errMsg,
                    providerSource, model, promptVersion,
                    Map.of(), summary, toStringList(rawResp.get("reasoning")),
                    toStringList(rawResp.get("usedData")), missingData, assumptions, limitations,
                    modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete, validationReport
            );
        }
        if (validationReport.status() == ValidationOutcomeStatus.BLOCKED) {
            String blockReason = validationReport.findings().stream()
                    .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.BLOCKING)
                    .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::reasonCode)
                    .findFirst().orElse("WF22_VALIDATION_BLOCKED");
            String blockMsg = validationReport.findings().stream()
                    .filter(f -> f.severity() == com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.FindingSeverity.BLOCKING)
                    .map(com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationFinding::message)
                    .findFirst().orElse("Giáo án vi phạm quy tắc domain.");
            return new GenerationOutcome(
                    "VALIDATION_FAILED",
                    blockReason,
                    blockMsg,
                    providerSource, model, promptVersion,
                    Map.of(), summary, toStringList(rawResp.get("reasoning")),
                    toStringList(rawResp.get("usedData")), missingData, assumptions, limitations,
                    modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete, validationReport
            );
        }

        return new GenerationOutcome(
                "GENERATED",
                validationReport.status() == ValidationOutcomeStatus.PASSED ? "NONE" : "WF22_NEEDS_INPUT",
                summary,
                providerSource,
                model,
                promptVersion,
                Map.copyOf(materializedDays),
                summary,
                toStringList(rawResp.get("reasoning")),
                toStringList(rawResp.get("usedData")),
                missingData,
                assumptions,
                limitations,
                modelCalls, attempts, retries, inTok, outTok, totTok, tokensComplete,
                validationReport
        );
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

    private static String str(Object raw) {
        return raw instanceof String s && !s.isBlank() ? s.trim() : null;
    }

    private static int toInt(Object raw, int fallback) {
        return raw instanceof Number n ? n.intValue() : fallback;
    }

    private static Integer toNullableInt(Object raw) {
        return raw instanceof Number n ? n.intValue() : null;
    }

    private static List<String> toStringList(Object raw) {
        if (!(raw instanceof List<?> list)) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (Object o : list) {
            if (o != null && !String.valueOf(o).isBlank()) {
                out.add(String.valueOf(o).trim());
            }
        }
        return List.copyOf(out);
    }

    private static long elapsedMs(long startNanos) {
        return Math.max(0L, (System.nanoTime() - startNanos) / 1_000_000L);
    }

    private static GenerationOutcome invalid(String reason, int expected, int actual, String message) {
        // Never log the raw message: it can include provider-supplied names or keys.
        org.slf4j.LoggerFactory.getLogger(PlanRangeGenerationService.class).warn(
                "stage=OUTPUT_VALIDATION reason={} expectedDays={} actualDays={} error=WF_GENERATOR_OUTPUT_INVALID",
                reason, expected, actual);
        return GenerationOutcome.nonGenerated("VALIDATION_FAILED", "WF_GENERATOR_OUTPUT_INVALID", message);
    }

    static String workoutFailure(String code, String detail) {
        if (!"WF_PROVIDER_INVALID_OUTPUT".equals(code)) {
            return "Chưa tạo được giáo án. Bạn có thể thử lại.";
        }
        // Only fixed local labels are public. Never echo provider or user text.
        String reason = "dữ liệu buổi tập chưa hợp lệ";
        if (detail != null && detail.startsWith("Workout validation failed: ")) {
            if (detail.contains("SESSION_CAPACITY")) reason = "thời lượng yêu cầu vượt giới hạn của mẫu buổi tập hiện tại. Hãy chọn thời lượng ngắn hơn";
            else if (detail.contains("MISSING_RESISTANCE")) reason = "có buổi chính thiếu bài kháng lực";
            else if (detail.contains("RECOVERY_LOAD")) reason = "buổi phục hồi chưa đủ nhẹ";
            else if (detail.contains("INVALID_SELECTION")) reason = "có buổi thiếu bài hoặc lặp bài tập";
            else if (detail.contains("SET_LIMIT")) reason = "số hiệp vượt giới hạn";
            else if (detail.contains("TOO_SHORT")) reason = "có buổi chưa đủ thời lượng";
            else if (detail.contains("TOO_LONG")) reason = "có buổi vượt thời lượng";
        }
        return "Chưa tạo được giáo án vì " + reason + ". Chưa áp dụng vào lịch. Bạn có thể thử lại.";
    }
}
