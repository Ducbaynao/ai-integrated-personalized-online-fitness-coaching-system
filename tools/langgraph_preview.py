"""Local GymStar V2 sandbox. Does not connect to the V1 database or restart V1."""

import argparse
import json
import os
import secrets
import socket
import subprocess
import sys
import time
from functools import partial
from pathlib import Path

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
AI = ROOT / "services/ai-service"
BACKEND = ROOT / "services/backend"
STATE = ROOT / "scratch/langgraph-v2"
KEYS = STATE / ".env.local"
DB_NAME = "gymstar-langgraph-dev"
DB_HOST = "127.0.0.1"
LABEL = "gymstar.sandbox=langgraph-v2"


def docker(*args, **kwargs):
    return subprocess.run(
        ["docker", *args],
        check=True,
        stdout=subprocess.PIPE,
        encoding="utf-8",
        **kwargs,
    ).stdout.strip()


def execute_sql(stmt, db):
    return docker(
        "exec",
        "-i",
        DB_NAME,
        "psql",
        "-XAt",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "preview",
        "-d",
        db,
        input=stmt,
    )


def sql(stmt, db="gymstar_v2"):
    return execute_sql(stmt, db)

def available(port):
    with socket.socket() as sock:
        sock.bind((DB_HOST, port))


def database():
    STATE.mkdir(exist_ok=True, parents=True)
    if not KEYS.exists():
        with KEYS.open("x", encoding="utf-8") as file:
            for name in ("DB", "GRAPH", "INTERNAL", "JWT", "STUDENT", "TRAINER"):
                file.write(
                    f"{name}={secrets.token_hex(24 if name not in ('STUDENT', 'TRAINER') else 8)}\n"
                )
    keys = dotenv_values(KEYS, interpolate=False)
    for name in ("DB", "GRAPH", "INTERNAL", "JWT", "STUDENT", "TRAINER"):
        value = keys.get(name) or ""
        if len(value) != (16 if name in ("STUDENT", "TRAINER") else 48) or any(
            c not in "0123456789abcdef" for c in value
        ):
            raise SystemExit("Invalid local sandbox credentials")
    found = docker(
        "ps", "-a", "--filter", f"name=^/{DB_NAME}$", "--format", "{{.Names}}"
    )
    if not found:
        available(5434)
        docker(
            "run",
            "-d",
            "--name",
            DB_NAME,
            "--label",
            LABEL,
            "-p",
            "127.0.0.1:5434:5432",
            "-e",
            "POSTGRES_DB=gymstar_v2",
            "-e",
            "POSTGRES_USER=preview",
            "-e",
            "POSTGRES_PASSWORD",
            "pgvector/pgvector:pg18",
            env={**os.environ, "POSTGRES_PASSWORD": keys["DB"]},
        )
    elif found != docker(
        "ps",
        "-a",
        "--filter",
        f"name=^/{DB_NAME}$",
        "--filter",
        f"label={LABEL}",
        "--format",
        "{{.Names}}",
    ):
        raise RuntimeError("Unexpected container at preview name")
    else:
        docker("start", DB_NAME)
    for _ in range(45):
        try:
            if (
                sql("SELECT 1") == "1"
                and docker(
                    "exec",
                    DB_NAME,
                    "pg_isready",
                    "-q",
                    "-h",
                    DB_HOST,
                    "-U",
                    "preview",
                    "-d",
                    "gymstar_v2",
                )
                == ""
            ):
                break
        except subprocess.CalledProcessError:
            pass
        time.sleep(1)
    else:
        raise RuntimeError("PostgreSQL startup timeout")
    if not sql("SELECT 1 FROM pg_roles WHERE rolname='graph'"):
        sql(
            f"CREATE ROLE graph LOGIN PASSWORD '{keys['GRAPH']}' NOSUPERUSER NOCREATEDB NOCREATEROLE;"
        )
    if not sql("SELECT 1 FROM pg_database WHERE datname='graph_state'"):
        sql("CREATE DATABASE graph_state OWNER graph;")
    sql(
        "REVOKE CONNECT ON DATABASE gymstar_v2 FROM PUBLIC; REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;"
    )
    print("V2 database ready", flush=True)
    return keys


def dsn(keys):
    return f"postgresql://graph:{keys['GRAPH']}@{DB_HOST}:5434/graph_state"


def accounts(keys):
    target = STATE / "accounts.txt"
    target.write_text(
        "GymStar V2 · tài khoản thử nghiệm cục bộ\n"
        f"Học viên  s-dom1@synthetic.fit.local  {keys['STUDENT']}\n"
        f"HLV       t-dom2@synthetic.fit.local  {keys['TRAINER']}\n"
        "HLV được ghép với học viên thử nghiệm số 2, không phải tài khoản số 1.\n",
        encoding="utf-8",
    )
    print("Test logins:", target)


def seed_movement_patterns(db="gymstar_v2"):
    """Backfill only the synthetic preview catalog, including an existing sandbox."""
    sql = partial(execute_sql, db=db)
    if (
        docker("inspect", "-f", '{{index .Config.Labels "gymstar.sandbox"}}', DB_NAME)
        != "langgraph-v2"
    ):
        raise RuntimeError("Movement fixture requires the isolated LangGraph preview")
    return sql("""
    UPDATE fitness.exercises AS e SET movement_pattern = m.pattern
    FROM (VALUES
        ('Air Squat','SQUAT'), ('Push Up','PUSH'), ('Plank','CORE_STABILITY'),
        ('Bird Dog','CORE_STABILITY'), ('Dead Bug','CORE_STABILITY'), ('Glute Bridge','HINGE'),
        ('Wall Sit','SQUAT'), ('Side Plank','CORE_STABILITY'), ('Calf Raise','ISOLATION'),
        ('Step Back Lunge','LUNGE'), ('Mountain Climber','LOCOMOTION'), ('Superman','CORE_STABILITY'),
        ('Dumbbell Floor Press','PUSH'), ('Dumbbell Shoulder Press','PUSH'),
        ('Dumbbell Romanian Deadlift','HINGE'), ('Dumbbell Biceps Curl','ISOLATION'),
        ('Dumbbell Lateral Raise','ISOLATION'), ('Dumbbell Reverse Lunge','LUNGE'),
        ('Dumbbell Calf Raise','ISOLATION'), ('Dumbbell Chest Fly','ISOLATION'),
        ('Barbell Squat','SQUAT'), ('Barbell Deadlift','HINGE'), ('Barbell Row','PULL'),
        ('Barbell Overhead Press','PUSH'), ('Cable Row','PULL'), ('Cable Chest Press','PUSH'),
        ('Cable Triceps Pushdown','ISOLATION'), ('Cable Lat Pulldown','PULL'),
        ('Band pull-apart','PULL'), ('Band Glute Bridge','HINGE'),
        ('Ankle circles','MOBILITY'), ('Backward arm circles','MOBILITY'), ('Crossbody leg swings','MOBILITY')
    ) AS m(title, pattern)
    WHERE current_database() IN ('gymstar_v2','gymstar_e2e_20','gymstar_e2e_21','gymstar_e2e_final21','gymstar_e2e_retest21','gymstar_e2e_22','gymstar_e2e_retest22','gymstar_e2e_221','gymstar_e2e_check221','gymstar_e2e_24','gymstar_e2e_retest24','gymstar_e2e_android24','gymstar_e2e_release24','gymstar_e2e_check24','gymstar_base25','gymstar_eval25','gymstar_fault25','gymstar_eval26','gymstar_base27','gymstar_eval27','gymstar_final27','gymstar_base28','gymstar_eval28','gymstar_retest28','gymstar_eval29','gymstar_eval30','gymstar_base30','gymstar_release30','gymstar_eval31','gymstar_release31','gymstar_eval32','gymstar_eval33','gymstar_base33','gymstar_fixed33','gymstar_base34','gymstar_eval34','gymstar_final34','gymstar_eval35','gymstar_final35','gymstar_release35','gymstar_eval36','gymstar_eval364') AND e.code='V2_'||replace(m.title,' ','_')
      AND e.name=m.title AND e.movement_pattern IS NULL;
    """)


def seed(keys, db="gymstar_v2"):
    sql = partial(execute_sql, db=db)
    from run_domain_agent_eval import SYNTHETIC_ACTORS as actors
    from run_domain_agent_eval import build_synthetic_fixture_Bundle

    student = actors["s_dom1"]
    trainer = actors["t_dom2"]
    if sql(f"SELECT id FROM fitness.users WHERE id='{student}'"):
        seed_movement_patterns(db)
        if db == "gymstar_v2":
            accounts(keys)
        return
    # This fixture is synthetic. No V1 profiles, chat messages or nutrition targets are imported.
    base = build_synthetic_fixture_Bundle()["seed_sql"]
    sql(f"""
    BEGIN;
    {base}
    SET search_path TO fitness, public;
    UPDATE users SET password_hash=crypt('{keys["STUDENT"]}',gen_salt('bf',10)),
        display_name='GymStar V2 Student' WHERE id='{student}';
    UPDATE users SET password_hash=crypt('{keys["TRAINER"]}',gen_salt('bf',10)),
        display_name='GymStar V2 Trainer' WHERE id='{trainer}';
    UPDATE student_profiles SET training_experience_level='INTERMEDIATE',training_experience_months=12,
        onboarding_completed_at=now() WHERE user_id='{student}';
    INSERT INTO user_settings(user_id,week_starts_on) VALUES ('{student}',1) ON CONFLICT DO NOTHING;
    INSERT INTO equipment(code,name,is_active)
    SELECT code, code, true FROM unnest(ARRAY['BODYWEIGHT','DUMBBELL','BARBELL','BENCH','CABLE_MACHINE','RESISTANCE_BAND']) code
        ON CONFLICT DO NOTHING;
    CREATE TEMP TABLE movements (gear text, title text);
    INSERT INTO movements VALUES
    ('BODYWEIGHT','Air Squat'),('BODYWEIGHT','Push Up'),('BODYWEIGHT','Plank'),
    ('BODYWEIGHT','Bird Dog'),('BODYWEIGHT','Dead Bug'),('BODYWEIGHT','Glute Bridge'),
    ('BODYWEIGHT','Wall Sit'),('BODYWEIGHT','Side Plank'),('BODYWEIGHT','Calf Raise'),
    ('BODYWEIGHT','Step Back Lunge'),('BODYWEIGHT','Mountain Climber'),('BODYWEIGHT','Superman'),
    ('DUMBBELL','Dumbbell Floor Press'),('DUMBBELL','Dumbbell Shoulder Press'),
    ('DUMBBELL','Dumbbell Romanian Deadlift'),('DUMBBELL','Dumbbell Biceps Curl'),
    ('DUMBBELL','Dumbbell Lateral Raise'),('DUMBBELL','Dumbbell Reverse Lunge'),
    ('DUMBBELL','Dumbbell Calf Raise'),('DUMBBELL','Dumbbell Chest Fly'),
    ('BARBELL','Barbell Squat'),('BARBELL','Barbell Deadlift'),('BARBELL','Barbell Row'),
    ('BARBELL','Barbell Overhead Press'),('CABLE_MACHINE','Cable Row'),('CABLE_MACHINE','Cable Chest Press'),
    ('CABLE_MACHINE','Cable Triceps Pushdown'),('CABLE_MACHINE','Cable Lat Pulldown'),
    ('RESISTANCE_BAND','Band pull-apart'),('RESISTANCE_BAND','Band Glute Bridge'),
    ('BODYWEIGHT','Ankle circles'),('BODYWEIGHT','Backward arm circles'),('BODYWEIGHT','Crossbody leg swings');
    INSERT INTO exercises(id,code,name,difficulty,admin_status,created_by)
    SELECT gen_random_uuid(),'V2_'||replace(title,' ','_'),title,'BEGINNER','ACTIVE','{student}' FROM movements;
    INSERT INTO exercise_variations(id,exercise_id,code,name,difficulty,is_default,is_active)
    SELECT gen_random_uuid(),id,code||'_VAR',name,'BEGINNER',true,true FROM exercises WHERE left(code,3)='V2_';
    UPDATE exercises SET difficulty='BEGINNER' WHERE left(code,4)='SYN_';
    UPDATE exercise_variations SET difficulty='BEGINNER' WHERE left(code,4)='SYN_';
    INSERT INTO exercise_equipment(exercise_variation_id,equipment_id,requirement)
    SELECT v.id,e.id,'REQUIRED' FROM exercise_variations v LEFT JOIN movements m ON m.title=v.name
      JOIN equipment e ON e.code=coalesce(m.gear,'DUMBBELL')
    WHERE left(v.code,3)='V2_' OR left(v.code,4)='SYN_' ON CONFLICT DO NOTHING;
    COMMIT;
    """)
    seed_movement_patterns(db)
    if db == "gymstar_v2":
        accounts(keys)


def serve(name, argv, cwd, env, port, path):
    from urllib.request import urlopen

    available(port)
    with (STATE / f"{name}.log").open("ab") as out:
        proc = subprocess.Popen(
            argv,
            env=env,
            cwd=cwd,
            stdin=subprocess.DEVNULL,
            stdout=out,
            stderr=subprocess.STDOUT,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    (STATE / f"{name}.pid").write_text(str(proc.pid))
    for _ in range(120):
        if proc.poll() is not None:
            break
        try:
            with urlopen(f"http://127.0.0.1:{port}{path}", timeout=3) as response:
                response.read()
                if response.status == 200:
                    print(name, port, "ready", flush=True)
                    return
        except OSError:
            time.sleep(1)
    raise RuntimeError(f"Check {STATE / name}.log")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("part", choices=["ai", "backend", "db", "seed", "both"])
    parser.add_argument(
        "--jar", type=Path, default=BACKEND / "target/backend-0.0.1-SNAPSHOT.jar"
    )
    parser.add_argument(
        "--v4", action="store_true", help="Enable the V4 graph and verified local edits"
    )
    parser.add_argument(
        "--v5",
        action="store_true",
        help="Enable graph-led dialogue, V4 edits and V2 scheduling",
    )
    parser.add_argument(
        "--v6", action="store_true", help="Route all dialogue through LangGraph V6"
    )
    parser.add_argument(
        "--v7", action="store_true", help="LLM-first preview on ports 8002 and 8082"
    )
    parser.add_argument("--v8", action="store_true", help="Checked planner on the V7 preview ports")
    parser.add_argument("--v21", action="store_true", help="V21 per-day workout validation")
    parser.add_argument("--retest", action="store_true", help="Use the separate V21 regression sandbox")
    parser.add_argument("--benchmark", action="store_true", help="Dedicated local, synthetic V20/V21 database and ports")
    parser.add_argument("--v20", action="store_true", help="V20 grounded repair and collecting recovery")
    parser.add_argument("--v19", action="store_true", help="V19 verified preferences and dialogue")
    parser.add_argument("--v18", action="store_true", help="V18 verified follow-up edits")
    parser.add_argument("--v17", action="store_true", help="V17 compact read-only planning")
    parser.add_argument("--v16", action="store_true", help="V16 decision checks on V14 runtime")
    parser.add_argument("--v14", action="store_true", help="V14 planner, worker checks and recovery")
    parser.add_argument("--v22", action="store_true")
    parser.add_argument("--v221", action="store_true")
    parser.add_argument("--v23", action="store_true")
    parser.add_argument("--check24", action="store_true")
    parser.add_argument("--android24", action="store_true")
    parser.add_argument("--v24", action="store_true")
    versions=parser.add_mutually_exclusive_group()
    versions.add_argument("--v27", action="store_true")
    versions.add_argument("--base34", action="store_true")
    versions.add_argument("--v34", action="store_true")
    versions.add_argument("--final34", action="store_true")
    versions.add_argument("--fixed33", action="store_true")
    versions.add_argument("--v33", action="store_true")
    versions.add_argument("--base33", action="store_true")
    versions.add_argument("--v32", action="store_true")
    versions.add_argument("--v31", action="store_true")
    versions.add_argument("--v30", action="store_true")
    versions.add_argument("--base30", action="store_true")
    versions.add_argument("--v29", action="store_true")
    versions.add_argument("--v28", action="store_true")
    versions.add_argument("--base28", action="store_true")
    versions.add_argument("--final27", action="store_true")
    versions.add_argument("--base27", action="store_true")
    parser.add_argument("--v26", action="store_true")
    parser.add_argument("--v25", action="store_true")
    parser.add_argument("--base25", action="store_true")
    parser.add_argument("--fault25", action="store_true")
    parser.add_argument("--v35", action="store_true")
    parser.add_argument("--final35", action="store_true")
    parser.add_argument("--release35", action="store_true")
    parser.add_argument("--v36", action="store_true")
    parser.add_argument("--v364", action="store_true")
    args = parser.parse_args()
    args.v36 = args.v36 or args.v364
    args.release35=args.release35 or args.v36
    args.final35=args.final35 or args.release35
    args.v35=args.v35 or args.final35
    if args.v35:
        if not args.benchmark:
            parser.error("V35 requires isolated benchmark mode")
        args.v34=True
    if args.base25 or args.fault25:
        if not args.benchmark or (args.base25 and (args.v25 or args.fault25)):
            parser.error("Use separate benchmark servers")
    args.v33=args.v34 or args.final34 or args.base34 or args.v33 or args.fixed33
    args.v32=args.v32 or args.v33 or args.base33
    args.v31=args.v31 or args.v32
    args.v30=args.v30 or args.v31
    args.v29=args.v29 or args.v30 or args.base30
    args.v28=args.v28 or args.v29
    args.v27=args.v27 or args.final27 or args.v28 or args.base28
    if (args.v27 or args.base27) and (not args.benchmark or args.base25 or args.fault25):
        parser.error("Use dedicated V27 benchmark servers")
    args.v26 = args.v26 or args.v27 or args.base27
    args.v25 = args.v25 or args.fault25 or args.v26
    args.v24 = args.v24 or args.v25 or args.base25
    if args.check24 and (not args.benchmark or not args.v24 or args.android24):
        parser.error("--check24 requires --benchmark --v24 and its own database")
    if args.android24 and not (args.benchmark and args.v24):
        parser.error("--android24 requires --benchmark --v24")
    args.v23 = args.v23 or args.v24
    args.v221 = args.v221 or args.v23
    args.v22 = args.v22 or args.v221
    args.v21 = args.v21 or args.v22
    if args.retest and not (args.v21 and args.benchmark):
        parser.error("--retest requires --v21 --benchmark")
    args.v20 = args.v20 or args.v21
    args.v19 = args.v19 or args.v20
    args.v18 = args.v18 or args.v19
    args.v17 = args.v17 or args.v18
    args.v16 = args.v16 or args.v17
    args.v14 = args.v14 or args.v16
    args.v8 = args.v8 or args.v14
    args.v7 = args.v7 or args.v8
    args.v6 = args.v6 or args.v7
    ai_port, backend_port = (8002, 8082) if args.v7 else (8001, 8081)
    keys = database()
    db = "gymstar_v2"
    suffix = ""
    if args.benchmark:
        if not args.v20:
            parser.error("--benchmark requires --v20 or --v21")
        version = 21 if args.v21 else 20
        ai_port, backend_port = 18000 + version, 18300 + version
        suffix = f"-bench{version}"
        db = "gymstar_e2e_final21" if args.v21 else "gymstar_e2e_20"
        if args.v22:
            ai_port, backend_port, suffix, db = 18022, 18322, "-bench22", "gymstar_e2e_22"
        if args.base25:
            ai_port, backend_port, suffix, db = 18125,18326,"-base25","gymstar_base25"
        elif args.fault25:
            ai_port, backend_port, suffix, db = 18027,18327,"-fault25","gymstar_fault25"
        elif args.base34:
            ai_port,backend_port,suffix,db=18043,18343,"-base34","gymstar_base34"
        elif args.v364:
            ai_port,backend_port,suffix,db=18051,18351,"-eval364","gymstar_eval364"
        elif args.v36:
            ai_port,backend_port,suffix,db=18050,18350,"-eval36","gymstar_eval36"
        elif args.release35:
            ai_port,backend_port,suffix,db=18048,18348,"-release35","gymstar_release35"
        elif args.final35:
            ai_port,backend_port,suffix,db=18047,18347,"-final35","gymstar_final35"
        elif args.v35:
            ai_port,backend_port,suffix,db=18046,18346,"-eval35","gymstar_eval35"
        elif args.v34:
            ai_port,backend_port,suffix,db=18044,18344,"-eval34","gymstar_eval34"
        elif args.final34:
            ai_port,backend_port,suffix,db=18045,18345,"-final34","gymstar_final34"
        elif args.fixed33:
            ai_port, backend_port, suffix, db = 18042,18342,"-fixed33","gymstar_fixed33"
        elif args.v33:
            ai_port, backend_port, suffix, db = 18040,18340,"-eval33","gymstar_eval33"
        elif args.base33:
            ai_port, backend_port, suffix, db = 18041,18341,"-base33","gymstar_base33"
        elif args.v32:
            ai_port, backend_port, suffix, db = 18039,18339,"-eval32","gymstar_eval32"
        elif args.v31 and args.retest:
            ai_port, backend_port, suffix, db = 18138,18438,"-release31","gymstar_release31"
        elif args.v31:
            ai_port, backend_port, suffix, db = 18038,18338,"-eval31","gymstar_eval31"
        elif args.v30 and args.retest:
            ai_port, backend_port, suffix, db = 18136,18436,"-release30","gymstar_release30"
        elif args.v30:
            ai_port, backend_port, suffix, db = 18036,18336,"-eval30","gymstar_eval30"
        elif args.base30:
            ai_port, backend_port, suffix, db = 18037,18337,"-base30","gymstar_base30"
        elif args.v29:
            ai_port, backend_port, suffix, db = 18035,18335,"-eval29","gymstar_eval29"
        elif args.v28 and args.retest:
            ai_port, backend_port, suffix, db = 18134,18434,"-retest28","gymstar_retest28"
        elif args.v28:
            ai_port, backend_port, suffix, db = 18034,18334,"-eval28","gymstar_eval28"
        elif args.base28:
            ai_port, backend_port, suffix, db = 18033,18333,"-base28","gymstar_base28"
        elif args.final27:
            ai_port, backend_port, suffix, db = 18032,18332,"-final27","gymstar_final27"
        elif args.v27:
            ai_port, backend_port, suffix, db = 18030,18330,"-eval27","gymstar_eval27"
        elif args.base27:
            ai_port, backend_port, suffix, db = 18031,18331,"-base27","gymstar_base27"
        elif args.v26:
            ai_port, backend_port, suffix, db = 18026,18328,"-eval26","gymstar_eval26"
        elif args.v25:
            ai_port, backend_port, suffix, db = 18025,18325,"-eval25","gymstar_eval25"
        elif args.check24 and args.v24:
            ai_port, backend_port, suffix, db = 18125,18425,"-check24","gymstar_e2e_check24"
        elif args.android24 and args.v24:
            ai_port, backend_port, suffix, db = (18125,18425,"-release24","gymstar_e2e_release24") if args.retest else (18125,18425,"-android24","gymstar_e2e_android24")
        elif args.v24:
            ai_port, backend_port, suffix, db = (18024,18424,"-retest24","gymstar_e2e_retest24") if args.retest else (18024,18324,"-bench24","gymstar_e2e_24")
        elif args.v221:
            ai_port, backend_port, suffix, db = (18123,18423,"-check221","gymstar_e2e_check221") if args.retest else (18023,18323,"-bench221","gymstar_e2e_221")
        elif args.retest and args.v22:
            ai_port, backend_port, suffix, db = 18122, 18422, "-retest22", "gymstar_e2e_retest22"
        elif args.retest:
            ai_port, backend_port, suffix, db = 18121, 18421, "-retest", "gymstar_e2e_retest21"
        if not sql(f"SELECT 1 FROM pg_database WHERE datname='{db}'"):
            sql(f"CREATE DATABASE {db}")
            sql(f"REVOKE CONNECT ON DATABASE {db} FROM PUBLIC")
        keys = {**keys, "JWT": secrets.token_hex(24)}
    ai_url = f"http://127.0.0.1:{ai_port}"
    if args.part == "db":
        return
    if args.part == "seed":
        seed(keys, db)
        return
    api_key = dotenv_values(AI / ".env").get("OPENAI_API_KEY")
    if not api_key:
        raise SystemExit("Missing local service API key")
    media_config={}
    if args.v30 or args.base30:
        cfg=json.loads((STATE/"v104-storage.json").read_text(encoding="utf-8-sig"))
        if cfg["CHAT_S3_ENDPOINT"]!="http://127.0.0.1:19000" or cfg["CHAT_CLAMD_INTERNAL_HOST"]!="127.0.0.1":
            raise ValueError("Use isolated loopback media only")
        media_config={k:str(v) for k,v in cfg.items() if k.startswith(("CHAT_CLAMD_","CHAT_S3_"))}
        os.environ.update(AI_EXERCISE_IMAGE_ENABLED="true",EXERCISE_IMAGE_VISION_PROVIDER="openai")
    common = {
        **os.environ,
        "AI_AGENT_V2_ENABLED": "true",
        "AI_AGENT_V4_ENABLED": "true" if args.v4 or args.v5 or args.v6 else "false",
        "AI_AGENT_V5_ENABLED": "true" if args.v5 or args.v6 else "false",
        "AI_AGENT_V361_ENABLED": "true" if args.v364 else "false",
        "AI_AGENT_V36_ENABLED": "true" if args.v36 else "false",
        "AI_AGENT_V35_ENABLED": "true" if args.v35 else "false",
        "AI_AGENT_V34_ENABLED": "true" if args.v34 or args.final34 else "false",
        "AI_AGENT_V33_ENABLED": "true" if args.v33 else "false",
        "AI_AGENT_V32_ENABLED": "true" if args.v32 else "false",
        "AI_AGENT_V31_ENABLED": "true" if args.v31 else "false",
        "AI_AGENT_V30_ENABLED": "true" if args.v30 else "false",
        "AI_AGENT_V29_ENABLED": "true" if args.v29 else "false",
        "AI_AGENT_V28_ENABLED": "true" if args.v28 else "false",
        "AI_AGENT_V27_ENABLED": "true" if args.v27 else "false",
        "AI_AGENT_V26_ENABLED": "true" if args.v26 else "false",
        "AI_AGENT_V25_ENABLED": "true" if args.v25 else "false",
        "AI_AGENT_V24_ENABLED": "true" if args.v24 else "false",
        "AI_AGENT_V23_ENABLED": "true" if args.v23 else "false",
        "AI_AGENT_V221_ENABLED": "true" if args.v221 else "false",
        "AI_AGENT_V22_ENABLED": "true" if args.v22 else "false",
        "AI_AGENT_V21_ENABLED": "true" if args.v21 else "false",
        "AI_AGENT_V20_ENABLED": "true" if args.v20 else "false",
        "AI_AGENT_V19_ENABLED": "true" if args.v19 else "false",
        "AI_AGENT_V18_ENABLED": "true" if args.v18 else "false",
        "AI_AGENT_V17_ENABLED": "true" if args.v17 else "false",
        "AI_AGENT_V16_ENABLED": "true" if args.v16 else "false",
        "AI_AGENT_V14_ENABLED": "true" if args.v14 else "false",
        "AI_AGENT_V8_ENABLED": "true" if args.v8 else "false",
        "AI_AGENT_V7_ENABLED": "true" if args.v7 else "false",
        "AI_AGENT_V6_ENABLED": "true" if args.v6 else "false",
        "LANGCHAIN_TRACING_V2": "false",
        "LANGSMITH_TRACING": "false",
        "PYTHONUTF8": "1",
    }
    if args.part in ("ai", "both"):
        serve(
            "ai-v21" + suffix if args.v21 else "ai-v20" + suffix if args.v20 else "ai-v19" if args.v19 else "ai-v18" if args.v18 else "ai-v17" if args.v17 else "ai-v16" if args.v16 else "ai-v14" if args.v14 else "ai-v8" if args.v8 else "ai-v7" if args.v7 else "ai",
            [
                sys.executable,
                "-m",
                "uvicorn",
                "v25_fault:app" if args.fault25 else "app.main:app",
                "--app-dir", str(ROOT / "tools") if args.fault25 else str(AI),
                "--host",
                DB_HOST,
                "--port",
                str(ai_port),
            ],
            AI,
            {
                **common,
                "AI_AGENT_V2_CHECKPOINT_DSN": dsn(keys),
                "INTERNAL_SERVICE_KEY": keys["INTERNAL"],
                "BACKEND_BASE_URL": f"http://127.0.0.1:{backend_port}",
                "OPENAI_API_KEY": api_key,
                "F01_PROVIDER": "openai",
                "PLAN_RANGE_PROVIDER": "openai",
                "NUTRITION_MEAL_PLAN_PROVIDER": "openai",
            },
            ai_port,
            "/health",
        )
    if args.part in ("backend", "both"):
        if not args.jar.is_file():
            raise SystemExit("Build the V2 backend JAR or supply --jar first.")
        serve(
            "backend-v21" + suffix if args.v21 else "backend-v20" + suffix if args.v20 else "backend-v19" if args.v19 else "backend-v18" if args.v18 else "backend-v17" if args.v17 else "backend-v16" if args.v16 else "backend-v14" if args.v14 else "backend-v8" if args.v8 else "backend-v7" if args.v7 else "backend",
            [
                "java",
                "-Xmx650m",
                "-XX:TieredStopAtLevel=1",
                "-XX:ActiveProcessorCount=3",
                "-jar",
                str(args.jar.resolve()),
            ],
            BACKEND,
            {
                **common,
                "SPRING_PROFILES_ACTIVE": "dev",
                "BACKEND_PORT": str(backend_port),
                "SPRING_APPLICATION_JSON": json.dumps(
                    {
                        "server.address": "127.0.0.1" if args.v7 else "0.0.0.0",
                        "spring.jpa.show-sql": False,
                        "auth.jwt.secret": keys["JWT"],
                        "spring.datasource.url": f"jdbc:postgresql://127.0.0.1:5434/{db}",
                        "ai.service.base-url": ai_url,
                    }
                ),
                "CORS_ALLOWED_ORIGINS": "http://localhost:18106,http://127.0.0.1:18106" if args.v364
                else "http://localhost:18105,http://127.0.0.1:18105"
                if args.v7
                else "http://localhost:18104,http://127.0.0.1:18104",
                "DATABASE_URL": f"jdbc:postgresql://127.0.0.1:5434/{db}",
                "DATABASE_USERNAME": "preview",
                "DATABASE_PASSWORD": keys["DB"],
                "AI_SERVICE_MODE": "http",
                "AI_SERVICE_BASE_URL": ai_url,
                "AI_INTERNAL_SERVICE_KEY": keys["INTERNAL"],
                "AI_READ_TIMEOUT_MS": "30000",
                "AI_EMBEDDING_PROVIDER": "openai",
                "AI_EMBEDDING_API_KEY": api_key,
                "AI_INDEXING_REINDEX_ON_START": "false",
                "SPRING_MAIL_HOST": "127.0.0.1",
                "SPRING_MAIL_PORT": "1025",
                "MANAGEMENT_HEALTH_MAIL_ENABLED": "false",
                "VERIFICATION_EMAIL_MODE": "mailpit",
                "CHAT_CLAMD_INTERNAL_HOST": "",
                "CHAT_S3_ENDPOINT": "",
                **media_config,
                "EXPO_PUSH_ENABLED": "false",
            },
            backend_port,
            "/actuator/health",
        )
        seed(keys, db)


if __name__ == "__main__":
    main()
