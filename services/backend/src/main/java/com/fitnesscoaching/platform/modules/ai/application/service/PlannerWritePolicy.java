package com.fitnesscoaching.platform.modules.ai.application.service;

import com.fitnesscoaching.platform.common.exception.AiWorkflowException;
import com.fitnesscoaching.platform.modules.ai.application.service.AiWorkflowDraftModels.WorkflowType;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

/** Creation and revision are separate from ACCEPT, which also requires dated storage. */
@Component
public record PlannerWritePolicy(@Value("${ai.workflow.dated-planner-enabled:false}") boolean dated,
                          @Value("${ai.workflow.plan-range-generate-enabled:false}") boolean range) {
    boolean permits(WorkflowType type) {
        return switch (type) {
            case PLAN_DAY_PATCH -> dated;
            case PLAN_RANGE_CREATE -> range;
            default -> true;
        };
    }

    void require(WorkflowType type) {
        if (!permits(type)) throw new AiWorkflowException(HttpStatus.SERVICE_UNAVAILABLE,
                "WF_FEATURE_DISABLED", "Tính năng chỉnh sửa giáo án đang tắt. Bạn vẫn có thể xem lại.");
    }
}
