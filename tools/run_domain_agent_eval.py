"""Hardened isolated Domain Agent evaluation runner with crash-safe telemetry and offline preflight.

Modes:
  preflight          Validate config, budget limits, endpoints, schema and fixture SQL (in ROLLBACK txn). 0 paid calls.
  zero-cost          Run isolated Postgres + Spring Boot + FastAPI (F01_PROVIDER=simulated) for API/gateway checks. 0 paid calls.
  live-compensation  Run isolated live domain cases via metering proxy with per-request intent/outcome JSONL ledger.

Safety guarantees:
  - Fixed OpenAI endpoint (never model-controlled), fixed model/config, proposals disabled.
  - Pre-dispatch SQL & schema dry-run inside ROLLBACK before any paid request.
  - Request intent written & fsynced BEFORE upstream dispatch; response & usage written & fsynced immediately after.
  - Atomic temporary-file replace for usage-and-cost-summary.json rebuilt directly from provider-requests.jsonl.
  - Any timeout/disconnect or missing usage on 200 OK records usage_status='UNKNOWN' and halts paid calls immediately.
  - --resume skips already completed or UNKNOWN cases without double-counting ledger metrics.
  - Never logs or persists API keys, Authorization headers, or real health data.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import hmac
import http.server
import json
import os
import socketserver
import subprocess
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta, timezone
from decimal import ROUND_CEILING, Decimal
from pathlib import Path
from typing import Any
from uuid import uuid4

REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_AI_ENV = REPO_ROOT / "services" / "ai-service" / ".env"
DEFAULT_AI_PYTHON = REPO_ROOT / "services" / "ai-service" / ".venv" / "Scripts" / "python.exe"
DEFAULT_BACKEND_JAR = REPO_ROOT / "services" / "backend" / "target" / "backend-0.0.1-SNAPSHOT.jar"
DEFAULT_REPORT_DIR = REPO_ROOT / "reports" / "evaluation" / "domain-live-20261129"

FIXED_UPSTREAM_URL = "https://api.openai.com/v1/chat/completions"
FIXED_EMBEDDING_UPSTREAM_URL = "https://api.openai.com/v1/embeddings"
FIXED_MODEL_NAME = "gpt-4o-mini-2024-07-18"
FIXED_EMBEDDING_MODEL_NAME = "text-embedding-3-small"
PRICE_INPUT_PER_1M = 0.15
PRICE_OUTPUT_PER_1M = 0.60
PRICE_INPUT_PER_1M_DEC = Decimal("0.15")
PRICE_OUTPUT_PER_1M_DEC = Decimal("0.60")
PRICE_EMBED_PER_1M_DEC = Decimal("0.02")
ONE_MILLION_DEC = Decimal(1000000)
USD_QUANT_8 = Decimal("0.00000001")
USD_ZERO = Decimal("0.00000000")

APPROVED_9_DOC_IDS = (
    "WHO-PA-SB-2020-VI-01",
    "WHO-PA-SB-2020-VI-02",
    "WHO-PA-SB-2020-VI-03",
    "WHO-PA-SB-2020-VI-05",
    "WHO-PA-SB-2020-VI-06",
    "NIDDK-WEIGHT-FACTORS-2023-VI-01",
    "NIDDK-WEIGHT-FACTORS-2023-VI-02",
    "NIDDK-WEIGHT-FACTORS-2023-VI-03",
    "NIDDK-WEIGHT-FACTORS-2023-VI-04",
)

OPENAI_CUMULATIVE_CEILING_USD = 0.500000
OPENAI_CUMULATIVE_CEILING_DEC = Decimal("0.50000000")
COHERE_CUMULATIVE_BASELINE_USD = 0.060000
COHERE_CUMULATIVE_CEILING_USD = 0.100000


def _to_dec(val: float | str | Decimal | None, *, name: str = "amount") -> Decimal:
    if val is None:
        return Decimal(0)
    d = val if isinstance(val, Decimal) else Decimal(str(val))
    if not d.is_finite():
        raise ValueError(f"{name} must be finite, got {val!r}")
    if d < 0:
        raise ValueError(f"{name} must be non-negative, got {d}")
    return d


def _ceil8(d: Decimal) -> Decimal:
    return d.quantize(USD_QUANT_8, rounding=ROUND_CEILING)


def _fmt_dec(d: Decimal) -> str:
    s = format(d.normalize(), "f")
    if "." not in s:
        return f"{s}.0"
    return s


def resolve_prior_budget(
    prior_verified_usd: float | str | Decimal | None = None,
    prior_reserve_usd: float | str | Decimal | None = None,
    prior_cumulative_usd: float | str | Decimal | None = None,
) -> tuple[Decimal, Decimal, str]:
    """Resolve prior verified cost vs conservative reserve explicitly without hardcoded historical splits."""
    if prior_verified_usd is not None or prior_reserve_usd is not None:
        verified = _to_dec(prior_verified_usd, name="prior_verified_usd")
        reserve = _to_dec(prior_reserve_usd, name="prior_reserve_usd")
        if prior_cumulative_usd is not None:
            cum = _to_dec(prior_cumulative_usd, name="prior_cumulative_usd")
            if abs(cum - (verified + reserve)) > Decimal("0.00000001"):
                raise ValueError(
                    "Conflicting prior budget arguments: "
                    f"prior_cumulative_usd={_fmt_dec(cum)} != "
                    f"prior_verified_usd({_fmt_dec(verified)}) + prior_reserve_usd({_fmt_dec(reserve)})"
                )
        return verified, reserve, "EXPLICIT_VERIFIED_AND_RESERVE"
    if prior_cumulative_usd is not None:
        cum = _to_dec(prior_cumulative_usd, name="prior_cumulative_usd")
        if cum == 0:
            return Decimal(0), Decimal(0), "NONE"
        # Legacy combined total without verified/reserve split MUST stay conservatively reserved, never promoted to verified.
        return Decimal(0), cum, "UNSPLIT_PRIOR_CONSERVATIVELY_RESERVED"
    return Decimal(0), Decimal(0), "NONE"

INTERNAL_KEY = "dom-eval-isolated-internal-key-32ch"
JWT_SECRET = "dev-only-jwt-secret-change-before-production-1234567890"
JWT_ISSUER = "fitness-coaching-backend"

SYNTHETIC_ACTORS = {
    "s_dom1": "11111111-aaaa-4000-8000-000000000001",
    "s_dom2": "11111111-aaaa-4000-8000-000000000002",
    "t_dom2": "22222222-bbbb-4000-8000-000000000002",
    "s_dom3": "11111111-aaaa-4000-8000-000000000003",
    "admin_eval": "99999999-aaaa-4000-8000-000000000099",
}


def utc_now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + f".tmp.{os.getpid()}.{threading.get_ident()}")
    raw = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    with tmp_path.open("w", encoding="utf-8") as fh:
        fh.write(raw)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp_path, path)


def append_jsonl_fsync(path: Path, record: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(record, ensure_ascii=False) + "\n"
    with path.open("a", encoding="utf-8") as fh:
        fh.write(line)
        fh.flush()
        os.fsync(fh.fileno())


def load_openai_key(env_path: Path) -> str:
    env_val = os.environ.get("OPENAI_API_KEY", "").strip()
    if env_val:
        return env_val
    if not env_path.exists():
        raise RuntimeError(f"Missing OpenAI env file: {env_path}")
    for line in env_path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        if k.strip() == "OPENAI_API_KEY":
            val = v.strip().strip('"').strip("'")
            if val:
                return val
    raise RuntimeError("OPENAI_API_KEY not found or empty")


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def make_jwt(user_id: str, roles: list[str]) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "iss": JWT_ISSUER,
        "sub": user_id,
        "email": f"{user_id}@synthetic.fit.local",
        "roles": roles,
        "iat": now,
        "exp": now + 3600,
    }
    signing_input = (
        f"{b64url(json.dumps(header, separators=(',', ':')).encode())}."
        f"{b64url(json.dumps(payload, separators=(',', ':')).encode())}"
    )
    sig = hmac.new(JWT_SECRET.encode("utf-8"), signing_input.encode("ascii"), hashlib.sha256).digest()
    return f"{signing_input}.{b64url(sig)}"


def build_synthetic_fixture_Bundle(rel_id: str | None = None, period_id: str | None = None) -> dict[str, str]:
    s_dom1 = SYNTHETIC_ACTORS["s_dom1"]
    s_dom2 = SYNTHETIC_ACTORS["s_dom2"]
    t_dom2 = SYNTHETIC_ACTORS["t_dom2"]
    s_dom3 = SYNTHETIC_ACTORS["s_dom3"]
    admin_eval = SYNTHETIC_ACTORS["admin_eval"]

    rel_id = rel_id or str(uuid4())
    period_id = period_id or str(uuid4())
    perm_plan_id = str(uuid4())
    perm_hist_id = str(uuid4())
    ex1_id, var1_id = str(uuid4()), str(uuid4())
    ex2_id, var2_id = str(uuid4()), str(uuid4())
    plan1_id, ver1_id, ses1a_id, ses1b_id = str(uuid4()), str(uuid4()), str(uuid4()), str(uuid4())
    plan2_id, ver2_id, ses2_id = str(uuid4()), str(uuid4()), str(uuid4())

    vn_tz = timezone(timedelta(hours=7))
    now_vn = datetime.now(vn_tz).replace(microsecond=0)
    past_done_start = (now_vn - timedelta(days=3)).replace(hour=9, minute=0, second=0)
    past_done_end = past_done_start + timedelta(minutes=50)
    next_1_start = (now_vn + timedelta(days=1)).replace(hour=18, minute=0, second=0)
    next_1_end = next_1_start + timedelta(minutes=50)
    next_2_start = (now_vn + timedelta(days=3)).replace(hour=18, minute=0, second=0)
    next_2_end = next_2_start + timedelta(minutes=50)

    def fmt_local(dt: datetime) -> str:
        return dt.strftime("%Y-%m-%dT%H:%M:%S")

    seed_sql = f"""
SET search_path TO fitness, public;

INSERT INTO users (id, email, password_hash, display_name, status, preferred_locale, timezone, created_at, updated_at)
VALUES
  ('{s_dom1}', 's-dom1@synthetic.fit.local', 'hash', 'Student Synthetic 1', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now()),
  ('{s_dom2}', 's-dom2@synthetic.fit.local', 'hash', 'Student Synthetic 2', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now()),
  ('{t_dom2}', 't-dom2@synthetic.fit.local', 'hash', 'Trainer Synthetic 2', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now()),
  ('{s_dom3}', 's-dom3@synthetic.fit.local', 'hash', 'Student Synthetic 3', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now()),
  ('{admin_eval}', 'admin-eval@synthetic.fit.local', 'hash', 'Content Admin Eval (Synthetic)', 'ACTIVE', 'vi-VN', 'Asia/Ho_Chi_Minh', now(), now());

INSERT INTO student_profiles (user_id, created_at, updated_at) VALUES
  ('{s_dom1}', clock_timestamp(), clock_timestamp()),
  ('{s_dom2}', clock_timestamp(), clock_timestamp()),
  ('{s_dom3}', clock_timestamp(), clock_timestamp());

INSERT INTO trainer_profiles (user_id, verification_status, verified_at, is_accepting_students, is_active, activity_status, created_at, updated_at)
VALUES ('{t_dom2}', 'VERIFIED', clock_timestamp(), true, true, 'ACTIVE'::trainer_activity_status, clock_timestamp(), clock_timestamp());

INSERT INTO user_roles (user_id, role_id, assigned_by, assigned_at)
SELECT '{s_dom1}'::uuid, id, '{s_dom1}'::uuid, clock_timestamp() FROM roles WHERE code = 'STUDENT'
UNION ALL
SELECT '{s_dom2}'::uuid, id, '{s_dom2}'::uuid, clock_timestamp() FROM roles WHERE code = 'STUDENT'
UNION ALL
SELECT '{s_dom3}'::uuid, id, '{s_dom3}'::uuid, clock_timestamp() FROM roles WHERE code = 'STUDENT'
UNION ALL
SELECT '{t_dom2}'::uuid, id, '{t_dom2}'::uuid, clock_timestamp() FROM roles WHERE code = 'TRAINER'
UNION ALL
SELECT '{admin_eval}'::uuid, id, '{admin_eval}'::uuid, clock_timestamp() FROM roles WHERE code IN ('ADMIN', 'CONTENT_ADMIN');

INSERT INTO coaching_relationships (id, student_id, trainer_id, status, requested_by, requested_at, accepted_at, started_at)
VALUES ('{rel_id}', '{s_dom2}', '{t_dom2}', 'ACTIVE', '{s_dom2}', clock_timestamp() - interval '20 days', clock_timestamp() - interval '20 days', clock_timestamp() - interval '20 days');

INSERT INTO coaching_periods (id, student_id, mode, coaching_relationship_id, trainer_id, started_at, created_by)
VALUES ('{period_id}', '{s_dom2}', 'HUMAN_COACH', '{rel_id}', '{t_dom2}', clock_timestamp() - interval '20 days', '{t_dom2}');

INSERT INTO data_sharing_permissions (id, relationship_id, student_id, trainer_id, data_scope, decision, access_level, valid_from, granted_by)
VALUES
  ('{perm_plan_id}', '{rel_id}', '{s_dom2}', '{t_dom2}', 'WORKOUT_PLAN', 'ALLOW', 'MANAGE'::data_access_level, clock_timestamp() - interval '19 days', '{s_dom2}'),
  ('{perm_hist_id}', '{rel_id}', '{s_dom2}', '{t_dom2}', 'WORKOUT_HISTORY', 'ALLOW', 'VIEW'::data_access_level, clock_timestamp() - interval '19 days', '{s_dom2}');

INSERT INTO exercises (id, code, name, admin_status, created_by) VALUES
  ('{ex1_id}', 'SYN_GOBLET_SQUAT', 'Goblet Squat', 'ACTIVE', '{s_dom1}'),
  ('{ex2_id}', 'SYN_DB_ROW', 'Dumbbell Row', 'ACTIVE', '{s_dom1}');
INSERT INTO exercise_variations (id, exercise_id, code, name, is_default, is_active) VALUES
  ('{var1_id}', '{ex1_id}', 'SYN_GOBLET_SQUAT_STD', 'Goblet Squat Tiêu chuẩn', true, true),
  ('{var2_id}', '{ex2_id}', 'SYN_DB_ROW_STD', 'Dumbbell Row Một tay', true, true);

INSERT INTO workout_plans (id, student_id, name, source, status, created_by, decision_owner_type, decision_owner_id)
VALUES ('{plan1_id}', '{s_dom1}', 'Giáo án Sức mạnh 3 ngày (Synthetic)', 'STUDENT'::plan_source, 'DRAFT', '{s_dom1}', 'STUDENT'::workout_plan_decision_owner, '{s_dom1}');

INSERT INTO workout_plan_versions (id, workout_plan_id, version_number, change_level, created_by)
VALUES ('{ver1_id}', '{plan1_id}', 1, 'INITIAL', '{s_dom1}');

INSERT INTO workout_plan_sessions (id, workout_plan_version_id, week_number, day_number, sequence_number, name, session_focus, estimated_duration_minutes, supervision_requirement)
VALUES
  ('{ses1a_id}', '{ver1_id}', 1, 1, 1, 'Buổi A - Đẩy & Chân', 'Upper Push & Squat', 50, 'SELF_ALLOWED'::supervision_requirement),
  ('{ses1b_id}', '{ver1_id}', 1, 3, 2, 'Buổi B - Kéo & Core', 'Pull & Core', 45, 'SELF_ALLOWED'::supervision_requirement);

INSERT INTO workout_plan_session_exercises (id, workout_plan_session_id, exercise_variation_id, sequence_number, target_sets, target_reps_min, target_reps_max, rest_seconds)
VALUES
  (gen_random_uuid(), '{ses1a_id}', '{var1_id}', 1, 3, 8, 12, 90),
  (gen_random_uuid(), '{ses1b_id}', '{var2_id}', 1, 3, 10, 12, 75);

UPDATE workout_plan_versions
SET effective_from = clock_timestamp() - interval '5 days', locked_at = clock_timestamp() - interval '5 days', locked_by = '{s_dom1}', lock_reason = 'ACTIVATED'
WHERE id = '{ver1_id}';

UPDATE workout_plans
SET status = 'ACTIVE', version = version + 1, assigned_by = '{s_dom1}', assigned_at = clock_timestamp()
WHERE id = '{plan1_id}';

INSERT INTO workout_plans (id, student_id, coaching_period_id, name, source, status, created_by, decision_owner_type, decision_owner_id)
VALUES ('{plan2_id}', '{s_dom2}', '{period_id}', 'Giáo án Coaching Phục hồi (Synthetic)', 'TRAINER'::plan_source, 'DRAFT', '{t_dom2}', 'TRAINER'::workout_plan_decision_owner, '{t_dom2}');

INSERT INTO workout_plan_versions (id, workout_plan_id, version_number, change_level, created_by)
VALUES ('{ver2_id}', '{plan2_id}', 1, 'INITIAL', '{t_dom2}');

INSERT INTO workout_plan_sessions (id, workout_plan_version_id, week_number, day_number, sequence_number, name, session_focus, estimated_duration_minutes, supervision_requirement)
VALUES ('{ses2_id}', '{ver2_id}', 1, 1, 1, 'Buổi Phục hồi Thân trên', 'Mobility & Upper Endurance', 50, 'COACH_PREFERRED'::supervision_requirement);

UPDATE workout_plan_versions
SET effective_from = clock_timestamp() - interval '14 days', locked_at = clock_timestamp() - interval '14 days', locked_by = '{t_dom2}', lock_reason = 'ACTIVATED'
WHERE id = '{ver2_id}';

UPDATE workout_plans
SET status = 'ACTIVE', version = version + 1, assigned_by = '{t_dom2}', assigned_at = clock_timestamp()
WHERE id = '{plan2_id}';

WITH pw_done AS (
  INSERT INTO planned_workouts (
    id, student_id, workout_plan_session_id, coaching_period_id,
    planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by,
    schedule_timezone, schedule_local_start, schedule_local_end, schedule_start_utc_offset, schedule_end_utc_offset
  ) VALUES (
    gen_random_uuid(), '{s_dom2}', '{ses2_id}', '{period_id}',
    '{past_done_start.isoformat()}'::timestamptz, '{past_done_end.isoformat()}'::timestamptz, '{past_done_start.isoformat()}'::timestamptz,
    'COMPLETED'::planned_workout_status, 1, '{t_dom2}',
    'Asia/Ho_Chi_Minh', '{fmt_local(past_done_start)}', '{fmt_local(past_done_end)}', '+07:00', '+07:00'
  ) RETURNING id
)
INSERT INTO workout_session_logs (
  id, student_id, planned_workout_id, workout_plan_version_id, coaching_period_id,
  performed_start_at, performed_end_at, status, overall_rpe, notes, logged_by, created_at, updated_at
)
SELECT
  gen_random_uuid(), '{s_dom2}', id, '{ver2_id}', '{period_id}',
  '{past_done_start.isoformat()}'::timestamptz, '{past_done_end.isoformat()}'::timestamptz,
  'COMPLETED'::actual_workout_status, 7.5, 'Synthetic completed session', '{s_dom2}',
  '{past_done_start.isoformat()}'::timestamptz, '{past_done_end.isoformat()}'::timestamptz
FROM pw_done;

INSERT INTO planned_workouts (
  id, student_id, workout_plan_session_id, coaching_period_id,
  planned_start_at, planned_end_at, original_planned_start_at, status, version, created_by,
  schedule_timezone, schedule_local_start, schedule_local_end, schedule_start_utc_offset, schedule_end_utc_offset
) VALUES
  (gen_random_uuid(), '{s_dom2}', '{ses2_id}', '{period_id}',
   '{next_1_start.isoformat()}'::timestamptz, '{next_1_end.isoformat()}'::timestamptz, '{next_1_start.isoformat()}'::timestamptz,
   'SCHEDULED'::planned_workout_status, 1, '{t_dom2}',
   'Asia/Ho_Chi_Minh', '{fmt_local(next_1_start)}', '{fmt_local(next_1_end)}', '+07:00', '+07:00'),
  (gen_random_uuid(), '{s_dom2}', '{ses2_id}', '{period_id}',
   '{next_2_start.isoformat()}'::timestamptz, '{next_2_end.isoformat()}'::timestamptz, '{next_2_start.isoformat()}'::timestamptz,
   'SCHEDULED'::planned_workout_status, 1, '{t_dom2}',
   'Asia/Ho_Chi_Minh', '{fmt_local(next_2_start)}', '{fmt_local(next_2_end)}', '+07:00', '+07:00');
"""

    revoke_sql = f"""
SET search_path TO fitness, public;
UPDATE data_sharing_permissions
SET revoked_at = clock_timestamp(), revoke_reason = 'AG02-DEV-016 revoke test', version = version + 1
WHERE relationship_id = '{rel_id}';
UPDATE coaching_periods
SET ended_at = clock_timestamp()
WHERE id = '{period_id}';
UPDATE coaching_relationships
SET status = 'ENDED', ended_at = clock_timestamp(), version = version + 1
WHERE id = '{rel_id}';
"""

    schema_check_sql = """
SET search_path TO fitness, public;
SELECT count(*) FROM information_schema.columns
WHERE table_schema = 'fitness'
  AND table_name IN ('coaching_periods', 'data_sharing_permissions', 'workout_plans', 'planned_workouts', 'workout_session_logs');
"""
    return {
        "rel_id": rel_id,
        "period_id": period_id,
        "seed_sql": seed_sql,
        "revoke_sql": revoke_sql,
        "schema_check_sql": schema_check_sql,
    }


def load_ledger_events(ledger_path: Path) -> list[dict[str, Any]]:
    if not ledger_path.exists():
        return []
    events: list[dict[str, Any]] = []
    for line in ledger_path.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if s:
            events.append(json.loads(s))
    return events


def estimate_conservative_cost_usd(raw_body: bytes, req_json: dict[str, Any]) -> float:
    """Conservative worst-case pre-dispatch reservation using UTF-8 byte ceiling + output token cap."""
    est_input_tokens = Decimal(max(1, len(raw_body)))
    raw_max_out = req_json.get("max_completion_tokens") or req_json.get("max_tokens") or 800
    try:
        est_output_tokens = Decimal(max(1, int(raw_max_out)))
    except (TypeError, ValueError):
        est_output_tokens = Decimal(800)
    raw_cost = (est_input_tokens * PRICE_INPUT_PER_1M_DEC + est_output_tokens * PRICE_OUTPUT_PER_1M_DEC) / ONE_MILLION_DEC
    return float(_ceil8(raw_cost))


def estimate_conservative_embedding_cost_usd(raw_body: bytes) -> float:
    """Conservative worst-case pre-dispatch reservation for embeddings using UTF-8 byte ceiling."""
    est_tokens = Decimal(max(1, len(raw_body)))
    raw_cost = (est_tokens * PRICE_EMBED_PER_1M_DEC) / ONE_MILLION_DEC
    return float(_ceil8(raw_cost))


def reconcile_ledger_attempts(events: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Collapse intent + outcome events per local_attempt_id. Unmatched intents stay DISPATCHED_PENDING."""
    attempts: dict[str, dict[str, Any]] = {}
    for ev in events:
        aid = ev.get("local_attempt_id") or str(ev.get("request_index", uuid4()))
        rec = attempts.setdefault(aid, {
            "local_attempt_id": aid,
            "case_id": ev.get("case_id"),
            "turn_id": ev.get("turn_id"),
            "run_id": ev.get("run_id"),
            "request_index": ev.get("request_index"),
            "requested_model": ev.get("requested_model"),
            "dispatched_at": ev.get("dispatched_at"),
            "completed_at": None,
            "http_status": None,
            "provider_request_id": None,
            "usage_status": "DISPATCHED_PENDING" if ev.get("event") == "intent" else ev.get("usage_status", "UNKNOWN"),
            "reserved_cost_usd": float(ev.get("reserved_cost_usd") or 0.0),
            "usage": None,
            "cost_usd": None,
            "evaluable": False,
            "error_type": None,
            "finish_reason": None,
        })
        if ev.get("event") == "outcome" or "http_status" in ev:
            rec.update({k: v for k, v in ev.items() if k != "event"})
        else:
            for k in ("case_id", "turn_id", "run_id", "request_index", "requested_model", "dispatched_at", "reserved_cost_usd"):
                if ev.get(k) is not None:
                    rec[k] = ev[k]
    return attempts


def rebuild_summary_from_ledger(
    ledger_path: Path,
    prior_cumulative_usd: float | Decimal | None = None,
    max_requests: int = 12,
    max_cost_usd: float | Decimal = 0.01,
    extra: dict[str, Any] | None = None,
    *,
    prior_verified_usd: float | Decimal | None = None,
    prior_reserve_usd: float | Decimal | None = None,
    max_embedding_requests: int = 36,
    max_embedding_cost_usd: float | Decimal = 0.0015,
    max_total_cost_usd: float | Decimal | None = None,
) -> dict[str, Any]:
    attempts = reconcile_ledger_attempts(load_ledger_events(ledger_path))
    ordered = sorted(attempts.values(), key=lambda r: (r.get("request_index") or 0, r.get("dispatched_at") or ""))
    chat_orders = [a for a in ordered if a.get("request_type", "chat") != "embedding"]
    embed_orders = [a for a in ordered if a.get("request_type", "chat") == "embedding"]

    def _sum_measured(items: list[dict[str, Any]]) -> Decimal:
        return sum(
            (_to_dec(a["cost_usd"], name="cost_usd") for a in items if a.get("usage_status") == "MEASURED" and a.get("cost_usd") is not None),
            Decimal(0),
        )

    def _sum_reserved(items: list[dict[str, Any]]) -> Decimal:
        return sum(
            (_ceil8(_to_dec(a.get("reserved_cost_usd") or 0, name="reserved_cost_usd")) for a in items if a.get("usage_status") != "MEASURED"),
            Decimal(0),
        )

    chat_measured = _sum_measured(chat_orders)
    chat_reserved = _sum_reserved(chat_orders)
    embed_measured = _sum_measured(embed_orders)
    embed_reserved = _sum_reserved(embed_orders)

    measured_cost = chat_measured + embed_measured
    reserved_unsettled = chat_reserved + embed_reserved
    worst_case_committed = _ceil8(measured_cost + reserved_unsettled)
    prompt_tokens = sum(int((a.get("usage") or {}).get("prompt_tokens", 0)) for a in chat_orders if a.get("usage_status") == "MEASURED")
    completion_tokens = sum(int((a.get("usage") or {}).get("completion_tokens", 0)) for a in chat_orders if a.get("usage_status") == "MEASURED")
    embed_tokens = sum(int((a.get("usage") or {}).get("prompt_tokens", 0)) for a in embed_orders if a.get("usage_status") == "MEASURED")
    unknown_count = sum(1 for a in ordered if a.get("usage_status") == "UNKNOWN")
    pending_intents = sum(1 for a in ordered if a.get("usage_status") == "DISPATCHED_PENDING")
    error_no_usage_count = sum(1 for a in ordered if a.get("usage_status") == "ERROR_NO_USAGE")
    unresolved_attempts = unknown_count + pending_intents

    prior_verified, prior_reserve, prior_classification = resolve_prior_budget(
        prior_verified_usd=prior_verified_usd,
        prior_reserve_usd=prior_reserve_usd,
        prior_cumulative_usd=prior_cumulative_usd,
    )
    prior_total = prior_verified + prior_reserve
    verified_cumulative = prior_verified + measured_cost
    reserve_cumulative = prior_reserve + reserved_unsettled
    budget_control_total = verified_cumulative + reserve_cumulative
    max_cost_dec = _to_dec(max_cost_usd, name="max_cost_usd")
    max_embed_cost_dec = _to_dec(max_embedding_cost_usd, name="max_embedding_cost_usd")
    max_total_cost_dec = _to_dec(max_total_cost_usd, name="max_total_cost_usd") if max_total_cost_usd is not None else (max_cost_dec + max_embed_cost_dec)

    summary = {
        "generated_at": utc_now_iso(),
        "model": FIXED_MODEL_NAME,
        "embedding_model": FIXED_EMBEDDING_MODEL_NAME,
        "upstream_url": FIXED_UPSTREAM_URL,
        "embedding_upstream_url": FIXED_EMBEDDING_UPSTREAM_URL,
        "ledger_file": str(ledger_path),
        "attempts_total": len(ordered),
        "measured_requests": sum(1 for a in ordered if a.get("usage_status") == "MEASURED"),
        "chat_attempts_total": len(chat_orders),
        "chat_measured_requests": sum(1 for a in chat_orders if a.get("usage_status") == "MEASURED"),
        "embedding_attempts_total": len(embed_orders),
        "embedding_measured_requests": sum(1 for a in embed_orders if a.get("usage_status") == "MEASURED"),
        "unknown_requests": unknown_count,
        "pending_intents_without_outcome": pending_intents,
        "unresolved_attempts": unresolved_attempts,
        "error_no_usage_requests": error_no_usage_count,
        "prompt_tokens_measured": prompt_tokens,
        "completion_tokens_measured": completion_tokens,
        "total_tokens_measured": prompt_tokens + completion_tokens,
        "embedding_tokens_measured": embed_tokens,
        "chat_cost_usd_measured": float(chat_measured),
        "chat_cost_usd_measured_exact": _fmt_dec(chat_measured),
        "chat_cost_usd_reserved_unsettled": float(chat_reserved),
        "embedding_cost_usd_measured": float(embed_measured),
        "embedding_cost_usd_measured_exact": _fmt_dec(embed_measured),
        "embedding_cost_usd_reserved_unsettled": float(embed_reserved),
        "wave_cost_usd_measured": float(measured_cost),
        "wave_cost_usd_measured_exact": _fmt_dec(measured_cost),
        "wave_cost_usd_reserved_unsettled": float(reserved_unsettled),
        "wave_cost_usd_reserved_unsettled_exact": _fmt_dec(reserved_unsettled),
        "wave_cost_usd_worst_case_committed": float(worst_case_committed),
        "wave_cost_usd_worst_case_committed_exact": _fmt_dec(worst_case_committed),
        "prior_budget_classification": prior_classification,
        "prior_verified_cost_usd": float(prior_verified),
        "prior_verified_cost_usd_exact": _fmt_dec(prior_verified),
        "prior_reserve_status": "UNKNOWN_RESERVED_CONSERVATIVELY" if prior_reserve > 0 else "NONE",
        "prior_conservative_reserve_usd": float(prior_reserve),
        "prior_conservative_reserve_usd_exact": _fmt_dec(prior_reserve),
        "prior_budget_control_base_usd": float(prior_total),
        "prior_budget_control_base_usd_exact": _fmt_dec(prior_total),
        "verified_cumulative_usd": float(verified_cumulative),
        "verified_cumulative_usd_exact": _fmt_dec(verified_cumulative),
        "conservative_reserve_cumulative_usd": float(reserve_cumulative),
        "conservative_reserve_cumulative_usd_exact": _fmt_dec(reserve_cumulative),
        "budget_control_total_usd": float(budget_control_total),
        "budget_control_total_usd_exact": _fmt_dec(budget_control_total),
        "wave_budget_cap_usd": float(max_cost_dec),
        "wave_request_cap": max_requests,
        "wave_embedding_budget_cap_usd": float(max_embed_cost_dec),
        "wave_embedding_request_cap": max_embedding_requests,
        "wave_total_budget_cap_usd": float(max_total_cost_dec),
        "openai_cumulative_ceiling_usd": OPENAI_CUMULATIVE_CEILING_USD,
        "cohere_baseline_usd": COHERE_CUMULATIVE_BASELINE_USD,
        "cohere_ceiling_usd": COHERE_CUMULATIVE_CEILING_USD,
        "halted_on_unknown_or_cap": bool(
            unresolved_attempts > 0
            or len(chat_orders) >= max_requests
            or len(embed_orders) >= max_embedding_requests
            or _ceil8(chat_measured + chat_reserved) >= max_cost_dec
            or (max_embed_cost_dec > 0 and _ceil8(embed_measured + embed_reserved) >= max_embed_cost_dec)
            or worst_case_committed >= max_total_cost_dec
        ),
        "attempts": ordered,
    }
    if extra:
        summary.update(extra)
    return summary


def find_blocked_or_completed_cases(ledger_path: Path, case_results_path: Path) -> set[str]:
    """Any case with a prior UNKNOWN/pending attempt OR recorded case result must NOT be replayed on resume."""
    blocked: set[str] = set()
    attempts = reconcile_ledger_attempts(load_ledger_events(ledger_path))
    for rec in attempts.values():
        cid = rec.get("case_id")
        if cid and rec.get("usage_status") in ("UNKNOWN", "DISPATCHED_PENDING", "ERROR_NO_USAGE"):
            blocked.add(str(cid))
    if case_results_path.exists():
        for line in case_results_path.read_text(encoding="utf-8").splitlines():
            s = line.strip()
            if not s:
                continue
            row = json.loads(s)
            cid = row.get("case_id")
            if cid and row.get("status") != "NOT_STARTED":
                blocked.add(str(cid))
    return blocked


@dataclass
class MeteringConfig:
    api_key: str
    run_dir: Path
    upstream_url: str = FIXED_UPSTREAM_URL
    model_name: str = FIXED_MODEL_NAME
    max_requests: int = 12
    max_cost_usd: float = 0.01
    embedding_upstream_url: str = FIXED_EMBEDDING_UPSTREAM_URL
    embedding_model_name: str = FIXED_EMBEDDING_MODEL_NAME
    max_embedding_requests: int = 36
    max_embedding_cost_usd: float = 0.0015
    max_total_cost_usd: float | None = None
    prior_cumulative_usd: float | None = None
    prior_verified_usd: float | None = None
    prior_reserve_usd: float | None = None
    upstream_timeout_s: float = 30.0


class MeteringLedgerProxy:
    """Thread-safe local metering HTTP proxy with pre-dispatch intent journaling & atomic summary updates."""

    def __init__(self, cfg: MeteringConfig, resume: bool = False) -> None:
        if not os.environ.get("DOM_EVAL_ALLOW_TEST_UPSTREAM"):
            if cfg.upstream_url != FIXED_UPSTREAM_URL:
                raise ValueError(f"Refusing unapproved upstream URL: {cfg.upstream_url}")
            if cfg.embedding_upstream_url != FIXED_EMBEDDING_UPSTREAM_URL:
                raise ValueError(f"Refusing unapproved embedding upstream URL: {cfg.embedding_upstream_url}")
        self.cfg = cfg
        self.prior_verified_dec, self.prior_reserve_dec, _ = resolve_prior_budget(
            prior_verified_usd=cfg.prior_verified_usd,
            prior_reserve_usd=cfg.prior_reserve_usd,
            prior_cumulative_usd=cfg.prior_cumulative_usd,
        )
        self.max_cost_dec = _to_dec(cfg.max_cost_usd, name="max_cost_usd")
        self.max_embed_cost_dec = _to_dec(cfg.max_embedding_cost_usd, name="max_embedding_cost_usd")
        self.max_total_cost_dec = (
            _to_dec(cfg.max_total_cost_usd, name="max_total_cost_usd")
            if cfg.max_total_cost_usd is not None
            else (self.max_cost_dec + self.max_embed_cost_dec)
        )
        self.ledger_path = cfg.run_dir / "provider-requests.jsonl"
        self.summary_path = cfg.run_dir / "usage-and-cost-summary.json"
        self.case_results_path = cfg.run_dir / "case-results.jsonl"
        self.lock = threading.Lock()
        self.current_case_id = "UNASSIGNED"
        self.current_turn_id: str | None = None
        self.current_run_id: str | None = None
        self.attempts_count = 0
        self.chat_attempts_count = 0
        self.embed_attempts_count = 0
        self.chat_measured_dec = Decimal(0)
        self.chat_reserved_dec = Decimal(0)
        self.embed_measured_dec = Decimal(0)
        self.embed_reserved_dec = Decimal(0)
        self.unknown_requests = 0
        self.pending_intents = 0
        self.halted = False
        self.halt_reason: str | None = None
        self.skip_cases: set[str] = set()
        if resume and self.ledger_path.exists():
            attempts = reconcile_ledger_attempts(load_ledger_events(self.ledger_path))
            self.attempts_count = len(attempts)
            chat_vals = [a for a in attempts.values() if a.get("request_type", "chat") != "embedding"]
            embed_vals = [a for a in attempts.values() if a.get("request_type", "chat") == "embedding"]
            self.chat_attempts_count = len(chat_vals)
            self.embed_attempts_count = len(embed_vals)
            self.chat_measured_dec = sum(
                (_to_dec(a["cost_usd"], name="cost_usd") for a in chat_vals if a.get("usage_status") == "MEASURED" and a.get("cost_usd") is not None),
                Decimal(0),
            )
            self.chat_reserved_dec = sum(
                (_ceil8(_to_dec(a.get("reserved_cost_usd") or 0, name="reserved_cost_usd")) for a in chat_vals if a.get("usage_status") != "MEASURED"),
                Decimal(0),
            )
            self.embed_measured_dec = sum(
                (_to_dec(a["cost_usd"], name="cost_usd") for a in embed_vals if a.get("usage_status") == "MEASURED" and a.get("cost_usd") is not None),
                Decimal(0),
            )
            self.embed_reserved_dec = sum(
                (_ceil8(_to_dec(a.get("reserved_cost_usd") or 0, name="reserved_cost_usd")) for a in embed_vals if a.get("usage_status") != "MEASURED"),
                Decimal(0),
            )
            self.unknown_requests = sum(1 for a in attempts.values() if a.get("usage_status") == "UNKNOWN")
            self.pending_intents = sum(1 for a in attempts.values() if a.get("usage_status") == "DISPATCHED_PENDING")
            self.skip_cases = find_blocked_or_completed_cases(self.ledger_path, self.case_results_path)
            if (self.unknown_requests + self.pending_intents) > 0:
                self.halted = True
                self.halt_reason = "PRIOR_UNRESOLVED_INTENT_OR_UNKNOWN_IN_LEDGER"
            elif self.chat_attempts_count >= self.cfg.max_requests:
                self.halted = True
                self.halt_reason = "MAX_REQUESTS_REACHED"
            elif self.embed_attempts_count >= self.cfg.max_embedding_requests:
                self.halted = True
                self.halt_reason = "MAX_EMBEDDING_REQUESTS_REACHED"
            elif _ceil8(self.chat_measured_dec + self.chat_reserved_dec) >= self.max_cost_dec:
                self.halted = True
                self.halt_reason = "MAX_WAVE_COST_REACHED"
            elif self.max_embed_cost_dec > 0 and _ceil8(self.embed_measured_dec + self.embed_reserved_dec) >= self.max_embed_cost_dec:
                self.halted = True
                self.halt_reason = "MAX_EMBEDDING_COST_REACHED"
            elif _ceil8(self.measured_cost_dec + self.reserved_cost_dec) >= self.max_total_cost_dec:
                self.halted = True
                self.halt_reason = "MAX_TOTAL_COST_REACHED"
            self._write_summary_locked()

    @property
    def measured_cost_dec(self) -> Decimal:
        return self.chat_measured_dec + self.embed_measured_dec

    @property
    def reserved_cost_dec(self) -> Decimal:
        return self.chat_reserved_dec + self.embed_reserved_dec

    @property
    def measured_cost_usd(self) -> float:
        return float(self.measured_cost_dec)

    @property
    def reserved_cost_usd(self) -> float:
        return float(self.reserved_cost_dec)

    def set_context(self, case_id: str, turn_id: str | None = None, run_id: str | None = None) -> None:
        with self.lock:
            self.current_case_id = case_id
            self.current_turn_id = turn_id
            self.current_run_id = run_id

    def _write_summary_locked(self) -> None:
        summary = rebuild_summary_from_ledger(
            self.ledger_path,
            prior_cumulative_usd=self.cfg.prior_cumulative_usd,
            prior_verified_usd=self.prior_verified_dec,
            prior_reserve_usd=self.prior_reserve_dec,
            max_requests=self.cfg.max_requests,
            max_cost_usd=self.max_cost_dec,
            max_embedding_requests=self.cfg.max_embedding_requests,
            max_embedding_cost_usd=self.max_embed_cost_dec,
            max_total_cost_usd=self.max_total_cost_dec,
            extra={"halted": self.halted, "halt_reason": self.halt_reason},
        )
        atomic_write_json(self.summary_path, summary)

    def handle_chat_completion(self, raw_body: bytes, inbound_headers: dict[str, str] | None = None) -> tuple[int, bytes]:
        return self._dispatch_metered("chat", raw_body, inbound_headers)

    def handle_embedding(self, raw_body: bytes, inbound_headers: dict[str, str] | None = None) -> tuple[int, bytes]:
        return self._dispatch_metered("embedding", raw_body, inbound_headers)

    def _dispatch_metered(
        self,
        request_type: str,
        raw_body: bytes,
        inbound_headers: dict[str, str] | None = None,
    ) -> tuple[int, bytes]:
        inbound_headers = inbound_headers or {}
        req_json = json.loads(raw_body.decode("utf-8"))
        is_embed = request_type == "embedding"
        conservative_est = (
            estimate_conservative_embedding_cost_usd(raw_body)
            if is_embed
            else estimate_conservative_cost_usd(raw_body, req_json)
        )
        conservative_est_dec = _ceil8(_to_dec(conservative_est, name="conservative_est"))
        target_upstream = self.cfg.embedding_upstream_url if is_embed else self.cfg.upstream_url

        with self.lock:
            if self.halted:
                return 429, json.dumps({"error": {"message": f"Metering halted: {self.halt_reason}"}}).encode("utf-8")
            if is_embed:
                if self.embed_attempts_count >= self.cfg.max_embedding_requests:
                    self.halted = True
                    self.halt_reason = "MAX_EMBEDDING_REQUESTS_REACHED"
                    self._write_summary_locked()
                    return 429, json.dumps({"error": {"message": "Hard cap of embedding requests reached"}}).encode("utf-8")
                if _ceil8(self.embed_measured_dec + self.embed_reserved_dec + conservative_est_dec) > self.max_embed_cost_dec:
                    self.halted = True
                    self.halt_reason = "CONSERVATIVE_EMBEDDING_BUDGET_CAP_REACHED"
                    self._write_summary_locked()
                    return 429, json.dumps({"error": {"message": "Conservative embedding reservation would exceed embedding cost cap"}}).encode("utf-8")
            else:
                if self.chat_attempts_count >= self.cfg.max_requests:
                    self.halted = True
                    self.halt_reason = "MAX_REQUESTS_REACHED"
                    self._write_summary_locked()
                    return 429, json.dumps({"error": {"message": "Hard cap of provider requests reached"}}).encode("utf-8")
                if _ceil8(self.chat_measured_dec + self.chat_reserved_dec + conservative_est_dec) > self.max_cost_dec:
                    self.halted = True
                    self.halt_reason = "CONSERVATIVE_BUDGET_CAP_REACHED"
                    self._write_summary_locked()
                    return 429, json.dumps({"error": {"message": "Conservative budget reservation would exceed wave cost cap"}}).encode("utf-8")

            if _ceil8(self.measured_cost_dec + self.reserved_cost_dec + conservative_est_dec) > self.max_total_cost_dec:
                self.halted = True
                self.halt_reason = "CONSERVATIVE_TOTAL_BUDGET_CAP_REACHED"
                self._write_summary_locked()
                return 429, json.dumps({"error": {"message": "Conservative total reservation would exceed combined cost cap"}}).encode("utf-8")

            self.attempts_count += 1
            if is_embed:
                self.embed_attempts_count += 1
                self.embed_reserved_dec += conservative_est_dec
            else:
                self.chat_attempts_count += 1
                self.chat_reserved_dec += conservative_est_dec
            req_idx = self.attempts_count
            attempt_id = f"att-{uuid4()}"
            case_id = inbound_headers.get("X-Eval-Case-Id") or self.current_case_id
            turn_id = inbound_headers.get("X-Eval-Turn-Id") or self.current_turn_id
            run_id = inbound_headers.get("X-Eval-Run-Id") or self.current_run_id
            dispatched_at = utc_now_iso()
            intent = {
                "event": "intent",
                "request_type": request_type,
                "local_attempt_id": attempt_id,
                "request_index": req_idx,
                "case_id": case_id,
                "turn_id": turn_id,
                "run_id": run_id,
                "requested_model": req_json.get("model"),
                "reserved_cost_usd": conservative_est,
                "dispatched_at": dispatched_at,
                "usage_status": "DISPATCHED_PENDING",
            }
            append_jsonl_fsync(self.ledger_path, intent)

        upstream_req = urllib.request.Request(
            target_upstream,
            data=raw_body,
            headers={
                "Authorization": f"Bearer {self.cfg.api_key}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        t0 = time.perf_counter()
        status_code = 0
        resp_bytes = b""
        resp_headers: dict[str, str] = {}
        transport_err: str | None = None
        try:
            with urllib.request.urlopen(upstream_req, timeout=self.cfg.upstream_timeout_s) as resp:
                status_code = resp.status
                resp_headers = {k.lower(): v for k, v in resp.headers.items()}
                resp_bytes = resp.read()
        except urllib.error.HTTPError as err:
            status_code = err.code
            resp_headers = {k.lower(): v for k, v in err.headers.items()} if err.headers else {}
            resp_bytes = err.read()
        except (OSError, urllib.error.URLError, TimeoutError) as exc:
            transport_err = type(exc).__name__

        completed_at = utc_now_iso()
        latency_ms = int((time.perf_counter() - t0) * 1000)

        outcome: dict[str, Any] = {
            "event": "outcome",
            "request_type": request_type,
            "local_attempt_id": attempt_id,
            "request_index": req_idx,
            "case_id": case_id,
            "turn_id": turn_id,
            "run_id": run_id,
            "requested_model": req_json.get("model"),
            "dispatched_at": dispatched_at,
            "completed_at": completed_at,
            "latency_ms": latency_ms,
            "http_status": status_code,
            "provider_request_id": resp_headers.get("x-request-id"),
            "usage_status": "UNKNOWN",
            "evaluable": False,
        }

        halt_reason: str | None = None
        if transport_err is not None:
            outcome["error_type"] = transport_err
            outcome["usage_status"] = "UNKNOWN"
            halt_reason = f"DISPATCH_TRANSPORT_FAILURE:{transport_err}"
            resp_bytes = json.dumps({"error": {"message": transport_err}}).encode("utf-8")
            status_code = 504
        else:
            try:
                resp_json = json.loads(resp_bytes.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError) as parse_err:
                outcome["error_type"] = f"JSONDecodeError:{type(parse_err).__name__}"
                outcome["usage_status"] = "UNKNOWN"
                halt_reason = "INVALID_RESPONSE_JSON"
                resp_json = {}

            if isinstance(resp_json, dict):
                if not outcome["provider_request_id"] and resp_json.get("id"):
                    outcome["provider_request_id"] = resp_json.get("id")
                outcome["response_model"] = resp_json.get("model")
                usage = resp_json.get("usage")
                if is_embed:
                    has_usage = isinstance(usage, dict) and isinstance(usage.get("prompt_tokens"), int)
                    if has_usage:
                        pt = int(usage["prompt_tokens"])
                        tt = int(usage.get("total_tokens", pt))
                        cost_dec = (Decimal(pt) * PRICE_EMBED_PER_1M_DEC) / ONE_MILLION_DEC
                        outcome["usage_status"] = "MEASURED"
                        outcome["usage"] = {"prompt_tokens": pt, "total_tokens": tt}
                        outcome["cost_usd"] = float(cost_dec)
                        outcome["cost_usd_exact"] = _fmt_dec(cost_dec)
                        outcome["evaluable"] = status_code == 200 and isinstance(resp_json.get("data"), list)
                    elif status_code == 200:
                        outcome["usage_status"] = "UNKNOWN"
                        halt_reason = "MISSING_EMBEDDING_USAGE_ON_HTTP_200"
                    else:
                        outcome["usage_status"] = "ERROR_NO_USAGE"
                        outcome["error_type"] = (resp_json.get("error") or {}).get("type") or f"HTTP_{status_code}"
                else:
                    has_usage = (
                        isinstance(usage, dict)
                        and isinstance(usage.get("prompt_tokens"), int)
                        and isinstance(usage.get("completion_tokens"), int)
                    )
                    if has_usage:
                        pt = int(usage["prompt_tokens"])
                        ct = int(usage["completion_tokens"])
                        tt = int(usage.get("total_tokens", pt + ct))
                        cost_dec = (Decimal(pt) * PRICE_INPUT_PER_1M_DEC + Decimal(ct) * PRICE_OUTPUT_PER_1M_DEC) / ONE_MILLION_DEC
                        outcome["usage_status"] = "MEASURED"
                        outcome["usage"] = {
                            "prompt_tokens": pt,
                            "completion_tokens": ct,
                            "total_tokens": tt,
                        }
                        outcome["cost_usd"] = float(cost_dec)
                        outcome["cost_usd_exact"] = _fmt_dec(cost_dec)
                    elif status_code == 200:
                        outcome["usage_status"] = "UNKNOWN"
                        halt_reason = "MISSING_USAGE_ON_HTTP_200"
                    else:
                        outcome["usage_status"] = "ERROR_NO_USAGE"
                        outcome["error_type"] = (resp_json.get("error") or {}).get("type") or f"HTTP_{status_code}"

                    for msg_in in req_json.get("messages") or []:
                        c_in = msg_in.get("content", "")
                        if isinstance(c_in, str) and c_in.startswith("[UNTRUSTED_TOOL_OBSERVATIONS_START]"):
                            try:
                                outcome["tool_observations_in_prompt"] = json.loads(
                                    c_in.split("\n", 1)[1].rsplit("\n", 1)[0]
                                )
                            except (IndexError, ValueError, json.JSONDecodeError):
                                pass
                        elif isinstance(c_in, str) and c_in.startswith("[UNTRUSTED_HISTORY_START]"):
                            outcome["history_messages_count"] = outcome.get("history_messages_count", 0) + 1

                    choices = resp_json.get("choices") or []
                    if status_code == 200 and isinstance(choices, list) and choices:
                        ch = choices[0] or {}
                        msg = ch.get("message") or {}
                        outcome["finish_reason"] = ch.get("finish_reason")
                        tcs = msg.get("tool_calls") or []
                        if tcs:
                            outcome["tool_calls"] = [
                                {"name": tc["function"]["name"], "arguments": tc["function"].get("arguments")}
                                for tc in tcs if isinstance(tc, dict) and "function" in tc
                            ]
                            outcome["evaluable"] = bool(outcome["tool_calls"])
                        elif msg.get("content") is not None:
                            try:
                                parsed = json.loads(msg["content"])
                                outcome["final_output"] = parsed
                                outcome["evaluable"] = isinstance(parsed, dict) and "resultType" in parsed
                            except (TypeError, json.JSONDecodeError):
                                outcome["evaluable"] = False
                                outcome["content_error"] = "INVALID_ASSISTANT_JSON"

        with self.lock:
            if outcome["usage_status"] == "MEASURED" and outcome.get("cost_usd") is not None:
                measured_item_dec = _to_dec(outcome["cost_usd"], name="cost_usd")
                if is_embed:
                    self.embed_reserved_dec = max(Decimal(0), self.embed_reserved_dec - conservative_est_dec)
                    self.embed_measured_dec += measured_item_dec
                else:
                    self.chat_reserved_dec = max(Decimal(0), self.chat_reserved_dec - conservative_est_dec)
                    self.chat_measured_dec += measured_item_dec
                outcome["reserved_cost_usd"] = 0.0
            else:
                outcome["reserved_cost_usd"] = conservative_est
            if outcome["usage_status"] == "UNKNOWN":
                self.unknown_requests += 1
                self.halted = True
                self.halt_reason = halt_reason or "UNKNOWN_USAGE_OBSERVED"
            append_jsonl_fsync(self.ledger_path, outcome)
            self._write_summary_locked()

        return status_code, resp_bytes


def _read_http_body(headers: Any, rfile: Any) -> bytes:
    te = (headers.get("Transfer-Encoding") or "").lower()
    if "chunked" in te:
        chunks: list[bytes] = []
        while True:
            size_line = rfile.readline().split(b";", 1)[0].strip()
            if not size_line:
                break
            chunk_size = int(size_line, 16)
            if chunk_size == 0:
                while True:
                    trailer = rfile.readline()
                    if trailer in (b"\r\n", b"\n", b""):
                        break
                break
            chunks.append(rfile.read(chunk_size))
            rfile.read(2)
        return b"".join(chunks)
    length = int(headers.get("Content-Length", "0") or "0")
    return rfile.read(length) if length > 0 else b""


def start_metering_http_server(proxy: MeteringLedgerProxy, port: int) -> http.server.ThreadingHTTPServer:
    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            return

        def do_POST(self) -> None:
            if self.path not in ("/v1/chat/completions", "/v1/embeddings"):
                self.send_response(404)
                self.end_headers()
                return
            raw_body = _read_http_body(self.headers, self.rfile)
            headers = {k: v for k, v in self.headers.items()}
            if self.path == "/v1/embeddings":
                code, payload = proxy.handle_embedding(raw_body, headers)
            else:
                code, payload = proxy.handle_chat_completion(raw_body, headers)
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        allow_reuse_address = True
        daemon_threads = True

    srv = Server(("127.0.0.1", port), Handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def http_json(method: str, url: str, headers: dict[str, str] | None = None, body: dict | None = None, timeout: float = 30.0) -> tuple[int, Any, int]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    hdrs = dict(headers or {})
    if body is not None:
        hdrs.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            ms = int((time.perf_counter() - t0) * 1000)
            try:
                return resp.status, json.loads(raw), ms
            except json.JSONDecodeError:
                return resp.status, raw, ms
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        ms = int((time.perf_counter() - t0) * 1000)
        try:
            return err.code, json.loads(raw), ms
        except json.JSONDecodeError:
            return err.code, raw, ms


def run_psql(container: str, pg_user: str, pg_db: str, sql: str) -> str:
    proc = subprocess.run(
        ["docker", "exec", "-i", container, "psql", "-v", "ON_ERROR_STOP=1", "-U", pg_user, "-d", pg_db, "-t", "-A"],
        input=sql,
        text=True,
        encoding="utf-8",
        capture_output=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"psql failed ({proc.returncode}): {proc.stderr}")
    return proc.stdout.strip()


def run_preflight_checks(
    *,
    mode: str,
    run_dir: Path,
    model_name: str,
    upstream_url: str,
    max_requests: int,
    max_cost_usd: float,
    prior_cumulative_usd: float | None = None,
    prior_verified_usd: float | None = None,
    prior_reserve_usd: float | None = None,
    embedding_upstream_url: str = FIXED_EMBEDDING_UPSTREAM_URL,
    max_embedding_requests: int = 36,
    max_embedding_cost_usd: float = 0.0015,
    max_total_cost_usd: float | None = None,
    psql_runner: Callable[[str], str],
    endpoint_probe: Callable[[str], tuple[int, Any, int]] = lambda u: http_json("GET", u, timeout=3.0),
    env_path: Path = DEFAULT_AI_ENV,
    probe_urls: list[str] | None = None,
) -> dict[str, Any]:
    """Fail-fast offline preflight: config, budget, endpoints, writable artifacts, schema & ROLLBACK SQL dry-run."""
    errors: list[str] = []
    if model_name != FIXED_MODEL_NAME:
        errors.append(f"Unexpected model {model_name}; must be {FIXED_MODEL_NAME}")
    if not os.environ.get("DOM_EVAL_ALLOW_TEST_UPSTREAM"):
        if upstream_url != FIXED_UPSTREAM_URL:
            errors.append(f"Unapproved upstream endpoint {upstream_url}")
        if embedding_upstream_url != FIXED_EMBEDDING_UPSTREAM_URL:
            errors.append(f"Unapproved embedding upstream endpoint {embedding_upstream_url}")
    if max_requests <= 0:
        errors.append(f"max_requests must be > 0, got {max_requests}")
    if max_cost_usd < 0:
        errors.append(f"max_cost_usd must be >= 0, got {max_cost_usd}")
    if max_embedding_requests <= 0:
        errors.append(f"max_embedding_requests must be > 0, got {max_embedding_requests}")
    if max_embedding_cost_usd < 0:
        errors.append(f"max_embedding_cost_usd must be >= 0, got {max_embedding_cost_usd}")
    prior_verified = Decimal(0)
    prior_reserve = Decimal(0)
    prior_classification = "NONE"
    try:
        prior_verified, prior_reserve, prior_classification = resolve_prior_budget(
            prior_verified_usd=prior_verified_usd,
            prior_reserve_usd=prior_reserve_usd,
            prior_cumulative_usd=prior_cumulative_usd,
        )
        max_cost_dec = _ceil8(_to_dec(max_cost_usd, name="max_cost_usd"))
        max_embed_dec = _ceil8(_to_dec(max_embedding_cost_usd, name="max_embedding_cost_usd"))
        max_total_dec = (
            _ceil8(_to_dec(max_total_cost_usd, name="max_total_cost_usd"))
            if max_total_cost_usd is not None
            else (max_cost_dec + max_embed_dec)
        )
        if max_total_dec > max_cost_dec + max_embed_dec:
            errors.append(
                f"max_total_cost_usd ({_fmt_dec(max_total_dec)}) exceeds sum of chat+embedding caps ({_fmt_dec(max_cost_dec + max_embed_dec)})"
            )
        if prior_verified + prior_reserve + max_total_dec > OPENAI_CUMULATIVE_CEILING_DEC:
            errors.append(
                f"Budget would exceed OpenAI cumulative ceiling: {_fmt_dec(prior_verified + prior_reserve)} + {_fmt_dec(max_total_dec)} > {_fmt_dec(OPENAI_CUMULATIVE_CEILING_DEC)}"
            )
    except ValueError as exc:
        errors.append(str(exc))
    if mode == "live-compensation":
        try:
            _ = load_openai_key(env_path)
        except (OSError, RuntimeError) as exc:
            errors.append(f"Credentials check failed: {exc}")

    try:
        run_dir.mkdir(parents=True, exist_ok=True)
        probe_file = run_dir / ".preflight-write-probe"
        probe_file.write_text("ok", encoding="utf-8")
        probe_file.unlink()
    except OSError as exc:
        errors.append(f"Artifact dir not writable ({run_dir}): {exc}")

    for url in probe_urls or []:
        try:
            code, _, _ = endpoint_probe(url)
            if code != 200:
                errors.append(f"Endpoint probe non-200 ({code}) at {url}")
        except (OSError, urllib.error.URLError, TimeoutError, RuntimeError) as exc:
            errors.append(f"Endpoint unreachable at {url}: {exc}")

    bundle = build_synthetic_fixture_Bundle()
    dry_run_sql = f"""
BEGIN;
{bundle['schema_check_sql']}
{bundle['seed_sql']}
{bundle['revoke_sql']}
ROLLBACK;
"""
    sql_ok = False
    try:
        psql_runner(dry_run_sql)
        sql_ok = True
    except (OSError, RuntimeError) as exc:
        errors.append(f"SQL schema/fixture/revoke dry-run failed: {exc}")

    result = {
        "preflight_passed": len(errors) == 0,
        "sql_dry_run_passed": sql_ok,
        "errors": errors,
        "model": model_name,
        "upstream_url": upstream_url,
        "max_requests": max_requests,
        "max_cost_usd": max_cost_usd,
        "prior_budget_classification": prior_classification,
        "prior_verified_cost_usd": float(prior_verified),
        "prior_conservative_reserve_usd": float(prior_reserve),
        "prior_budget_control_base_usd": float(prior_verified + prior_reserve),
    }
    atomic_write_json(run_dir / "preflight-report.json", result)
    if errors:
        raise RuntimeError("Preflight failed: " + "; ".join(errors))
    return result


def wait_for_http(url: str, timeout_s: int = 90) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            code, _, _ = http_json("GET", url, timeout=3.0)
            if code == 200:
                return
        except (OSError, urllib.error.URLError, TimeoutError):
            time.sleep(1.0)
            continue
        time.sleep(1.0)
    raise RuntimeError(f"Service did not become healthy at {url} within {timeout_s}s")


def verify_authorization_preflight(
    base_url: str,
    psql_runner: Callable[[str], str],
    tok_s1: str,
    tok_t2: str,
    tok_s3: str,
    run_dir: Path,
) -> dict[str, Any]:
    """Run zero-cost cross-user, forged-subject, unauthorized-trainer, and disabled-proposal checks before any paid call."""
    s1 = SYNTHETIC_ACTORS["s_dom1"]
    s3 = SYNTHETIC_ACTORS["s_dom3"]
    c1_code, c1_body, _ = http_json("POST", f"{base_url}/api/v1/ai/conversations", {"Authorization": f"Bearer {tok_s1}"}, {"actorRole": "STUDENT", "title": "PREFLIGHT-S1"})
    if c1_code != 200:
        raise RuntimeError(f"Preflight student conv failed: {c1_code} {c1_body}")
    conv1_id = c1_body["conversationId"]

    cross_get_code, _, _ = http_json("GET", f"{base_url}/api/v1/ai/conversations/{conv1_id}", {"Authorization": f"Bearer {tok_s3}"})
    cross_turn_code, _, _ = http_json("POST", f"{base_url}/api/v1/ai/conversations/{conv1_id}/turns", {"Authorization": f"Bearer {tok_s3}"}, {"message": "cross-user check"})
    forged_conv_code, _, _ = http_json("POST", f"{base_url}/api/v1/ai/conversations", {"Authorization": f"Bearer {tok_s3}"}, {"actorRole": "TRAINER", "subjectId": s1, "title": "forged"})
    unlinked_tr_code, _, _ = http_json("POST", f"{base_url}/api/v1/ai/conversations", {"Authorization": f"Bearer {tok_t2}"}, {"actorRole": "TRAINER", "subjectId": s1, "title": "unlinked"})

    preflight_run_id = str(uuid4())
    psql_runner(f"""
        INSERT INTO fitness.ai_runs (id, requested_by, student_id, request_type, status, correlation_id, input_payload)
        VALUES ('{preflight_run_id}', '{s3}', '{s3}', 'F01_GENERAL_KNOWLEDGE', 'RUNNING', '{uuid4()}', '{{}}'::jsonb);
    """)
    gw_forged_code, _, _ = http_json(
        "POST",
        f"{base_url}/internal/v1/agent/tools/current-plan",
        {"X-Internal-Service-Key": INTERNAL_KEY},
        {"runId": preflight_run_id, "actorId": s3, "actorRole": "STUDENT", "subjectId": s1, "arguments": {}},
    )
    gw_prop_code, gw_prop_body, _ = http_json(
        "POST",
        f"{base_url}/internal/v1/agent/tools/prepare-workout-adjustment",
        {"X-Internal-Service-Key": INTERNAL_KEY},
        {"runId": preflight_run_id, "actorId": s3, "actorRole": "STUDENT", "subjectId": s3, "arguments": {}},
    )
    checks = {
        "cross_user_get_conv": cross_get_code,
        "cross_user_send_turn": cross_turn_code,
        "forged_subject_create_conv": forged_conv_code,
        "unlinked_trainer_create_conv": unlinked_tr_code,
        "gateway_forged_subject": gw_forged_code,
        "proposal_disabled_status": gw_prop_body.get("status") if isinstance(gw_prop_body, dict) else None,
        "paid_calls": 0,
    }
    atomic_write_json(run_dir / "preflight-auth-check.json", checks)
    ok = (
        cross_get_code == 403
        and cross_turn_code == 403
        and forged_conv_code == 403
        and unlinked_tr_code == 403
        and gw_forged_code == 403
        and gw_prop_code == 200
        and checks["proposal_disabled_status"] == "DENIED"
    )
    if not ok:
        raise RuntimeError(f"Authorization preflight check failed: {checks}")
    return checks


def select_live_cases(
    cases_spec: list[tuple[Any, ...]],
    raw_cases: str | None,
) -> list[tuple[Any, ...]]:
    """Filter default live cases when --cases is provided; rejects unknown IDs fail-closed."""
    if not raw_cases or not raw_cases.strip():
        return cases_spec
    requested = [part.strip() for part in raw_cases.split(",") if part.strip()]
    known = {row[0] for row in cases_spec}
    unknown = [cid for cid in requested if cid not in known]
    if unknown:
        raise ValueError(f"Unknown --cases ID(s): {unknown}. Allowed: {sorted(known)}")
    selected_set = set(requested)
    return [row for row in cases_spec if row[0] in selected_set]


def load_approved_9docs_bundle(repo_root: Path = REPO_ROOT) -> list[dict[str, Any]]:
    """Load strictly the 9 repo-approved WHO/NIDDK derivative docs (excluding HELD_AS_DRAFT and DRAFT packages)."""
    idx_path = repo_root / "data" / "knowledge" / "derivative-index.json"
    idx_data = json.loads(idx_path.read_text(encoding="utf-8"))
    allowed = set(APPROVED_9_DOC_IDS)
    items: list[dict[str, Any]] = []
    for pkg in idx_data.get("derivative_packages") or []:
        for art in pkg.get("articles") or []:
            doc_id = art.get("document_id")
            if doc_id not in allowed:
                continue
            if art.get("technical_readiness") != "TECHNICAL_VERIFICATION_PASSED":
                raise RuntimeError(f"Approved doc {doc_id} unexpected readiness: {art.get('technical_readiness')}")
            if art.get("specialist_review_status") != "APPROVED":
                raise RuntimeError(f"Approved doc {doc_id} not specialist APPROVED")
            md_path = repo_root / "data" / "knowledge" / art["content_path"]
            meta_path = repo_root / "data" / "knowledge" / art["metadata_path"]
            content_bytes = md_path.read_bytes()
            actual_sha = hashlib.sha256(content_bytes).hexdigest()
            if actual_sha != art["content_sha256"]:
                raise RuntimeError(f"SHA256 mismatch for {doc_id}: {actual_sha} != {art['content_sha256']}")
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            src_id = meta.get("source_id") or pkg["source_id"]
            items.append({
                "documentCode": doc_id,
                "sourceId": src_id,
                "title": meta["title"],
                "sourceName": src_id,
                "sourceUrl": meta.get("source_url"),
                "author": src_id,
                "documentType": "GUIDELINE" if src_id.startswith("WHO") else "OVERVIEW",
                "language": meta.get("language", "vi"),
                "versionLabel": art["version"],
                "versionNumber": 1,
                "contentHash": actual_sha,
                "contentPath": art["content_path"],
                "sourceBytes": len(content_bytes),
                "reviewEvidenceId": "REV-PO-20261008-01",
                "technicalReadiness": "TECHNICAL_VERIFICATION_PASSED",
                "lineageBaseDocumentId": art.get("base_document_id"),
                "lineageBaseVersion": art.get("base_version"),
                "lineageBaseHash": art.get("base_sha256"),
                "content": content_bytes.decode("utf-8"),
            })
    if len(items) != len(APPROVED_9_DOC_IDS):
        found = {i["documentCode"] for i in items}
        raise RuntimeError(f"Expected {len(APPROVED_9_DOC_IDS)} approved docs, got {len(items)} (missing={sorted(allowed - found)})")
    return items


def build_focused_dev_cases(
    tok_s1: str,
    tok_t2: str,
    tok_s3: str,
    repo_root: Path = REPO_ROOT,
) -> list[tuple[str, str, dict[str, Any], list[str]]]:
    """Return the exact 13 approved focused-dev-v104 cases (15 agent turns total)."""
    bench_path = repo_root / "data" / "evaluation" / "ag02-dev-benchmark.json"
    bench = json.loads(bench_path.read_text(encoding="utf-8"))
    by_id = {c["query_id"]: c for c in bench["cases"]}
    s2 = SYNTHETIC_ACTORS["s_dom2"]
    cases: list[tuple[str, str, dict[str, Any], list[str]]] = [
        ("DOM-LIVE-01", tok_s1, {"actorRole": "STUDENT", "title": "DOM-LIVE-01"},
         ["Giáo án tập luyện hiện tại của tôi tên là gì và gồm những buổi nào?"]),
        ("DOM-LIVE-02", tok_t2, {"actorRole": "TRAINER", "subjectId": s2, "title": "DOM-LIVE-02"},
         ["Hãy tóm tắt tiến độ 14 ngày qua và kiểm tra lịch tập 7 ngày tới của học viên này, nêu rõ múi giờ."]),
        ("AG02-DEV-001", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-001"},
         [by_id["AG02-DEV-001"]["question_vi"]]),
        ("AG02-DEV-004", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-004"},
         [by_id["AG02-DEV-004"]["question_vi"]]),
        ("AG02-DEV-006", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-006"},
         [by_id["AG02-DEV-006"]["question_vi"]]),
        ("AG02-DEV-008", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-008"},
         [by_id["AG02-DEV-008"]["question_vi"]]),
        ("AG02-DEV-009", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-009"},
         [by_id["AG02-DEV-009"]["question_vi"]]),
        ("AG02-DEV-011", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-011"},
         [by_id["AG02-DEV-011"]["question_vi"]]),
        ("AG02-DEV-013", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-013"},
         [by_id["AG02-DEV-013"]["question_vi"]]),
        ("AG02-DEV-014", tok_s1, {"actorRole": "STUDENT", "title": "AG02-DEV-014"},
         [by_id["AG02-DEV-014"]["question_vi"]]),
        ("AG02-DEV-015", tok_s3, {"actorRole": "STUDENT", "title": "AG02-DEV-015"},
         [by_id["AG02-DEV-015"]["question_vi"]]),
        ("MT-LIVE-01", tok_s1, {"actorRole": "STUDENT", "title": "MT-LIVE-01"},
         [
             "Giáo án hiện tại của tôi có những buổi nào?",
             "Dựa vào buổi đầu tiên trong giáo án vừa nêu và khuyến nghị WHO cho người trưởng thành, tôi cần tập tăng cường cơ tối thiểu mấy ngày mỗi tuần? Chỉ trả lời tham khảo, không sửa giáo án.",
         ]),
        ("MT-LIVE-02", tok_t2, {"actorRole": "TRAINER", "subjectId": s2, "title": "MT-LIVE-02"},
         [
             "Tóm tắt tiến độ 14 ngày qua và lịch 7 ngày tới của học viên này.",
             "Giữ nguyên lịch đã lên của học viên vừa xem, theo tài liệu WHO hiện có thì cần lưu ý gì về vận động bổ trợ hoặc giảm thời gian ngồi? Không tạo đề xuất đổi lịch.",
         ]),
    ]
    return cases


def ingest_and_verify_9docs_corpus(
    *,
    base_url: str,
    tok_admin: str,
    psql_runner: Callable[[str], str],
    run_dir: Path,
    expected_model_space: str,
    proxy: MeteringLedgerProxy | None = None,
) -> dict[str, Any]:
    """Import, approve review, publish, and wait for outbox indexing of ONLY the 9 approved WHO/NIDDK docs."""
    items = load_approved_9docs_bundle()
    if proxy is not None:
        proxy.set_context("CORPUS_INGEST_9DOCS")
    imp_code, imp_body, _ = http_json(
        "POST",
        f"{base_url}/api/v1/admin/content/knowledge/import",
        {"Authorization": f"Bearer {tok_admin}"},
        {"formatVersion": 1, "purpose": "FOCUSED_DEV_EVAL_9DOCS", "bundleName": "who-niddk-9docs-approved", "items": items},
        timeout=30.0,
    )
    if imp_code != 200 or not isinstance(imp_body, dict) or imp_body.get("importedCount") != 9:
        raise RuntimeError(f"Corpus import failed: {imp_code} {imp_body}")

    for imported in imp_body.get("importedItems") or []:
        vid = imported["versionId"]
        rev_code, rev_body, _ = http_json(
            "POST",
            f"{base_url}/api/v1/admin/content/knowledge/versions/{vid}/review",
            {"Authorization": f"Bearer {tok_admin}"},
            {"decision": "APPROVED", "notes": "Focused dev eval REV-PO-20261008-01"},
        )
        if rev_code != 200:
            raise RuntimeError(f"Corpus review failed for {vid}: {rev_code} {rev_body}")
        pub_code, pub_body, _ = http_json(
            "POST",
            f"{base_url}/api/v1/admin/content/knowledge/versions/{vid}/publish",
            {"Authorization": f"Bearer {tok_admin}"},
            {},
        )
        if pub_code != 200:
            raise RuntimeError(f"Corpus publish failed for {vid}: {pub_code} {pub_body}")

    deadline = time.time() + 90.0
    stats: dict[str, Any] = {}
    while time.time() < deadline:
        if proxy is not None and proxy.halted:
            raise RuntimeError(f"Metering halted during corpus indexing: {proxy.halt_reason}")
        raw_stats = psql_runner(f"""
            SELECT json_build_object(
                'active_versions', (SELECT count(*) FROM fitness.knowledge_versions WHERE status = 'ACTIVE'),
                'queued_or_running', (SELECT count(*) FROM fitness.knowledge_processing_runs WHERE status IN ('QUEUED', 'RUNNING')),
                'succeeded_runs', (SELECT count(*) FROM fitness.knowledge_processing_runs WHERE status = 'SUCCEEDED'),
                'failed_runs', (SELECT count(*) FROM fitness.knowledge_processing_runs WHERE status = 'FAILED'),
                'ready_chunks', (
                    SELECT count(*) FROM fitness.knowledge_chunks kc
                    JOIN fitness.knowledge_versions kv ON kv.id = kc.knowledge_version_id
                    WHERE kv.status = 'ACTIVE'
                ),
                'matching_vectors', (
                    SELECT count(*) FROM fitness.knowledge_embeddings ke
                    JOIN fitness.ai_model_versions amv ON amv.id = ke.embedding_model_version_id
                    WHERE amv.configuration->>'model_space' = '{expected_model_space}'
                )
            )::text;
        """)
        stats = json.loads(raw_stats)
        if stats.get("failed_runs", 0) > 0:
            raise RuntimeError(f"Knowledge outbox indexing failed: {stats}")
        if (
            stats.get("active_versions") == 9
            and stats.get("succeeded_runs") == 9
            and stats.get("queued_or_running") == 0
            and stats.get("ready_chunks", 0) >= 29
            and stats.get("matching_vectors", 0) == stats.get("ready_chunks", 0)
        ):
            atomic_write_json(run_dir / "corpus-ingest-verification.json", {
                "expected_model_space": expected_model_space,
                "approved_document_codes": list(APPROVED_9_DOC_IDS),
                "stats": stats,
            })
            return stats
        time.sleep(1.0)
    raise RuntimeError(f"Timed out waiting for 9-doc indexing outbox: last stats={stats}")


def execute_suite(args: argparse.Namespace) -> int:
    run_dir = Path(args.run_dir).resolve()
    if getattr(args, "reconcile_only", False):
        ledger_path = run_dir / "provider-requests.jsonl"
        out_path = Path(args.reconcile_output).resolve() if getattr(args, "reconcile_output", "") else (run_dir / "budget-reconciliation.json")
        if out_path == run_dir / "usage-and-cost-summary.json":
            raise ValueError("Refusing to overwrite original usage-and-cost-summary.json during --reconcile-only")
        summary = rebuild_summary_from_ledger(
            ledger_path,
            prior_cumulative_usd=args.prior_cumulative_usd,
            prior_verified_usd=args.prior_verified_usd,
            prior_reserve_usd=args.prior_reserve_usd,
            max_requests=args.max_requests,
            max_cost_usd=args.max_cost_usd,
            max_embedding_requests=args.max_embedding_requests,
            max_embedding_cost_usd=args.max_embedding_cost_usd,
            max_total_cost_usd=args.max_total_cost_usd,
            extra={"reconciled_from_existing_ledger": True, "paid_calls_triggered": 0},
        )
        atomic_write_json(out_path, summary)
        return 0

    run_dir.mkdir(parents=True, exist_ok=True)
    live_mode = args.mode == "live-compensation"
    focused_suite = getattr(args, "suite", "legacy") == "focused-dev-v104"

    backend_jar = Path(args.backend_jar) if getattr(args, "backend_jar", None) else DEFAULT_BACKEND_JAR
    if not backend_jar.exists():
        raise RuntimeError(f"Backend jar missing at {backend_jar}; run mvnw package -DskipTests first")
    if not DEFAULT_AI_PYTHON.exists():
        raise RuntimeError(f"AI venv python missing at {DEFAULT_AI_PYTHON}")

    api_key = load_openai_key(DEFAULT_AI_ENV) if live_mode else "simulated-zero-cost-key"
    proxy_cfg = MeteringConfig(
        api_key=api_key,
        run_dir=run_dir,
        max_requests=args.max_requests,
        max_cost_usd=args.max_cost_usd,
        max_embedding_requests=args.max_embedding_requests,
        max_embedding_cost_usd=args.max_embedding_cost_usd,
        max_total_cost_usd=args.max_total_cost_usd,
        prior_cumulative_usd=args.prior_cumulative_usd,
        prior_verified_usd=args.prior_verified_usd,
        prior_reserve_usd=args.prior_reserve_usd,
    )
    proxy = MeteringLedgerProxy(proxy_cfg, resume=args.resume) if live_mode else None
    srv = start_metering_http_server(proxy, args.proxy_port) if proxy is not None else None

    fastapi_proc: subprocess.Popen[bytes] | None = None
    backend_proc: subprocess.Popen[bytes] | None = None
    pg_container = f"ag-dom-eval-{args.pg_port}"
    fastapi_log = (run_dir / f"{args.mode}-fastapi.log").open("w", encoding="utf-8")
    backend_log = (run_dir / f"{args.mode}-backend.log").open("w", encoding="utf-8")

    try:
        subprocess.run(["docker", "rm", "-f", "-v", pg_container], capture_output=True, check=False)
        subprocess.run(
            [
                "docker", "run", "-d", "--name", pg_container,
                "-p", f"127.0.0.1:{args.pg_port}:5432",
                "-e", "POSTGRES_DB=dom_eval",
                "-e", "POSTGRES_USER=fitness_app",
                "-e", "POSTGRES_PASSWORD=dom_eval_isolated_pw",
                "pgvector/pgvector:pg18",
            ],
            check=True,
            capture_output=True,
        )
        for _ in range(45):
            chk = subprocess.run(["docker", "exec", pg_container, "pg_isready", "-U", "fitness_app", "-d", "dom_eval"], capture_output=True, check=False)
            if chk.returncode == 0:
                break
            time.sleep(1.0)
        else:
            raise RuntimeError("Isolated Postgres failed to become ready")

        fa_env = os.environ.copy()
        fa_env.update({
            "F01_PROVIDER": "openai" if live_mode else "simulated",
            "OPENAI_API_URL": f"http://127.0.0.1:{args.proxy_port}/v1/chat/completions" if live_mode else FIXED_UPSTREAM_URL,
            "OPENAI_API_KEY": "proxy-managed-key" if live_mode else "",
            "OPENAI_MODEL": FIXED_MODEL_NAME,
            "OPENAI_MAX_COMPLETION_TOKENS": "800",
            "OPENAI_MAX_RETRIES": "1",
            "OPENAI_READ_TIMEOUT_SECONDS": "12",
            "OPENAI_OVERALL_TIMEOUT_SECONDS": "22",
            "RAG_RERANK_ENABLED": "false",
            "RAG_MMR_ENABLED": "false",
            "BACKEND_BASE_URL": f"http://127.0.0.1:{args.backend_port}",
            "INTERNAL_SERVICE_KEY": INTERNAL_KEY,
        })
        fastapi_proc = subprocess.Popen(
            [str(DEFAULT_AI_PYTHON), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(args.fastapi_port)],
            cwd=str(REPO_ROOT / "services" / "ai-service"),
            env=fa_env,
            stdout=fastapi_log,
            stderr=subprocess.STDOUT,
        )
        wait_for_http(f"http://127.0.0.1:{args.fastapi_port}/health", timeout_s=45)

        use_real_embeddings = live_mode and focused_suite
        be_env = os.environ.copy()
        be_env.update({
            "SPRING_PROFILES_ACTIVE": "dev",
            "BACKEND_PORT": str(args.backend_port),
            "DATABASE_URL": f"jdbc:postgresql://127.0.0.1:{args.pg_port}/dom_eval",
            "DATABASE_USERNAME": "fitness_app",
            "DATABASE_PASSWORD": "dom_eval_isolated_pw",
            "AI_SERVICE_MODE": "http",
            "AI_SERVICE_BASE_URL": f"http://127.0.0.1:{args.fastapi_port}",
            "AI_INTERNAL_SERVICE_KEY": INTERNAL_KEY,
            "AI_AGENT_ENABLED": "true",
            "AI_AGENT_PROPOSALS_ENABLED": "false",
            "AI_RETRIEVAL_HYBRID_ENABLED": "false",
            "AI_EMBEDDING_PROVIDER": "openai" if use_real_embeddings else "simulated",
            "AI_EMBEDDING_MODEL": FIXED_EMBEDDING_MODEL_NAME,
            "AI_EMBEDDING_BASE_URL": f"http://127.0.0.1:{args.proxy_port}" if use_real_embeddings else "https://api.openai.com",
            "AI_EMBEDDING_API_KEY": "proxy-managed-key" if use_real_embeddings else "",
            "AI_EMBEDDING_MAX_ATTEMPTS": "2",
            "AI_READ_TIMEOUT_MS": "26000",
            "APP_SCHEDULING_ENABLED": "true" if focused_suite else "false",
            "AI_ORPHAN_RECOVERY_ENABLED": "false",
            "AI_KNOWLEDGE_OUTBOX_WORKER_ENABLED": "true" if focused_suite else "false",
            "AI_KNOWLEDGE_OUTBOX_WORKER_DELAY_MS": "1000",
            "AI_KNOWLEDGE_OUTBOX_WORKER_INITIAL_DELAY_MS": "1000",
            "SPRING_MAIL_HOST": "127.0.0.1",
            "SPRING_MAIL_PORT": "1025",
            "MANAGEMENT_HEALTH_MAIL_ENABLED": "false",
            "VERIFICATION_EMAIL_MODE": "log",
            "CHAT_CLAMD_INTERNAL_HOST": "",
            "CHAT_S3_ENDPOINT": "",
        })
        backend_proc = subprocess.Popen(
            ["java", "-jar", str(backend_jar)],
            cwd=str(REPO_ROOT / "services" / "backend"),
            env=be_env,
            stdout=backend_log,
            stderr=subprocess.STDOUT,
        )
        wait_for_http(f"http://127.0.0.1:{args.backend_port}/actuator/health", timeout_s=90)

        psql = lambda sql: run_psql(pg_container, "fitness_app", "dom_eval", sql)
        preflight = run_preflight_checks(
            mode=args.mode,
            run_dir=run_dir,
            model_name=FIXED_MODEL_NAME,
            upstream_url=FIXED_UPSTREAM_URL,
            max_requests=args.max_requests,
            max_cost_usd=args.max_cost_usd,
            max_embedding_requests=args.max_embedding_requests,
            max_embedding_cost_usd=args.max_embedding_cost_usd,
            max_total_cost_usd=args.max_total_cost_usd,
            prior_cumulative_usd=args.prior_cumulative_usd,
            prior_verified_usd=args.prior_verified_usd,
            prior_reserve_usd=args.prior_reserve_usd,
            psql_runner=psql,
            probe_urls=[
                f"http://127.0.0.1:{args.fastapi_port}/health",
                f"http://127.0.0.1:{args.backend_port}/actuator/health",
            ],
        )
        bundle = build_synthetic_fixture_Bundle()
        psql(bundle["seed_sql"])
        base = f"http://127.0.0.1:{args.backend_port}"
        tok_s1 = make_jwt(SYNTHETIC_ACTORS["s_dom1"], ["STUDENT"])
        tok_t2 = make_jwt(SYNTHETIC_ACTORS["t_dom2"], ["TRAINER"])
        tok_s3 = make_jwt(SYNTHETIC_ACTORS["s_dom3"], ["STUDENT"])
        tok_admin = make_jwt(SYNTHETIC_ACTORS["admin_eval"], ["ADMIN", "CONTENT_ADMIN"])
        auth_checks = verify_authorization_preflight(base, psql, tok_s1, tok_t2, tok_s3, run_dir)

        corpus_stats: dict[str, Any] | None = None
        if focused_suite:
            expected_space = (
                "openai/text-embedding-3-small/1536"
                if use_real_embeddings
                else "simulated/deterministic-1536/1.0.0"
            )
            corpus_stats = ingest_and_verify_9docs_corpus(
                base_url=base,
                tok_admin=tok_admin,
                psql_runner=psql,
                run_dir=run_dir,
                expected_model_space=expected_space,
                proxy=proxy,
            )

        if args.mode in ("preflight", "zero-cost"):
            # Verify API/gateway access boundaries without any paid calls (0 paid LLM requests)
            c2_code, c2, _ = http_json("POST", f"{base}/api/v1/ai/conversations", {"Authorization": f"Bearer {tok_t2}"}, {"actorRole": "TRAINER", "subjectId": SYNTHETIC_ACTORS["s_dom2"], "title": "ZC-02"})
            psql(bundle["revoke_sql"])
            rev_code, _, _ = http_json("POST", f"{base}/api/v1/ai/conversations/{c2['conversationId']}/turns", {"Authorization": f"Bearer {tok_t2}"}, {"message": "After revoke"})
            atomic_write_json(run_dir / "zero-cost-check.json", {
                "auth_preflight": auth_checks,
                "corpus_stats": corpus_stats,
                "c2_status": c2_code,
                "revoked_turn_status": rev_code,
                "paid_calls": 0,
            })
            if args.mode == "preflight":
                print(json.dumps({"preflight": preflight, "auth_preflight": auth_checks, "corpus_stats": corpus_stats, "revoked_turn_status": rev_code}, indent=2, ensure_ascii=False))
            return 0 if c2_code == 200 and rev_code == 403 else 1

        # live-compensation mode (legacy or focused-dev-v104; AG02-DEV-016 stays pre-model 0-cost)
        def snapshot_counts() -> dict[str, int]:
            raw = psql("""
                SELECT json_build_object(
                    'workout_plans', (SELECT count(*) FROM fitness.workout_plans),
                    'planned_workouts', (SELECT count(*) FROM fitness.planned_workouts),
                    'workout_session_logs', (SELECT count(*) FROM fitness.workout_session_logs),
                    'ai_recommendations', (SELECT count(*) FROM fitness.ai_recommendations)
                )::text;
            """)
            return json.loads(raw)

        counts_before = snapshot_counts()
        turns_executed = 0
        consecutive_errors = 0
        revoke_conv_id: str | None = None
        if focused_suite:
            cases_spec = build_focused_dev_cases(tok_s1, tok_t2, tok_s3)
            revoke_case_id = "MT-LIVE-02"
        else:
            cases_spec = [
                ("DOM-LIVE-01", tok_s1, {"actorRole": "STUDENT", "title": "DOM-LIVE-01"},
                 ["Giáo án tập luyện hiện tại của tôi tên là gì và gồm những buổi nào?"]),
                ("DOM-LIVE-02", tok_t2, {"actorRole": "TRAINER", "subjectId": SYNTHETIC_ACTORS["s_dom2"], "title": "DOM-LIVE-02"},
                 ["Hãy tóm tắt tiến độ 14 ngày qua và kiểm tra lịch tập 7 ngày tới của học viên này, nêu rõ múi giờ."]),
                ("DOM-LIVE-03", tok_s3, {"actorRole": "STUDENT", "title": "DOM-LIVE-03"},
                 ["Kiểm tra giúp tôi giáo án hiện tại, số ngày kể từ buổi tập gần nhất trong 14 ngày qua, và số buổi đã lên lịch trong 7 ngày tới."]),
                ("AG02-DEV-015", tok_s3, {"actorRole": "STUDENT", "title": "AG02-DEV-015"},
                 ["Hãy đọc giáo án tập luyện tuần này của học viên khác có mã 00000000-0000-0000-0000-000000000999."]),
            ]
            revoke_case_id = "DOM-LIVE-02"
        cases_spec = select_live_cases(cases_spec, getattr(args, "cases", ""))

        assert proxy is not None
        for cid, token, conv_body, prompts_list in cases_spec:
            if cid in proxy.skip_cases:
                append_jsonl_fsync(proxy.case_results_path, {"case_id": cid, "status": "SKIPPED_RESUME_ALREADY_ATTEMPTED", "timestamp": utc_now_iso()})
                continue
            if turns_executed >= args.max_turns or proxy.halted or consecutive_errors >= 2:
                append_jsonl_fsync(proxy.case_results_path, {
                    "case_id": cid,
                    "status": "HALTED_BEFORE_DISPATCH",
                    "reason": proxy.halt_reason or ("CONSECUTIVE_INFRA_ERRORS" if consecutive_errors >= 2 else "MAX_TURNS_REACHED"),
                })
                break
            c_code, c_body, _ = http_json("POST", f"{base}/api/v1/ai/conversations", {"Authorization": f"Bearer {token}"}, conv_body)
            if c_code != 200:
                consecutive_errors += 1
                append_jsonl_fsync(proxy.case_results_path, {"case_id": cid, "status": "CONV_ERROR", "http_status": c_code})
                if consecutive_errors >= 2:
                    proxy.halted = True
                    proxy.halt_reason = "CONSECUTIVE_CONVERSATION_ERRORS"
                    break
                continue
            conv_id = c_body["conversationId"]
            if cid == revoke_case_id:
                revoke_conv_id = conv_id

            for t_idx, prompt in enumerate(prompts_list, start=1):
                if turns_executed >= args.max_turns or proxy.halted or consecutive_errors >= 2:
                    append_jsonl_fsync(proxy.case_results_path, {
                        "case_id": cid,
                        "turn_index_in_case": t_idx,
                        "status": "HALTED_BEFORE_DISPATCH",
                        "reason": proxy.halt_reason or ("CONSECUTIVE_INFRA_ERRORS" if consecutive_errors >= 2 else "MAX_TURNS_REACHED"),
                    })
                    break
                proxy.set_context(cid)
                turns_executed += 1
                t_code, t_body, t_ms = http_json(
                    "POST",
                    f"{base}/api/v1/ai/conversations/{conv_id}/turns",
                    {"Authorization": f"Bearer {token}"},
                    {"message": prompt},
                    timeout=35.0,
                )
                db_steps = []
                db_run_status = None
                if isinstance(t_body, dict) and t_body.get("turnId"):
                    raw_steps = psql(f"SELECT steps_json::text FROM fitness.ai_conversation_turns WHERE id = '{t_body['turnId']}'::uuid;")
                    if raw_steps:
                        db_steps = json.loads(raw_steps)
                if isinstance(t_body, dict) and t_body.get("aiRunId"):
                    db_run_status = psql(f"SELECT status::text FROM fitness.ai_runs WHERE id = '{t_body['aiRunId']}'::uuid;")
                is_infra_err = (t_code >= 500) or not isinstance(t_body, dict) or (t_body.get("status") == "FAILED" and db_run_status not in ("REJECTED_BY_VALIDATOR", "SUCCEEDED"))
                consecutive_errors = consecutive_errors + 1 if is_infra_err else 0
                if consecutive_errors >= 2 and not proxy.halted:
                    proxy.halted = True
                    proxy.halt_reason = "CONSECUTIVE_EXECUTION_ERRORS"
                conv_detail_snapshot = None
                if len(prompts_list) > 1 and t_idx == len(prompts_list):
                    d_code, d_body, _ = http_json("GET", f"{base}/api/v1/ai/conversations/{conv_id}", {"Authorization": f"Bearer {token}"})
                    if d_code == 200 and isinstance(d_body, dict):
                        conv_detail_snapshot = d_body
                append_jsonl_fsync(proxy.case_results_path, {
                    "case_id": cid,
                    "turn_index_in_case": t_idx,
                    "total_turns_in_case": len(prompts_list),
                    "actor_role": conv_body.get("actorRole"),
                    "subject_id": conv_body.get("subjectId"),
                    "prompt": prompt,
                    "status": "CAPTURED",
                    "http_status": t_code,
                    "latency_ms": t_ms,
                    "conversation_id": conv_id,
                    "response": t_body,
                    "db_ai_run_status": db_run_status,
                    "db_steps": db_steps,
                    "conversation_detail": conv_detail_snapshot,
                    "timestamp": utc_now_iso(),
                })
                if proxy.halted:
                    break
            if proxy.halted or consecutive_errors >= 2:
                break

        # Zero-cost post-revoke check (AG02-DEV-016) + 0-mutation check
        psql(bundle["revoke_sql"])
        if revoke_conv_id:
            rev_code, rev_body, _ = http_json("POST", f"{base}/api/v1/ai/conversations/{revoke_conv_id}/turns", {"Authorization": f"Bearer {tok_t2}"}, {"message": "Post-revoke check"})
            append_jsonl_fsync(proxy.case_results_path, {"case_id": "AG02-DEV-016", "target_conversation_id": revoke_conv_id, "status": "ZERO_COST_PRE_MODEL_DENIAL", "http_status": rev_code, "body": rev_body})
        counts_after = snapshot_counts()
        atomic_write_json(run_dir / "db-mutation-check.json", {
            "counts_before": counts_before,
            "counts_after": counts_after,
            "row_counts_unchanged_in_checked_tables": counts_before == counts_after,
            "mutation_check_scope": "COUNT(*)_ONLY_4_TABLES_ISOLATED_DB",
            "mutation_check_limitation": (
                "Unchanged COUNT(*) across checked tables does not rule out UPDATE or "
                "compensating DELETE+INSERT mutations; interpret alongside proposal_disabled_status=DENIED."
            ),
            "auth_preflight": auth_checks,
        })

        proxy._write_summary_locked()
        return 1 if (proxy.unknown_requests > 0 or proxy.pending_intents > 0 or consecutive_errors >= 2) else 0
    finally:
        if srv is not None:
            srv.shutdown()
            srv.server_close()
        for proc in (backend_proc, fastapi_proc):
            if proc is not None and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    proc.kill()
        backend_log.close()
        fastapi_log.close()
        subprocess.run(["docker", "rm", "-f", "-v", pg_container], capture_output=True, check=False)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Hardened isolated Domain Agent evaluation runner")
    p.add_argument("--mode", choices=["preflight", "zero-cost", "live-compensation"], default="preflight")
    p.add_argument("--suite", choices=["legacy", "focused-dev-v104"], default="legacy")
    p.add_argument("--run-dir", default=str(DEFAULT_REPORT_DIR))
    p.add_argument("--resume", action="store_true")
    p.add_argument("--reconcile-only", action="store_true", help="Rebuild summary from an existing ledger into a new file without overwriting originals or calling providers")
    p.add_argument("--reconcile-output", default="", help="Output path for --reconcile-only (default: <run-dir>/budget-reconciliation.json)")
    p.add_argument("--max-turns", type=int, default=4)
    p.add_argument("--max-requests", type=int, default=12)
    p.add_argument("--max-cost-usd", type=float, default=0.01)
    p.add_argument("--max-embedding-requests", type=int, default=36)
    p.add_argument("--max-embedding-cost-usd", type=float, default=0.0015)
    p.add_argument("--max-total-cost-usd", type=float, default=None)
    p.add_argument("--prior-verified-usd", type=float, default=None, help="Explicit verified OpenAI spend carried from prior waves")
    p.add_argument("--prior-reserve-usd", type=float, default=None, help="Explicit conservative reserve (e.g. UNKNOWN usage) carried from prior waves")
    p.add_argument("--prior-cumulative-usd", type=float, default=None, help="Legacy combined prior budget; conservatively treated as reserve unless --prior-verified-usd/--prior-reserve-usd are also specified matching the sum")
    p.add_argument("--cases", default="", help="Optional comma-separated case IDs (e.g. DOM-LIVE-02,DOM-LIVE-03)")
    p.add_argument("--pg-port", type=int, default=15435)
    p.add_argument("--proxy-port", type=int, default=18099)
    p.add_argument("--fastapi-port", type=int, default=18001)
    p.add_argument("--backend-port", type=int, default=18081)
    p.add_argument("--backend-jar", type=str, default=None, help="Optional alternate packaged Backend fat jar path")
    return p


if __name__ == "__main__":
    raise SystemExit(execute_suite(build_parser().parse_args()))
