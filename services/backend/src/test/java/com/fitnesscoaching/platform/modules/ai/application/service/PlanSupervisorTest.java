package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.*;

class PlanSupervisorTest {
    @Test void remembersOnlyExplicitOptInAndCurrentRequestsWin() {
        var prefs = PlanPreferenceMemory.parse("Ghi nhớ cho lần sau, mình tập 4 buổi/tuần, mỗi buổi 45 phút");
        assertNotNull(prefs);
        assertEquals(45,prefs.minutes());
        assertEquals(4,prefs.sessions());
        var mixed = prefs.supply(Map.of("preferredDaysPerWeek", 2));
        assertEquals(2,mixed.get("preferredDaysPerWeek"));
        assertEquals(45,mixed.get("preferredSessionMinutes"));
        assertFalse(prefs.supply(Map.of("unavailableWeekdays",List.of("MONDAY"))).containsKey("preferredDaysPerWeek"));
        assertEquals(PlanPreferenceMemory.FORGET,PlanPreferenceMemory.parse("Quên sở thích tập"));
    }

    @ParameterizedTest @ValueSource(strings={"4 buổi/tuần, 45 phút","Ghi nhớ 7 buổi/tuần, 181 phút",
            "Ghi nhớ cho lần sau 3 buổi/tuần, 45 phút và tôi bị đau lưng", "Ghi nhớ chỉ số của học viên",
            "không ghi nhớ 4 buổi/tuần, mỗi buổi 45 phút", "Giả sử ghi nhớ 3 buổi/tuần, 45 phút",
            "Ghi nhớ 8 buổi/tuần, 30 phút", "Ghi nhớ 1 buổi/tuần, 5 phút"})
    void neverStoresUnrequestedPreferences(String text) {
        assertNull(PlanPreferenceMemory.parse(text));
    }

    @ParameterizedTest @ValueSource(strings={"đổi lại đi, tôi k tập thứ 2 đâu","chỉ không tập thứ hai thôi","nghỉ thứ hai"})
    void exclusionIsBoundToExistingSevenDayWeek(String input) {
        var reply = new PlanReply(new PlanTime(null,null,null,Map.of(),null),
                Map.of("unavailableWeekdays",List.of("MONDAY")),null,false,false);
        assertEquals(6,PlanSupervisor.resolveExclusion(input,Map.of("preferredDaysPerWeek",7),reply)
                .values().get("preferredDaysPerWeek"));
        assertSame(reply,PlanSupervisor.resolveExclusion(input,Map.of("preferredDaysPerWeek",3),reply));
        assertSame(reply,PlanSupervisor.resolveExclusion(input+"?",Map.of("preferredDaysPerWeek",7),reply));
        assertSame(reply,PlanSupervisor.resolveExclusion("nếu "+input,Map.of("preferredDaysPerWeek",7),reply));
    }

    @Test void parallelTasksShareOneDeadlineAndFiniteBudget() {
        var parent = new WorkflowRouterModels.WorkflowOperationBudget(5,1,8,1,8000,System.nanoTime());
        parent.recordModelUsage(1,0,0,0,1,0,50,100,150);
        var latch = new CountDownLatch(2);
        var pair = PlanSupervisor.run(parent, w -> {
            assertEquals(1,w.remainingRetries());
            assertEquals(1200,w.outputAllowance(2500));
            meet(latch);
            w.recordModelUsage(1,0,0,0,2,1,200,420,620);
            return "workout";
        }, m -> {
            assertEquals(0,m.remainingRetries());
            assertEquals(1200,m.outputAllowance(2500));
            meet(latch);
            m.recordModelUsage(1,0,0,0,1,0,170,400,570);
            return "meal";
        });
        assertEquals("workout",pair.workout());
        assertEquals("meal",pair.meals());
        assertEquals(3,parent.usedModelCalls());
        assertEquals(4,parent.providerAttempts());
        assertEquals(0,parent.remainingRetries());
        assertEquals(920,parent.outputTokens());
    }

    private static void meet(CountDownLatch latch) {
        latch.countDown();
        try { assertTrue(latch.await(3, TimeUnit.SECONDS)); }
        catch (InterruptedException e) { throw new AssertionError(e); }
    }

    @Test void transientFailurePreservesSiblingButDeniedAccessStopsTheOperation() {
        var first = new WorkflowRouterModels.WorkflowOperationBudget(3,0,0,1,8000,System.nanoTime());
        var pair = PlanSupervisor.run(first,b->"workout",b->{throw new org.springframework.web.client.ResourceAccessException("timeout");},
                "retry-workout","retry-food");
        assertEquals("workout",pair.workout());
        assertEquals("retry-food",pair.meals());
        var second = new WorkflowRouterModels.WorkflowOperationBudget(3,0,0,1,8000,System.nanoTime());
        assertThrows(SecurityException.class,()->PlanSupervisor.run(second,b->"workout",b->{throw new SecurityException();},
                "retry-workout","retry-food"));
    }

    @Test void noParallelBudgetOnMissingUsage() {
        var b = new WorkflowRouterModels.WorkflowOperationBudget(3,0,0,1,8000,System.nanoTime());
        b.recordModelUsage(1,0,0,0,1,0,null,null,null);
        assertThrows(IllegalStateException.class,()->b.branch(true));
    }

    @Test void dependentOrRestrictedTasksMustWait() {
        var p = new HashMap<String,Object>(Map.of("noLimitations",true,"noAllergiesReported",true,
                "temporaryGoal","MUSCLE_GAIN","preferredDaysPerWeek",3));
        assertTrue(PlanSupervisor.independent(p,19));
        for(String key:List.of("foodRestrictions","allergies","limitations")) {
            p.put(key,List.of("x"));
            assertFalse(PlanSupervisor.independent(p,19));
            p.remove(key);
        }
        p.remove("noAllergiesReported");
        assertFalse(PlanSupervisor.independent(p,19));
    }
}
