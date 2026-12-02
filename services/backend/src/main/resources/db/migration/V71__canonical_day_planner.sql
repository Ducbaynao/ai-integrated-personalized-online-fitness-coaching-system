CREATE TABLE fitness.planner_day_revisions (
 id uuid PRIMARY KEY, student_id uuid NOT NULL REFERENCES fitness.student_profiles(user_id),
 plan_date date NOT NULL, timezone varchar(64) NOT NULL, revision_number bigint NOT NULL CHECK(revision_number>0),
 title varchar(180) NOT NULL DEFAULT '', created_by uuid NOT NULL REFERENCES fitness.users(id),
 command_key varchar(60) NOT NULL, operation varchar(24) NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(student_id,plan_date,timezone,revision_number)
);
CREATE TABLE fitness.planner_command_receipts (
 actor_id uuid NOT NULL REFERENCES fitness.users(id),command_key varchar(60) NOT NULL,
 request_json jsonb NOT NULL,response_json jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(actor_id,command_key)
);
ALTER TABLE fitness.planned_workouts ADD COLUMN planner_revision_id uuid REFERENCES fitness.planner_day_revisions(id);
CREATE TABLE fitness.planned_meals (
 id uuid PRIMARY KEY,student_id uuid NOT NULL REFERENCES fitness.student_profiles(user_id),
 plan_date date NOT NULL,timezone varchar(64) NOT NULL,name varchar(180) NOT NULL,food varchar(1000) NOT NULL,
 local_time time NOT NULL,kcal numeric(18,6) CHECK(kcal IS NULL OR kcal>=0),sequence_number integer NOT NULL CHECK(sequence_number>0),
 created_by uuid NOT NULL REFERENCES fitness.users(id),planner_revision_id uuid NOT NULL REFERENCES fitness.planner_day_revisions(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),superseded_at timestamptz
);
CREATE INDEX planned_meals_student_date ON fitness.planned_meals(student_id,plan_date) WHERE superseded_at IS NULL;
CREATE FUNCTION fitness.protect_planner_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Planner revisions and receipts are append-only'; END $$;
CREATE TRIGGER planner_revision_immutable BEFORE UPDATE OR DELETE ON fitness.planner_day_revisions FOR EACH ROW EXECUTE FUNCTION fitness.protect_planner_revision();
CREATE TRIGGER planner_receipt_immutable BEFORE UPDATE OR DELETE ON fitness.planner_command_receipts FOR EACH ROW EXECUTE FUNCTION fitness.protect_planner_revision();

ALTER TABLE fitness.workout_template_sessions ADD COLUMN planner_local_start time, ADD COLUMN planner_local_end time;
CREATE TABLE fitness.planner_libraries (
 id uuid PRIMARY KEY REFERENCES fitness.workout_templates(id),owner_id uuid NOT NULL REFERENCES fitness.users(id),
 capability varchar(16) NOT NULL CHECK(capability IN ('STUDENT','TRAINER')),name varchar(180) NOT NULL,
 version bigint NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE fitness.planner_library_days (
 library_id uuid NOT NULL REFERENCES fitness.planner_libraries(id),day_offset integer NOT NULL CHECK(day_offset BETWEEN 0 AND 365),
 title varchar(180) NOT NULL DEFAULT '',PRIMARY KEY(library_id,day_offset)
);
CREATE TABLE fitness.planned_meal_template_rows (
 library_id uuid NOT NULL REFERENCES fitness.planner_libraries(id),day_offset integer NOT NULL,sequence_number integer NOT NULL,
 name varchar(180) NOT NULL,food varchar(1000) NOT NULL,local_time time NOT NULL,kcal numeric(18,6) CHECK(kcal IS NULL OR kcal>=0),
 PRIMARY KEY(library_id,sequence_number)
);
CREATE TABLE fitness.planner_library_receipts (
 actor_id uuid NOT NULL REFERENCES fitness.users(id),command_key varchar(60) NOT NULL,request_json jsonb NOT NULL,response_json jsonb NOT NULL,
 PRIMARY KEY(actor_id,command_key)
);

CREATE TABLE fitness.planner_combined_proposals (
 id uuid PRIMARY KEY,student_id uuid NOT NULL REFERENCES fitness.student_profiles(user_id),trainer_id uuid NOT NULL REFERENCES fitness.trainer_profiles(user_id),
 coaching_period_id uuid NOT NULL REFERENCES fitness.coaching_periods(id),library_id uuid NOT NULL REFERENCES fitness.planner_libraries(id),library_version bigint NOT NULL,
 start_date date NOT NULL,timezone varchar(64) NOT NULL,source_tokens jsonb NOT NULL,
 status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','REJECTED')),version bigint NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),decided_at timestamptz
);
ALTER TABLE fitness.planner_day_revisions ADD COLUMN source_proposal_id uuid REFERENCES fitness.planner_combined_proposals(id);
ALTER TABLE fitness.workout_schedule_batches ADD COLUMN combined_source_proposal_id uuid REFERENCES fitness.planner_combined_proposals(id);
ALTER TABLE fitness.workout_schedule_batches DROP CONSTRAINT workout_schedule_batches_confirmation_source_check;
ALTER TABLE fitness.workout_schedule_batches DROP CONSTRAINT workout_schedule_batch_source_ck;
ALTER TABLE fitness.workout_schedule_batches DROP CONSTRAINT workout_schedule_batch_proposal_source_ck;
ALTER TABLE fitness.workout_schedule_batches ADD CONSTRAINT workout_schedule_batch_confirmation_kind CHECK (
 (confirmation_source='STUDENT_DIRECT' AND source_proposal_id IS NULL AND combined_source_proposal_id IS NULL)
 OR (confirmation_source='TRAINER_PROPOSAL' AND source_proposal_id IS NOT NULL AND combined_source_proposal_id IS NULL)
 OR (confirmation_source='COMBINED_PROPOSAL' AND source_proposal_id IS NULL AND combined_source_proposal_id IS NOT NULL));

CREATE FUNCTION fitness.guard_planned_meal_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Planned meal history cannot be deleted'; END IF;
 IF OLD.superseded_at IS NOT NULL OR NEW.superseded_at IS NULL OR (to_jsonb(NEW)-'superseded_at') IS DISTINCT FROM (to_jsonb(OLD)-'superseded_at') THEN RAISE EXCEPTION 'Only first supersession of a planned meal is allowed'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER planned_meal_history_guard BEFORE UPDATE OR DELETE ON fitness.planned_meals FOR EACH ROW EXECUTE FUNCTION fitness.guard_planned_meal_history();
CREATE FUNCTION fitness.guard_combined_proposal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Proposal history cannot be deleted'; END IF;
 IF OLD.status<>'PENDING' OR NEW.status NOT IN ('ACCEPTED','REJECTED') OR NEW.version<>OLD.version+1 OR NEW.decided_at IS NULL
 OR (to_jsonb(NEW)-ARRAY['status','version','decided_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','version','decided_at']) THEN RAISE EXCEPTION 'Invalid combined proposal transition'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER combined_proposal_transition BEFORE UPDATE OR DELETE ON fitness.planner_combined_proposals FOR EACH ROW EXECUTE FUNCTION fitness.guard_combined_proposal();

ALTER TABLE fitness.planner_libraries ADD COLUMN sealed_at timestamptz;
CREATE FUNCTION fitness.guard_planner_library_header() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Planner template history cannot be deleted'; END IF;
 IF OLD.sealed_at IS NOT NULL OR NEW.sealed_at IS NULL OR (to_jsonb(NEW)-'sealed_at') IS DISTINCT FROM (to_jsonb(OLD)-'sealed_at') THEN RAISE EXCEPTION 'Planner template header is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER planner_library_header_guard BEFORE UPDATE OR DELETE ON fitness.planner_libraries FOR EACH ROW EXECUTE FUNCTION fitness.guard_planner_library_header();
CREATE FUNCTION fitness.guard_sealed_planner_template() RETURNS trigger LANGUAGE plpgsql SET search_path=fitness,public AS $$
DECLARE rowdata jsonb; library uuid; rows_to_check jsonb[];
BEGIN
 rows_to_check := CASE WHEN TG_OP='UPDATE' THEN ARRAY[to_jsonb(OLD),to_jsonb(NEW)] WHEN TG_OP='DELETE' THEN ARRAY[to_jsonb(OLD)] ELSE ARRAY[to_jsonb(NEW)] END;
 FOREACH rowdata IN ARRAY rows_to_check LOOP
 CASE TG_TABLE_NAME
 WHEN 'planner_library_days','planned_meal_template_rows' THEN library := (rowdata->>'library_id')::uuid;
 WHEN 'workout_templates' THEN library := (rowdata->>'id')::uuid;
 WHEN 'workout_template_versions' THEN library := (rowdata->>'template_id')::uuid;
 WHEN 'workout_template_sessions' THEN SELECT template_id INTO library FROM workout_template_versions WHERE id=(rowdata->>'template_version_id')::uuid;
 WHEN 'workout_template_session_exercises' THEN SELECT v.template_id INTO library FROM workout_template_sessions s JOIN workout_template_versions v ON v.id=s.template_version_id WHERE s.id=(rowdata->>'template_session_id')::uuid;
 END CASE;
 IF EXISTS(SELECT 1 FROM planner_libraries WHERE id=library AND sealed_at IS NOT NULL) THEN RAISE EXCEPTION 'Sealed planner template content is immutable'; END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER planner_library_days_guard BEFORE INSERT OR UPDATE OR DELETE ON fitness.planner_library_days FOR EACH ROW EXECUTE FUNCTION fitness.guard_sealed_planner_template();
CREATE TRIGGER planner_meal_template_guard BEFORE INSERT OR UPDATE OR DELETE ON fitness.planned_meal_template_rows FOR EACH ROW EXECUTE FUNCTION fitness.guard_sealed_planner_template();
CREATE TRIGGER planner_workout_template_guard BEFORE UPDATE OR DELETE ON fitness.workout_templates FOR EACH ROW EXECUTE FUNCTION fitness.guard_sealed_planner_template();
CREATE TRIGGER planner_workout_template_version_guard BEFORE INSERT OR UPDATE OR DELETE ON fitness.workout_template_versions FOR EACH ROW EXECUTE FUNCTION fitness.guard_sealed_planner_template();
CREATE TRIGGER planner_workout_template_session_guard BEFORE INSERT OR UPDATE OR DELETE ON fitness.workout_template_sessions FOR EACH ROW EXECUTE FUNCTION fitness.guard_sealed_planner_template();
CREATE TRIGGER planner_workout_template_exercise_guard BEFORE INSERT OR UPDATE OR DELETE ON fitness.workout_template_session_exercises FOR EACH ROW EXECUTE FUNCTION fitness.guard_sealed_planner_template();

CREATE TRIGGER planner_library_receipt_immutable BEFORE UPDATE OR DELETE ON fitness.planner_library_receipts FOR EACH ROW EXECUTE FUNCTION fitness.protect_planner_revision();
