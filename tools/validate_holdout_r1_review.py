"""Offline validation of R1 labels; never runs candidate models or changes ground truth."""
import csv
import hashlib
import io
import json
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path("C:/Users/Admin/Downloads/holdout-reviewed-r1.csv")
UI_ROOT = Path("D:/Projects/cohort2-dev-collection-20261202/holdout-v2_1-blind-review")
OUT = ROOT / "reports/evaluation/exercise-image/pilot-3class-20261202/holdout-r1-review-validation-20261203"


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def main():
    raw = SOURCE.read_bytes()
    audit_raw = (UI_ROOT / "holdout-intake-audit.json").read_bytes()
    audit = json.loads(audit_raw)
    candidates = {c["case_id"]: c for c in audit["acceptedCandidates"]}
    rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"), newline="")))
    assert len(rows) == len({r["case_id"] for r in rows}) == len(candidates) == 116
    assert {r["case_id"] for r in rows} == set(candidates)
    checked, invalid, boundaries = [], [], []
    for r in rows:
        c = candidates[r["case_id"]]
        assert r["audit_sha256"] == sha(audit_raw)
        assert all(r[k] == c[k] for k in ("image_sha256", "protected_uri"))
        assert r["reviewer_role"] == "R1"
        assert not r["source_group"] or r["source_group"] == c["source_group"]
        path = (UI_ROOT / "images" / r["protected_uri"]).resolve()
        assert path.is_relative_to((UI_ROOT / "images").resolve())
        assert path.is_file() and sha(path.read_bytes()) == r["image_sha256"]
        label = {"push up": "push-up"}.get(r["reviewed_label"], r["reviewed_label"])
        status = r["reviewed_status"]
        if status == "SUPPORTED" and label not in ("plank", "push-up", "squat"):
            invalid.append({"case_id": r["case_id"], "status": status, "rawLabel": r["reviewed_label"],
                            "reason": "SUPPORTED label outside the three supported classes"})
        if status not in ("SUPPORTED", "OUT_OF_SCOPE", "ASK", "EXCLUDE") or not r["reviewed_label"].strip():
            invalid.append({"case_id": r["case_id"], "reason": "Missing/invalid review"})
        hint = c.get("target_bucket_hint", "").lower()
        if status == "SUPPORTED" and label == "plank" and ("side" in hint or "reverse" in hint):
            boundaries.append({"case_id": r["case_id"], "rawLabel": r["reviewed_label"],
                               "provisionalIntakeBucket": c["target_bucket_hint"],
                               "note": "Needs image/taxonomy confirmation; intake bucket is not ground truth"})
        checked.append({**r, "source_group": c["source_group"], "canonicalLabelSpelling": label,
                        "sourceGroupProvenance": "Restored from hash-verified intake audit when CSV field blank"})
    receipt = {"status": "REVIEW_PENDING_NOT_FROZEN", "sourceCsvSha256": sha(raw), "auditSha256": sha(audit_raw),
               "rows": 116, "diskImageHashesVerified": 116, "reviewerRoles": ["R1"],
               "independentSecondReviewerCompleted": False,
               "reviewedStatusCounts": dict(Counter(r["reviewed_status"] for r in rows)),
               "rawLabelCounts": dict(Counter(r["reviewed_label"] for r in rows)),
               "sourceGroupsRecovered": sum(not r["source_group"] for r in rows),
               "invalidRows": invalid, "taxonomyBoundaryReview": boundaries,
               "reviewedRecords": checked, "paidApiCalls": 0, "candidateModelsRun": False,
               "holdoutFrozen": False, "validTestOpened": False}
    OUT.mkdir(exist_ok=True)
    (OUT / "submitted-r1.csv").write_bytes(raw)
    (OUT / "r1-validation.json").write_text(json.dumps(receipt, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    text = ["# Kiểm tra review holdout R1", "", "Đã xác minh đủ 116 ID, hash audit và hash ảnh trên đĩa. Chưa chạy model hoặc khóa holdout.",
            "", "## Mục cần xử lý", ""]
    for issue in invalid:
        text.append("- " + json.dumps(issue, ensure_ascii=False))
    text += ["", f"Có {len(boundaries)} ca R1 gán plank nhưng phân nhóm tuyển chọn sơ bộ là side/reverse plank; cần xác nhận theo ảnh và taxonomy đã chốt.",
             "Phân nhóm tuyển chọn không phải ground truth; không tự thay nhãn R1.", ""]
    for issue in boundaries:
        text.append(f"- `{issue['case_id']}`: intake `{issue['provisionalIntakeBucket']}` / R1 `plank`.")
    text += ["", "CSV để trống source_group ở cả 116 dòng; đã đối chiếu và khôi phục nguồn từ audit gắn hash, không yêu cầu reviewer nhập lại.",
             "Chuẩn hóa chính tả push up → push-up chỉ là ánh xạ nhãn, không đổi ý nghĩa. Giữ nguyên toàn bộ CSV gốc.",
             "Chỉ có R1, chưa có R2 độc lập hoặc adjudication. Chưa chốt lại gap theo nhãn vì còn ca cần làm rõ.", ""]
    (OUT / "r1-validation-report.md").write_text("\n".join(text), encoding="utf-8")
    print(json.dumps({k: v for k, v in receipt.items() if k != "reviewedRecords"}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
