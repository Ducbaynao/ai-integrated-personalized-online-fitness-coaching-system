SET search_path TO fitness, public;

-- Keep the accepted nutrition snapshot in its own domain; selection refers to either source.
-- Existing workout selections and immutable monthly revisions are unchanged.
ALTER TABLE monthly_planner_selections ALTER COLUMN template_id DROP NOT NULL;
ALTER TABLE monthly_planner_selections ADD COLUMN nutrition_plan_id uuid
    REFERENCES nutrition_meal_plans(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE monthly_planner_selections ADD CONSTRAINT planner_selection_one_source
    CHECK ((template_id IS NOT NULL)::integer + (nutrition_plan_id IS NOT NULL)::integer = 1);
CREATE INDEX planner_selection_nutrition_source ON monthly_planner_selections(nutrition_plan_id)
    WHERE nutrition_plan_id IS NOT NULL;

-- Null keeps legacy projection behavior; [] explicitly means meals-only replacement.
ALTER TABLE monthly_planner_revisions ADD COLUMN replaced_workout_days jsonb;
ALTER TABLE monthly_planner_revisions ADD CONSTRAINT planner_revision_workout_days_array
    CHECK (replaced_workout_days IS NULL OR jsonb_typeof(replaced_workout_days) = 'array');
