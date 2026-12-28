package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowDraftView;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.PlanRangeValidationReport;
import com.fitnesscoaching.platform.modules.ai.domain.PlanRangeValidationModels.ValidationOutcomeStatus;
import com.fitnesscoaching.platform.modules.ai.domain.WorkflowRangeContextModels.WorkflowRangeContextEnvelope;
import java.time.LocalDate;
import java.time.Clock;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.PlatformTransactionManager;
import tools.jackson.databind.ObjectMapper;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PlanRevisionTest {
    private final LocalDate start = LocalDate.of(2026,12,23);
    private final AgentResolvedPeriod period = new AgentResolvedPeriod(AgentResolvedPeriod.Status.RESOLVED,
            start, start.plusDays(19), start.plusDays(18), 19, false, "", "TEST", null, null, List.of());
    private final Map<String,Object> original = Map.of("preferredDaysPerWeek",7, "preferredSessionMinutes",45);
    private final Map<String,Object> requested = Map.of("preferredDaysPerWeek",6, "preferredSessionMinutes",45,
            "unavailableWeekdays",List.of("MONDAY"));
    private final Map<String,Object> diet = Map.of("allergyStatus","DECLARED","allergies",List.of("peanut"),
            "dietaryPreferences",List.of("Tăng cơ"));
    private final Map<String,Object> sources = Map.of("coachingPeriodId","period","measurementWatermark","known");
    private final Map<String,Object> meals = Map.of("validatedRevision",2, "validationStatus","UNVERIFIED",
            "mealPlanValidationPending",false,"dietaryProfile",diet,"days",days("meals"));

    private Map<String,Object> days(String field) {
        var days = new LinkedHashMap<String,Object>();
        start.datesUntil(period.endExclusive()).map(LocalDate::toString).forEach(date ->
                days.put(date, Map.of("date", date, field,List.of(Map.of("items",List.of("item"),"itemId",date)))));
        return days;
    }

    private WorkflowDraftView view(int revision) {
        var view = mock(WorkflowDraftView.class);
        when(view.revision()).thenReturn(revision);
        when(view.resolvedPeriod()).thenReturn(period);
        when(view.payload()).thenReturn(new LinkedHashMap<>(Map.of("preferences",original,
                "days",days("exercises"),"validationStatus","PASSED","validatedRevision",2,
                "combinedRequested",true,"nutritionPlan",meals)));
        when(view.sourceVersions()).thenReturn(Map.of("nutritionSources",sources));
        return view;
    }

    @Test void scheduleClarificationKeepsMealSourcesAndAllergyAcrossRevisionGap() {
        var base = view(2);
        var current = view(3);
        when(current.sourceVersions()).thenReturn(Map.of());
        var keep = PlanRevision.meals(current,base,period,Map.of("preferredDaysPerWeek",6));
        assertNotNull(keep);
        var payload = new HashMap<String,Object>();
        var versions = new HashMap<String,Object>();
        keep.copyTo(payload,versions,4);
        var menu = (Map<?,?>)payload.get("nutritionPlan");
        assertSame(meals.get("days"), menu.get("days"));
        assertEquals(diet,menu.get("dietaryProfile"));
        assertEquals(4,menu.get("validatedRevision"));
        assertEquals(2,meals.get("validatedRevision"));
        assertEquals(sources,versions.get("nutritionSources"));
        var preferences = PlanRevision.withDiet(current.payload(),requested);
        assertEquals(List.of("peanut"),preferences.get("allergies"));
        assertEquals(List.of("Tăng cơ"),preferences.get("dietaryPreferences"));
    }

    @Test void nutritionCannotBeReboundAfterEditSourceChangeOrMissingCoverage() {
        var base = view(2);
        var current = view(3);
        assertNull(PlanRevision.meals(current,base,period,Map.of("allergies",List.of("egg"))));
        assertNull(PlanRevision.meals(current,base,period,Map.of("temporaryGoal","WEIGHT_LOSS")));
        var menu = new LinkedHashMap<>(meals);
        current.payload().put("nutritionPlan",menu);
        menu.put("mealPlanValidationPending",true);
        assertNull(PlanRevision.meals(current,base,period,Map.of()));
        menu.put("mealPlanValidationPending",false);
        menu.put("days",Map.of());
        assertNull(PlanRevision.meals(current,base,period,Map.of()));
        current.payload().put("nutritionPlan",meals);
        when(current.sourceVersions()).thenReturn(Map.of("nutritionSources",Map.of("coachingPeriodId","other")));
        assertNull(PlanRevision.meals(current,base,period,Map.of()));
    }

    @Test void exclusionChangesOnlyMondaysIncludingPartialFinalWeek() {
        var base = view(2);
        var current = view(3);
        var result = PlanRevision.restDays(current,base,period,requested);
        assertNotNull(result);
        var prior = (Map<?,?>)current.payload().get("days");
        assertEquals(19,result.size());
        for (String day : result.keySet()) {
            if (LocalDate.parse(day).getDayOfWeek() == java.time.DayOfWeek.MONDAY) {
                var rest = (Map<?,?>)result.get(day);
                assertEquals(true,rest.get("isRestDay"));
                assertEquals(List.of(),rest.get("exercises"));
                assertFalse(((List<?>)((Map<?,?>)prior.get(day)).get("exercises")).isEmpty());
            } else assertSame(prior.get(day),result.get(day));
        }
        assertTrue(PlanSchedule.valid(result,requested));
    }

    @Test void checksNutritionSourceVersionsWithoutNarrowIntegerFalsePositives() {
        assertTrue(PlanRevision.sameSources(Map.of("version",1L),Map.of("version",1)));
        assertFalse(PlanRevision.sameSources(Map.of("version",1L),Map.of("version",2)));
        assertFalse(PlanRevision.sameSources(sources,Map.of("coachingPeriodId","period")));
        assertFalse(PlanRevision.sameSources(sources,Map.of("coachingPeriodId","different","measurementWatermark","known")));
    }

    @Test @SuppressWarnings("unchecked")
    void deterministicRevisionRunsDomainValidationWithoutModelAndFailsClosedOnBlock() {
        var view = view(2);
        view.payload().put("generationProvider","original-provider");
        var changed = PlanRevision.restDays(view,view,period,requested);
        var context = mock(WorkflowRangeContextEnvelope.class);
        var validator = mock(PlanRangeDomainValidator.class);
        ObjectProvider<PlanRangeDomainValidator> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(validator);
        var commands = new AiWorkflowCommandService(mock(JdbcTemplate.class),mock(PlatformTransactionManager.class),
                new ObjectMapper(),Clock.systemUTC(),mock(AiWorkflowDraftService.class),null,List.of());
        ReflectionTestUtils.setField(commands,"planRangeValidatorProvider",provider);
        var report = mock(PlanRangeValidationReport.class);
        var payload = view.payload();
        var versions = view.sourceVersions();
        when(validator.validate(eq(context),same(changed),anyList(),same(payload),eq(versions)))
                .thenReturn(report);
        when(report.status()).thenReturn(ValidationOutcomeStatus.PASSED);
        when(report.passed()).thenReturn(true);
        var outcome = commands.validateRestDays(view,context,changed);
        assertEquals("GENERATED",outcome.status());
        assertEquals("original-provider",outcome.providerSource());
        assertSame(changed,outcome.daysByIsoDate());
        assertSame(report,outcome.validationReport());
        assertEquals(0,outcome.modelCalls());
        when(report.status()).thenReturn(ValidationOutcomeStatus.BLOCKED);
        when(report.passed()).thenReturn(false);
        var blocked = commands.validateRestDays(view,context,changed);
        assertEquals("VALIDATION_FAILED",blocked.status());
        assertEquals(0,blocked.modelCalls());
        assertTrue(blocked.daysByIsoDate().isEmpty());
    }

    @Test void exclusionRequiresUnchangedWorkoutAndSingleExplicitWeekday() {
        var base = view(2);
        var current = view(3);
        assertNull(PlanRevision.restDays(current,base,period,original));
        var other = new LinkedHashMap<>(requested);
        other.put("unavailableWeekdays",List.of("MONDAY","TUESDAY"));
        assertNull(PlanRevision.restDays(current,base,period,other));
        other.putAll(requested);
        other.put("preferredSessionMinutes",30);
        assertNull(PlanRevision.restDays(current,base,period,other));
        current.payload().put("days",Map.of());
        assertNull(PlanRevision.restDays(current,base,period,requested));
    }
}
