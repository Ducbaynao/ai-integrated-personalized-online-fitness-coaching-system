"""Single authorized dev pilot; no model fallback or automatic second round."""
import hashlib
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import exercise_image_benchmark as b
import httpx
import pilot_3class as p

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "reports/evaluation/exercise-image/pilot-3class-20261202"
OUT = BASE / "live-abc-gpt41mini-20261202"
MODEL = "gpt-4.1-mini-2025-04-14"


def main():
    if sys.argv[1:] != ["preflight"] and sys.argv[1:] != ["execute-authorized"]:
        raise ValueError("Use preflight or execute-authorized")
    live = sys.argv[1] == "execute-authorized"
    preflight = p.run_3class_abc_preflight()
    assert preflight["verifiedCasesCount"] == 105
    frozen = json.loads((BASE / "frozen-abc-runner/frozen-runner-config.json").read_text())
    estimate = p.estimate_3class_model_worst_case_budget(n_cases=105, model_id=MODEL, detail="high")
    key = b._resolve_openai_api_key()
    with httpx.Client(timeout=30) as client:
        response = client.get(f"https://api.openai.com/v1/models/{MODEL}", headers={"Authorization": f"Bearer {key}"})
    availability = {"httpStatus": response.status_code, "requestedModel": MODEL,
                    "returnedModel": response.json().get("id"), "requestId": response.headers.get("x-request-id")}
    assert response.status_code == 200 and availability["returnedModel"] == MODEL, availability
    receipt = {
        "checkedAtUtc": datetime.now(UTC).isoformat(), "modelId": MODEL, "imageDetail": "high",
        "maxBudgetUsd": 0.50, "maxRequestsIncludingRetries": 242, "maxRetriesPerStep": 1,
        "maxCompletionTokens": 250, "temperature": 0, "stage1SharedAsA": True,
        "armBReused": True, "routingUnchanged": True, "validTestOpened": False,
        "lifecycleNote": "Official model page currently marks snapshot Deprecated; GET availability verified.",
        "officialSources": ["https://developers.openai.com/api/docs/models/gpt-4.1-mini",
                            "https://developers.openai.com/api/docs/guides/images-vision"],
        "pricingUsdPerMillionTokens": {"input": .4, "cachedInput": .1, "output": 1.6},
        "imageAccounting": "32px patches; ceil(patches*1.62); 640x640 = 648 tokens",
        "frozenHashes": frozen["frozenHashes"], "preflight": preflight,
        "availability": availability, "estimate": estimate,
    }
    OUT.mkdir(exist_ok=True)
    if not live:
        target = OUT / "authorized-config.json"
        assert not target.exists(), "Do not overwrite frozen authorization"
        target.write_text(json.dumps(receipt, indent=2), encoding="utf-8")
        print(json.dumps(receipt, indent=2), flush=True)
        return
    target = OUT / "authorized-config.json"
    original = json.loads(target.read_text())
    for field in ("modelId", "imageDetail", "maxBudgetUsd", "maxRequestsIncludingRetries", "frozenHashes", "estimate"):
        assert receipt[field] == original[field], f"Frozen field drift: {field}"
    assert not (OUT / "budget-state.json").exists(), "One round only: existing ledger"
    (OUT / "execution-preflight.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    (OUT / "authorized-config.sha256").write_text(hashlib.sha256(target.read_bytes()).hexdigest(), encoding="ascii")
    result = p.run_3class_abc_experiment(out_dir=OUT, run_id=OUT.name, model_id=MODEL,
        image_detail="high", max_requests=242, max_budget_usd=.50, max_retries_per_step=1,
        resume=False, allow_live_api=True, confirm_live_budget_approved=True, api_key=key)
    print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)


if __name__ == "__main__":
    main()
