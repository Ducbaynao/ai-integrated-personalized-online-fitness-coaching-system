package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.common.exception.ExerciseNotFoundException;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService.ConfirmationState;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService.ExerciseMatchResult;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService.MatchMethod;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseCatalogMatcherService.MatchStatus;
import com.fitnesscoaching.platform.modules.ai.application.service.ExerciseRecognitionContextService.RecognitionSummary;
import com.fitnesscoaching.platform.modules.exercise.application.model.ExerciseCatalogPage;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogQuery;
import com.fitnesscoaching.platform.modules.exercise.application.port.in.ExerciseCatalogUseCase;
import com.fitnesscoaching.platform.modules.exercise.domain.CatalogOption;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogDetail;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseCatalogItem;
import com.fitnesscoaching.platform.modules.exercise.domain.ExerciseVariation;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class ExerciseCatalogMatcherServiceTest {

    private static ExerciseCatalogItem item(UUID id, String code, String name, int variationCount) {
        return new ExerciseCatalogItem(
                id, code, name, new CatalogOption("STRENGTH", "Strength"),
                null, "INTERMEDIATE", "SQUAT", false,
                List.of(), List.of(), List.of(), variationCount, false
        );
    }

    private static ExerciseCatalogDetail detail(UUID id, String code, String name, List<ExerciseVariation> variations) {
        return new ExerciseCatalogDetail(
                id, code, name, new CatalogOption("STRENGTH", "Strength"),
                null, null, "INTERMEDIATE", "SQUAT", false,
                variations, List.of(), List.of(), false
        );
    }

    private static ExerciseVariation variation(UUID id, String code, String name, boolean isDefault) {
        return new ExerciseVariation(id, code, name, null, null, "INTERMEDIATE", isDefault, List.of(), List.of(), List.of());
    }

    @Test
    void exactNameAndControlledAliasMatchCatalogWithoutAutoSelectingBetweenMultipleVariations() {
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        UUID rdlId = UUID.randomUUID();
        UUID rdlVarId = UUID.randomUUID();
        UUID squatId = UUID.randomUUID();
        UUID squatBbId = UUID.randomUUID();
        UUID squatDbId = UUID.randomUUID();

        when(catalog.search(any(ExerciseCatalogQuery.class))).thenAnswer(inv -> {
            ExerciseCatalogQuery q = inv.getArgument(0);
            String term = q.query().toLowerCase();
            if (term.contains("romanian")) {
                return new ExerciseCatalogPage(List.of(item(rdlId, "ROMANIAN_DEADLIFT", "Romanian Deadlift", 1)), 0, 20, 1, 1);
            }
            if (term.contains("squat")) {
                return new ExerciseCatalogPage(List.of(item(squatId, "SQUAT", "Squat", 2)), 0, 20, 1, 1);
            }
            return new ExerciseCatalogPage(List.of(), 0, 20, 0, 0);
        });
        when(catalog.getDetail(rdlId)).thenReturn(detail(
                rdlId, "ROMANIAN_DEADLIFT", "Romanian Deadlift",
                List.of(variation(rdlVarId, "RDL_BB", "Barbell Romanian Deadlift", true))
        ));
        when(catalog.getDetail(squatId)).thenReturn(detail(
                squatId, "SQUAT", "Squat",
                List.of(
                        variation(squatBbId, "SQUAT_BB", "Barbell Back Squat", true),
                        variation(squatDbId, "SQUAT_DB", "Dumbbell Squat", false)
                )
        ));

        ExerciseCatalogMatcherService matcher = new ExerciseCatalogMatcherService(catalog);

        // Controlled alias "rdl" -> "Romanian Deadlift" (single variation -> MATCHED)
        ExerciseMatchResult aliasRes = matcher.matchByQuery("RDL", null, null);
        assertEquals(MatchStatus.MATCHED, aliasRes.status());
        assertEquals(MatchMethod.CONTROLLED_ALIAS, aliasRes.matchMethod());
        assertNotNull(aliasRes.resolvedExerciseRef());
        assertEquals("CATALOG", aliasRes.resolvedExerciseRef().source());
        assertEquals(rdlId, aliasRes.resolvedExerciseRef().catalogExerciseId());
        assertEquals(rdlVarId, aliasRes.resolvedExerciseRef().catalogVariationId());

        // Multiple variations on "Squat" -> AMBIGUOUS (must NOT auto-pick defaultVariation)
        ExerciseMatchResult multiVar = matcher.matchByQuery("Squat", null, null);
        assertEquals(MatchStatus.AMBIGUOUS, multiVar.status());
        assertNull(multiVar.resolvedExerciseRef());
        assertEquals(3, multiVar.candidates().size()); // 2 catalog variations + 1 CUSTOM fallback
    }

    @Test
    void bulgarianSplitSquatNeverCollapsesToBaseSquatAndUnmatchedProposesPendingCustom() {
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        UUID squatId = UUID.randomUUID();
        when(catalog.search(any(ExerciseCatalogQuery.class)))
                .thenReturn(new ExerciseCatalogPage(List.of(item(squatId, "SQUAT", "Squat", 0)), 0, 20, 1, 1));
        when(catalog.getDetail(squatId))
                .thenReturn(detail(squatId, "SQUAT", "Squat", List.of()));

        ExerciseCatalogMatcherService matcher = new ExerciseCatalogMatcherService(catalog);
        ExerciseMatchResult res = matcher.matchByQuery("Bulgarian Split Squat", null, null);

        assertEquals(MatchStatus.UNMATCHED, res.status());
        assertNull(res.resolvedExerciseRef());
        assertNotNull(res.proposedCustomRef());
        assertEquals("CUSTOM", res.proposedCustomRef().source());
        assertNull(res.proposedCustomRef().catalogExerciseId());
        assertNull(res.proposedCustomRef().catalogVariationId());
        assertEquals(ConfirmationState.PENDING_CUSTOM_CONFIRMATION, res.proposedCustomRef().confirmationState());
    }

    @Test
    void askAndOutOfScopeNeverBecomeCustomAndCatalogErrorIsDistinctFromUnmatched() {
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        ExerciseCatalogMatcherService matcher = new ExerciseCatalogMatcherService(catalog);

        RecognitionSummary askRec = new RecognitionSummary(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "a".repeat(64),
                "ASK", null, "Blurry photo", "Occluded", "Heavy occlusion", null,
                "PROVIDER", null, "gpt-4.1-mini", "p1", "s1", false, Instant.now()
        );
        ExerciseMatchResult askRes = matcher.matchFromRecognition(askRec);
        assertEquals(MatchStatus.NEEDS_INPUT, askRes.status());
        assertNull(askRes.resolvedExerciseRef());
        assertNull(askRes.proposedCustomRef());

        RecognitionSummary oosRec = new RecognitionSummary(
                UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), "b".repeat(64),
                "OUT_OF_SCOPE", null, "Food plate", "Not an exercise", null, "Meal image",
                "PROVIDER", null, "gpt-4.1-mini", "p1", "s1", false, Instant.now()
        );
        ExerciseMatchResult oosRes = matcher.matchFromRecognition(oosRec);
        assertEquals(MatchStatus.NEEDS_INPUT, oosRes.status());
        assertNull(oosRes.proposedCustomRef());

        when(catalog.search(any())).thenThrow(new IllegalStateException("DB connection down"));
        ExerciseMatchResult errRes = matcher.matchByQuery("Plank", null, null);
        assertEquals(MatchStatus.ERROR, errRes.status());
        assertEquals("WF_CATALOG_UNAVAILABLE", errRes.reasonCode());
        assertNull(errRes.proposedCustomRef());
    }

    @Test
    void explicitVariationMismatchAndRevalidationUnavailableAreRejected() {
        ExerciseCatalogUseCase catalog = mock(ExerciseCatalogUseCase.class);
        UUID exId = UUID.randomUUID();
        UUID validVarId = UUID.randomUUID();
        UUID wrongVarId = UUID.randomUUID();
        when(catalog.getDetail(exId)).thenReturn(detail(
                exId, "PLANK", "Plank",
                List.of(variation(validVarId, "PLANK_FOREARM", "Forearm Plank", true))
        ));

        ExerciseCatalogMatcherService matcher = new ExerciseCatalogMatcherService(catalog);

        ExerciseMatchResult badVar = matcher.matchByQuery("Plank", exId, wrongVarId);
        assertEquals(MatchStatus.NEEDS_INPUT, badVar.status());
        assertEquals("WF_VALIDATION_FAILED", badVar.reasonCode());

        assertThrows(AiWorkflowException.class,
                () -> matcher.revalidateAndBuildCatalogReference(exId, wrongVarId, null, null, null));

        UUID missingExId = UUID.randomUUID();
        when(catalog.getDetail(missingExId)).thenThrow(new ExerciseNotFoundException("Not found"));
        assertThrows(AiWorkflowException.class,
                () -> matcher.revalidateAndBuildCatalogReference(missingExId, null, null, null, null));
    }
}
