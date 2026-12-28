package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.WorkflowRouterModels.WorkflowOperationBudget;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Function;

/** Scope decisions only. All inputs belong to one authorized, current draft or turn. */
final class PlanSupervisor {
    private PlanSupervisor() {}

    static PlanReply resolveExclusion(String text, Map<?,?> original, PlanReply reply) {
        var values = reply.values();
        // Seven sessions meant every day. Removing one leaves a unique maximal subset.
        // Never choose a new split for an ambiguous weekly frequency or pending conflict.
        if (!(original.get("preferredDaysPerWeek") instanceof Number n) || n.intValue() != 7
                || reply.question() != null || reply.time().start() != null || reply.time().days() != null
                || reply.time().months() != null || original.containsKey("pendingExclusions")
                || values.containsKey("preferredDaysPerWeek") || values.containsKey("preferredWeekdays")
                || !(values.get("unavailableWeekdays") instanceof List<?> days) || days.size()!=1
                || text.contains("?")) return reply;
        if (original.get("unavailableWeekdays") instanceof List<?> prior && !prior.isEmpty()
                && !new HashSet<>(prior).equals(new HashSet<>(days))) return reply;
        String folded = PlanAvailability.fold(text);
        if (!folded.matches("(?s).*\\b(?:doi|sua|bo|chinh|chi|nghi|tru|khong tap|k tap|ko tap)\\b.*")
                || folded.matches("(?s).*\\b(?:neu|vi du|gia su|tuan nay|tuan toi|tuan sau|van giu|dung doi)\\b.*")) return reply;
        var patch = new LinkedHashMap<>(values);
        patch.put("preferredDaysPerWeek", 6);
        return new PlanReply(reply.time(), patch, null, reply.retry(), reply.resume());
    }

    static boolean independent(Map<String,Object> prefs, int days) {
        // Do not speculate about meals before consent, equipment, recovery and dietary facts.
        return days >= 7 && days <= 31
                && Boolean.TRUE.equals(prefs.get("noLimitations"))
                && Boolean.TRUE.equals(prefs.get("noAllergiesReported"))
                && !(prefs.get("limitations") instanceof List<?> l && !l.isEmpty())
                && !(prefs.get("allergies") instanceof List<?> a && !a.isEmpty())
                && !(prefs.get("foodRestrictions") instanceof List<?> r && !r.isEmpty())
                && prefs.get("preferredDaysPerWeek") instanceof Number count && count.intValue() <= 4
                && prefs.get("temporaryGoal") != null && !prefs.containsKey("pendingExclusions");
    }

    record Pair<W,M>(W workout, M meals) {}

    // Two bounded, read-only generators. Publication and revision writes stay on the request thread.
    static <W,M> Pair<W,M> run(WorkflowOperationBudget parent,
                               Function<WorkflowOperationBudget,W> workout,
                               Function<WorkflowOperationBudget,M> meal) {
        return run(parent,workout,meal,null,null);
    }

    // Fail independently only for transient transport failures. Permission, validation and
    // programming errors must never be downgraded to successful partial results.
    private static <T> T await(java.util.concurrent.Future<T> future, WorkflowOperationBudget budget,
                                T unavailable) throws InterruptedException, ExecutionException, TimeoutException {
        try {
            return future.get(budget.remainingDeadlineMs(),TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            if (unavailable==null) throw e;
            future.cancel(true);
            return unavailable;
        } catch (ExecutionException e) {
            if (unavailable!=null && (e.getCause() instanceof org.springframework.web.client.ResourceAccessException
                    || e.getCause() instanceof java.util.concurrent.CompletionException c
                    && c.getCause() instanceof TimeoutException)) return unavailable;
            throw e;
        }
    }

    static <W,M> Pair<W,M> run(WorkflowOperationBudget parent,
                               Function<WorkflowOperationBudget,W> workout,
                               Function<WorkflowOperationBudget,M> meal, W unavailableWorkout, M unavailableMeal) {
        var wb = parent.branch(true);
        var mb = parent.branch(false);
        long start = System.nanoTime();
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = executor.submit(() -> workout.apply(wb));
            var second = executor.submit(() -> meal.apply(mb));
            try {
                var w = await(first,parent,unavailableWorkout);
                var m = await(second,parent,unavailableMeal);
                return new Pair<>(w, m);
            } finally {
                first.cancel(true);
                second.cancel(true);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Plan generation interrupted", e);
        } catch (ExecutionException e) {
            if (e.getCause() instanceof RuntimeException re) throw re;
            throw new IllegalStateException("Plan generation failed", e);
        } catch (TimeoutException e) {
            throw new IllegalStateException("Plan deadline reached", e);
        } finally {
            parent.join(wb);
            parent.join(mb);
            org.slf4j.LoggerFactory.getLogger(PlanSupervisor.class).info(
                    "stage=PLAN_PARALLEL elapsedMs={} workoutAttempts={} mealAttempts={} outputTokens={}",
                    (System.nanoTime()-start)/1_000_000, wb.providerAttempts(), mb.providerAttempts(), parent.outputTokens());
        }
    }
}
