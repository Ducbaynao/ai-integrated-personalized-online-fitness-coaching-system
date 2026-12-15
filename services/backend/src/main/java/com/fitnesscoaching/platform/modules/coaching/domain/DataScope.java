package com.fitnesscoaching.platform.modules.coaching.domain;

public enum DataScope {
    WORKOUT_PLAN,
    WORKOUT_HISTORY,
    WORKOUT_PLAN_HISTORY,
    BODY_METRICS,
    NUTRITION_LOGS,
    NUTRITION_GOAL,
    AI_RECOMMENDATIONS;

    public boolean visibleDuringCoaching() {
        return switch (this) {
            case WORKOUT_PLAN, WORKOUT_HISTORY, WORKOUT_PLAN_HISTORY,
                    BODY_METRICS, NUTRITION_LOGS, NUTRITION_GOAL -> true;
            default -> false;
        };
    }
}
