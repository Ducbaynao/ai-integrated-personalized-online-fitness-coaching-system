package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowCommandModels.DecisionAction;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/**
 * Canonical WF-09 code-first routing, capability status, finite operation budget,
 * and per-step usage metrics models.
 */
public final class WorkflowRouterModels {

    private WorkflowRouterModels() {}

    public enum WorkflowRoute {
        KNOWLEDGE_QUERY,
        EXERCISE_IDENTIFY,
        PLAN_DAY_PATCH,
        PLAN_RANGE_CREATE,
        INBODY_EXTRACT,
        NUTRITION_MEAL_PLAN,
        DRAFT_COMMAND,
        NEEDS_CLARIFICATION,
        UNKNOWN
    }

    public enum ResolutionMethod {
        CODE,
        LLM,
        CLARIFICATION
    }

    public enum WorkflowCapabilityStatus {
        SUPPORTED,
        NEEDS_USER_DATA,
        FEATURE_DISABLED,
        NOT_IMPLEMENTED
    }

    public enum WorkflowStepType {
        CODE,
        LLM_ROUTER,
        LLM_VISION,
        LLM_GENERATOR,
        CACHE_HIT
    }

    public record WorkflowStepMetric(
            int stepIndex,
            WorkflowStepType stepType,
            WorkflowRoute route,
            ResolutionMethod resolutionMethod,
            int modelCalls,
            int visionCalls,
            int toolCalls,
            int cacheHits,
            int providerAttempts,
            int retryCount,
            Integer inputTokens,
            Integer outputTokens,
            Integer totalTokens,
            long latencyMs,
            BigDecimal estimatedCostUsd,
            String status,
            String stopReason
    ) {
        public static WorkflowStepMetric codeStep(
                int stepIndex,
                WorkflowRoute route,
                ResolutionMethod method,
                long latencyMs,
                String status,
                String stopReason
        ) {
            return new WorkflowStepMetric(
                    stepIndex, WorkflowStepType.CODE, route, method,
                    0, 0, 0, 0, 0, 0,
                    null, null, null, Math.max(0L, latencyMs), null,
                    status, stopReason
            );
        }
    }

    public record WorkflowTurnMetrics(
            WorkflowRoute route,
            ResolutionMethod resolutionMethod,
            WorkflowCapabilityStatus capabilityStatus,
            boolean replayed,
            int modelCalls,
            int visionCalls,
            int toolCalls,
            int cacheHits,
            int providerAttempts,
            int visionAttempts,
            int retryCount,
            Integer inputTokens,
            Integer outputTokens,
            Integer totalTokens,
            boolean tokensComplete,
            long latencyMs,
            BigDecimal estimatedCostUsd,
            String stopReason,
            List<WorkflowStepMetric> steps
    ) {}

    public record WorkflowRoutingDecision(
            WorkflowRoute route,
            WorkflowRoute secondaryRoute,
            ResolutionMethod resolutionMethod,
            WorkflowCapabilityStatus capabilityStatus,
            AgentResolvedPeriod resolvedPeriod,
            DecisionAction draftCommandAction,
            UUID targetDraftId,
            Integer targetRevision,
            String reasonCode,
            String message,
            String clarificationQuestion,
            WorkflowStepMetric stepMetric
    ) {}

    /**
     * Finite per-operation budget tracker across router fallback, model calls, vision calls, tools, and deadline.
     * visionCalls is strictly a subset of modelCalls (never double-counted).
     * Deadline is anchored at startedNanos and never resets across retries.
     */
    public static final class WorkflowOperationBudget {
        ExecutionTraceV8 trace;
        private boolean simulated;
        void markSimulated() { simulated=true; }
        String provenance() { return simulated ? "SIMULATED" : null; }

        private final int maxModelCalls;
        private final int maxVisionCalls;
        private final int maxToolCalls;
        private final int maxRetries;
        private long totalDeadlineMs;
        private final long startedNanos;

        private int usedModelCalls;
        private int usedVisionCalls;
        private int usedToolCalls;
        private int usedCacheHits;
        private int providerAttempts;
        private int visionAttempts;
        private int retryCount;
        private Integer inputTokens;
        private Integer outputTokens;
        private Integer totalTokens;
        private boolean tokensComplete = true;
        private boolean sawProviderCall = false;
        private final List<WorkflowStepMetric> steps = new ArrayList<>();

        public WorkflowOperationBudget(
                int maxModelCalls,
                int maxVisionCalls,
                int maxToolCalls,
                int maxRetries,
                long totalDeadlineMs,
                long startedNanos
        ) {
            this.maxModelCalls = Math.max(0, maxModelCalls);
            this.maxVisionCalls = Math.max(0, Math.min(maxVisionCalls, this.maxModelCalls));
            this.maxToolCalls = Math.max(0, maxToolCalls);
            this.maxRetries = Math.max(0, maxRetries);
            this.totalDeadlineMs = Math.max(1L, totalDeadlineMs);
            this.startedNanos = startedNanos;
        }

        private int outputReservation;
        private int outputShare = 1;
        private boolean joined;

        int outputAllowance(int configured) {
            int remaining = Math.max(0, configured - outputReservation);
            return Math.max(0, remaining / outputShare - (outputTokens == null ? 0 : outputTokens));
        }

        // Branches have one original deadline and disjoint model, retry and completion budgets.
        WorkflowOperationBudget branch(boolean workout) {
            if (remainingModelCalls() < 2 || !tokensComplete() || remainingDeadlineMs() <= 0)
                throw new IllegalStateException("No parallel budget");
            var child = new WorkflowOperationBudget(1, 0, remainingToolCalls()/2,
                    workout ? remainingRetries() : 0, totalDeadlineMs, startedNanos);
            if (trace != null) child.trace = trace.branch();
            child.outputShare = 2;
            child.outputReservation = outputTokens == null ? 0 : outputTokens;
            return child;
        }

        void join(WorkflowOperationBudget child) {
            if (child.joined || child.outputShare != 2 || child.startedNanos != startedNanos)
                throw new IllegalStateException("Invalid budget join");
            child.joined = true;
            if (trace != null && child.trace != null) trace.join(child.trace);
            recordModelUsage(child.usedModelCalls, child.usedVisionCalls, child.usedToolCalls, child.usedCacheHits,
                    child.providerAttempts, child.visionAttempts, child.retryCount,
                    child.inputTokens, child.outputTokens, child.totalTokens);
            if (child.simulated) markSimulated();
            for (var s : child.steps) addStep(new WorkflowStepMetric(steps.size()+1,
                    s.stepType(), s.route(), s.resolutionMethod(), s.modelCalls(), s.visionCalls(), s.toolCalls(),
                    s.cacheHits(), s.providerAttempts(), s.retryCount(), s.inputTokens(), s.outputTokens(),
                    s.totalTokens(), s.latencyMs(), s.estimatedCostUsd(), s.status(), s.stopReason()));
        }

        public int maxModelCalls() { return maxModelCalls; }
        public int maxVisionCalls() { return maxVisionCalls; }
        public int maxToolCalls() { return maxToolCalls; }
        public int maxRetries() { return maxRetries; }
        public long totalDeadlineMs() { return totalDeadlineMs; }

        public int usedModelCalls() { return usedModelCalls; }
        public int usedVisionCalls() { return usedVisionCalls; }
        public int usedToolCalls() { return usedToolCalls; }
        public int providerAttempts() { return providerAttempts; }
        public int retryCount() { return retryCount; }
        public Integer outputTokens() { return outputTokens; }
        // Only the single-call V5 classifier has a contractual 256-token ceiling.
        // Reserve it in full on missing usage without pretending that it was measured.
        private boolean unmeteredTurn;
        void recordUnmeteredTurn() { recordUnmeteredTurn(1,256); }

        void recordUnmeteredTurn(int calls, int perCall) {
            if (unmeteredTurn) throw new IllegalStateException("Turn already accounted");
            unmeteredTurn = true;
            sawProviderCall = true;
            usedModelCalls += calls;
            providerAttempts += calls;
            retryCount += calls-1;
            outputReservation += calls*perCall;
        }

        public boolean tokensComplete() { return tokensComplete && !unmeteredTurn; }
        boolean hasOutputBound() { return tokensComplete; }

        public int remainingModelCalls() {
            return Math.max(0, maxModelCalls - usedModelCalls);
        }

        public int remainingVisionCalls() {
            return Math.max(0, maxVisionCalls - usedVisionCalls);
        }

        public int remainingToolCalls() {
            return Math.max(0, maxToolCalls - usedToolCalls);
        }

        public int remainingRetries() {
            return Math.max(0, maxRetries - retryCount);
        }

        public long elapsedMs() {
            return Math.max(0L, (System.nanoTime() - startedNanos) / 1_000_000L);
        }

        void limitDeadline(long operationStartNanos, long limitMs) {
            long offsetMs = (operationStartNanos - startedNanos) / 1_000_000L;
            totalDeadlineMs = Math.min(totalDeadlineMs, Math.max(0L, offsetMs + limitMs));
        }

        public long remainingDeadlineMs() {
            return Math.max(0L, totalDeadlineMs - elapsedMs());
        }

        public boolean hasBudgetForModelCall(boolean isVision) {
            if (remainingDeadlineMs() <= 0 || remainingModelCalls() <= 0) {
                return false;
            }
            return !isVision || remainingVisionCalls() > 0;
        }

        public void recordModelUsage(
                int modelCalls,
                int visionCalls,
                int toolCalls,
                int cacheHits,
                int attempts,
                int retries,
                Integer inTok,
                Integer outTok,
                Integer totTok
        ) {
            recordModelUsage(modelCalls, visionCalls, toolCalls, cacheHits, attempts, 0, retries, inTok, outTok, totTok);
        }

        public void recordModelUsage(
                int modelCalls,
                int visionCalls,
                int toolCalls,
                int cacheHits,
                int attempts,
                int vAttempts,
                int retries,
                Integer inTok,
                Integer outTok,
                Integer totTok
        ) {
            int safeModel = Math.max(0, modelCalls);
            int safeVision = Math.max(0, Math.min(visionCalls, safeModel));
            int safeAttempts = Math.max(0, attempts);
            int safeVAttempts = Math.max(0, Math.min(vAttempts, safeAttempts));
            this.usedModelCalls += safeModel;
            this.usedVisionCalls += safeVision;
            this.usedToolCalls += Math.max(0, toolCalls);
            this.usedCacheHits += Math.max(0, cacheHits);
            this.providerAttempts += safeAttempts;
            this.visionAttempts += safeVAttempts;
            this.retryCount += Math.max(0, retries);
            if (safeModel > 0 || safeAttempts > 0) {
                this.sawProviderCall = true;
                if (inTok == null || outTok == null || totTok == null || inTok < 0 || outTok < 0 || totTok < 0) {
                    this.tokensComplete = false;
                    this.inputTokens = null;
                    this.outputTokens = null;
                    this.totalTokens = null;
                } else if (this.tokensComplete) {
                    this.inputTokens = (this.inputTokens == null ? 0 : this.inputTokens) + inTok;
                    this.outputTokens = (this.outputTokens == null ? 0 : this.outputTokens) + outTok;
                    this.totalTokens = (this.totalTokens == null ? 0 : this.totalTokens) + totTok;
                }
            }
        }

        public void addStep(WorkflowStepMetric step) {
            if (step != null) {
                steps.add(step);
            }
        }

        public List<WorkflowStepMetric> steps() {
            return Collections.unmodifiableList(steps);
        }

        public WorkflowTurnMetrics toSummary(
                WorkflowRoute route,
                ResolutionMethod resolutionMethod,
                WorkflowCapabilityStatus capabilityStatus,
                boolean replayed,
                String stopReason
        ) {
            boolean complete = sawProviderCall && tokensComplete();
            return new WorkflowTurnMetrics(
                    route,
                    resolutionMethod,
                    capabilityStatus,
                    replayed,
                    usedModelCalls,
                    usedVisionCalls,
                    usedToolCalls,
                    usedCacheHits + steps.stream().mapToInt(WorkflowStepMetric::cacheHits).sum(),
                    providerAttempts,
                    visionAttempts,
                    retryCount,
                    complete ? inputTokens : null,
                    complete ? outputTokens : null,
                    complete ? totalTokens : null,
                    complete,
                    elapsedMs(),
                    null,
                    stopReason,
                    List.copyOf(steps)
            );
        }
    }
}
