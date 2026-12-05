"""Apply explicit owner label corrections; no inference, no holdout freeze."""
import copy
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "reports/evaluation/exercise-image/pilot-3class-20261202"
SOURCE = Path("C:/Users/Admin/Downloads/holdout-reviewed-r1 (1).csv")
UI = Path("D:/Projects/cohort2-dev-collection-20261202/holdout-v2_1-blind-review")
OUT = BASE / "holdout-r1-owner-confirmed-20261203"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    assert not OUT.exists(), "Preserve prior owner confirmation"
    raw = SOURCE.read_bytes()
    assert sha(raw) == "d5f905148c26d8444093c5767c9b6bea29d03909eece0c80c609f2eab67362b4"
    audit_raw = (UI / "holdout-intake-audit.json").read_bytes()
    audit = json.loads(audit_raw)
    candidates = {c["case_id"]: c for c in audit["acceptedCandidates"]}
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    edits = {"holdout-cand-0105": "OUT_OF_SCOPE:crunches"}
    edits.update({f"holdout-cand-{i:04d}": "OUT_OF_SCOPE:side_plank" for i in range(68, 83)})
    edits.update({f"holdout-cand-{i:04d}": "OUT_OF_SCOPE:reverse_plank" for i in range(107, 111)})
    assert len(edits) == 20
    assert len(rows) == len({r["case_id"] for r in rows}) == len(candidates) == 116
    assert {r["case_id"] for r in rows} == set(candidates)
    cases, changes = [], []
    for row in rows:
        candidate = candidates[row["case_id"]]
        assert row["audit_sha256"] == sha(audit_raw)
        assert row["reviewer_role"] == "R1"
        assert all(row[k] == candidate[k] for k in ("image_sha256", "protected_uri"))
        assert not row["source_group"] or row["source_group"] == candidate["source_group"]
        path = (UI / "images" / row["protected_uri"]).resolve()
        assert path.is_relative_to((UI / "images").resolve()) and sha(path.read_bytes()) == row["image_sha256"]
        status = row["reviewed_status"]
        label = {"push up": "push-up", "Crunch": "crunches"}.get(row["reviewed_label"], row["reviewed_label"])
        if row["case_id"] in edits:
            status, label = "OUT_OF_SCOPE", edits[row["case_id"]]
            changes.append({"case_id": row["case_id"], "before": [row["reviewed_status"], row["reviewed_label"]],
                            "after": [status, label], "authority": "EXPLICIT_OWNER_CHAT_CONFIRMATION"})
        elif status == "OUT_OF_SCOPE":
            label = "OUT_OF_SCOPE:" + label.lower().replace(" ", "_")
        assert ((status == "SUPPORTED" and label in ("plank", "push-up", "squat"))
                or (status == "OUT_OF_SCOPE" and label.startswith("OUT_OF_SCOPE:")))
        cases.append({"case_id": row["case_id"], "image_sha256": row["image_sha256"],
                      "protected_uri": row["protected_uri"], "source_group": candidate["source_group"],
                      "pilot_status": status, "pilot_label": label, "ground_truth": label,
                      "evaluability": "KNOWN_IN_CATALOG" if status == "SUPPORTED" else "OUT_OF_CATALOG",
                      "orientation_flag": row["orientation_flag"], "reviewer_note": row["reviewer_note"],
                      "reviewer_role": "R1", "original_r1_row": copy.deepcopy(row),
                      "intake_provenance": candidate, "label_authority": "OWNER_CHAT_CORRECTED_R1" if row["case_id"] in edits else "USER_R1_REVIEW"})
    assert len(changes) == 20
    counts = {"totalCases": 116, "supportedByClass": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "SUPPORTED")),
              "supportedTotal": sum(c["pilot_status"] == "SUPPORTED" for c in cases),
              "outOfScopeByLabel": dict(Counter(c["pilot_label"] for c in cases if c["pilot_status"] == "OUT_OF_SCOPE")),
              "outOfScopeTotal": sum(c["pilot_status"] == "OUT_OF_SCOPE" for c in cases), "askTotal": 0}
    assert counts["supportedTotal"] == 67 and counts["outOfScopeTotal"] == 49
    result = {"schemaVersion": "holdout-r1-owner-confirmed-draft-v1", "status": "R1_CONFIRMED_NOT_FROZEN",
              "sourceCsvSha256": sha(raw), "auditSha256": sha(audit_raw), "imageRoot": str(UI / "images"),
              "reviewerCount": 1, "independentSecondReviewerCompleted": False, "ownerCorrections": changes,
              "counts": counts, "cases": cases, "candidateModelsRun": False, "paidApiCalls": 0,
              "trainProvenanceStatus": "UNKNOWN_NO_IMAGE001_TRAIN_MANIFEST", "validTestOpened": False,
              "remainingToProposedTarget": {"plank": 4, "push-up": 19, "squat": 0, "ooc_yoga": 6, "total": 29},
              "note": "Targets remain a proposal; no holdout freeze, source/person independence certification or release approval."}
    OUT.mkdir()
    (OUT / "submitted-r1-original.csv").write_bytes(raw)
    target = OUT / "holdout-wave1-r1-reviewed-draft.json"
    target.write_bytes((json.dumps(result, ensure_ascii=False, indent=2) + "\n").encode())
    saved = json.loads(target.read_bytes())
    assert saved == result and SOURCE.read_bytes() == raw
    receipt = {"status": result["status"], "verifiedImageHashes": 116, "explicitCorrectionsApplied": 20,
               "draftSha256": sha(target.read_bytes()), "sourceCsvSha256": sha(raw), "counts": counts,
               "remainingToProposedTarget": result["remainingToProposedTarget"], "paidApiCalls": 0}
    (OUT / "application-receipt.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(receipt, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
