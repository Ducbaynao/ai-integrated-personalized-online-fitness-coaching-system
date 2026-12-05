"""Local smoke harness: production API via a fail-closed OpenAI budget proxy."""
import argparse
import base64
import copy
import hashlib
import json
import sys
import threading
import time
from datetime import UTC, datetime
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services/ai-service"))
from app.services.exercise_image_vision import (
    EXERCISE_VISION_RESPONSE_SCHEMA,
    EXERCISE_VISION_SYSTEM_PROMPT,
    EXERCISE_VISION_USER_PROMPT,
)

OUT = ROOT / "reports/evaluation/exercise-image/product-llm-smoke-20261203"
INPUTS = Path("D:/Projects/product-llm-smoke-20261203/inputs")
MODEL = "gpt-4.1-mini-2025-04-14"
IMAGES = {
    "supported": Path("C:/Users/Admin/Downloads/fitness.v1i.coco/train/plank004_jpg.rf.88eb450cc1fe202ebd9198f6bb19d622.jpg"),
    "out-of-scope": Path("C:/Users/Admin/Downloads/fitness.v1i.coco/train/Sideplank_059_jpg.rf.11df1d04f9582441b80d1687f64d8f6f.jpg"),
    "ask": Path("D:/Projects/cohort2-dev-collection-20261202/wave-a-candidates-review/images/c2cand-002.jpg"),
}
LOCK = threading.Lock()


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def write_json(path, obj):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes((json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode())
    temporary.replace(path)


def api_key():
    import os

    from dotenv import dotenv_values
    key = os.environ.get("OPENAI_API_KEY") or dotenv_values(ROOT / "services/ai-service/.env").get("OPENAI_API_KEY")
    if not key:
        raise RuntimeError("Server-side OpenAI key missing")
    return key


def bounds(payload):
    stripped = copy.deepcopy(payload)
    for message in stripped["messages"]:
        if isinstance(message["content"], list):
            for part in message["content"]:
                if part.get("type") == "image_url":
                    part["image_url"]["url"] = ""
    # UTF-8 byte count is a conservative text-token bound, plus chat/schema framing margin.
    text_bound = len(json.dumps(stripped, ensure_ascii=False).encode()) + 256
    image_tokens = 648
    return text_bound + image_tokens, (Decimal(text_bound + image_tokens) * Decimal(".4") + Decimal(300) * Decimal("1.6")) / 1000000


def preflight():
    assert not (OUT / "preflight.json").exists(), "Preserve existing smoke preflight"
    OUT.mkdir(parents=True, exist_ok=True)
    INPUTS.mkdir(parents=True, exist_ok=True)
    images = []
    for role, path in IMAGES.items():
        raw = path.read_bytes()
        (INPUTS / f"{role}.jpg").write_bytes(raw)
        # All selected smoke images have already been visually checked at 640x640.
        images.append({"role": role, "path": str(INPUTS / f"{role}.jpg"), "sha256": sha(raw), "bytes": len(raw), "width": 640, "height": 640})
    sample = {"model": MODEL, "messages": [{"role": "system", "content": EXERCISE_VISION_SYSTEM_PROMPT},
                {"role": "user", "content": [{"type": "text", "text": EXERCISE_VISION_USER_PROMPT}, {"type": "image_url", "image_url": {"url": "", "detail": "high"}}]}],
              "response_format": {"type": "json_schema", "json_schema": EXERCISE_VISION_RESPONSE_SCHEMA}, "max_completion_tokens": 300, "temperature": 0, "store": False}
    token_bound, reserve = bounds(sample)
    assert reserve * 3 <= Decimal(".01"), "Three-call conservative estimate exceeds approved cap; do not send images"
    with httpx.Client(timeout=30, trust_env=False) as client:
        response = client.get("https://api.openai.com/v1/models/" + MODEL, headers={"Authorization": "Bearer " + api_key()})
    assert response.status_code == 200 and response.json().get("id") == MODEL, f"Snapshot unavailable: HTTP {response.status_code}"
    receipt = {"checkedAtUtc": datetime.now(UTC).isoformat(), "model": MODEL, "detail": "high", "maxCompletionTokens": 300,
               "snapshotGetStatus": 200, "snapshotRequestId": response.headers.get("x-request-id"), "freeModelAvailabilityGets": 1,
               "pricesUsdPerMillion": {"input": ".40", "cachedInput": ".10", "output": "1.60"},
               "pricingSources": ["https://developers.openai.com/api/docs/models/gpt-4.1-mini", "https://developers.openai.com/api/docs/guides/images-vision"],
               "imageTokensEach": 648, "conservativePromptTokenBound": token_bound, "reserveUsdPerAttempt": str(reserve),
               "plannedThreeCallConservativeUsd": str(reserve * 3), "maxBudgetUsd": ".01", "maxInferenceRequests": 6,
               "images": images, "expectedPayloadWithoutImageSha256": sha(json.dumps(sample, sort_keys=True).encode()),
               "systemPromptSha256": sha(EXERCISE_VISION_SYSTEM_PROMPT.encode()), "userPromptSha256": sha(EXERCISE_VISION_USER_PROMPT.encode()),
               "schemaSha256": sha(json.dumps(EXERCISE_VISION_RESPONSE_SCHEMA, sort_keys=True).encode()),
               "recognizerScriptSha256": sha((ROOT / "services/ai-service/app/services/exercise_image_vision.py").read_bytes())}
    write_json(OUT / "preflight.json", receipt)
    write_json(OUT / "budget-state.json", {"requests": 0, "conservativeSpentUsd": "0", "measuredUsageUsd": "0", "inFlight": False})
    print(json.dumps(receipt, ensure_ascii=False, indent=2))


class BudgetProxy(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def reply(self, code, body):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply(200, (OUT / "budget-state.json").read_bytes())

    def do_POST(self):
        with LOCK:
            try:
                body = self.rfile.read(int(self.headers["Content-Length"]))
                payload = json.loads(body)
                assert self.path == "/v1/chat/completions"
                assert payload["model"] == MODEL and payload["max_completion_tokens"] == 300 and payload["store"] is False
                assert payload["response_format"] == {"type": "json_schema", "json_schema": EXERCISE_VISION_RESPONSE_SCHEMA}
                assert payload["messages"][0] == {"role": "system", "content": EXERCISE_VISION_SYSTEM_PROMPT}
                parts = payload["messages"][1]["content"]
                assert len(payload["messages"]) == 2 and len(parts) == 2 and parts[0]["text"] == EXERCISE_VISION_USER_PROMPT
                assert parts[1]["image_url"]["detail"] == "high"
                image_sha = sha(base64.b64decode(parts[1]["image_url"]["url"].split(",", 1)[1]))
                config = json.loads((OUT / "preflight.json").read_bytes())
                assert image_sha in {i["sha256"] for i in config["images"]}, "Unapproved image"
                state = json.loads((OUT / "budget-state.json").read_bytes())
                _, reserve = bounds(payload)
                assert not state["inFlight"] and state["requests"] < 6
                assert Decimal(state["conservativeSpentUsd"]) + reserve <= Decimal(".01"), "Budget cap reached"
                state["requests"] += 1
                state["conservativeSpentUsd"] = str(Decimal(state["conservativeSpentUsd"]) + reserve)
                state["inFlight"] = True
                write_json(OUT / "budget-state.json", state)  # reserve durably BEFORE sending
                started = time.perf_counter()
                status, response_body, usage, rid = 502, b'{"error":"upstream transport failed"}', None, None
                try:
                    with httpx.Client(timeout=40, trust_env=False) as client:
                        response = client.post("https://api.openai.com/v1/chat/completions", headers={"Authorization": "Bearer " + api_key(), "Content-Type": "application/json"}, content=body)
                    status, response_body = response.status_code, response.content
                    rid = response.headers.get("x-request-id")
                    parsed = response.json()
                    usage = parsed.get("usage")
                    if status == 200:
                        assert parsed["model"] == MODEL
                    if usage:
                        cached = (usage.get("prompt_tokens_details") or {}).get("cached_tokens", 0)
                        cost = (Decimal(usage["prompt_tokens"] - cached) * Decimal(".4") + Decimal(cached) * Decimal(".1") + Decimal(usage["completion_tokens"]) * Decimal("1.6")) / 1000000
                        state["conservativeSpentUsd"] = str(Decimal(state["conservativeSpentUsd"]) - reserve + cost)
                        state["measuredUsageUsd"] = str(Decimal(state["measuredUsageUsd"]) + cost)
                finally:
                    attempt = {"seq": state["requests"], "imageSha256": image_sha, "httpStatus": status, "requestId": rid,
                               "latencyMs": round((time.perf_counter() - started) * 1000, 2), "usage": usage,
                               "response": json.loads(response_body), "timestampUtc": datetime.now(UTC).isoformat()}
                    with (OUT / "attempts.jsonl").open("a", encoding="utf-8") as stream:
                        stream.write(json.dumps(attempt, ensure_ascii=False) + "\n")
                    state["inFlight"] = False
                    write_json(OUT / "budget-state.json", state)
                self.reply(status, response_body)
            except (AssertionError, ValueError, KeyError, OSError, httpx.HTTPError) as error:
                self.reply(403, json.dumps({"error": "smoke guard blocked", "type": type(error).__name__}).encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("preflight", "proxy"))
    mode = parser.parse_args().mode
    if mode == "preflight":
        preflight()
    else:
        assert (OUT / "preflight.json").is_file()
        ThreadingHTTPServer(("127.0.0.1", 18102), BudgetProxy).serve_forever()
