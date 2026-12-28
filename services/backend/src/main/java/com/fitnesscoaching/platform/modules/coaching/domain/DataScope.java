package com.fitnesscoaching.platform.modules.coaching.domain;

public enum DataScope {
    WORKOUT_PLAN,
    WORKOUT_HISTORY,
    WORKOUT_PLAN_HISTORY,
    BODY_METRICS,
    NUTRITION_LOGS,
    NUTRITION_GOAL,
    AI_RECOMMENDATIONS;

    /** Only for an effective coaching period with no sharing history. */
    public DataAccessLevel defaultCoachingAccess() {
        return switch (this) {
            case WORKOUT_PLAN -> DataAccessLevel.CONTRIBUTE;
            case WORKOUT_HISTORY, WORKOUT_PLAN_HISTORY, NUTRITION_LOGS, NUTRITION_GOAL -> DataAccessLevel.VIEW;
            case BODY_METRICS, AI_RECOMMENDATIONS -> null;
        };
    }
}
