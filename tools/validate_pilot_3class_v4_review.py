"""Validate owner review without applying labels or calling a provider."""
import argparse
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "reports/evaluation/exercise-image/pilot-3class-20261202"
SOURCE = Path("C:/Users/Admin/Downloads/pilot-3class-v4-reviewed.csv")
OUT = BASE / "v4-dev-review-validation"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, default=SOURCE)
    parser.add_argument("--out-dir", type=Path, default=OUT)
    args = parser.parse_args()
    out = args.out_dir
    raw = args.csv.read_bytes()
    manifest_raw = (BASE / "pilot-3class-manifest-v3-dev.json").read_bytes()
    proposals_raw = (BASE / "v4-dev-review-prep-20261202/v4-dev-label-proposals.json").read_bytes()
    manifest, proposals = json.loads(manifest_raw), json.loads(proposals_raw)
    # Prep hashes the serialized LF JSON before Windows text-mode writing.
    proposals_content_sha = sha(json.dumps(proposals, indent=2, ensure_ascii=False).encode("utf-8"))
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    cases = {c["case_id"]: c for c in manifest["cases"]}
    expected = {c["case_id"] for c in proposals["proposals"]}
    issues = []
    ids = [r["case_id"] for r in rows]
    assert len(ids) == len(set(ids)) == 35 and set(ids) == expected
    taxonomy = None
    for row in rows:
        cid = row["case_id"]
        original = cases[cid]
        assert row["v3_manifest_sha256"] == sha(manifest_raw)
        assert row["proposals_sha256"] == proposals_content_sha
        assert all(row[k] == original[k] for k in ("source_group", "image_sha256"))
        assert row["current_pilot_status"] == original["pilot_status"]
        assert row["current_pilot_label"] == original["pilot_label"]
        decisions = json.loads(row["taxonomy_decisions_json"])
        if taxonomy is None:
            taxonomy = decisions
        assert taxonomy == decisions, "Taxonomy differs across rows"
        assert row["include_in_v4"] in ("YES", "NO")
        status, label = row["reviewed_status"], row["reviewed_label"]
        valid = ((status == "SUPPORTED" and label in ("plank", "push-up", "squat"))
                 or (status in ("ASK", "OUT_OF_SCOPE") and label.startswith(status + ":") and len(label.split(":", 1)[1]) > 0))
        if not valid:
            issues.append({"case_id": cid, "type": "INCOMPLETE_OR_INVALID_LABEL", "status": status, "label": label})
    for key, cid in (("reverse_plank", "c2cand-003"), ("wall_plank", "c2cand-010"), ("wall_push_up", "p3ask-021")):
        row = next(r for r in rows if r["case_id"] == cid)
        choice = taxonomy[key]
        actual = "SUPPORTED:" + row["reviewed_label"] if row["reviewed_status"] == "SUPPORTED" else row["reviewed_label"]
        if actual != choice:
            issues.append({"case_id": cid, "type": "TAXONOMY_LABEL_CONFLICT", "taxonomyKey": key,
                           "taxonomyChoice": choice, "rowChoice": actual})
    result = {"status": "NEEDS_OWNER_CORRECTION" if issues else "VALIDATED_NOT_APPLIED",
              "sourceCsvSha256": sha(raw), "manifestV3Sha256": sha(manifest_raw),
              "proposalsContentSha256": proposals_content_sha, "proposalsFileSha256": sha(proposals_raw),
              "verifiedRows": len(rows), "uniqueImageHashes": len({r["image_sha256"] for r in rows}),
              "statusCounts": dict(Counter(r["reviewed_status"] for r in rows)),
              "includeCounts": dict(Counter(r["include_in_v4"] for r in rows)),
              "taxonomyChoices": taxonomy, "blockingIssues": issues,
              "applied": False, "paidApiCalls": 0, "validTestOpened": False,
              "note": "Per-image owner changes differing from AI proposals are preserved; they are not validation errors. No automatic corrections."}
    out.mkdir(exist_ok=True)
    (out / "submitted-review.csv").write_bytes(raw)
    (out / "validation.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    report = ["# Kiểm tra CSV review v4-dev", "", "Chưa áp dụng v4; cần làm rõ các mục sau:", ""]
    for issue in issues:
        report.append("- `" + issue["case_id"] + "`: " + json.dumps(issue, ensure_ascii=False))
    report += ["", "Đã kiểm tra đủ 35 ID duy nhất, hash ảnh, source group, hash manifest v3, hash proposals và nhãn gốc.",
               (f"{len(rows) - sum(i['type'] == 'INCOMPLETE_OR_INVALID_LABEL' for i in issues)} dòng có status/label hợp lệ. "
                f"{sum(i['type'] == 'TAXONOMY_LABEL_CONFLICT' for i in issues)} dòng mâu thuẫn taxonomy."),
               "Không coi khác biệt với nhãn AI đề xuất là lỗi. Không tự thay lựa chọn của chủ dự án.",
               "Không tạo manifest v4, gọi API, mở valid/test hoặc sửa policy. V3 và kết quả pilot cũ giữ nguyên.", ""]
    (out / "validation-report.md").write_text("\n".join(report), encoding="utf-8")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
