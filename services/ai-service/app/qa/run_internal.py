"""Single worker on loopback. No development .env, no grant issuance, no automatic restart."""

import argparse
import json
import os
import threading
import time
from pathlib import Path
from uuid import UUID

import uvicorn
from pydantic import SecretStr


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    parser.add_argument("student", type=UUID)
    parser.add_argument("--m45d", action="store_true", help="Require a new M4.5D-only grant")
    args = parser.parse_args()
    scope = "M4.5D-internal" if args.m45d else "M4.5C-internal"
    per_task = 2 if args.m45d else 6
    root = args.directory.resolve(strict=True)
    endpoint_key = os.environ.pop("PILOT_LUNA_KEY", "")
    internal = os.environ.get("INTERNAL_SERVICE_KEY", "")
    if not (root / "approval.json").is_file() or len(internal) < 32 or not endpoint_key.strip():
        parser.error("Missing approval or server credentials")
    # Never make the provider secret available to general adapters or env-file loaders.
    os.environ.update(
        AI_TEST_MODE="true",
        ENVIRONMENT="qa",
        OPENAI_API_KEY="offline-pilot-only",
        BACKEND_BASE_URL="http://127.0.0.1:18841",
        F01_PROVIDER="openai",
        F02_PROVIDER="simulated",
        PLAN_RANGE_PROVIDER="openai",
        OPENAI_MODEL="gpt-6-luna",
        PLAN_RANGE_MODEL="gpt-6-luna",
        SEMANTIC_QA_MODEL="gpt-6-luna",
        SEMANTIC_QA_APPROVED="true",
        SEMANTIC_QA_LEDGER=str(root / "internal.db"),
        SEMANTIC_QA_REQUESTS=str(2 * per_task),
        SEMANTIC_QA_BUDGET_MICROS="16000" if args.m45d else "50000",
        QA_TASK_LIMITS=json.dumps({"knowledge": per_task, "workout": per_task}),
        SEMANTIC_QA_INPUT_MICROS_PER_MILLION="125000",
        SEMANTIC_QA_OUTPUT_MICROS_PER_MILLION="500000",
        OPENAI_MAX_RETRIES="0",
        PLAN_RANGE_MAX_RETRIES="0",
        OPENAI_STORE="false",
    )
    from app.main import app
    from app.qa.internal_pilot import session

    with session(args.student, credential=SecretStr(endpoint_key), scope=scope) as pilot:
        server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=18842, access_log=False))

        def shutdown():
            while time.monotonic() < pilot.expires and time.time() < pilot.until:
                if (root / "internal.db.stop").exists():
                    break
                time.sleep(0.25)
            server.should_exit = True

        threading.Thread(target=shutdown, daemon=True).start()
        server.run()


if __name__ == "__main__":
    main()
