"""Read a single exported steps_json. Model use is explicit and restricted to status codes."""

import argparse
import json
from pathlib import Path
from typing import Literal

import httpx
from pydantic import BaseModel, ConfigDict

ACTIONS = {
    "PLANNER",
    "PLAN_CHECK",
    "PLAN_ATTEMPT",
    "WORKOUT",
    "MEALS",
    "WORKOUT_CHECK",
    "MEALS_CHECK",
    "MEALS_RECOVERY",
    "WORKOUT_RECOVERY",
    "FINAL_CHECK",
}
REASONS = {
    "BAD_DEPENDENCY",
    "TASK_MISMATCH",
    "MISSING_WORKER",
    "DURATION_MISMATCH",
    "WRONG_WORKER",
    "DUPLICATE_WORKER",
    "QUOTE_MISMATCH",
    "MISSING_WORKOUT",
    "MEAL_COVERAGE",
    "SESSION_COUNT",
    "EMPTY_MEAL",
    "UNKNOWN_FOOD",
    "DUPLICATE_ITEM",
    "DAY_CONTENT",
    "DATE_COVERAGE",
    "UNKNOWN_EXERCISE",
    "INVALID_PERIOD",
    "INVALID_STRUCTURE",
    "PROVIDER_RETRY",
    "SESSION_DURATION",
    "MISSING_DURATION",
    "UNVERIFIED_NUTRITION",
    "INCOMPLETE_EVIDENCE",
    "CHECK_FAILED",
    "SCHEMA",
    "SCOPE_CHANGE",
}
STATUSES = {
    "FAIL",
    "PASS",
    "UNKNOWN",
    "REJECTED",
    "GENERATED",
    "PROPOSED",
    "SKIP",
    "PROVIDER_ERROR",
    "ERROR",
    "INSUFFICIENT_DATA",
    "SERIAL",
    "INDEPENDENT",
    "WORKOUT",
    "MEALS",
    "ROUTE",
    "LOCAL",
    "INHERIT",
}


class Hypothesis(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    step: int
    cause: Literal["PLANNING", "GENERATION", "INCOMPLETE_DATA", "UNDETERMINED"]


def project(rows):
    if not isinstance(rows, list) or len(rows) > 128:
        raise ValueError("Expected a single bounded steps_json array")
    history = []
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict) or row.get("version") not in (8, 14):
            continue
        if row.get("action") not in ACTIONS:
            continue
        history.append(
            {
                "step": index,
                "action": row["action"],
                "status": row["status"] if row.get("status") in STATUSES else "UNKNOWN",
                "reason": row["stopReason"] if row.get("stopReason") in REASONS else None,
            }
        )
    return history


def diagnose_openai(rows, client):
    from app.core.config import settings
    from app.core.model_profiles import ENDPOINT, TEXT

    report = diagnose(rows)
    causes = [
        r
        for r in report["checks"]
        if r["step"] in report["issues"] and r["action"] != "FINAL_CHECK"
    ]
    if not causes or (len(causes) == 1 and causes[0]["reason"]):
        return report
    if (
        settings.qa_stop_outbound
        or settings.environment != "development"
        or settings.openai_api_url != ENDPOINT
        or not settings.openai_api_key.get_secret_value()
    ):
        raise ValueError("Diagnosis disabled")
    response = client.post(
        ENDPOINT,
        headers={"Authorization": "Bearer " + settings.openai_api_key.get_secret_value()},
        json={
            "model": TEXT,
            "store": False,
            "max_completion_tokens": 96,
            "messages": [
                {
                    "role": "system",
                    "content": "Locate a likely upstream cause. Return an observed failing step only. Use UNDETERMINED for insufficient evidence.",
                },
                {"role": "user", "content": json.dumps(report["checks"])},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "hypothesis",
                    "strict": True,
                    "schema": Hypothesis.model_json_schema(),
                },
            },
        },
    )
    response.raise_for_status()
    payload = response.json()
    report["model"] = TEXT
    report["tokens"] = payload["usage"]["total_tokens"]
    guess = Hypothesis.model_validate_json(payload["choices"][0]["message"]["content"])
    if any(r["step"] == guess.step for r in causes):
        report["hypothesis"] = guess.model_dump()
    return report


def diagnose(rows, client=None, model=None):
    history = project(rows)
    issues = [
        r
        for r in history
        if r["status"]
        in {"UNKNOWN", "FAIL", "PROVIDER_ERROR", "ERROR", "REJECTED", "INSUFFICIENT_DATA"}
    ]
    report = {"checks": history, "issues": [r["step"] for r in issues], "hypothesis": None}
    causes = [r for r in issues if r["action"] != "FINAL_CHECK"]
    if not client or not model or not issues or (len(causes) == 1 and causes[0]["reason"]):
        return report
    response = client.post(
        "http://127.0.0.1:11434/api/generate",
        json={
            "model": model,
            "stream": False,
            "format": Hypothesis.model_json_schema(),
            "options": {"temperature": 0, "num_predict": 96},
            "prompt": "Locate a suspected failing step. Use an observed issue index. "
            "Return UNDETERMINED for insufficient evidence. Input: " + json.dumps(history),
        },
    )
    response.raise_for_status()
    guess = Hypothesis.model_validate_json(response.json()["response"])
    if guess.step in report["issues"]:
        report["hypothesis"] = guess.model_dump()
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("steps", type=Path)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument(
        "--openai",
        action="store_true",
        help="One paid call on allowlisted codes for ambiguous failures",
    )
    modes.add_argument("--local-model", help="Optional installed Ollama model on loopback")
    args = parser.parse_args()
    if args.steps.stat().st_size > 262144:
        parser.error("Input too large")
    rows = json.loads(args.steps.read_text(encoding="utf-8-sig"))
    with httpx.Client(timeout=15, trust_env=False, follow_redirects=False) as client:
        try:
            report = (
                diagnose_openai(rows, client)
                if args.openai
                else diagnose(rows, client, args.local_model)
            )
        except (httpx.HTTPError, KeyError, ValueError, IndexError, TypeError):
            report = diagnose(rows)
            report["diagnosticStatus"] = "UNAVAILABLE"
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
