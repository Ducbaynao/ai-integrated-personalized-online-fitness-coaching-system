package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.PlanDayPatchParameterAdvisor.RecommendedParams;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanDayPatchParameterAdvisor.UserDeclaredParams;
import com.fitnesscoaching.platform.modules.progress.application.port.in.ProgressEngineQuery;
import com.fitnesscoaching.platform.modules.workout.application.model.WorkoutExecutionViews;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutExecutionQueryUseCase;
import com.fitnesscoaching.platform.modules.workout.application.port.in.WorkoutScheduleCalendarQuery;
import com.fitnesscoaching.platform.modules.workout.domain.WorkoutExecutionStatus;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PlanDayPatchParameterAdvisorTest {

    private static <T> ObjectProvider<T> providerOf(T instance) {
        return new ObjectProvider<>() {
            @Override public T getObject(Object... args) { return instance; }
            @Override public T getIfAvailable() { return instance; }
            @Override public T getIfUnique() { return instance; }
            @Override public T getObject() { return instance; }
        };
    }

    @Test
    void usesRecentHistoryAndAvoidsKnownCalendarConflicts() {
        UUID actorId = UUID.randomUUID();
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        LocalDate targetDate = LocalDate.of(2026, 12, 11);

        WorkoutExecutionQueryUseCase execQuery = mock(WorkoutExecutionQueryUseCase.class);
        WorkoutExecutionViews.SetView setView = new WorkoutExecutionViews.SetView(
                UUID.randomUUID(), 1, 1, "WORKING", "COMPLETED",
                12, new BigDecimal("42.5"), (short) 1,
                new WorkoutExecutionViews.UnitPresentation((short) 1, "KG", "kg", "MASS"),
                null, null, null, null,
                new BigDecimal("8.0"), new BigDecimal("2.0"), null, 90, null,
                Instant.parse("2026-12-05T11:30:00Z")
        );
        WorkoutExecutionViews.Exercise exView = new WorkoutExecutionViews.Exercise(
                UUID.randomUUID(), null, varId, varId,
                null,
                new WorkoutExecutionViews.ExercisePresentation(varId, exId, "Lat Pulldown", "Wide Grip", "ACTIVE", exId, "Lat Pulldown"),
                null, 1, 4, 10, 12, new BigDecimal("42.5"), (short) 1,
                new WorkoutExecutionViews.UnitPresentation((short) 1, "KG", "kg", "MASS"),
                null, null, 90, null, null, null, null, null, null, null,
                List.of(setView, setView, setView, setView)
        );
        WorkoutExecutionViews.Detail detail = new WorkoutExecutionViews.Detail(
                UUID.randomUUID(), actorId, null, null, null, null, null, "SNAPSHOT",
                Instant.parse("2026-12-05T11:00:00Z"), // 18:00 Asia/Ho_Chi_Minh
                Instant.parse("2026-12-05T12:00:00Z"),
                WorkoutExecutionStatus.COMPLETED, null, null, 1L,
                Instant.parse("2026-12-05T11:00:00Z"), null, null, null, null, null,
                List.of(exView)
        );
        when(execQuery.history(actorId, actorId, 0, 10))
                .thenReturn(new WorkoutExecutionViews.Page(List.of(detail), 0, 10, 1, 1));

        // Calendar has an existing workout occurrence 18:00-19:00 on targetDate -> 18:00 & 18:30 occupied
        WorkoutScheduleCalendarQuery calQuery = mock(WorkoutScheduleCalendarQuery.class);
        WorkoutScheduleCalendarQuery.Occurrence occ = new WorkoutScheduleCalendarQuery.Occurrence(
                UUID.randomUUID(), 1L, actorId, "SCHEDULED",
                targetDate.atTime(18, 0).atZone(zone).toInstant(),
                null, null, null,
                targetDate.atTime(19, 0).atZone(zone).toInstant(),
                "Asia/Ho_Chi_Minh", "18:00", "19:00", "+07:00", "+07:00",
                null, null, List.of(), null, null
        );
        when(calQuery.listMine(eq(actorId), any(), any(), eq(0), eq(20)))
                .thenReturn(new WorkoutScheduleCalendarQuery.Page(List.of(occ), 0, 20, 1, 1));

        PlanDayPatchParameterAdvisor advisor = new PlanDayPatchParameterAdvisor(
                providerOf(execQuery), providerOf(calQuery), providerOf(null), providerOf(null));

        Map<String, Object> ref = Map.of(
                "source", "CATALOG",
                "catalogExerciseId", exId.toString(),
                "catalogVariationId", varId.toString(),
                "displayName", "Lat Pulldown"
        );
        RecommendedParams rec = advisor.recommend(
                actorId, actorId, targetDate, zone, ref, UserDeclaredParams.empty(),
                "", List.of(), List.of()
        );

        assertEquals("4", rec.sets());
        assertEquals("reps", rec.kind());
        assertEquals("12", rec.count());
        assertEquals("42.5", rec.load());
        assertEquals("kg", rec.loadUnit());
        assertEquals(90, rec.restSeconds());
        assertEquals("RECENT_HISTORY", rec.parameterSources().get("load"));
        // Avoids 18:00 and 18:30 occupied by scheduled occurrence
        assertNotEquals("18:00", rec.time());
        assertNotEquals("18:30", rec.time());
        assertEquals("19:00", rec.time());
    }

    @Test
    void suppressesHeavyLoadProposalOnProlongedInactivity() {
        UUID actorId = UUID.randomUUID();
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        LocalDate targetDate = LocalDate.of(2026, 12, 11);

        ProgressEngineQuery progressQuery = mock(ProgressEngineQuery.class);
        ProgressEngineQuery.ProgressSnapshot snap = mock(ProgressEngineQuery.ProgressSnapshot.class);
        ProgressEngineQuery.ContinuitySignal continuity = new ProgressEngineQuery.ContinuitySignal(
                ProgressEngineQuery.ContinuityState.PROLONGED_INACTIVITY,
                21, LocalDate.of(2026, 11, 20), null, List.of(), "21 days inactive"
        );
        when(snap.continuity()).thenReturn(continuity);
        when(progressQuery.query(eq(actorId), eq(actorId), any(java.util.Set.class), any(), any(), eq(zone), any()))
                .thenReturn(snap);

        PlanDayPatchParameterAdvisor advisor = new PlanDayPatchParameterAdvisor(
                providerOf(null), providerOf(null), providerOf(null), providerOf(progressQuery));

        RecommendedParams rec = advisor.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CUSTOM", "displayName", "Lat pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );

        assertEquals("", rec.load());
        assertNotNull(rec.loadGuidance());
        assertTrue(rec.loadGuidance().contains("RIR"));
        for (String field : List.of("sets", "count", "restSeconds", "time")) {
            assertEquals("DEFAULT_BASELINE", rec.parameterSources().get(field), field);
        }
        assertEquals("GUIDANCE_ONLY", rec.parameterSources().get("load"));
    }

    @Test
    void doesNotDefaultMissingLoadUnitToKgAndConvertsVerifiedLbToKg() {
        UUID actorId = UUID.randomUUID();
        UUID exId = UUID.randomUUID();
        UUID varId = UUID.randomUUID();
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        LocalDate targetDate = LocalDate.of(2026, 12, 11);

        // 1. Missing loadUnit -> must NOT default to KG; falls back to loadGuidance
        WorkoutExecutionQueryUseCase missingUnitQuery = mock(WorkoutExecutionQueryUseCase.class);
        WorkoutExecutionViews.SetView missingUnitSet = new WorkoutExecutionViews.SetView(
                UUID.randomUUID(), 1, 1, "WORKING", "COMPLETED",
                10, new BigDecimal("50"), null, null,
                null, null, null, null, null, null, null, 90, null,
                Instant.parse("2026-12-05T11:30:00Z")
        );
        WorkoutExecutionViews.Exercise missingUnitEx = new WorkoutExecutionViews.Exercise(
                UUID.randomUUID(), null, varId, varId, null,
                new WorkoutExecutionViews.ExercisePresentation(varId, exId, "Lat Pulldown", "Wide Grip", "ACTIVE", exId, "Lat Pulldown"),
                null, 1, 3, 10, 12, null, null, null, null, null, 90, null, null, null, null, null, null, null,
                List.of(missingUnitSet)
        );
        when(missingUnitQuery.history(actorId, actorId, 0, 10)).thenReturn(new WorkoutExecutionViews.Page(List.of(
                new WorkoutExecutionViews.Detail(
                        UUID.randomUUID(), actorId, null, null, null, null, null, "SNAPSHOT",
                        Instant.parse("2026-12-05T11:00:00Z"), Instant.parse("2026-12-05T12:00:00Z"),
                        WorkoutExecutionStatus.COMPLETED, null, null, 1L,
                        Instant.parse("2026-12-05T11:00:00Z"), null, null, null, null, null, List.of(missingUnitEx)
                )
        ), 0, 10, 1, 1));

        PlanDayPatchParameterAdvisor advisorMissing = new PlanDayPatchParameterAdvisor(
                providerOf(missingUnitQuery), providerOf(null), providerOf(null), providerOf(null));
        RecommendedParams recMissing = advisorMissing.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CATALOG", "catalogExerciseId", exId.toString(), "catalogVariationId", varId.toString(), "displayName", "Lat Pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("", recMissing.load());
        assertEquals(null, recMissing.loadUnit());
        assertNotNull(recMissing.loadGuidance());
        assertEquals("GUIDANCE_ONLY", recMissing.parameterSources().get("load"));

        // 2. Verified LB unit -> converts 100 lb -> 45.4 kg
        WorkoutExecutionQueryUseCase lbQuery = mock(WorkoutExecutionQueryUseCase.class);
        WorkoutExecutionViews.SetView lbSet = new WorkoutExecutionViews.SetView(
                UUID.randomUUID(), 1, 1, "WORKING", "COMPLETED",
                10, new BigDecimal("100"), (short) 2,
                new WorkoutExecutionViews.UnitPresentation((short) 2, "LB", "lb", "MASS"),
                null, null, null, null, null, null, null, 90, null,
                Instant.parse("2026-12-05T11:30:00Z")
        );
        WorkoutExecutionViews.Exercise lbEx = new WorkoutExecutionViews.Exercise(
                UUID.randomUUID(), null, varId, varId, null,
                new WorkoutExecutionViews.ExercisePresentation(varId, exId, "Lat Pulldown", "Wide Grip", "ACTIVE", exId, "Lat Pulldown"),
                null, 1, 3, 10, 12, null, null, null, null, null, 90, null, null, null, null, null, null, null,
                List.of(lbSet)
        );
        when(lbQuery.history(actorId, actorId, 0, 10)).thenReturn(new WorkoutExecutionViews.Page(List.of(
                new WorkoutExecutionViews.Detail(
                        UUID.randomUUID(), actorId, null, null, null, null, null, "SNAPSHOT",
                        Instant.parse("2026-12-05T11:00:00Z"), Instant.parse("2026-12-05T12:00:00Z"),
                        WorkoutExecutionStatus.COMPLETED, null, null, 1L,
                        Instant.parse("2026-12-05T11:00:00Z"), null, null, null, null, null, List.of(lbEx)
                )
        ), 0, 10, 1, 1));

        PlanDayPatchParameterAdvisor advisorLb = new PlanDayPatchParameterAdvisor(
                providerOf(lbQuery), providerOf(null), providerOf(null), providerOf(null));
        RecommendedParams recLb = advisorLb.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CATALOG", "catalogExerciseId", exId.toString(), "catalogVariationId", varId.toString(), "displayName", "Lat Pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("45.4", recLb.load());
        assertEquals("kg", recLb.loadUnit());
        assertEquals("RECENT_HISTORY", recLb.parameterSources().get("load"));
    }

    @Test
    void rejectsLoadReuseForDifferentOrUnknownVariationCustomMismatchAndFutureDates() {
        UUID actorId = UUID.randomUUID();
        UUID exId = UUID.randomUUID();
        UUID varA = UUID.randomUUID();
        UUID varB = UUID.randomUUID();
        ZoneId zone = ZoneId.of("Asia/Ho_Chi_Minh");
        LocalDate targetDate = LocalDate.of(2026, 12, 11);

        WorkoutExecutionViews.SetView kgSet = new WorkoutExecutionViews.SetView(
                UUID.randomUUID(), 1, 1, "WORKING", "COMPLETED",
                10, new BigDecimal("60"), (short) 1,
                new WorkoutExecutionViews.UnitPresentation((short) 1, "KG", "kg", "MASS"),
                null, null, null, null, null, null, null, 90, null,
                Instant.parse("2026-12-05T11:30:00Z")
        );

        // 1. Different variation (varA in history vs varB in target) -> no load reuse
        WorkoutExecutionQueryUseCase diffVarQuery = mock(WorkoutExecutionQueryUseCase.class);
        WorkoutExecutionViews.Exercise exVarA = new WorkoutExecutionViews.Exercise(
                UUID.randomUUID(), null, varA, varA, null,
                new WorkoutExecutionViews.ExercisePresentation(varA, exId, "Lat Pulldown", "Wide Grip", "ACTIVE", exId, "Lat Pulldown"),
                null, 1, 3, 10, 12, null, null, null, null, null, 90, null, null, null, null, null, null, null,
                List.of(kgSet)
        );
        when(diffVarQuery.history(actorId, actorId, 0, 10)).thenReturn(new WorkoutExecutionViews.Page(List.of(
                new WorkoutExecutionViews.Detail(
                        UUID.randomUUID(), actorId, null, null, null, null, null, "SNAPSHOT",
                        Instant.parse("2026-12-05T11:00:00Z"), Instant.parse("2026-12-05T12:00:00Z"),
                        WorkoutExecutionStatus.COMPLETED, null, null, 1L,
                        Instant.parse("2026-12-05T11:00:00Z"), null, null, null, null, null, List.of(exVarA)
                )
        ), 0, 10, 1, 1));

        PlanDayPatchParameterAdvisor advisor = new PlanDayPatchParameterAdvisor(
                providerOf(diffVarQuery), providerOf(null), providerOf(null), providerOf(null));
        RecommendedParams diffVarRec = advisor.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CATALOG", "catalogExerciseId", exId.toString(), "catalogVariationId", varB.toString(), "displayName", "Lat Pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("", diffVarRec.load());
        assertEquals("GUIDANCE_ONLY", diffVarRec.parameterSources().get("load"));

        // Unknown variation in target (catalogVariationId missing) -> no load reuse
        RecommendedParams unknownVarRec = advisor.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CATALOG", "catalogExerciseId", exId.toString(), "displayName", "Lat Pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("", unknownVarRec.load());
        assertEquals("GUIDANCE_ONLY", unknownVarRec.parameterSources().get("load"));

        // 2. CUSTOM with variant mismatch (history has Wide Grip, target CUSTOM has no variantLabel) -> no load reuse
        RecommendedParams customMismatch = advisor.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CUSTOM", "displayName", "Lat Pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("", customMismatch.load());
        assertEquals("GUIDANCE_ONLY", customMismatch.parameterSources().get("load"));

        // CUSTOM with matching name and variantLabel -> load IS reused
        RecommendedParams customExact = advisor.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CUSTOM", "displayName", "Lat Pulldown", "variantLabel", "Wide Grip"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("60", customExact.load());
        assertEquals("kg", customExact.loadUnit());
        assertEquals("RECENT_HISTORY", customExact.parameterSources().get("load"));

        // 3. Future performedDate (2026-12-20 > targetDate 2026-12-11) -> ignored
        WorkoutExecutionQueryUseCase futureQuery = mock(WorkoutExecutionQueryUseCase.class);
        when(futureQuery.history(actorId, actorId, 0, 10)).thenReturn(new WorkoutExecutionViews.Page(List.of(
                new WorkoutExecutionViews.Detail(
                        UUID.randomUUID(), actorId, null, null, null, null, null, "SNAPSHOT",
                        Instant.parse("2026-12-20T11:00:00Z"), Instant.parse("2026-12-20T12:00:00Z"),
                        WorkoutExecutionStatus.COMPLETED, null, null, 1L,
                        Instant.parse("2026-12-20T11:00:00Z"), null, null, null, null, null, List.of(exVarA)
                )
        ), 0, 10, 1, 1));
        PlanDayPatchParameterAdvisor futureAdvisor = new PlanDayPatchParameterAdvisor(
                providerOf(futureQuery), providerOf(null), providerOf(null), providerOf(null));
        RecommendedParams futureRec = futureAdvisor.recommend(
                actorId, actorId, targetDate, zone,
                Map.of("source", "CATALOG", "catalogExerciseId", exId.toString(), "catalogVariationId", varA.toString(), "displayName", "Lat Pulldown"),
                UserDeclaredParams.empty(), "", List.of(), List.of()
        );
        assertEquals("", futureRec.load());
        assertEquals("GUIDANCE_ONLY", futureRec.parameterSources().get("load"));
    }
}
