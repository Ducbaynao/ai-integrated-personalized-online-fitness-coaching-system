SET search_path TO fitness, public;

-- WF-26: Extend ai_workflow_drafts.workflow_type CHECK constraint for NUTRITION_MEAL_PLAN (WF-O02 L2).
ALTER TABLE ai_workflow_drafts
    DROP CONSTRAINT IF EXISTS ai_workflow_drafts_workflow_type_check;

ALTER TABLE ai_workflow_drafts
    ADD CONSTRAINT ai_workflow_drafts_workflow_type_check
        CHECK (workflow_type IN (
            'EXERCISE_IDENTIFY',
            'PLAN_DAY_PATCH',
            'PLAN_RANGE_CREATE',
            'INBODY_EXTRACT',
            'NUTRITION_MEAL_PLAN'
        ));
