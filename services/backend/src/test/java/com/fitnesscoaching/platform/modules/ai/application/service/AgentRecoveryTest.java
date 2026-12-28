package com.fitnesscoaching.platform.modules.ai.application.service;

import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;

class AgentRecoveryTest {
    @Test void repeatedInvalidStopsUnlessUserChangesInput() {
        String code = "WF_PROVIDER_INVALID_OUTPUT";
        var one = AgentRecovery.failure(Map.of(),7,code,false);
        assertThat(one.get("stopped")).isEqualTo(false);
        var two = AgentRecovery.failure(one,8,code,false);
        assertThat(two.get("stopped")).isEqualTo(true);
        var changed = AgentRecovery.failure(two,9,code,true);
        assertThat(changed.get("attempts")).isEqualTo(1);
    }
    @Test void transientHasHardLimitAndNoSafetyBypass() {
        var one = AgentRecovery.failure(Map.of(),4,"WF_PROVIDER_TIMEOUT",false);
        var two = AgentRecovery.failure(one,5,"WF_PROVIDER_ERROR",false);
        var three = AgentRecovery.failure(two,6,"WF_PROVIDER_TIMEOUT",false);
        assertThat(two.get("stopped")).isEqualTo(false);
        assertThat(three.get("stopped")).isEqualTo(true);
        assertThat(AgentRecovery.failure(one,5,"WF_REVISION_CONFLICT",false)).isEmpty();
        assertThat(AgentRecovery.failure(one,5,"WF_UNKNOWN_ALLERGIES",false)).isEmpty();
    }
    @Test void onlyCurrentValidatedWorkoutCanResume() {
        var cp = AgentRecovery.failure(Map.of(),7,"WF_PROVIDER_TIMEOUT",false);
        var draft = new java.util.HashMap<String,Object>();
        draft.put("agentRecovery",cp);
        draft.put("validationStatus","PASSED");
        draft.put("validatedRevision",7);
        assertThat(AgentRecovery.current(draft,7)).isNotEmpty();
        assertThat(AgentRecovery.current(draft,8)).isEmpty();
        draft.put("nutritionPlan",Map.of());
        assertThat(AgentRecovery.current(draft,7)).isEmpty();
        draft.remove("nutritionPlan");
        draft.put("validationStatus","NEEDS_INPUT");
        assertThat(AgentRecovery.current(draft,7)).isEmpty();
    }
}
