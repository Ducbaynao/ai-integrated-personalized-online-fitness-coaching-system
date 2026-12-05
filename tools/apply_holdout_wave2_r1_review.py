"""Merge owner R1 Wave 2 labels into a draft, without inference or freezing."""
import copy
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "reports/evaluation/exercise-image/pilot-3class-20261202"
SOURCE = Path("C:/Users/Admin/Downloads/holdout-reviewed-r1 (2).csv")
UI = Path("D:/Projects/cohort2-dev-collection-20261202/holdout-v2_1-wave2-blind-review")
PARENT = BASE / "holdout-r1-owner-confirmed-20261203/holdout-wave1-r1-reviewed-draft.json"
OUT = BASE / "holdout-wave1-wave2-r1-reviewed-20261203"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    assert not OUT.exists(), "Do not overwrite prior application"
    raw, parent_raw = SOURCE.read_bytes(), PARENT.read_bytes()
    parent = json.loads(parent_raw)
    audit_raw = (UI / "holdout-intake-audit.json").read_bytes()
    candidates = {c["case_id"]: c for c in json.loads(audit_raw)["acceptedCandidates"]}
    assert sha(audit_raw) == "24a8e2dafc3403838196319768064644fd05dd7829640fb8f60206e32396154f"
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    assert len(rows) == len({r["case_id"] for r in rows}) == len(candidates) == 12
    assert {r["case_id"] for r in rows} == set(candidates)
    additions = []
    for row in rows:
        candidate = candidates[row["case_id"]]
        assert row["audit_sha256"] == sha(audit_raw) and row["reviewer_role"] == "R1"
        assert all(row[k] == candidate[k] for k in ("image_sha256", "protected_uri"))
        assert not row["source_group"] or row["source_group"] == candidate["source_group"]
        status, label = row["reviewed_status"], row["reviewed_label"].strip()
        if status == "SUPPORTED":
            label = {"push up": "push-up"}.get(label, label)
            assert label in ("plank", "push-up", "squat")
        elif status == "OUT_OF_SCOPE":
            label = "OUT_OF_SCOPE:" + label if label and not label.startswith("OUT_OF_SCOPE:") else label
            label = label or "OUT_OF_SCOPE:unspecified"
        else:
            raise ValueError(f"Unreviewed or unexpected status for {row['case_id']}: {status}")
        new_id = row["case_id"].replace("holdout-cand-", "holdout-w2-cand-", 1)
        additions.append({"case_id": new_id, "original_wave_case_id": row["case_id"],
                          "image_sha256": row["image_sha256"], "protected_uri": row["protected_uri"],
                          "source_group": candidate["source_group"], "image_root": str(UI / "images"),
                          "pilot_status": status, "pilot_label": label, "ground_truth": label,
                          "evaluability": "KNOWN_IN_CATALOG" if status == "SUPPORTED" else "OUT_OF_CATALOG",
                          "orientation_flag": row["orientation_flag"], "reviewer_note": row["reviewer_note"],
                          "reviewer_role": "R1", "original_r1_row": row, "intake_provenance": candidate,
                          "label_authority": "USER_R1_REVIEW", "ooc_subtype_reviewed": status == "OUT_OF_SCOPE" and bool(row["reviewed_label"].strip())})
    cases = copy.deepcopy(parent["cases"]) + additions
    assert len(cases) == len({c["case_id"] for c in cases}) == len({c["image_sha256"] for c in cases}) == len({c["source_group"] for c in cases}) == 128
    assert cases[:116] == parent["cases"]
    for case in cases:
        root = Path(case.get("image_root", parent["imageRoot"])).resolve()
        path = (root / case["protected_uri"]).resolve()
        assert path.is_relative_to(root) and path.is_file() and sha(path.read_bytes()) == case["image_sha256"]
    counts = {"totalCases": len(cases), "supportedTotal": sum(c["pilot_status"] == "SUPPORTED" for c in cases),
              "supportedByClass": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "SUPPORTED")),
              "outOfScopeTotal": sum(c["pilot_status"] == "OUT_OF_SCOPE" for c in cases),
              "outOfScopeByLabel": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "OUT_OF_SCOPE")), "askTotal": 0}
    assert counts["supportedTotal"] == 72 and counts["outOfScopeTotal"] == 56
    merged = {"schemaVersion": "holdout-merged-r1-reviewed-draft-v1", "status": "R1_REVIEW_APPLIED_NOT_FROZEN",
              "parentReviewSha256": sha(parent_raw), "wave2SourceCsvSha256": sha(raw), "wave2AuditSha256": sha(audit_raw),
              "imageRoot": parent["imageRoot"], "counts": counts, "cases": cases,
              "reviewerCount": 1, "independentSecondReviewerCompleted": False,
              "sourceAndPersonIndependenceVerified": False, "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST",
              "paidApiCalls": 0, "candidateModelsRun": False, "validTestOpened": False,
              "remainingKnownTo30PerClass": {k: max(0, 30 - counts["supportedByClass"].get(k, 0)) for k in ("plank", "push-up", "squat")},
              "yogaCoverageStatus": "UNVERIFIED: seven Wave 2 OOC labels have no reviewed subtype",
              "note": "R1 confirmed OOC status is sufficient for aggregate OOC evaluation; no yoga subtype inferred. Proposed 145-image design not yet finalized."}
    OUT.mkdir()
    (OUT / "submitted-wave2-r1.csv").write_bytes(raw)
    target = OUT / "holdout-wave1-wave2-r1-reviewed-draft.json"
    target.write_bytes((json.dumps(merged, ensure_ascii=False, indent=2) + "\n").encode())
    assert json.loads(target.read_bytes()) == merged and PARENT.read_bytes() == parent_raw
    receipt = {k: v for k, v in merged.items() if k not in ("cases", "imageRoot", "schemaVersion", "note")}
    receipt.update(verifiedImageHashes=128, wave2RowsApplied=12, preservedWave1Records=116,
                   wave2AddedPlank=5, wave2AddedOoc=7, draftSha256=sha(target.read_bytes()))
    (OUT / "application-receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(receipt, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
