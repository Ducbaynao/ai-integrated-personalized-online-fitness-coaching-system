"""Run the single user-authorized P2 experiment; preflight by default, no implicit resume."""
import csv
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "tools"))
import exercise_image_benchmark as b

BASE = Path(__file__).resolve().parent
RUN_ID = "live-shared-stage1-high-20261202"
MODEL = "gpt-4o-mini-2024-07-18"
IMAGES = Path(r"C:\Users\Admin\Downloads\fitness.v1i.coco\train")

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def read(path):
    return json.loads(path.read_text(encoding="utf-8"))

config = read(BASE / "frozen-config-v2-reviewed.json")
h = config["frozenHashes"]
manifest = BASE / "unseen-train-holdaside-75-manifest-v2-reviewed.json"
replay = BASE / "arm-b-replay-75-v2-reviewed.jsonl"
for path, key in [(manifest, "cohort1ReviewedManifestSha256"),
                  (replay, "armBReplayReviewedSha256"),
                  (BASE / "taxonomy-v2.json", "taxonomySha256"),
                  (BASE / "review-checklist-75-reviewed.csv", "reviewedCsvSha256")]:
    assert sha(path) == h[key], key
assert config["protocolMode"] == "SHARED_STAGE1_AS_A_V2"
assert config["reuseStage1AsAv2"] is True
assert config["sharedModelParams"] == dict(modelId=MODEL, imageDetail="high", temperature=0.0, maxCompletionTokens=300)
assert hashlib.sha256(b.build_arm_a_v2_prompt().encode()).hexdigest() == h["promptAv2Sha256"] == h["promptP2Stage1Sha256"]
assert hashlib.sha256(b.build_p2_reconcile_template().encode()).hexdigest() == h["promptP2ReconcileTemplateSha256"]
assert hashlib.sha256(b.PILOT_SYSTEM_PROMPT.encode()).hexdigest() == h["systemPromptSha256"]
assert hashlib.sha256(json.dumps(b.PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode()).hexdigest() == h["responseSchemaV2Sha256"]
assert read(BASE / "taxonomy-v2.json") == b.EXERCISE_TAXONOMY_V2
assert sha(Path(r"C:\Users\Admin\Downloads\IMAGE-001_model_bundle\best_model.pt")) == h["bundleModelSha256"]
meta, cases = b.load_manifest(manifest, split_filter="dev", allow_holdout=False)
assert len(cases) == len({c.case_id for c in cases}) == 75
assert len({c.source_group for c in cases}) == 75
review = list(csv.DictReader((BASE / "review-checklist-75-reviewed.csv").open(encoding="utf-8-sig")))
assert len(review) == 75 and {r["case_id"] for r in review} == {c.case_id for c in cases}
assert all(r["user_decision"] == "AGREE" and r["include_in_pilot"] == "YES" for r in review)
analyzed = [ROOT / "reports/evaluation/exercise-image" / s for s in [
    "external-dev-pilot-20261202/pilot-manifest.json",
    "external-dev-pilot-20261202/excluded-controversial-47-manifest.json",
    "internal-pilot-20261201/pilot-manifest.json"]]
disjoint = b.assert_manifest_disjoint_from_analyzed([b.asdict(c) for c in cases], analyzed)
reserves = []
for c in cases:
    raw = b._resolve_image_bytes(c, IMAGES)
    w, height = b.read_jpeg_png_dimensions(raw)
    reserves.append(b.compute_gpt4o_mini_cost_usd(prompt_tokens=b.compute_gpt4o_mini_image_tokens(w, height, detail="high") + 800, completion_tokens=300))
assert max(reserves) * 173 < 1.0
assert b.GPT4O_MINI_PRICING_USD_PER_M == {"input": 0.15, "cached_input": 0.075, "output": 0.60}
receipt = dict(authorizationDate="2026-12-02", model=MODEL, detail="high", maxBudgetUsd=1.0, maxRequests=173,
               protocolMode="SHARED_STAGE1_AS_A_V2", caseCount=75, verifiedImageHashes=75,
               nominalMaximumReserveUsd=sum(reserves)*2, hardCapMaximumReserveUsd=max(reserves)*173,
               manifestSha256=sha(manifest), frozenConfigSha256=sha(BASE/"frozen-config-v2-reviewed.json"),
               scriptSha256=sha(Path(__file__)), disjointness=disjoint,
               priceSource="https://developers.openai.com/api/docs/models/gpt-4o-mini",
               visionSource="https://developers.openai.com/api/docs/guides/images-vision",
               review="AI review plus user confirmation; full taxonomy specialist approval not established")
print(json.dumps(receipt), flush=True)
if "--execute" not in sys.argv:
    sys.exit(0)
assert not (BASE / RUN_ID).exists(), "One authorized run only; inspect existing ledger before any explicit resume."
(BASE / "live-authorization-preflight.json").write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
result = b.run_p2_dev_experiment(manifest_path=manifest, images_root=IMAGES, replay_predictions_path=replay,
    output_dir=BASE, run_id=RUN_ID, analyzed_manifest_paths=analyzed, model_id=MODEL, image_detail="high",
    max_budget_usd=1.0, max_requests=173, expected_model_sha256=h["bundleModelSha256"],
    reuse_stage1_as_a_v2=True, allow_live_api=True, offline_mock_mode=False, resume=False)
print(json.dumps({"caseCount":result["summary"]["case_count"], "routing":result["summary"]["p2_two_stage_cost_and_routing"]}), flush=True)
