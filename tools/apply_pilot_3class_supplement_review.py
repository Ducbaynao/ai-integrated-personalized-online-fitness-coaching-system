"""Apply the 29 owner-reviewed supplements offline; retain immutable v4."""
import copy
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path

import pilot_3class as p3
import pilot_3class_v4_prep as prep

BASE = p3.DEFAULT_PILOT_3CLASS_OUT_DIR
SOURCE = Path("C:/Users/Admin/Downloads/pilot-3class-v4-supplement-reviewed.csv")
OUT = BASE / "v4-supplement-review-applied"
TARGET = BASE / "pilot-3class-manifest-v5-dev.json"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    assert not TARGET.exists() and not OUT.exists(), "Do not overwrite a prior application"
    parent_path = BASE / "pilot-3class-manifest-v4-dev.json"
    parent_raw = parent_path.read_bytes()
    parent = json.loads(parent_raw)
    assert sha(parent_raw) == "88f327a15726cc5364adc8de6bb9479d5323b691ccab330ec4ac35a1c838c593"
    candidates_raw = (BASE / "v4-dev-supplement-prep-20261202/v4-supplement-candidates.json").read_bytes()
    candidates = json.loads(candidates_raw)
    candidates_sha = sha(json.dumps(candidates, indent=2, ensure_ascii=False).encode())
    raw = SOURCE.read_bytes()
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    by_id = {r["cand_id"]: r for r in rows}
    assert len(rows) == len(by_id) == len(candidates["candidates"]) == 29
    assert set(by_id) == {c["cand_id"] for c in candidates["candidates"]}
    merged = copy.deepcopy(parent)
    additions, excluded = [], []
    old_hashes = {c["image_sha256"] for c in parent["cases"] + parent["excludedCases"]}
    old_groups = {c["source_group"] for c in parent["cases"] + parent["excludedCases"]}
    old_clusters = {prep._uri_video_cluster(c["protected_uri"]) for c in parent["cases"] + parent["excludedCases"]}
    for candidate in candidates["candidates"]:
        row = by_id[candidate["cand_id"]]
        assert row["v4_manifest_sha256"] == sha(parent_raw) and row["candidates_sha256"] == candidates_sha
        assert all(row[k] == candidate[k] for k in ("source_group", "image_sha256", "protected_uri", "batch_role", "proposed_pilot_status", "proposed_pilot_label"))
        assert row["include_in_v4"] in ("YES", "NO")
        status, label = row["reviewed_status"], row["reviewed_label"]
        assert ((status == "SUPPORTED" and label in parent["supportedClasses"])
                or (status in ("ASK", "OUT_OF_SCOPE") and label.startswith(status + ":") and label.split(":", 1)[1]))
        if row["include_in_v4"] == "NO":
            excluded.append(row)
            continue
        assert candidate["image_sha256"] not in old_hashes and candidate["source_group"] not in old_groups
        cluster = prep._uri_video_cluster(candidate["protected_uri"])
        assert cluster not in old_clusters
        assert candidate["min_dhash_to_v4"] > 6 and candidate["min_dhash_internal"] > 6
        case = {"case_id": candidate["cand_id"], "image_sha256": candidate["image_sha256"],
                "source_group": candidate["source_group"], "protected_uri": candidate["protected_uri"],
                "split": "dev", "ground_truth": label, "pilot_status": status, "pilot_label": label,
                "evaluability": {"SUPPORTED": "KNOWN_IN_CATALOG", "OUT_OF_SCOPE": "OUT_OF_CATALOG", "ASK": "AMBIGUOUS"}[status],
                "pilot_scope_classes": parent["supportedClasses"], "label_version": parent["taxonomyVersion"],
                "consent_reference": candidate["usage_permission"], "train_provenance_status": candidate["train_provenance_status"],
                "user_confirmed": True, "provisional_unreviewed": False, "is_unseen_holdout": False,
                "slice_tags": ["v4_supplement_owner_reviewed", candidate["batch_role"], candidate["camera_angle_or_issue"]],
                "review_provenance": {"confirmationType": "USER_CONFIRMED_IMAGE_LABELS_SINGLE_REVIEWER",
                                      "sourceCsvSha256": sha(raw), "candidatesContentSha256": candidates_sha,
                                      "independentDualSpecialistReviewCompleted": False},
                "supplement_provenance": {**candidate, "proposalStatus": "HISTORICAL_AGENT_PROPOSAL_NOT_GROUND_TRUTH"},
                "reviewer_note": row["reviewer_note"]}
        path = p3._resolve_case_disk_image_path(case, d1_root=p3.c2c.DEFAULT_D1_ROOT,
                    d2_root=p3.c2c.DEFAULT_D2_ROOT, external_review_dir=p3.c2c.DEFAULT_EXTERNAL_REVIEW_DIR)
        assert path is not None and sha(path.read_bytes()) == case["image_sha256"]
        additions.append(case)
        old_hashes.add(case["image_sha256"])
        old_groups.add(case["source_group"])
        old_clusters.add(cluster)
    merged["cases"].extend(additions)
    cases = merged["cases"]
    counts = {"totalCases": len(cases), "uniqueImageSha256": len({c["image_sha256"] for c in cases}),
              "uniqueSourceGroups": len({c["source_group"] for c in cases}),
              "supportedTotal": sum(c["pilot_status"] == "SUPPORTED" for c in cases),
              "supportedByClass": {label: sum(c["pilot_status"] == "SUPPORTED" and c["pilot_label"] == label for c in cases)
                                   for label in parent["supportedClasses"]},
              "outOfScopeTotal": sum(c["pilot_status"] == "OUT_OF_SCOPE" for c in cases),
              "outOfScopeByLabel": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "OUT_OF_SCOPE")),
              "askTotal": sum(c["pilot_status"] == "ASK" for c in cases),
              "askByLabel": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "ASK")),
              "excludedFromAskReviewCount": parent["counts"]["excludedFromAskReviewCount"]}
    assert counts["totalCases"] == counts["uniqueImageSha256"] == counts["uniqueSourceGroups"]
    assert counts["totalCases"] == counts["supportedTotal"] + counts["outOfScopeTotal"] + counts["askTotal"]
    receipt = {"sourceCsvSha256": sha(raw), "parentManifestSha256": sha(parent_raw),
               "candidatesContentSha256": candidates_sha, "candidatesFileSha256": sha(candidates_raw),
               "reviewedRows": len(rows), "included": len(additions), "excluded": excluded,
               "addedByReviewedLabel": dict(Counter(c["pilot_label"] for c in additions)),
               "forearmPlankAddedFromReviewedBatch": sum(c["pilot_label"] == "plank" and "forearm_plank_supplement" in c["slice_tags"] for c in additions),
               "askCandidatesReviewedAsSupported": sum(c["pilot_status"] == "SUPPORTED" and "ask_supplement" in c["slice_tags"] for c in additions),
               "counts": counts, "remainingAskToTarget15To20": [max(0, 15 - counts["askTotal"]), max(0, 20 - counts["askTotal"])],
               "paidApiCalls": 0, "validTestOpened": False, "productPolicyChanged": False}
    merged.update(manifestVersion="3class-pilot-v5-dev", previousManifestFile=parent_path.name,
                  previousManifestSha256=sha(parent_raw), counts=counts,
                  fixtureKind="PILOT_3CLASS_DEV_V5_AFTER_SUPPLEMENT_OWNER_REVIEW",
                  preparationStatus="SUPPLEMENT_REVIEW_APPLIED_ASK_GAP_REMAINS_NOT_EXPERIMENT_FROZEN",
                  supplementReviewSummary=receipt,
                  remainingWork=["14-19 more owner-reviewed ASK images to meet proposed target", "Align draft prompts with owner taxonomy", "Freeze experiment separately"])
    assert merged["cases"][:len(parent["cases"])] == parent["cases"]
    assert parent_path.read_bytes() == parent_raw
    OUT.mkdir()
    (OUT / "submitted-review.csv").write_bytes(raw)
    with TARGET.open("xb") as f:
        f.write((json.dumps(merged, ensure_ascii=False, indent=2) + "\n").encode())
    receipt = {**receipt, "manifestFile": TARGET.name, "manifestSha256": sha(TARGET.read_bytes())}
    (OUT / "application-receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(receipt, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
