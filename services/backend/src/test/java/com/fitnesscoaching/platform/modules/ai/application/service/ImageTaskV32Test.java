package com.fitnesscoaching.platform.modules.ai.application.service;

import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class ImageTaskV32Test {
    private static final String DAY="2026-12-26";

    @Test void replaySaturday() {
        assumeTrue(EntityMemoryV30.v32());
        var items=new ArrayList<Map<String,Object>>();
        var names=List.of("Dumbbell Reverse Lunge","Dumbbell Romanian Deadlift","Cable Chest Press",
                "Cable Lat Pulldown","Dumbbell Floor Press","Cable Row");
        var count=List.of(12,15,15,15,10,12);
        var rest=List.of(105,90,90,90,120,105);
        var clocks=List.of("08:00","08:14","08:20","08:26","08:33","08:39");
        for(int i=0;i<6;i++) items.add(Map.of("sessionId","main","displayName",names.get(i),
                "sets",3,"time",clocks.get(i),"count",count.get(i),"restSeconds",rest.get(i),
                "kind","REPS","sequenceNumber",i+1,"notes",i==0?"Trước bài đầu":""));
        Map<String,Object> days=Map.of(DAY, Map.of("estimatedDurationMinutes",50,"exercises",items));
        var lat=EntityMemoryV30.name("kéo xô ngồi");
        assertEquals("Cable Lat Pulldown",lat);
        assertTrue(EntityMemoryV30.titles(days,"exercises","displayName").get(DAY).contains(lat));
        var squat=EntityMemoryV30.name("squat");
        assertEquals("Air Squat",squat);
        var question=EntityMemoryV30.question(7,"T10",squat,LocalDate.parse(DAY));
        assertFalse(question.contains("T10"));
        assertTrue(question.contains(DAY));
        var op=new PlanPatch.Op("ADD_EXERCISE",LocalDate.parse(DAY),null,null,null,null,squat,1,null,null,null);
        var edited=ExerciseEdit.apply(days,Map.of(),op,"Tôi đồng ý",ExerciseEditTest.PREFS,
                n->new PlanRangeGenerationService.CandidateTarget("test",UUID.randomUUID(),UUID.randomUUID(),n,n),null,true);
        assertEquals(6,items.size());
        var after=EntityMemoryV30.titles(edited.days(),"exercises","displayName").get(DAY);
        assertEquals(7,after.size());
        assertEquals(1,Collections.frequency(after,"Air Squat"));
    }
}
