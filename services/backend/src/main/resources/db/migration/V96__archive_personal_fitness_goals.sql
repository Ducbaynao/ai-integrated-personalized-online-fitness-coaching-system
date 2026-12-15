-- Keep object identities, FK links and history intact. Do not delete or copy shared rows.
CREATE SCHEMA goal_archive;
REVOKE ALL ON SCHEMA goal_archive FROM PUBLIC;

ALTER TABLE fitness.fitness_goal_status_history SET SCHEMA goal_archive;
ALTER TABLE fitness.fitness_goal_versions SET SCHEMA goal_archive;
ALTER TABLE fitness.fitness_goals SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_checkpoint_values SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_coaching_periods SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_objectives SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_progress_checkpoints SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_proposal_objectives SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_proposal_status_history SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_proposal_targets SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_proposals SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_targets SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_transitions SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_type_metric_requirements SET SCHEMA goal_archive;
ALTER TABLE fitness.goal_types SET SCHEMA goal_archive;

ALTER VIEW fitness.current_fitness_goal_versions SET SCHEMA goal_archive;
ALTER VIEW fitness.current_goal_type_metric_requirements SET SCHEMA goal_archive;
ALTER FUNCTION fitness.validate_goal_transition() SET SCHEMA goal_archive;
ALTER FUNCTION goal_archive.validate_goal_transition() SET search_path = goal_archive, fitness, pg_catalog;
ALTER FUNCTION fitness.validate_measurement_checkin_context() SET search_path = fitness, goal_archive, pg_catalog;

-- Preserve nullable historical FKs on shared tables. Never attach new data to an archived goal.
CREATE FUNCTION goal_archive.guard_links() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.fitness_goal_id IS DISTINCT FROM OLD.fitness_goal_id
       OR (to_jsonb(NEW)->>'goal_version_id') IS DISTINCT FROM (to_jsonb(OLD)->>'goal_version_id') THEN
        RAISE EXCEPTION 'Archived links are immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER guard_archived_links BEFORE INSERT OR UPDATE OF fitness_goal_id, goal_version_id
    ON fitness.measurement_checkins FOR EACH ROW EXECUTE FUNCTION goal_archive.guard_links();
CREATE TRIGGER guard_archived_links BEFORE INSERT OR UPDATE OF fitness_goal_id, goal_version_id
    ON fitness.progress_snapshots FOR EACH ROW EXECUTE FUNCTION goal_archive.guard_links();
CREATE TRIGGER guard_archived_links BEFORE INSERT OR UPDATE OF fitness_goal_id
    ON fitness.nutrition_goals FOR EACH ROW EXECUTE FUNCTION goal_archive.guard_links();
CREATE TRIGGER guard_archived_links BEFORE INSERT OR UPDATE OF fitness_goal_id
    ON fitness.workout_plans FOR EACH ROW EXECUTE FUNCTION goal_archive.guard_links();
