package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PlanSwapTest {
    private final LocalDate date=LocalDate.of(2030,1,5);
    private final PlanPatch.Swap food=new PlanPatch.Swap("REPLACE_FOOD",date,"Cơm","Khoai lang","LUNCH",120,"GRAM");
    private final Map<String,Object> row=Map.of("foodNameQuery","Cơm","quantity",80,"basis","GRAM","computedNutrients",Map.of("kcal",200));

    private Map<String,Object> meals(List<?> rows) {
        return Map.of(date.toString(),Map.of("meals",List.of(Map.of("mealSlot","LUNCH","items",rows))));
    }

    @Test void foodChangeKeepsSourceAndDropsOldNutrients() {
        var source=meals(List.of(row));
        var patch=PlanPatch.replace(Map.of(),source,food,n->fail());
        assertEquals(meals(List.of(Map.of("foodNameQuery","Khoai lang","quantity",120,"basis","GRAM"))),patch.food());
        assertEquals(meals(List.of(row)),source);
        assertFalse(patch.trainingChanged());
    }

    @Test void ambiguousAndMissingSourcesAreRejected() {
        for (var rows:List.of(List.of(row,row),List.of()))
            assertThrows(PlanPatch.Invalid.class,()->PlanPatch.replace(Map.of(),meals(rows),food,n->fail()));
    }

    @Test void catalogMustApproveTheTarget() {
        Map<String,Object> schedule=Map.of(date.toString(),Map.of("exercises",List.of(Map.of("source","CATALOG","displayName","Squat","load",20))));
        var swap=new PlanPatch.Swap("REPLACE_EXERCISE",date,"Squat","Lunge",null,null,null);
        assertThrows(PlanPatch.Invalid.class,()->PlanPatch.replace(schedule,Map.of(),swap,n->null));
        var approved=new PlanRangeGenerationService.CandidateTarget("",UUID.randomUUID(),UUID.randomUUID(),"Lunge","Lunge");
        var change=PlanPatch.replace(schedule,Map.of(),swap,n->approved);
        assertTrue(change.days().toString().contains(approved.catalogExerciseId().toString()));
        assertFalse(change.days().toString().contains("load"));
        assertFalse(change.mealsChanged());
    }
}
