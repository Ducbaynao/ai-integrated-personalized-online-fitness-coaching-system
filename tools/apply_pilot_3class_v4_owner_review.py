"""Apply the reviewed CSV and explicit owner choice A; offline, immutable v3."""
import copy
import csv
import hashlib
import io
import json
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path

import pilot_3class as p3

BASE = p3.DEFAULT_PILOT_3CLASS_OUT_DIR
OUT = BASE / "v4-dev-owner-review-applied"
CSV = Path("C:/Users/Admin/Downloads/pilot-3class-v4-reviewed (1).csv")
MANIFEST = BASE / "pilot-3class-manifest-v4-dev.json"
VERSION = "IMAGE-001-3class-pilot-v2-owner-reviewed"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    assert not MANIFEST.exists() and not OUT.exists(), "Do not overwrite an applied review"
    preflight = p3.run_3class_abc_preflight()
    raw = CSV.read_bytes()
    assert sha(raw) == "98dc4289068c0b96dd64424e632a6faabce36f05e74aef5faa279b3589b18633"
    old_path = BASE / "pilot-3class-manifest-v3-dev.json"
    old_raw = old_path.read_bytes()
    original = json.loads(old_raw)
    proposals_raw = (BASE / "v4-dev-review-prep-20261202/v4-dev-label-proposals.json").read_bytes()
    proposals = json.loads(proposals_raw)
    proposal_sha = sha(json.dumps(proposals, indent=2, ensure_ascii=False).encode())
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    by_id = {r["case_id"]: r for r in rows}
    old_cases = {c["case_id"]: c for c in original["cases"]}
    assert len(rows) == len(by_id) == 35
    assert set(by_id) == {p["case_id"] for p in proposals["proposals"]}
    source_taxonomy = json.loads(rows[0]["taxonomy_decisions_json"])
    taxonomy = {**source_taxonomy, "wall_plank": "SUPPORTED:plank", "wall_push_up": "SUPPORTED:push-up"}
    changes = []
    result = copy.deepcopy(original)
    for case in result["cases"]:
        row = by_id.get(case["case_id"])
        if row is None:
            continue
        assert row["v3_manifest_sha256"] == sha(old_raw) and row["proposals_sha256"] == proposal_sha
        assert json.loads(row["taxonomy_decisions_json"]) == source_taxonomy
        assert all(row[k] == case[k] for k in ("image_sha256", "source_group"))
        assert row["current_pilot_status"] == case["pilot_status"] and row["current_pilot_label"] == case["pilot_label"]
        assert row["include_in_v4"] == "YES"
        status, label = row["reviewed_status"], row["reviewed_label"]
        assert ((status == "SUPPORTED" and label in original["supportedClasses"])
                or (status in ("ASK", "OUT_OF_SCOPE") and label.startswith(status + ":") and label.split(":", 1)[1]))
        before = {k: case[k] for k in ("pilot_status", "pilot_label", "ground_truth", "evaluability")}
        case.update(pilot_status=status, pilot_label=label, ground_truth=label,
                    evaluability={"SUPPORTED": "KNOWN_IN_CATALOG", "OUT_OF_SCOPE": "OUT_OF_CATALOG", "ASK": "AMBIGUOUS"}[status],
                    label_version=VERSION, user_confirmed=True, provisional_unreviewed=False,
                    review_provenance={"confirmationType": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
                                       "sourceCsvSha256": sha(raw), "ownerTaxonomyOverride": "EXPLICIT_CHAT_CHOICE_A",
                                       "independentDualSpecialistReviewCompleted": False,
                                       "previousReviewProvenance": case.get("review_provenance")},
                    v3_reviewed_values=before, v4_reviewer_note=row["reviewer_note"])
        changes.append({"case_id": case["case_id"], "before": before,
                        "after": {k: case[k] for k in before}, "labelChanged": label != before["pilot_label"]})
    for case in result["cases"]:
        if case["case_id"] not in by_id:
            assert case == old_cases[case["case_id"]]
        image = p3._resolve_case_disk_image_path(case, d1_root=p3.c2c.DEFAULT_D1_ROOT,
                    d2_root=p3.c2c.DEFAULT_D2_ROOT, external_review_dir=p3.c2c.DEFAULT_EXTERNAL_REVIEW_DIR)
        assert image is not None and sha(image.read_bytes()) == case["image_sha256"]
    cases = result["cases"]
    counts = {"totalCases": len(cases), "uniqueSourceGroups": len({c["source_group"] for c in cases}),
              "uniqueImageSha256": len({c["image_sha256"] for c in cases}),
              "supportedTotal": sum(c["pilot_status"] == "SUPPORTED" for c in cases),
              "supportedByClass": {label: sum(c["pilot_status"] == "SUPPORTED" and c["pilot_label"] == label for c in cases)
                                   for label in original["supportedClasses"]},
              "outOfScopeTotal": sum(c["pilot_status"] == "OUT_OF_SCOPE" for c in cases),
              "outOfScopeByLabel": dict(sorted(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "OUT_OF_SCOPE").items())),
              "askTotal": sum(c["pilot_status"] == "ASK" for c in cases),
              "askByLabel": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "ASK")),
              "excludedFromAskReviewCount": original["counts"]["excludedFromAskReviewCount"]}
    assert counts["totalCases"] == counts["uniqueImageSha256"] == counts["uniqueSourceGroups"] == 105
    assert counts["supportedTotal"] + counts["outOfScopeTotal"] + counts["askTotal"] == 105
    result.update(manifestVersion="3class-pilot-v4-dev", taxonomyVersion=VERSION,
                  fixtureKind="PILOT_3CLASS_DEV_V4_OWNER_REVIEW_APPLIED_SUPPLEMENT_PENDING",
                  previousManifestFile=old_path.name, previousManifestSha256=sha(old_raw), counts=counts,
                  previousVersionMetadata={"askReviewSummary": result.pop("askReviewSummary", None),
                                           "previousManifestFile": original.get("previousManifestFile"),
                                           "previousManifestSha256": original.get("previousManifestSha256")},
                  v4ReviewSummary={"sourceCsvFile": CSV.name, "sourceCsvSha256": sha(raw), "reviewedRows": 35,
                                  "unchangedCasesPreserved": 70, "actualLabelChanges": sum(c["labelChanged"] for c in changes),
                                  "sourceCsvTaxonomyChoices": source_taxonomy, "effectiveTaxonomyChoices": taxonomy,
                                  "ownerDecision": "A — keep per-image labels; support wall plank and wall push-up",
                                  "changeHistory": changes},
                  preparationStatus="REVIEW_APPLIED_NOT_FINAL_EXPERIMENT_FREEZE",
                  remainingWork=["Review/add forearm plank images", "Add/review ASK images", "Align draft prompts with effective taxonomy", "Freeze new experiment separately"])
    OUT.mkdir()
    (OUT / "submitted-review.csv").write_bytes(raw)
    with MANIFEST.open("xb") as f:
        f.write((json.dumps(result, indent=2, ensure_ascii=False) + "\n").encode("utf-8"))
    receipt = {"appliedAtUtc": datetime.now(UTC).isoformat(), "manifestFile": MANIFEST.name,
               "manifestSha256": sha(MANIFEST.read_bytes()), "sourceCsvSha256": sha(raw),
               "effectiveTaxonomyChoices": taxonomy, "originalV3Preflight": preflight, "counts": counts,
               "reviewedRows": 35, "actualLabelChanges": sum(c["labelChanged"] for c in changes),
               "preservedUnreviewedV3Cases": 70, "diskImageHashesVerified": 105,
               "paidApiCalls": 0, "productPolicyChanged": False, "validTestOpened": False}
    assert old_path.read_bytes() == old_raw
    assert p3.run_3class_abc_preflight() == preflight
    (OUT / "application-receipt.json").write_text(json.dumps(receipt, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(receipt, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
