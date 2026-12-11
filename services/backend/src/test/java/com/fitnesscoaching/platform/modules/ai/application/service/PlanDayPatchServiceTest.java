package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.PlanDayPatchService.PatchOutcome;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.CatalogOption;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerDaySnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerExerciseSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMealSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerMonthSnapshot;
import com.fitnesscoaching.platform.modules.workout.application.port.in.MonthlyPlannerReadPort.PlannerTemplateSnapshot;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class PlanDayPatchServiceTest {

    private static ExerciseCatalogDetail detail(UUID id, String name, UUID varId, String varName) {
        return new ExerciseCatalogDetail(
                id, "CODE-" + id, name, new CatalogOption("STRENGTH", "Strength"),
                null, null, "INTERMEDIATE", "SQUAT", false,
                varId != null ? List.of(new ExerciseVariation(varId, "VAR-" + varId, varName, null, null, "INTERMEDIATE", true, List.of(), List.of(), List.of())) : List.of(),
                List.of(), List.of(), false
        );
    }

    @Test
    void alwaysAsksSourceEvenWithSingleTemplateAndPreservesMealsOtherDaysAndNoOpOnDuplicate() {
        UUID actorId = UUID.randomUUID();
        UUID tmplId = UUID.randomUUID();
        UUID squatId = UUID.randomUUID();
        UUID squatBbId = UUID.randomUUID();
        UUID squatDbId = UUID.randomUUID();
        UUID plankId = UUID.randomUUID();
        UUID plankVarId = UUID.randomUUID();

        MonthlyPlannerReadPort planner = mock(MonthlyPlannerReadPort.class);
        PlannerDaySnapshot day10 = new PlannerDaySnapshot(
                "Legs", "17:00",
                List.of(new PlannerExerciseSnapshot(squatId.toString(), "Squat", "4", "reps", "8", "80", "17:00", "CATALOG", "ex-1", 0)),
                List.of(new PlannerMealSnapshot("Lunch", "Chicken & Rice", "12:00", "650", "meal-1", 0))
        );
        PlannerDaySnapshot day11Empty = new PlannerDaySnapshot("Rest", "", List.of(), List.of());
        PlannerDaySnapshot day31 = new PlannerDaySnapshot(
                "Year End", "18:00",
                List.of(new PlannerExerciseSnapshot(plankId.toString(), "Plank", "3", "seconds", "60", "", "18:00", "CATALOG", "ex-2", 0)),
                List.of()
        );

        PlannerTemplateSnapshot datedTmpl = new PlannerTemplateSnapshot(
                tmplId, "December Plan", 3L,
                Map.of("2026-12-10", day10, "2026-12-11", day11Empty, "2026-12-31", day31),
                2, "DATED_RANGE", LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), "Asia/Ho_Chi_Minh"
        );
        when(planner.listOwnedTemplates(actorId)).thenReturn(List.of(datedTmpl));
        when(planner.findOwnedTemplate(actorId, tmplId)).thenReturn(Optional.of(datedTmpl));
        when(planner.readOwnedMonth(actorId, YearMonth.of(2026, 12)))
                .thenReturn(new PlannerMonthSnapshot("2026-12", 1L, Map.of(), false, null));

        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        when(catalog.getDetail(plankId)).thenReturn(detail(plankId, "Plank", plankVarId, "Forearm Plank"));
        when(catalog.getDetail(squatId)).thenReturn(detail(squatId, "Squat", squatDbId, "Dumbbell Squat"));

        ExerciseCatalogMatcherService matcher = new ExerciseCatalogMatcherService(catalog);
        PlanDayPatchService patchService = new PlanDayPatchService(planner, matcher);

        // Even with 1 template, buildSourceSelectionClarification lists options without auto-selecting
        Map<String, Object> clar = patchService.buildSourceSelectionClarification(
                actorId, actorId, "SELF_DIRECTED", LocalDate.of(2026, 12, 10));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> opts = (List<Map<String, Object>>) clar.get("options");
        assertEquals(3, opts.size()); // 1 template + CURRENT_MONTH + NEW_TEMPLATE

        // 1. Add Plank to 2026-12-10 (Plank exists on 2026-12-31, NOT on 2026-12-10 -> must ADD, not cross-day dedup!)
        Map<String, Object> plankRef = Map.of(
                "source", "CATALOG",
                "catalogExerciseId", plankId.toString(),
                "catalogVariationId", plankVarId.toString(),
                "displayName", "Forearm Plank",
                "confirmationState", "CATALOG_AUTO_MATCHED"
        );
        PatchOutcome added = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", plankRef),
                Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 3L,
                        "time", "17:30", "sets", "3", "kind", "seconds", "count", "45")
        );
        assertTrue(added.ready());
        assertFalse(added.noOp());
        @SuppressWarnings("unchecked")
        Map<String, Object> days = (Map<String, Object>) added.payload().get("days");
        assertEquals(3, days.size()); // 2026-12-10, 2026-12-11 (empty), 2026-12-31 preserved!
        @SuppressWarnings("unchecked")
        Map<String, Object> diff = (Map<String, Object>) added.payload().get("diff");
        assertEquals("ADDED", diff.get("action"));
        assertEquals("2026-12-01", diff.get("rangeStart"));
        assertEquals("2027-01-01", diff.get("rangeEndExclusive"));
        assertEquals(31L, diff.get("totalRangeDays"));
        assertEquals(1, diff.get("preservedExercisesOnTargetDay"));
        assertEquals(1, diff.get("preservedMealsOnTargetDay"));
        assertEquals(2, diff.get("preservedOtherDaysCount"));

        // 2. Existing Squat on 2026-12-10 has null variationId; incoming Dumbbell Squat has variationId -> conservative NEEDS_INPUT
        Map<String, Object> squatDbRef = Map.of(
                "source", "CATALOG",
                "catalogExerciseId", squatId.toString(),
                "catalogVariationId", squatDbId.toString(),
                "displayName", "Dumbbell Squat",
                "confirmationState", "USER_SELECTED_CATALOG"
        );
        PatchOutcome legacyAmbig = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", squatDbRef),
                Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 3L)
        );
        assertFalse(legacyAmbig.ready());
        assertEquals(List.of("legacyDuplicateDecision"), legacyAmbig.missingData());

        // 3. When user picks NOOP_TREAT_AS_SAME -> NO_OP, existing sets/load/time untouched
        PatchOutcome noOp = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", squatDbRef),
                Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 3L,
                        "legacyDuplicateDecision", "NOOP_TREAT_AS_SAME")
        );
        assertTrue(noOp.ready());
        assertTrue(noOp.noOp());
        assertEquals("NO_OP", noOp.operationStatus());
    }

    @Test
    void legacyTemplateRequiresAnchorMonthMissingTimeStaysNeedsInputAndHumanCoachBlockedOnCurrentMonth() {
        UUID actorId = UUID.randomUUID();
        UUID tmplId = UUID.randomUUID();
        MonthlyPlannerReadPort planner = mock(MonthlyPlannerReadPort.class);
        PlannerTemplateSnapshot legacy = new PlannerTemplateSnapshot(
                tmplId, "Legacy 30", 1L,
                Map.of("1", new PlannerDaySnapshot("Day 1", "", List.of(), List.of()))
        );
        when(planner.findOwnedTemplate(actorId, tmplId)).thenReturn(Optional.of(legacy));

        PlanDayPatchService patchService = new PlanDayPatchService(planner, null);
        Map<String, Object> customRef = Map.of(
                "source", "CUSTOM",
                "displayName", "Bulgarian Split Squat",
                "confirmationState", "USER_CONFIRMED_CUSTOM"
        );

        // Legacy template without legacyAnchorMonth -> asks for anchor month
        PatchOutcome needAnchor = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + tmplId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", tmplId.toString(), "sourceTemplateVersion", 1L)
        );
        assertFalse(needAnchor.ready());
        assertEquals(List.of("legacyAnchorMonth"), needAnchor.missingData());

        // With anchor month + NEW_TEMPLATE without time -> NEEDS_INPUT for time (WF-O06b OPEN)
        PatchOutcome needTime = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 31),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "new-template", "sourceKind", "NEW_TEMPLATE")
        );
        assertFalse(needTime.ready());
        assertEquals(List.of("time"), needTime.missingData());

        // Apply missing time -> ready
        PatchOutcome ready = patchService.applyMissingTime(
                UUID.randomUUID(), 3, LocalDate.of(2026, 12, 31),
                needTime.sourceVersions(), needTime.payload(), "18:15"
        );
        assertTrue(ready.ready());
        assertEquals("COMPLETED", ready.operationStatus());

        // Pending CUSTOM is allowed in draft (kept as PENDING_CUSTOM_CONFIRMATION until final ACCEPT)
        Map<String, Object> pendingCustom = Map.of(
                "source", "CUSTOM",
                "displayName", "Bulgarian Split Squat",
                "confirmationState", "PENDING_CUSTOM_CONFIRMATION"
        );
        PatchOutcome pendingCustomOutcome = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", pendingCustom),
                Map.of("optionId", "new-template", "sourceKind", "NEW_TEMPLATE", "time", "18:00")
        );
        assertTrue(pendingCustomOutcome.ready());
        @SuppressWarnings("unchecked")
        Map<String, Object> keptRef = (Map<String, Object>) pendingCustomOutcome.payload().get("resolvedExerciseRef");
        assertEquals("PENDING_CUSTOM_CONFIRMATION", keptRef.get("confirmationState"));

        // HUMAN_COACH student blocked from CURRENT_MONTH
        assertThrows(AiWorkflowException.class, () -> patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "HUMAN_COACH", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "current-month:2026-12", "sourceKind", "CURRENT_MONTH", "sourceMonth", "2026-12")
        ));
    }

    @Test
    void legacyUnmappableDaysAndCanonicalDatedRangeRulesAreEnforced() {
        UUID actorId = UUID.randomUUID();
        UUID legacyId = UUID.randomUUID();
        UUID emptyDatedId = UUID.randomUUID();
        UUID missingMetaId = UUID.randomUUID();
        UUID outOfRangeKeyId = UUID.randomUUID();
        UUID unclassifiedEmptyId = UUID.randomUUID();

        MonthlyPlannerReadPort planner = mock(MonthlyPlannerReadPort.class);

        PlannerDaySnapshot day29Content = new PlannerDaySnapshot(
                "Day 29", "18:00",
                List.of(new PlannerExerciseSnapshot("", "Plank", "3", "seconds", "60", "", "18:00", "CUSTOM", "e29", 0)),
                List.of()
        );
        PlannerDaySnapshot day30Content = new PlannerDaySnapshot(
                "Day 30", "18:00",
                List.of(),
                List.of(new PlannerMealSnapshot("Dinner", "Salmon", "19:00", "500", "m30", 0))
        );
        PlannerTemplateSnapshot legacyWith29And30 = new PlannerTemplateSnapshot(
                legacyId, "Legacy 30 Full", 1L,
                Map.of(
                        "1", new PlannerDaySnapshot("Day 1", "", List.of(), List.of()),
                        "29", day29Content,
                        "30", day30Content
                ),
                1, "LEGACY_30_DAY", null, null, null
        );
        PlannerTemplateSnapshot emptyDated = new PlannerTemplateSnapshot(
                emptyDatedId, "Empty 10-day", 1L, Map.of(),
                2, "DATED_RANGE", LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 20), "Asia/Ho_Chi_Minh"
        );
        PlannerTemplateSnapshot missingMetaDated = new PlannerTemplateSnapshot(
                missingMetaId, "Broken Dated", 1L,
                Map.of("2026-12-10", new PlannerDaySnapshot("D10", "", List.of(), List.of())),
                2, "DATED_RANGE", null, null, null
        );
        PlannerTemplateSnapshot outOfRangeKeyDated = new PlannerTemplateSnapshot(
                outOfRangeKeyId, "Out of range key", 1L,
                Map.of("2027-01-05", new PlannerDaySnapshot("Bad", "", List.of(), List.of())),
                2, "DATED_RANGE", LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), "Asia/Ho_Chi_Minh"
        );
        PlannerTemplateSnapshot unclassifiedEmpty = new PlannerTemplateSnapshot(
                unclassifiedEmptyId, "Unclassified Empty", 1L, Map.of()
        );

        when(planner.findOwnedTemplate(actorId, legacyId)).thenReturn(Optional.of(legacyWith29And30));
        when(planner.findOwnedTemplate(actorId, emptyDatedId)).thenReturn(Optional.of(emptyDated));
        when(planner.findOwnedTemplate(actorId, missingMetaId)).thenReturn(Optional.of(missingMetaDated));
        when(planner.findOwnedTemplate(actorId, outOfRangeKeyId)).thenReturn(Optional.of(outOfRangeKeyDated));
        when(planner.findOwnedTemplate(actorId, unclassifiedEmptyId)).thenReturn(Optional.of(unclassifiedEmpty));

        PlanDayPatchService patchService = new PlanDayPatchService(planner, null);
        Map<String, Object> customRef = Map.of(
                "source", "CUSTOM",
                "displayName", "Bulgarian Split Squat",
                "confirmationState", "USER_CONFIRMED_CUSTOM"
        );

        // 1. Legacy 29/30 with non-leap Feb 2026 -> NEEDS_INPUT (LEGACY_UNMAPPABLE_DAYS), lists 29 & 30
        PatchOutcome febNonLeap = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 2, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + legacyId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", legacyId.toString(), "sourceTemplateVersion", 1L,
                        "legacyAnchorMonth", "2026-02")
        );
        assertFalse(febNonLeap.ready());
        assertEquals("LEGACY_UNMAPPABLE_DAYS", febNonLeap.clarification().get("pendingReason"));
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> unmapNonLeap = (List<Map<String, Object>>) febNonLeap.clarification().get("unmappableDays");
        assertEquals(2, unmapNonLeap.size());

        // 2. Leap Feb 2028 -> day 29 maps, only day 30 is unmappable
        PatchOutcome febLeap = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2028, 2, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + legacyId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", legacyId.toString(), "sourceTemplateVersion", 1L,
                        "legacyAnchorMonth", "2028-02")
        );
        assertFalse(febLeap.ready());
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> unmapLeap = (List<Map<String, Object>>) febLeap.clarification().get("unmappableDays");
        assertEquals(1, unmapLeap.size());
        assertEquals(30, unmapLeap.getFirst().get("dayNumber"));

        // 3. Re-selecting 31-day month (2026-03) -> maps all 1..30 without data loss
        PatchOutcome marchFull = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 3, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + legacyId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", legacyId.toString(), "sourceTemplateVersion", 1L,
                        "legacyAnchorMonth", "2026-03", "time", "18:00")
        );
        assertTrue(marchFull.ready());
        @SuppressWarnings("unchecked")
        Map<String, Object> marchDays = (Map<String, Object>) marchFull.payload().get("days");
        assertTrue(marchDays.containsKey("2026-03-29"));
        assertTrue(marchDays.containsKey("2026-03-30"));

        // 4. Explicit DROP_UNMAPPABLE_DAYS -> drops 29/30 and records droppedLegacyDays in diff
        PatchOutcome explicitDrop = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 2, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + legacyId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", legacyId.toString(), "sourceTemplateVersion", 1L,
                        "legacyAnchorMonth", "2026-02", "unmappableDaysAction", "DROP_UNMAPPABLE_DAYS",
                        "time", "18:00")
        );
        assertTrue(explicitDrop.ready());
        @SuppressWarnings("unchecked")
        Map<String, Object> dropDiff = (Map<String, Object>) explicitDrop.payload().get("diff");
        assertEquals(List.of(29, 30), dropDiff.get("droppedLegacyDays"));

        // 5. Empty DATED_RANGE keeps full [startDate, endExclusive) = 10 days
        PatchOutcome emptyDatedOutcome = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 15),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + emptyDatedId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", emptyDatedId.toString(), "sourceTemplateVersion", 1L,
                        "time", "18:00")
        );
        assertTrue(emptyDatedOutcome.ready());
        @SuppressWarnings("unchecked")
        Map<String, Object> emptyDiff = (Map<String, Object>) emptyDatedOutcome.payload().get("diff");
        assertEquals(10L, emptyDiff.get("totalRangeDays"));

        // 6. DATED_RANGE missing startDate/endExclusive -> NEEDS_INPUT (never inferred from keys)
        PatchOutcome missingMetaOutcome = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + missingMetaId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", missingMetaId.toString(), "sourceTemplateVersion", 1L)
        );
        assertFalse(missingMetaOutcome.ready());
        assertEquals("DATED_TEMPLATE_METADATA_MISSING", missingMetaOutcome.clarification().get("pendingReason"));

        // 7. DATED_RANGE key outside [startDate, endExclusive) -> rejected
        assertThrows(AiWorkflowException.class, () -> patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + outOfRangeKeyId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", outOfRangeKeyId.toString(), "sourceTemplateVersion", 1L)
        ));

        // 8. Unclassified empty template -> NEEDS_INPUT (not faked as DATED_RANGE)
        PatchOutcome unclassifiedOutcome = patchService.applySourceSelectionAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 2,
                LocalDate.of(2026, 12, 10),
                Map.of("resolvedExerciseRef", customRef),
                Map.of("optionId", "template:" + unclassifiedEmptyId, "sourceKind", "TEMPLATE",
                        "sourceTemplateId", unclassifiedEmptyId.toString(), "sourceTemplateVersion", 1L)
        );
        assertFalse(unclassifiedOutcome.ready());
        assertEquals("DATED_TEMPLATE_NOT_SUPPORTED", unclassifiedOutcome.clarification().get("pendingReason"));
    }

    @Test
    void autoSelectSourceAndPatchBuildsCompleteProposalWithCustomAndParametersWithoutIntermediatePrompts() {
        UUID actorId = UUID.randomUUID();
        MonthlyPlannerReadPort planner = mock(MonthlyPlannerReadPort.class);
        // Empty current month -> falls back to NEW_TEMPLATE (never randomly picks a library template)
        when(planner.listOwnedTemplates(actorId)).thenReturn(List.of(
                new PlannerTemplateSnapshot(UUID.randomUUID(), "Random Template", 1L, Map.of())
        ));
        when(planner.readOwnedMonth(actorId, YearMonth.of(2026, 12)))
                .thenReturn(new PlannerMonthSnapshot("2026-12", 0L, Map.of(), false, null));

        PlanDayPatchService patchService = new PlanDayPatchService(planner, null);
        Map<String, Object> latPulldownCustom = Map.of(
                "source", "CUSTOM",
                "displayName", "Lat pulldown",
                "confirmationState", "PENDING_CUSTOM_CONFIRMATION"
        );
        AgentTimeContext tc = new AgentTimeContext(
                java.time.Instant.parse("2026-12-10T10:00:00Z"),
                "Asia/Ho_Chi_Minh",
                LocalDate.of(2026, 12, 10),
                "MONDAY",
                java.time.Instant.parse("2026-12-10T10:00:00Z")
        );

        PatchOutcome outcome = patchService.autoSelectSourceAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 1,
                LocalDate.of(2026, 12, 11), tc,
                Map.of("resolvedExerciseRef", latPulldownCustom),
                "Thêm bài này vào giáo án ngày mai"
        );
        assertTrue(outcome.ready());
        assertFalse(outcome.noOp());
        assertEquals("NEW_TEMPLATE", outcome.sourceVersions().get("sourceKind"));

        @SuppressWarnings("unchecked")
        Map<String, Object> refAfter = (Map<String, Object>) outcome.payload().get("resolvedExerciseRef");
        // Must NOT fake USER_CONFIRMED_CUSTOM before user final ACCEPT
        assertEquals("PENDING_CUSTOM_CONFIRMATION", refAfter.get("confirmationState"));

        @SuppressWarnings("unchecked")
        Map<String, Object> diff = (Map<String, Object>) outcome.payload().get("diff");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> added = (List<Map<String, Object>>) diff.get("addedExercises");
        assertEquals(1, added.size());
        Map<String, Object> item = added.getFirst();
        assertEquals("Lat pulldown", item.get("name"));
        assertEquals("CUSTOM", item.get("source"));
        assertEquals("3", item.get("sets"));
        assertEquals("reps", item.get("kind"));
        assertEquals("10", item.get("count"));
        // Never invent kg or fill 0 kg for unknown
        assertEquals("", item.get("load"));
        assertNotNull(item.get("loadGuidance"));
        assertTrue(String.valueOf(item.get("loadGuidance")).contains("RIR"));
        assertEquals("18:00", item.get("time"));
        assertNotNull(item.get("restSeconds"));
    }

    @Test
    void autoSelectSourceAndPatchUsesCurrentMonthAvoidsTimeConflictsAndPreservesUserParams() {
        UUID actorId = UUID.randomUUID();
        MonthlyPlannerReadPort planner = mock(MonthlyPlannerReadPort.class);
        PlannerDaySnapshot existingDay11 = new PlannerDaySnapshot(
                "Back Day", "",
                List.of(new PlannerExerciseSnapshot("", "Row", "3", "reps", "10", "30", "18:00", "CUSTOM", "ex-row", 0)),
                List.of(new PlannerMealSnapshot("Dinner", "Salmon", "18:30", "500", "m-1", 0))
        );
        PlannerDaySnapshot existingDay12 = new PlannerDaySnapshot(
                "Legs", "",
                List.of(new PlannerExerciseSnapshot("", "Lunge", "3", "reps", "12", "", "17:00", "CUSTOM", "ex-lunge", 0)),
                List.of()
        );
        when(planner.readOwnedMonth(actorId, YearMonth.of(2026, 12)))
                .thenReturn(new PlannerMonthSnapshot("2026-12", 4L, Map.of("11", existingDay11, "12", existingDay12), false, null));

        PlanDayPatchService patchService = new PlanDayPatchService(planner, null);
        Map<String, Object> customRef = Map.of(
                "source", "CUSTOM",
                "displayName", "Lat pulldown",
                "confirmationState", "PENDING_CUSTOM_CONFIRMATION"
        );

        // 1. Without user time, skips 18:00 (Row) and 18:30 (Dinner) -> picks 19:00
        PatchOutcome autoTimeOutcome = patchService.autoSelectSourceAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 1,
                LocalDate.of(2026, 12, 11), null,
                Map.of("resolvedExerciseRef", customRef),
                "Thêm bài này vào giáo án ngày mai"
        );
        assertTrue(autoTimeOutcome.ready());
        assertEquals("CURRENT_MONTH", autoTimeOutcome.sourceVersions().get("sourceKind"));
        @SuppressWarnings("unchecked")
        Map<String, Object> diff1 = (Map<String, Object>) autoTimeOutcome.payload().get("diff");
        @SuppressWarnings("unchecked")
        Map<String, Object> item1 = ((List<Map<String, Object>>) diff1.get("addedExercises")).getFirst();
        assertEquals("19:00", item1.get("time"));
        assertEquals(1, diff1.get("preservedExercisesOnTargetDay"));
        assertEquals(1, diff1.get("preservedMealsOnTargetDay"));
        assertEquals(1, diff1.get("preservedOtherDaysCount"));

        // 2. With user-specified params ("4 hiệp 12 lần 35kg lúc 19:30 nghỉ 90s"), preserves exact values
        PatchOutcome userParamsOutcome = patchService.autoSelectSourceAndPatch(
                actorId, UUID.randomUUID(), actorId, "SELF_DIRECTED", 1,
                LocalDate.of(2026, 12, 11), null,
                Map.of("resolvedExerciseRef", customRef),
                "Thêm Lat pulldown ngày mai lúc 19:30 4 hiệp 12 lần 35kg nghỉ 90s"
        );
        assertTrue(userParamsOutcome.ready());
        @SuppressWarnings("unchecked")
        Map<String, Object> diff2 = (Map<String, Object>) userParamsOutcome.payload().get("diff");
        @SuppressWarnings("unchecked")
        Map<String, Object> item2 = ((List<Map<String, Object>>) diff2.get("addedExercises")).getFirst();
        assertEquals("19:30", item2.get("time"));
        assertEquals("4", item2.get("sets"));
        assertEquals("reps", item2.get("kind"));
        assertEquals("12", item2.get("count"));
        assertEquals("35", item2.get("load"));
        assertEquals("kg", item2.get("loadUnit"));
        assertEquals(90, item2.get("restSeconds"));
    }
}
