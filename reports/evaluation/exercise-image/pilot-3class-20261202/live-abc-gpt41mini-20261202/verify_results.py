"""Offline verification only. Never calls a provider."""
import hashlib
import json
from collections import Counter
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent


def rows(name):
    return [json.loads(line) for line in (HERE / name).read_text(encoding="utf-8").splitlines()]


def main():
    summary = json.loads((HERE / "summary.json").read_text(encoding="utf-8"))
    attempts = rows("attempts.jsonl")
    a, c, stage1 = rows("a_predictions.jsonl"), rows("c_predictions.jsonl"), rows("stage1_predictions.jsonl")
    manifest = json.loads((HERE.parent / "pilot-3class-manifest-v3-dev.json").read_text(encoding="utf-8"))
    expected = {r["case_id"] for r in manifest["cases"]}
    assert len(expected) == 105
    assert all(len(r) == 105 and {x["case_id"] for x in r} == expected for r in (a, c, stage1))
    assert len(attempts) <= 242
    assert all(r["model_id"] == r["response_model"] == "gpt-4.1-mini-2025-04-14" for r in attempts)
    assert all(r["image_detail"] == "high" and r["http_status"] == 200 for r in attempts)
    assert all(r["case_id"] in expected for r in attempts)
    assert all(r["arm"] in ("C-stage1", "C-stage2") for r in attempts)
    assert all(x["decision"] == y["decision"] and x["predicted_label"] == y["predicted_label"] for x, y in zip(a, stage1))
    exact_cost = sum((Decimal(r["input_tokens"] - r["cached_tokens"]) * Decimal(".4")
                      + Decimal(r["cached_tokens"]) * Decimal(".1")
                      + Decimal(r["output_tokens"]) * Decimal("1.6")) / Decimal(1000000) for r in attempts)
    assert exact_cost <= Decimal(".50")
    changes = []
    per_arm = {}
    for arm, records in (("A", a), ("C", c)):
        correct = Counter(r["pilot_label"] for r in records if r["pilot_status"] == "SUPPORTED"
                          and r["decision"] == "SUPPORTED" and r["predicted_label"] == r["pilot_label"])
        ooc = sum(r["pilot_status"] == "OUT_OF_SCOPE" and r["decision"] == "SUPPORTED" for r in records)
        assert sum(correct.values()) == summary["metricsByArm"][arm]["scope3ClassKnownMetrics"]["knownCorrectCount"]
        assert ooc == summary["metricsByArm"][arm]["outOfScopeMetrics"]["oocFalseAcceptanceCount"]
        per_arm[arm] = {"knownCorrectByLabel": dict(correct), "oocFalseAcceptance": ooc}
    for x, y in zip(a, c):
        if (x["decision"], x["predicted_label"]) != (y["decision"], y["predicted_label"]):
            changes.append({"case_id": x["case_id"], "groundTruth": x["pilot_label"],
                            "A": [x["decision"], x["predicted_label"]], "C": [y["decision"], y["predicted_label"]]})
    result = {"verificationPassed": True, "uniqueCases": 105, "responseModelsVerified": True,
              "sharedStage1MatchesA": True, "inferenceRequests": len(attempts), "freeModelAvailabilityGets": 2,
              "usageCostUsdFromUnroundedTokens": str(exact_cost), "billingReconciled": False,
              "retryAttempts": sum(r["attempt_num"] > 1 for r in attempts),
              "checks": per_arm, "changedCases": changes,
              "note": "Frozen estimate lifecycleNote was stale; authorized-config top-level lifecycleNote is authoritative (Deprecated).",
              "artifactHashes": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in HERE.iterdir()
                                 if p.suffix in (".json", ".jsonl", ".md") and p.name != "verification.json"}}
    (HERE / "verification.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
