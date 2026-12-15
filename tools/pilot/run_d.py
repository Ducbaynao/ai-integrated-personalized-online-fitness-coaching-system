"""Verify the isolated Pilot. Pass --session only with an existing operator grant."""

import argparse
import json
import os
import secrets
import socket
import subprocess
import time
from pathlib import Path
from uuid import UUID

import psycopg
from snapshot import mirror, require

ROOT = Path(__file__).resolve().parents[2]
AI = ROOT / "services/ai-service"
JAR = ROOT / "services/backend/target/backend-0.0.1-SNAPSHOT.jar"


def verify(student):
    with (
        psycopg.connect(
            host="127.0.0.1",
            port=5433,
            dbname="digital_fitness",
            user="fitness_app",
            password=os.environ["PILOT_SOURCE_PASSWORD"],
            options="-c default_transaction_read_only=on",
            connect_timeout=5,
        ) as source,
        psycopg.connect(
            host="127.0.0.1",
            port=15495,
            dbname="fitness_pilot_d",
            user="fitness_pilot",
            password=os.environ["PILOT_DB_PASSWORD"],
            connect_timeout=5,
            options="-c default_transaction_read_only=on",
        ) as target,
    ):
        report = mirror(source, target, False)
        count = target.execute(
            """SELECT count(*) FROM users u WHERE u.id=%s AND u.status='ACTIVE'
        AND EXISTS (SELECT 1 FROM student_profiles p WHERE p.user_id=u.id)
        AND EXISTS (SELECT 1 FROM coaching_periods cp WHERE cp.student_id=u.id
          AND cp.mode='SELF_DIRECTED' AND cp.started_at<=now() AND cp.ended_at IS NULL)
        AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON ur.role_id=r.id
          WHERE ur.user_id=u.id AND r.code='STUDENT' AND ur.revoked_at IS NULL)""",
            (student,),
        ).fetchone()[0]
        require(count == 1, "Not an active self-directed Student")
        return report


def wait_ready(child, port):
    for _ in range(360):
        require(child.poll() is None, "Pilot process stopped during startup")
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.3):
                return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError("Startup timed out")


def stop(child):
    if child and child.poll() is None:
        child.terminate()
        try:
            child.wait(10)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()


def backend_env(common, student):
    return common | {
        "DATABASE_URL": "jdbc:postgresql://127.0.0.1:15495/fitness_pilot_d",
        "DATABASE_USERNAME": "fitness_pilot",
        "DATABASE_PASSWORD": os.environ["PILOT_DB_PASSWORD"],
        "JWT_SECRET": os.environ["PILOT_JWT_SECRET"],
        "AI_INTERNAL_SERVICE_KEY": common["INTERNAL_SERVICE_KEY"],
        "BACKEND_PORT": "18841",
        "SERVER_ADDRESS": "127.0.0.1",
        "AI_INTERNALPILOT_ENABLED": "true",
        "AI_INTERNALPILOT_STUDENT": str(student),
        "AI_INTERNALPILOT_LEXICALONLY": "true",
        "AI_EMBEDDING_PROVIDER": "simulated",
        "AI_SERVICE_MODE": "http",
        "AI_SERVICE_BASE_URL": "http://127.0.0.1:18842",
        "AI_WORKFLOW_DATED_PLANNER_ENABLED": "true",
        "AI_WORKFLOW_DATED_PLANNER_APPLY_ENABLED": "true",
        "AI_WORKFLOW_PLAN_RANGE_GENERATE_ENABLED": "true",
        "APP_SCHEDULING_ENABLED": "false",
        "AI_KNOWLEDGE_OUTBOX_WORKER_ENABLED": "false",
        "ACCOUNT_ERASURE_WORKER_ENABLED": "false",
        "VERIFICATION_EMAIL_MODE": "smtp",
        "VERIFICATION_EMAIL_FROM": "pilot@example.invalid",
        "SMTP_AUTH": "false",
        "SPRING_MAIL_HOST": "127.0.0.1",
        "SPRING_MAIL_PORT": "18947",
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("student", type=UUID)
    parser.add_argument("--session", type=Path)
    args = parser.parse_args()
    report = verify(args.student)
    print(json.dumps(report), flush=True)
    if not args.session:
        return
    directory = args.session.resolve(strict=True)
    require(not directory.is_relative_to(ROOT), "Use a private directory outside the checkout")
    require((directory / "approval.json").is_file(), "Missing operator approval")
    require(
        not any(
            (directory / key).exists() for key in ("consumed", "internal.db", "internal.db.stop")
        ),
        "Spent or stopped",
    )
    require(
        JAR.is_file() and len(os.environ.get("PILOT_JWT_SECRET", "")) >= 32,
        "Check JAR and isolated JWT secret",
    )
    executable = Path(os.environ["PILOT_AI_PYTHON"]).resolve(strict=True)
    for port in (18841, 18842):
        with socket.socket() as test:
            test.bind(("127.0.0.1", port))
    common = {
        k: v
        for k, v in os.environ.items()
        if k.upper()
        in {
            "SYSTEMROOT",
            "PATH",
            "WINDIR",
            "TEMP",
            "TMP",
            "JAVA_HOME",
            "COMSPEC",
            "USERPROFILE",
            "LOCALAPPDATA",
            "APPDATA",
            "PROGRAMFILES",
            "SYSTEMDRIVE",
        }
    }
    common.update(
        INTERNAL_SERVICE_KEY=secrets.token_hex(40),
        PYTHONUTF8="1",
        PYTHONDONTWRITEBYTECODE="1",
        NO_PROXY="127.0.0.1,localhost",
    )
    backend = worker = None
    marker = directory / "internal.db.stop"
    try:
        with (directory / "backend.log").open("xb") as output:
            backend = subprocess.Popen(
                [
                    "java",
                    "-Dfile.encoding=UTF-8",
                    "-Dai.internal-pilot.lexical-only=true",
                    "-jar",
                    str(JAR),
                ],
                cwd=directory,
                env=backend_env(common, args.student),
                stdout=output,
                stderr=subprocess.STDOUT,
            )
            wait_ready(backend, 18841)
        with (directory / "worker.log").open("xb") as output:
            worker = subprocess.Popen(
                [
                    str(executable),
                    "-B",
                    "-m",
                    "app.qa.run_internal",
                    str(directory),
                    str(args.student),
                    "--m45d",
                ],
                cwd=AI,
                env=common
                | {"AI_TEST_MODE": "true", "PILOT_LUNA_KEY": os.environ["PILOT_LUNA_KEY"]},
                stdout=output,
                stderr=subprocess.STDOUT,
            )
            wait_ready(worker, 18842)
        print("M4.5D loopback ready", flush=True)
        while backend.poll() is None and worker.poll() is None and not marker.exists():
            time.sleep(1)
        if not marker.exists():
            require(worker.poll() == 0, "Unexpected Pilot exit")
    finally:
        if worker:
            marker.touch()
            try:
                worker.wait(30)
            except subprocess.TimeoutExpired:
                stop(worker)
        stop(backend)


if __name__ == "__main__":
    main()
