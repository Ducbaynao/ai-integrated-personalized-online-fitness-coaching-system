package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ExecutionTraceV8Test {
    @Test void partialAndUnverifiedResultsAreNotSuccess() {
        var trace = new ExecutionTraceV8("SERIAL");
        assertFalse(trace.allowsParallel());
        trace.review(Map.of("mealDays",7,"unverified",true),"BOTH",7,false,true);
        var steps = trace.appendTo(List.of());
        assertEquals("FAIL", steps.getFirst().get("status"));
        assertEquals("UNKNOWN", steps.get(1).get("status"));
        assertEquals("FAIL", steps.getLast().get("status"));
        assertEquals(3,steps.getLast().get("step"));
        assertTrue(trace.annotate("test").contains("chưa khớp"));
    }

    @Test void joinAndCheckWithoutRawData() {
        var trace = new ExecutionTraceV8("INDEPENDENT");
        assertTrue(trace.allowsParallel());
        var child = trace.branch();
        child.model("MEALS","not a model id","test",1,120,45,300,"PROPOSED");
        trace.join(child);
        trace.review(Map.of("mealDays",7,"unverified",false),"MEALS",7,false,true);
        var steps = trace.appendTo(List.of());
        assertEquals("UNKNOWN", steps.getFirst().get("model"));
        assertEquals("PASS",steps.getLast().get("status"));
        assertThrows(IllegalArgumentException.class, () -> new ExecutionTraceV8("APPLY"));
    }

    @Test void v14KeepsBranchRecoveryAndDoesNotRecordFreeText() {
        var trace = new ExecutionTraceV8("INDEPENDENT",14);
        var worker = trace.branch();
        worker.recovery("MEALS",1,"private message",true);
        trace.join(worker);
        var row = trace.appendTo(List.of()).getFirst();
        assertEquals(14,row.get("version"));
        assertEquals("PASS",row.get("status"));
        assertEquals("UNKNOWN",row.get("stopReason"));
        assertEquals(1,row.get("retryCount"));
    }

    @Test void incompleteTimingEvidenceIsUnknown() {
        var trace = new ExecutionTraceV8("WORKOUT");
        trace.review(Map.of("actualWorkouts",3,"timedWorkouts",2,"minMinutes",50,
                "maxMinutes",60,"requestedMinutes",60),"WORKOUT",7,true,false);
        assertEquals("UNKNOWN",trace.appendTo(List.of()).getLast().get("status"));
    }
}
