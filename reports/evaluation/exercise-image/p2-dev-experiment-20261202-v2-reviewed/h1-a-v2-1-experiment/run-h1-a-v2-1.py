"""Preflight-by-default runner for H1 A-v2.1 only ($0.50 cap / max 90 requests; live OFF unless --execute)."""
import hashlib
import json
import sys
from pathlib import Path

ROOT = next(p for p in Path(__file__).resolve().parents if (p / "tools" / "exercise_image_benchmark.py").is_file())
sys.path.insert(0, str(ROOT / "tools"))
import exercise_image_benchmark as b

BASE = Path(__file__).resolve().parent
RUN_ID = "live-h1-a-v2-1-high-20261202"
MODEL = "gpt-4o-mini-2024-07-18"
IMAGES = Path(r"C:\Users\Admin\Downloads\fitness.v1i.coco\train")

def sha_bytes(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()

cfg = json.loads((BASE / "frozen-config-h1-a-v2-1.json").read_text(encoding="utf-8"))
h = cfg["frozenHashes"]
manifest = BASE.parent / "unseen-train-holdaside-75-manifest-v2-reviewed.json"
baseline_s1 = BASE.parent / "live-shared-stage1-high-20261202/p2_stage1_predictions.jsonl"
assert sha_bytes(manifest) == h["cohort1ReviewedManifestSha256"]
assert sha_bytes(baseline_s1) == h["baselineSavedStage1Sha256"]
assert hashlib.sha256(b.build_arm_a_v2_prompt().encode("utf-8")).hexdigest() == h["promptAv2Sha256"]
assert hashlib.sha256(b.build_arm_a_v2_1_prompt().encode("utf-8")).hexdigest() == h["promptAv21Sha256"]
assert hashlib.sha256(b.PILOT_SYSTEM_PROMPT.encode("utf-8")).hexdigest() == h["systemPromptSha256"]
assert hashlib.sha256(json.dumps(b.PILOT_V2_RESPONSE_SCHEMA, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest() == h["responseSchemaV2Sha256"]
analyzed = [ROOT / "reports/evaluation/exercise-image" / s for s in [
    "external-dev-pilot-20261202/pilot-manifest.json",
    "external-dev-pilot-20261202/excluded-controversial-47-manifest.json",
    "internal-pilot-20261201/pilot-manifest.json",
]]
preflight = {
    "experiment": "H1_A_V2_1_ONLY",
    "liveEnabled": "--execute" in sys.argv,
    "model": MODEL,
    "imageDetail": "high",
    "maxBudgetUsd": 0.5,
    "maxRequests": 90,
    "frozenConfigSha256": sha_bytes(BASE / "frozen-config-h1-a-v2-1.json"),
}
print(json.dumps(preflight), flush=True)
if "--execute" not in sys.argv:
    sys.exit(0)
res = b.run_h1_a_v2_1_experiment(
    manifest_path=manifest,
    images_root=IMAGES,
    baseline_stage1_predictions_path=baseline_s1,
    output_dir=BASE,
    run_id=RUN_ID,
    analyzed_manifest_paths=analyzed,
    model_id=MODEL,
    image_detail="high",
    max_budget_usd=0.5,
    max_requests=90,
    allow_live_api=True,
    offline_mock_mode=False,
    resume=False,
)
print(json.dumps({"runDir": res["run_dir"], "h1": res["summary"]["h1_evaluation"]}), flush=True)
