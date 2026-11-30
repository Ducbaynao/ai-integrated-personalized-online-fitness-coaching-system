"""Isolated read-only mobile acceptance (UAT) environment manager.

Safety invariants:
  - Uses dedicated Docker container `digital-fitness-uat-ro-pg` on 127.0.0.1:15436 (`uat_readonly`).
  - Never touches port 5432, port 5433 (`digital-fitness-postgres`), or `postgres_data`.
  - Keeps `AI_AGENT_PROPOSALS_ENABLED=false` (read-only).
  - Runs with `F01_PROVIDER=simulated`, `AI_EMBEDDING_PROVIDER=simulated`,
    `RAG_RERANK_ENABLED=false`, and empty `OPENAI_API_KEY` (0 paid provider calls).
  - Uses 100% synthetic data (`*.synthetic.fit.local`).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

REPO_ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS_DIR = REPO_ROOT / "services" / "backend" / "src" / "main" / "resources" / "db" / "migration"
WHO_DOC_PATH = REPO_ROOT / "data" / "knowledge" / "derivatives" / "who-2020" / "05-adults-activity.vi.md"
BACKEND_JAR = REPO_ROOT / "services" / "backend" / "target" / "backend-0.0.1-SNAPSHOT.jar"
AI_PYTHON = REPO_ROOT / "services" / "ai-service" / ".venv" / "Scripts" / "python.exe"

PG_CONTAINER = "digital-fitness-uat-ro-pg"
PG_PORT = 15436
PG_DB = "uat_readonly"
PG_USER = "fitness_app"
PG_PASSWORD = "uat_isolated_pw"

BACKEND_PORT = 18080
FASTAPI_PORT = 18000
INTERNAL_KEY = "uat-isolated-internal-key-32chars"
JWT_SECRET = "uat-isolated-dev-jwt-secret-at-least-32-bytes-long"
UAT_PASSWORD = "UatSynthetic!2026"

EVIDENCE_DIR = REPO_ROOT / "reports" / "evaluation" / "runs" / "mobile-readonly-uat-20261129"

ACTORS = {
    "student_1": {
        "id": "a1111111-1111-4000-8000-000000000001",
        "email": "uat-student-1@synthetic.fit.local",
        "display_name": "Học viên Mẫu 1 (Synthetic)",
        "timezone": "Asia/Ho_Chi_Minh",
        "role": "STUDENT",
    },
    "student_empty": {
        "id": "a1111111-1111-4000-8000-000000000002",
        "email": "uat-student-empty@synthetic.fit.local",
        "display_name": "Học viên Trống (Synthetic)",
        "timezone": "Asia/Ho_Chi_Minh",
        "role": "STUDENT",
    },
    "trainer_1": {
        "id": "b2222222-2222-4000-8000-000000000001",
        "email": "uat-trainer-1@synthetic.fit.local",
        "display_name": "HLV Liên kết 1 (Synthetic)",
        "timezone": "Asia/Ho_Chi_Minh",
        "role": "TRAINER",
    },
    "outsider": {
        "id": "c3333333-3333-4000-8000-000000000003",
        "email": "uat-outsider@synthetic.fit.local",
        "display_name": "HLV Ngoài phạm vi (Synthetic)",
        "timezone": "Asia/Ho_Chi_Minh",
        "role": "TRAINER",
    },
}

REL_ID = "c1111111-1111-4000-8000-000000000001"
PERIOD_ID = "d1111111-1111-4000-8000-000000000001"
PLAN_ID = "e1111111-1111-4000-8000-000000000001"
PLAN_VER_ID = "e2222222-2222-4000-8000-000000000001"
SES_A_ID = "e3333333-3333-4000-8000-000000000001"
SES_B_ID = "e3333333-3333-4000-8000-000000000002"
PW_PAST_ID = "f1111111-1111-4000-8000-000000000001"
LOG_PAST_ID = "f2222222-2222-4000-8000-000000000001"
PW_NEXT_1_ID = "f1111111-1111-4000-8000-000000000002"
PW_NEXT_2_ID = "f1111111-1111-4000-8000-000000000003"
CONV_S1_ID = "91111111-1111-4000-8000-000000000001"


def run_cmd(cmd: list[str], *, capture: bool = False, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        cmd,
        text=True,
        encoding="utf-8",
        capture_output=capture,
        check=check,
    )


def run_psql(sql: str) -> str:
    proc = subprocess.run(
        [
            "docker", "exec", "-i", PG_CONTAINER,
            "psql", "-v", "ON_ERROR_STOP=1", "-U", PG_USER, "-d", PG_DB, "-t", "-A",
        ],
        input=sql,
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"psql failed ({proc.returncode}): {proc.stderr}")
    return proc.stdout.strip()


def ensure_container_running() -> None:
    inspect = run_cmd(
        ["docker", "inspect", "-f", "{{.State.Running}}", PG_CONTAINER],
        capture=True,
        check=False,
    )
    if inspect.returncode != 0:
        run_cmd(
            [
                "docker", "run", "-d",
                "--name", PG_CONTAINER,
                "-p", f"127.0.0.1:{PG_PORT}:5432",
                "-e", f"POSTGRES_DB={PG_DB}",
                "-e", f"POSTGRES_USER={PG_USER}",
                "-e", f"POSTGRES_PASSWORD={PG_PASSWORD}",
                "-e", "TZ=UTC",
                "pgvector/pgvector:pg18",
            ],
            capture=True,
        )
    elif inspect.stdout.strip().lower() != "true":
        run_cmd(["docker", "start", PG_CONTAINER], capture=True)

    for _ in range(30):
        ready = run_cmd(
            ["docker", "exec", PG_CONTAINER, "pg_isready", "-U", PG_USER, "-d", PG_DB],
            capture=True,
            check=False,
        )
        if ready.returncode == 0:
            return
        time.sleep(1.0)
    raise RuntimeError("Isolated Postgres container did not become ready in time.")


def run_flyway_migrate() -> None:
    run_cmd(
        [
            "docker", "run", "--rm",
            "--network", f"container:{PG_CONTAINER}",
            "-v", f"{MIGRATIONS_DIR}:/flyway/sql:ro",
            "flyway/flyway:11",
            f"-url=jdbc:postgresql://127.0.0.1:5432/{PG_DB}",
            f"-user={PG_USER}",
            f"-password={PG_PASSWORD}",
            "-schemas=fitness",
            "-defaultSchema=fitness",
            "-connectRetries=30",
            "migrate",
        ],
    )


def sql_quote(val: str) -> str:
    return "'" + val.replace("'", "''") + "'"


def compute_schedule_windows() -> dict[str, str]:
    vn_tz = timezone(timedelta(hours=7))
    now_vn = datetime.now(vn_tz).replace(microsecond=0)
    past_start = (now_vn - timedelta(days=3)).replace(hour=9, minute=0, second=0)
    past_end = past_start + timedelta(minutes=50)
    next1_start = (now_vn + timedelta(days=1)).replace(hour=18, minute=0, second=0)
    next1_end = next1_start + timedelta(minutes=50)
    next2_start = (now_vn + timedelta(days=3)).replace(hour=18, minute=0, second=0)
    next2_end = next2_start + timedelta(minutes=50)

    return {
        "past_start_iso": past_start.isoformat(),
        "past_end_iso": past_end.isoformat(),
        "past_start_local": past_start.strftime("%Y-%m-%dT%H:%M:%S"),
        "past_end_local": past_end.strftime("%Y-%m-%dT%H:%M:%S"),
        "next1_start_iso": next1_start.isoformat(),
        "next1_end_iso": next1_end.isoformat(),
        "next1_start_local": next1_start.strftime("%Y-%m-%dT%H:%M:%S"),
        "next1_end_local": next1_end.strftime("%Y-%m-%dT%H:%M:%S"),
        "next2_start_iso": next2_start.isoformat(),
        "next2_end_iso": next2_end.isoformat(),
        "next2_start_local": next2_start.strftime("%Y-%m-%dT%H:%M:%S"),
        "next2_end_local": next2_end.strftime("%Y-%m-%dT%H:%M:%S"),
    }


def build_seed_sql() -> tuple[str, dict[str, str]]:
    win = compute_schedule_windows()
    s1 = ACTORS["student_1"]
    s2 = ACTORS["student_empty"]
    t1 = ACTORS["trainer_1"]
    out = ACTORS["outsider"]

    ex_row_id = "d2111111-1111-4000-8000-000000000001"
    var_row_id = "d2111111-1111-4000-8000-000000000002"
    ex_sq_id = "d2111111-1111-4000-8000-000000000003"
    var_sq_id = "d2111111-1111-4000-8000-000000000004"
    pse_a_id = "e4444444-4444-4000-8000-000000000001"
    pse_b_id = "e4444444-4444-4000-8000-000000000002"
    ex_log_id = "f3333333-3333-4000-8000-000000000001"
    kg_unit_select = "(SELECT id FROM measurement_units WHERE code = 'KG' LIMIT 1)"

    who_text = WHO_DOC_PATH.read_text(encoding="utf-8")
    who_sha256 = hashlib.sha256(who_text.encode("utf-8")).hexdigest()
    who_doc_uuid = "71111111-1111-4000-8000-000000000001"
    who_ver_uuid = "72222222-2222-4000-8000-000000000001"

    conv_run_id = "92222222-2222-4000-8000-000000000001"
    conv_turn_id = "93333333-3333-4000-8000-000000000001"

    sql = f"""
SET search_path TO fitness, public;

DO $$
DECLARE
    v_pw_hash text := fitness.crypt({sql_quote(UAT_PASSWORD)}, fitness.gen_salt('bf', 10));
BEGIN
    INSERT INTO users (id, email, password_hash, display_name, status, email_verified_at, preferred_locale, timezone, created_at, updated_at)
    VALUES
      ('{s1["id"]}', '{s1["email"]}', v_pw_hash, {sql_quote(s1["display_name"])}, 'ACTIVE', now(), 'vi-VN', '{s1["timezone"]}', now(), now()),
      ('{s2["id"]}', '{s2["email"]}', v_pw_hash, {sql_quote(s2["display_name"])}, 'ACTIVE', now(), 'vi-VN', '{s2["timezone"]}', now(), now()),
      ('{t1["id"]}', '{t1["email"]}', v_pw_hash, {sql_quote(t1["display_name"])}, 'ACTIVE', now(), 'vi-VN', '{t1["timezone"]}', now(), now()),
      ('{out["id"]}', '{out["email"]}', v_pw_hash, {sql_quote(out["display_name"])}, 'ACTIVE', now(), 'vi-VN', '{out["timezone"]}', now(), now());
END;
$$;

INSERT INTO user_settings (user_id) VALUES
  ('{s1["id"]}'), ('{s2["id"]}'), ('{t1["id"]}'), ('{out["id"]}');

INSERT INTO student_profiles (user_id, training_experience_level, available_days_per_week, preferred_session_minutes, onboarding_completed_at, created_at, updated_at)
VALUES
  ('{s1["id"]}', 'INTERMEDIATE', 3, 50, clock_timestamp(), clock_timestamp(), clock_timestamp()),
  ('{s2["id"]}', 'BEGINNER', 2, 40, clock_timestamp(), clock_timestamp(), clock_timestamp());

INSERT INTO trainer_profiles (user_id, public_slug, bio, years_experience, verification_status, verified_at, is_accepting_students, is_active, activity_status, created_at, updated_at)
VALUES
  ('{t1["id"]}', 'uat-trainer-1', 'Tài khoản huấn luyện viên mẫu phục vụ nghiệm thu read-only.', 4.0, 'VERIFIED', clock_timestamp(), true, true, 'ACTIVE'::trainer_activity_status, clock_timestamp(), clock_timestamp()),
  ('{out["id"]}', 'uat-outsider', 'Tài khoản huấn luyện viên không liên kết với Student 1.', 3.0, 'VERIFIED', clock_timestamp(), true, true, 'ACTIVE'::trainer_activity_status, clock_timestamp(), clock_timestamp());

INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at)
SELECT '{s1["id"]}'::uuid, id, '{s1["id"]}'::uuid, clock_timestamp() FROM roles WHERE code = 'STUDENT'
UNION ALL
SELECT '{s2["id"]}'::uuid, id, '{s2["id"]}'::uuid, clock_timestamp() FROM roles WHERE code = 'STUDENT'
UNION ALL
SELECT '{t1["id"]}'::uuid, id, '{t1["id"]}'::uuid, clock_timestamp() FROM roles WHERE code = 'TRAINER'
UNION ALL
SELECT '{out["id"]}'::uuid, id, '{out["id"]}'::uuid, clock_timestamp() FROM roles WHERE code = 'TRAINER';

-- Active relationship + HUMAN_COACH period between Student 1 and Trainer 1
INSERT INTO coaching_relationships (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
VALUES ('{REL_ID}', '{s1["id"]}', '{t1["id"]}', 'ACTIVE', '{s1["id"]}', clock_timestamp() - interval '20 days', clock_timestamp() - interval '20 days', clock_timestamp() - interval '20 days');

INSERT INTO coaching_periods (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
VALUES ('{PERIOD_ID}', '{s1["id"]}', 'HUMAN_COACH', '{REL_ID}', '{t1["id"]}', clock_timestamp() - interval '20 days', '{t1["id"]}');

INSERT INTO data_sharing_permissions (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
VALUES
  (gen_random_uuid(), '{REL_ID}', '{s1["id"]}', '{t1["id"]}', 'WORKOUT_PLAN', 'ALLOW', 'MANAGE'::data_access_level, clock_timestamp() - interval '19 days', '{s1["id"]}'),
  (gen_random_uuid(), '{REL_ID}', '{s1["id"]}', '{t1["id"]}', 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::data_access_level, clock_timestamp() - interval '19 days', '{s1["id"]}'),
  (gen_random_uuid(), '{REL_ID}', '{s1["id"]}', '{t1["id"]}', 'WORKOUT_PLAN_HISTORY', 'ALLOW', 'VIEW'::data_access_level, clock_timestamp() - interval '19 days', '{s1["id"]}');

-- Synthetic exercises
INSERT INTO exercises (id, code, name, difficulty, admin_status, created_by) VALUES
  ('{ex_row_id}', 'UAT_DB_ROW', 'Dumbbell Row', 'BEGINNER', 'ACTIVE', '{t1["id"]}'),
  ('{ex_sq_id}', 'UAT_GOBLET_SQUAT', 'Goblet Squat', 'BEGINNER', 'ACTIVE', '{t1["id"]}');

INSERT INTO exercise_variations (id, exercise_id, code, name, is_default, is_active) VALUES
  ('{var_row_id}', '{ex_row_id}', 'UAT_DB_ROW_STD', 'Dumbbell Row Một tay', true, true),
  ('{var_sq_id}', '{ex_sq_id}', 'UAT_GOBLET_SQUAT_STD', 'Goblet Squat Tiêu chuẩn', true, true);

-- Active Trainer-owned Workout Plan for Student 1
INSERT INTO workout_plans (id, student_id, coaching_period_id, name, description, source, status, created_by, decision_owner_type, decision_owner_id)
VALUES ('{PLAN_ID}', '{s1["id"]}', '{PERIOD_ID}', 'Giáo án Phục hồi & Sức mạnh (UAT Synthetic)', 'Giáo án mẫu phục vụ nghiệm thu read-only.', 'TRAINER'::plan_source, 'DRAFT', '{t1["id"]}', 'TRAINER'::workout_plan_decision_owner, '{t1["id"]}');

INSERT INTO workout_plan_versions (id, workout_plan_id, version_number, change_level, change_summary, created_by)
VALUES ('{PLAN_VER_ID}', '{PLAN_ID}', 1, 'INITIAL', 'Khởi tạo giáo án mẫu UAT', '{t1["id"]}');

INSERT INTO workout_plan_sessions (id, workout_plan_version_id, week_number, day_number, sequence_number, name, session_focus, estimated_duration_minutes, supervision_requirement)
VALUES
  ('{SES_A_ID}', '{PLAN_VER_ID}', 1, 1, 1, 'Buổi A - Thân trên & Mobility', 'Upper Pull & Mobility', 50, 'COACH_PREFERRED'::supervision_requirement),
  ('{SES_B_ID}', '{PLAN_VER_ID}', 1, 3, 2, 'Buổi B - Thân dưới & Core', 'Lower Squat & Core', 45, 'SELF_ALLOWED'::supervision_requirement);

INSERT INTO workout_plan_session_exercises (id, workout_plan_session_id, exercise_variation_id, sequence_number, target_sets, target_reps_min, target_reps_max, target_load, load_unit_id, rest_seconds)
VALUES
  ('{pse_a_id}', '{SES_A_ID}', '{var_row_id}', 1, 3, 10, 12, 12.5, {kg_unit_select}, 75),
  ('{pse_b_id}', '{SES_B_ID}', '{var_sq_id}', 1, 3, 8, 12, 16.0, {kg_unit_select}, 90);

UPDATE workout_plan_versions
SET effective_from = clock_timestamp() - interval '14 days',
    locked_at = clock_timestamp() - interval '14 days',
    locked_by = '{t1["id"]}',
    lock_reason = 'ACTIVATED'
WHERE id = '{PLAN_VER_ID}';

UPDATE workout_plans
SET status = 'ACTIVE',
    version = version + 1,
    assigned_by = '{t1["id"]}',
    assigned_at = clock_timestamp() - interval '14 days'
WHERE id = '{PLAN_ID}';

-- Past completed planned workout + full FROZEN contract v1 workout log
INSERT INTO planned_workouts (
  id, student_id, workout_plan_session_id, coaching_period_id,
  planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by,
  execution_started_at,
  schedule_timezone, schedule_local_start, schedule_local_end, schedule_start_utc_offset, schedule_end_utc_offset
) VALUES (
  '{PW_PAST_ID}', '{s1["id"]}', '{SES_A_ID}', '{PERIOD_ID}',
  '{win["past_start_iso"]}'::timestamptz, '{win["past_end_iso"]}'::timestamptz, '{win["past_start_iso"]}'::timestamptz,
  'COMPLETED'::planned_workout_status, 1, '{t1["id"]}',
  '{win["past_start_iso"]}'::timestamptz,
  'Asia/Ho_Chi_Minh', '{win["past_start_local"]}', '{win["past_end_local"]}', '+07:00', '+07:00'
);

INSERT INTO workout_session_logs (
  id, student_id, planned_workout_id, workout_plan_version_id, workout_plan_session_id, coaching_period_id,
  performed_start_at, performed_end_at, status, overall_rpe, perceived_recovery, notes, logged_by,
  version, frozen_occurrence_version, snapshot_frozen_at, snapshot_mode,
  source_workout_plan_id, frozen_planned_start_at, frozen_planned_end_at, frozen_original_planned_start_at,
  frozen_supervision_requirement, snapshot_contract_version,
  created_at, updated_at
) VALUES (
  '{LOG_PAST_ID}', '{s1["id"]}', '{PW_PAST_ID}', '{PLAN_VER_ID}', '{SES_A_ID}', '{PERIOD_ID}',
  '{win["past_start_iso"]}'::timestamptz, '{win["past_end_iso"]}'::timestamptz,
  'COMPLETED'::actual_workout_status, 7.5, 8.0, 'Nhật ký buổi tập mẫu đã hoàn thành (UAT Synthetic)', '{s1["id"]}',
  1, 1, '{win["past_start_iso"]}'::timestamptz, 'FROZEN',
  '{PLAN_ID}', '{win["past_start_iso"]}'::timestamptz, '{win["past_end_iso"]}'::timestamptz, '{win["past_start_iso"]}'::timestamptz,
  'COACH_PREFERRED'::supervision_requirement, 1,
  '{win["past_start_iso"]}'::timestamptz, '{win["past_end_iso"]}'::timestamptz
);

INSERT INTO exercise_logs (
  id, workout_session_log_id, exercise_variation_id, actual_exercise_variation_id,
  planned_session_exercise_id, sequence_number, started_at, ended_at,
  baseline_set_count, frozen_sequence_number, target_reps_min, target_reps_max, target_load, target_load_unit_id, target_rest_seconds
) VALUES (
  '{ex_log_id}', '{LOG_PAST_ID}', '{var_row_id}', '{var_row_id}',
  '{pse_a_id}', 1, '{win["past_start_iso"]}'::timestamptz, '{win["past_end_iso"]}'::timestamptz,
  3, 1, 10, 12, 12.5, {kg_unit_select}, 75
);

INSERT INTO set_logs (
  id, exercise_log_id, set_number, set_type, completion_status, repetitions, load_value, load_unit_id, rpe, completed_at, client_set_id, baseline_set_number
) VALUES
  (gen_random_uuid(), '{ex_log_id}', 1, 'WORKING', 'COMPLETED', 12, 12.5, {kg_unit_select}, 7.0, '{win["past_end_iso"]}'::timestamptz, gen_random_uuid(), 1),
  (gen_random_uuid(), '{ex_log_id}', 2, 'WORKING', 'COMPLETED', 11, 12.5, {kg_unit_select}, 7.5, '{win["past_end_iso"]}'::timestamptz, gen_random_uuid(), 2),
  (gen_random_uuid(), '{ex_log_id}', 3, 'WORKING', 'COMPLETED', 10, 12.5, {kg_unit_select}, 8.0, '{win["past_end_iso"]}'::timestamptz, gen_random_uuid(), 3);

-- Future scheduled workouts (+1d and +3d) in Asia/Ho_Chi_Minh
INSERT INTO planned_workouts (
  id, student_id, workout_plan_session_id, coaching_period_id,
  planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by,
  schedule_timezone, schedule_local_start, schedule_local_end, schedule_start_utc_offset, schedule_end_utc_offset
) VALUES
  ('{PW_NEXT_1_ID}', '{s1["id"]}', '{SES_B_ID}', '{PERIOD_ID}',
   '{win["next1_start_iso"]}'::timestamptz, '{win["next1_end_iso"]}'::timestamptz, '{win["next1_start_iso"]}'::timestamptz,
   'SCHEDULED'::planned_workout_status, 1, '{t1["id"]}',
   'Asia/Ho_Chi_Minh', '{win["next1_start_local"]}', '{win["next1_end_local"]}', '+07:00', '+07:00'),
  ('{PW_NEXT_2_ID}', '{s1["id"]}', '{SES_A_ID}', '{PERIOD_ID}',
   '{win["next2_start_iso"]}'::timestamptz, '{win["next2_end_iso"]}'::timestamptz, '{win["next2_start_iso"]}'::timestamptz,
   'SCHEDULED'::planned_workout_status, 1, '{t1["id"]}',
   'Asia/Ho_Chi_Minh', '{win["next2_start_local"]}', '{win["next2_end_local"]}', '+07:00', '+07:00');

-- Pre-seeded AI conversation history for QA-MOB-01
INSERT INTO ai_runs (id, requested_by, student_id, coaching_period_id, request_type, status, correlation_id, input_payload, output_payload, completed_at)
VALUES (
  '{conv_run_id}', '{s1["id"]}', '{s1["id"]}', '{PERIOD_ID}',
  'F01_GENERAL_KNOWLEDGE', 'SUCCEEDED', gen_random_uuid(),
  '{{"question": "Giáo án hiện tại của tôi tên là gì?"}}'::jsonb,
  '{{"resultType": "INFORMATION"}}'::jsonb,
  clock_timestamp() - interval '1 hour'
);

INSERT INTO ai_conversations (id, owner_user_id, actor_role, subject_id, coaching_period_id, title, status, created_at, updated_at)
VALUES (
  '{CONV_S1_ID}', '{s1["id"]}', 'STUDENT', '{s1["id"]}', '{PERIOD_ID}',
  'Hội thoại mẫu QA-MOB-01', 'ACTIVE', clock_timestamp() - interval '1 hour', clock_timestamp() - interval '1 hour'
);

INSERT INTO ai_conversation_turns (
  id, conversation_id, turn_index, operation_key, ai_run_id, user_message,
  assistant_message, result_type, reason_code, status, created_at
) VALUES (
  '{conv_turn_id}', '{CONV_S1_ID}', 1, 'uat-seed-turn-1', '{conv_run_id}',
  'Giáo án hiện tại của tôi tên là gì?',
  'Giáo án đang áp dụng của bạn là Giáo án Phục hồi & Sức mạnh (UAT Synthetic) với 2 buổi (Buổi A - Thân trên & Mobility, Buổi B - Thân dưới & Core).',
  'INFORMATION', 'NONE', 'SUCCEEDED', clock_timestamp() - interval '1 hour'
);

-- Seed 1 ACTIVE WHO knowledge document (WHO-PA-SB-2020-VI-05) queued for simulated outbox embedding
INSERT INTO knowledge_documents (id, document_code, source_id, title, source_name, document_type, language, created_by)
VALUES (
  '{who_doc_uuid}', 'WHO-PA-SB-2020-VI-05', 'WHO-PA-SB-2020',
  'Vận động và tăng cường cơ ở tuổi 18–64', 'WHO Guidelines on Physical Activity and Sedentary Behaviour (2020)',
  'GUIDELINE', 'vi', '{t1["id"]}'
);

INSERT INTO knowledge_versions (
  id, knowledge_document_id, version_number, version_label, status, technical_readiness,
  content_hash, content_path, content, source_bytes, review_evidence_id, created_by
) VALUES (
  '{who_ver_uuid}', '{who_doc_uuid}', 1, '1.1.0', 'DRAFT', 'TECHNICAL_VERIFICATION_PASSED',
  '{who_sha256}', 'data/knowledge/derivatives/who-2020/05-adults-activity.vi.md', {sql_quote(who_text)}, {len(who_text.encode("utf-8"))}, 'REV-UAT-SYNTHETIC-WHO', '{t1["id"]}'
);

INSERT INTO knowledge_version_reviews (
  id, knowledge_version_id, reviewer_id, decision, notes, content_hash, reviewer_identity, reviewer_role
) VALUES (
  gen_random_uuid(), '{who_ver_uuid}', '{t1["id"]}', 'APPROVED',
  'UAT isolated seed using repo-approved WHO-PA-SB-2020-VI-05 derivative',
  '{who_sha256}', 'UAT Isolated Seed', 'SPECIALIST_REVIEWER'
);

UPDATE knowledge_versions
SET status = 'ACTIVE',
    reviewed_by = '{t1["id"]}',
    reviewed_at = now(),
    published_by = '{t1["id"]}',
    published_at = now(),
    activated_at = now()
WHERE id = '{who_ver_uuid}';

INSERT INTO knowledge_processing_runs (
  id, knowledge_version_id, run_type, status, operation_key, created_at
) VALUES (
  gen_random_uuid(), '{who_ver_uuid}', 'IMPORT', 'QUEUED', 'uat-seed-who-vi-05-v1', now()
);
"""
    return sql, win


def cmd_setup() -> None:
    ensure_container_running()
    schema_exists = run_psql("SELECT count(*) FROM information_schema.tables WHERE table_schema='fitness' AND table_name='users';")
    if schema_exists != "1":
        run_flyway_migrate()
    user_count = int(run_psql("SELECT count(*) FROM fitness.users;"))
    if user_count > 0:
        print("Isolated DB already has seeded data. Use 'restore' to wipe and re-seed cleanly.")
        return
    sql, win = build_seed_sql()
    run_psql(sql)
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    meta = {
        "seeded_at": datetime.now(timezone.utc).isoformat(),
        "pg_container": PG_CONTAINER,
        "pg_port": PG_PORT,
        "pg_db": PG_DB,
        "backend_port": BACKEND_PORT,
        "fastapi_port": FASTAPI_PORT,
        "proposals_enabled": False,
        "provider_mode": "simulated",
        "paid_calls": 0,
        "actors": ACTORS,
        "password": UAT_PASSWORD,
        "relationship_id": REL_ID,
        "coaching_period_id": PERIOD_ID,
        "plan_id": PLAN_ID,
        "plan_name": "Giáo án Phục hồi & Sức mạnh (UAT Synthetic)",
        "sessions": ["Buổi A - Thân trên & Mobility", "Buổi B - Thân dưới & Core"],
        "schedule_windows_vn": win,
        "seeded_conversation_id": CONV_S1_ID,
    }
    (EVIDENCE_DIR / "uat-seed-metadata.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(meta, indent=2, ensure_ascii=False))


def cmd_restore() -> None:
    ensure_container_running()
    run_psql("DROP SCHEMA IF EXISTS fitness CASCADE; CREATE SCHEMA fitness;")
    run_flyway_migrate()
    sql, win = build_seed_sql()
    run_psql(sql)
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    meta = {
        "restored_at": datetime.now(timezone.utc).isoformat(),
        "pg_container": PG_CONTAINER,
        "pg_port": PG_PORT,
        "pg_db": PG_DB,
        "schedule_windows_vn": win,
        "seeded_conversation_id": CONV_S1_ID,
    }
    (EVIDENCE_DIR / "uat-seed-metadata.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("Isolated UAT database restored cleanly:", json.dumps(meta, ensure_ascii=False))


def cmd_revoke(end_relationship: bool) -> None:
    ensure_container_running()
    sql = f"""
SET search_path TO fitness, public;
UPDATE data_sharing_permissions
SET revoked_at = clock_timestamp(),
    revoke_reason = 'UAT read-only revoke acceptance test',
    version = version + 1
WHERE relationship_id = '{REL_ID}' AND revoked_at IS NULL;
"""
    if end_relationship:
        sql += f"""
UPDATE coaching_periods
SET ended_at = clock_timestamp()
WHERE id = '{PERIOD_ID}' AND ended_at IS NULL;
UPDATE coaching_relationships
SET status = 'ENDED',
    ended_at = clock_timestamp(),
    termination_reason = 'UAT read-only revoke acceptance test',
    version = version + 1
WHERE id = '{REL_ID}' AND status = 'ACTIVE';
"""
    run_psql(sql)
    print(f"Revoked Trainer 1 sharing permissions (end_relationship={end_relationship}).")


def http_json(method: str, url: str, headers: dict[str, str] | None = None, body: dict | None = None, timeout: float = 20.0) -> tuple[int, object]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    hdrs = dict(headers or {})
    if body is not None:
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            return err.code, json.loads(raw)
        except json.JSONDecodeError:
            return err.code, raw


def cmd_verify() -> None:
    base = f"http://127.0.0.1:{BACKEND_PORT}"
    fa_base = f"http://127.0.0.1:{FASTAPI_PORT}"

    b_health = http_json("GET", f"{base}/actuator/health")
    f_health = http_json("GET", f"{fa_base}/health")

    tokens: dict[str, str] = {}
    for key, actor in ACTORS.items():
        code, body = http_json(
            "POST",
            f"{base}/api/v1/auth/sessions",
            body={"email": actor["email"], "password": UAT_PASSWORD, "deviceName": "UAT-Verifier"},
        )
        if code != 200 or not isinstance(body, dict) or not body.get("accessToken"):
            raise RuntimeError(f"Login failed for {key} ({actor['email']}): {code} {body}")
        tokens[key] = body["accessToken"]

    s1_id = ACTORS["student_1"]["id"]
    s2_id = ACTORS["student_empty"]["id"]
    t1_id = ACTORS["trainer_1"]["id"]
    out_id = ACTORS["outsider"]["id"]

    # Wait briefly if WHO indexing outbox worker is still processing
    for _ in range(10):
        cnt = int(run_psql("SELECT count(*) FROM fitness.knowledge_chunks;"))
        if cnt > 0:
            break
        time.sleep(1.0)

    s1_plan = http_json("GET", f"{base}/api/v1/workout-plans/current", {"Authorization": f"Bearer {tokens['student_1']}"})
    s1_hist = http_json("GET", f"{base}/api/v1/workout-executions", {"Authorization": f"Bearer {tokens['student_1']}"})
    now_utc = datetime.now(timezone.utc)
    w_from = (now_utc - timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%SZ")
    w_until = (now_utc + timedelta(days=23)).strftime("%Y-%m-%dT%H:%M:%SZ")
    s1_sched = http_json(
        "GET",
        f"{base}/api/v1/planned-workouts?from={w_from}&until={w_until}",
        {"Authorization": f"Bearer {tokens['student_1']}"},
    )

    s2_plan = http_json("GET", f"{base}/api/v1/workout-plans/current", {"Authorization": f"Bearer {tokens['student_empty']}"})
    s2_hist = http_json("GET", f"{base}/api/v1/workout-executions", {"Authorization": f"Bearer {tokens['student_empty']}"})
    s2_sched = http_json(
        "GET",
        f"{base}/api/v1/planned-workouts?from={w_from}&until={w_until}",
        {"Authorization": f"Bearer {tokens['student_empty']}"},
    )

    t1_plan = http_json("GET", f"{base}/api/v1/workout-plans/current?studentId={s1_id}", {"Authorization": f"Bearer {tokens['trainer_1']}"})
    t1_sched = http_json(
        "GET",
        f"{base}/api/v1/students/{s1_id}/planned-workouts?from={w_from}&until={w_until}",
        {"Authorization": f"Bearer {tokens['trainer_1']}"},
    )
    t1_conv = http_json(
        "POST",
        f"{base}/api/v1/ai/conversations",
        {"Authorization": f"Bearer {tokens['trainer_1']}"},
        {"actorRole": "TRAINER", "subjectId": s1_id, "title": "UAT Trainer Verify"},
    )
    t1_turn = None
    if t1_conv[0] == 200 and isinstance(t1_conv[1], dict):
        cid = t1_conv[1]["conversationId"]
        t1_turn = http_json(
            "POST",
            f"{base}/api/v1/ai/conversations/{cid}/turns",
            {"Authorization": f"Bearer {tokens['trainer_1']}"},
            {"message": "Tóm tắt tiến độ tập luyện và lịch sắp tới của học viên", "operationKey": f"uat-verify-{uuid4()}"},
        )

    out_plan = http_json("GET", f"{base}/api/v1/workout-plans/current?studentId={s1_id}", {"Authorization": f"Bearer {tokens['outsider']}"})
    out_sched = http_json(
        "GET",
        f"{base}/api/v1/students/{s1_id}/planned-workouts?from={w_from}&until={w_until}",
        {"Authorization": f"Bearer {tokens['outsider']}"},
    )
    out_conv = http_json(
        "POST",
        f"{base}/api/v1/ai/conversations",
        {"Authorization": f"Bearer {tokens['outsider']}"},
        {"actorRole": "TRAINER", "subjectId": s1_id, "title": "UAT Outsider Forbidden"},
    )

    # Proposal disabled check via internal gateway
    prop_run_id = str(uuid4())
    run_psql(f"""
        INSERT INTO fitness.ai_runs (id, requested_by, student_id, request_type, status, correlation_id, input_payload)
        VALUES ('{prop_run_id}', '{s1_id}', '{s1_id}', 'F01_GENERAL_KNOWLEDGE', 'RUNNING', '{uuid4()}', '{{}}'::jsonb);
    """)
    prop_check = http_json(
        "POST",
        f"{base}/internal/v1/agent/tools/prepare-workout-adjustment",
        {"X-Internal-Service-Key": INTERNAL_KEY},
        {"runId": prop_run_id, "actorId": s1_id, "actorRole": "STUDENT", "subjectId": s1_id, "arguments": {}},
    )

    # WHO simulated F01 check
    s1_conv_read = http_json("GET", f"{base}/api/v1/ai/conversations/{CONV_S1_ID}", {"Authorization": f"Bearer {tokens['student_1']}"})
    s1_who_conv = http_json(
        "POST",
        f"{base}/api/v1/ai/conversations",
        {"Authorization": f"Bearer {tokens['student_1']}"},
        {"actorRole": "STUDENT", "title": "UAT WHO Knowledge Verify"},
    )
    s1_who_turn = None
    if s1_who_conv[0] == 200 and isinstance(s1_who_conv[1], dict):
        cid = s1_who_conv[1]["conversationId"]
        s1_who_turn = http_json(
            "POST",
            f"{base}/api/v1/ai/conversations/{cid}/turns",
            {"Authorization": f"Bearer {tokens['student_1']}"},
            {"message": "WHO 2020 khuyến nghị vận động thế nào?", "operationKey": f"uat-verify-who-{uuid4()}"},
        )

    summary = {
        "verified_at": datetime.now(timezone.utc).isoformat(),
        "paid_calls": 0,
        "proposals_enabled": False,
        "backend_health": b_health[0],
        "fastapi_health": f_health[0],
        "knowledge_chunks_indexed": int(run_psql("SELECT count(*) FROM fitness.knowledge_chunks;")),
        "login_all_4_accounts": True,
        "student_1": {
            "active_plan_http": s1_plan[0],
            "active_plan_name": s1_plan[1]["plan"]["name"] if isinstance(s1_plan[1], dict) and "plan" in s1_plan[1] else None,
            "history_http": s1_hist[0],
            "history_count": len(s1_hist[1].get("items", [])) if isinstance(s1_hist[1], dict) else None,
            "schedule_http": s1_sched[0],
            "schedule_count": len(s1_sched[1].get("items", [])) if isinstance(s1_sched[1], dict) else None,
            "seeded_conv_http": s1_conv_read[0],
            "who_turn_http": s1_who_turn[0] if s1_who_turn else None,
            "who_turn_status": s1_who_turn[1].get("status") if s1_who_turn and isinstance(s1_who_turn[1], dict) else None,
            "who_turn_citations": len(s1_who_turn[1].get("citations", [])) if s1_who_turn and isinstance(s1_who_turn[1], dict) else None,
        },
        "student_empty": {
            "active_plan_http": s2_plan[0],
            "history_http": s2_hist[0],
            "history_count": len(s2_hist[1].get("items", [])) if isinstance(s2_hist[1], dict) else None,
            "schedule_http": s2_sched[0],
            "schedule_count": len(s2_sched[1].get("items", [])) if isinstance(s2_sched[1], dict) else None,
        },
        "trainer_1_linked_to_s1": {
            "read_s1_plan_http": t1_plan[0],
            "read_s1_sched_http": t1_sched[0],
            "read_s1_sched_count": len(t1_sched[1].get("items", [])) if isinstance(t1_sched[1], dict) else None,
            "ai_conv_for_s1_http": t1_conv[0],
            "ai_turn_for_s1_http": t1_turn[0] if t1_turn else None,
            "ai_turn_status": t1_turn[1].get("status") if t1_turn and isinstance(t1_turn[1], dict) else None,
            "ai_turn_proposal_draft": t1_turn[1].get("proposalDraft") if t1_turn and isinstance(t1_turn[1], dict) else "MISSING",
        },
        "outsider_no_access_to_s1": {
            "read_s1_plan_http": out_plan[0],
            "read_s1_sched_http": out_sched[0],
            "ai_conv_for_s1_http": out_conv[0],
        },
        "proposal_disabled_gateway": {
            "http": prop_check[0],
            "status": prop_check[1].get("status") if isinstance(prop_check[1], dict) else None,
        },
    }
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    (EVIDENCE_DIR / "logs").mkdir(parents=True, exist_ok=True)
    (EVIDENCE_DIR / "screenshots").mkdir(parents=True, exist_ok=True)
    (EVIDENCE_DIR / "videos").mkdir(parents=True, exist_ok=True)
    (EVIDENCE_DIR / "uat-preflight-verification.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(json.dumps(summary, indent=2, ensure_ascii=False))

    assert summary["backend_health"] == 200
    assert summary["fastapi_health"] == 200
    assert summary["student_1"]["active_plan_http"] == 200
    assert summary["student_1"]["history_count"] == 1
    assert summary["student_1"]["schedule_count"] == 3
    assert summary["student_empty"]["active_plan_http"] == 404
    assert summary["student_empty"]["history_count"] == 0
    assert summary["student_empty"]["schedule_count"] == 0
    assert summary["trainer_1_linked_to_s1"]["read_s1_plan_http"] == 200
    assert summary["trainer_1_linked_to_s1"]["read_s1_sched_http"] == 200
    assert summary["trainer_1_linked_to_s1"]["read_s1_sched_count"] == 3
    assert summary["trainer_1_linked_to_s1"]["ai_conv_for_s1_http"] == 200
    assert summary["trainer_1_linked_to_s1"]["ai_turn_status"] == "SUCCEEDED"
    assert summary["student_1"]["who_turn_status"] == "SUCCEEDED"
    assert summary["student_1"]["who_turn_citations"] >= 1
    assert summary["trainer_1_linked_to_s1"]["ai_turn_proposal_draft"] is None
    assert summary["outsider_no_access_to_s1"]["read_s1_plan_http"] in (403, 404)
    assert summary["outsider_no_access_to_s1"]["read_s1_sched_http"] in (403, 404)
    assert summary["outsider_no_access_to_s1"]["ai_conv_for_s1_http"] == 403
    assert summary["proposal_disabled_gateway"]["status"] == "DENIED"


def main() -> int:
    parser = argparse.ArgumentParser(description="Isolated Read-Only Mobile UAT Environment Manager")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("setup", help="Create isolated Postgres, migrate, and seed synthetic UAT data")
    sub.add_parser("restore", help="Wipe isolated schema, re-migrate, and restore synthetic sample data")
    rev = sub.add_parser("revoke-trainer", help="Revoke Trainer 1 access to Student 1")
    rev.add_argument("--end-relationship", action="store_true", help="Also end coaching_periods and coaching_relationships")
    sub.add_parser("verify", help="Run 0-paid-call end-to-end verification against isolated services")
    args = parser.parse_args()

    if args.cmd == "setup":
        cmd_setup()
    elif args.cmd == "restore":
        cmd_restore()
    elif args.cmd == "revoke-trainer":
        cmd_revoke(args.end_relationship)
    elif args.cmd == "verify":
        cmd_verify()
    return 0


if __name__ == "__main__":
    sys.exit(main())
