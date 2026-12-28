package com.fitnesscoaching.platform.modules.ai.application.service;

import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class ExerciseEditTest {
    static final String KEY="2026-12-25";
    static final String MESSAGE="hãy thêm bài nhảy dây vào 10 giờ ngày thứ 6";
    static final Map<String,Object> PREFS=Map.of("preferredSessionMinutes",60,"noLimitations",true);
    static Map<String,Object> fixture() {
        List<Map<String,Object>> items=new ArrayList<>();
        var times=List.of("06:00","06:14","06:20","06:26","06:33","06:39");
        for (int i=0;i<6;i++)
            items.add(Map.of("sessionId","range-"+KEY,"displayName","Exercise "+i,"time",times.get(i),
                    "sets",3,"count",i==2?15:12,"restSeconds",i==2?90:105,"kind","REPS",
                    "sequenceNumber",i+1,"notes",i==0?"Trước bài đầu, khởi động":i==5?"Sau bài cuối, thả lỏng":""));
        return Map.of(KEY,Map.of("exercises",items,"estimatedDurationMinutes",50));
    }

    static PlanPatch.Op op(String time) {
        return new PlanPatch.Op("ADD_SESSION",LocalDate.parse(KEY),time,null,null,null,"nhảy dây",null);
    }

    @Test void secondExerciseOnReplacementSessionKeepsStartTime() {
        org.junit.jupiter.api.Assumptions.assumeTrue(ExerciseTaskV33.v35());
        var day=Map.<String,Object>of(KEY,PlanPatch.workoutSkip(KEY));
        var add=new PlanPatch.Op("ADD_EXERCISE",LocalDate.parse(KEY),null,null,null,null,"Jump Rope",1,null,null,null);
        var first=ExerciseEdit.apply(day,Map.of(),add,MESSAGE,PREFS,n->null,"10:00",true);
        var next=new PlanPatch.Op("ADD_EXERCISE",LocalDate.parse(KEY),null,null,null,null,"Pull Up",1,null,1,"REPS");
        var second=ExerciseEdit.apply(first.days(),Map.of(),next,MESSAGE,PREFS,n->null,null,true);
        var rows=(List<?>)PlanPatch.map(second.days().get(KEY)).get("exercises");
        assertEquals(2,rows.size());
        assertEquals("10:00",PlanPatch.map(rows.getFirst()).get("time"));
        assertEquals("10:01",PlanPatch.map(rows.getLast()).get("time"));
    }

    @Test void targetedSessionRoundTrip() {
        org.junit.jupiter.api.Assumptions.assumeTrue(ExerciseTaskV33.v35());
        var original=fixture();
        var separate=ExerciseEdit.apply(original,Map.of(),op("10:00"),MESSAGE,PREFS,n->null);
        var target=new PlanPatch.Op("ADD_TO_SESSION",LocalDate.parse(KEY),"10:00",null,null,null,"Pull Up",1,null,1,"REPS");
        var both=ExerciseEdit.apply(separate.days(),Map.of(),target,MESSAGE,PREFS,n->null,null,true);
        var rows=(List<?>)PlanPatch.map(both.days().get(KEY)).get("exercises");
        assertEquals("10:01",PlanPatch.map(rows.getLast()).get("time"));
        var cancel=new PlanPatch.Op("CANCEL_SESSION",LocalDate.parse(KEY),"10:00",null,null,null);
        var result=ExerciseEdit.cancelSession(both.days(),Map.of(),cancel);
        assertEquals(PlanPatch.map(original.get(KEY)).get("exercises"),PlanPatch.map(result.days().get(KEY)).get("exercises"));
        PlanPatch.verifyDelta(List.of(cancel),both.days(),Map.of(),result.days(),Map.of());
        assertThrows(PlanPatch.Invalid.class,()->PlanPatch.verifyDelta(List.of(cancel),both.days(),Map.of(),both.days(),Map.of()));
        assertThrows(PlanPatch.Invalid.class,()->ExerciseEdit.cancelSession(result.days(),Map.of(),cancel));
    }

    @Test void addSeparateSession() {
        var original=fixture();
        var result=ExerciseEdit.apply(original,Map.of(),op("10:00"),MESSAGE,PREFS,n->null);
        var day=PlanPatch.map(result.days().get(KEY));
        var rows=(List<?>)day.get("exercises");
        assertEquals(7,rows.size());
        assertEquals(PlanPatch.map(original.get(KEY)).get("exercises"),rows.subList(0,6));
        var rope=PlanPatch.map(rows.getLast());
        assertEquals("10:00",rope.get("time"));
        assertEquals("Nhảy dây",rope.get("displayName"));
        assertEquals("CUSTOM",rope.get("source"));
        assertEquals(List.of("JUMP_ROPE"),rope.get("equipment"));
        assertEquals("BEGINNER",rope.get("difficulty"));
        assertFalse(rope.containsKey("catalogExerciseId"));
        assertNotEquals("range-"+KEY,rope.get("sessionId"));
        assertThrows(PlanPatch.Invalid.class,()->ExerciseEdit.apply(result.days(),Map.of(),op("10:00"),MESSAGE,PREFS,n->null));
    }

    @Test void rejectsConflictAndWrongEvidence() {
        for(String msg: List.of(MESSAGE.replace("10","06"),MESSAGE.replace("6","5"),"đừng "+MESSAGE))
            assertThrows(PlanPatch.Invalid.class,()->ExerciseEdit.apply(fixture(),Map.of(),
                    op(msg.contains("06 giờ")?"06:00":"10:00"),msg,PREFS,n->null));
    }
}
