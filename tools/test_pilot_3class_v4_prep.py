"""Unit tests for tools/pilot_3class_v4_prep.py (0 paid APIs, preserves frozen v1 & manifest v3)."""

from __future__ import annotations

import hashlib
import io
import json
import random
import sys
from pathlib import Path
from typing import Any

import pytest
from PIL import Image, ImageDraw

_REPO_ROOT = Path(__file__).resolve().parents[1]
if str(_REPO_ROOT / "tools") not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT / "tools"))

import pilot_3class as p3
import pilot_3class_v4_prep as v4


def test_v2_draft_schema_and_a2_vs_c_parity() -> None:
    # Frozen v1 schema MUST remain untouched
    assert next(iter(p3.PILOT_3CLASS_RESPONSE_SCHEMA["schema"]["required"])) == "decision"

    # Draft v2 schema MUST emit observed_exercise + reasoning_brief BEFORE decision
    req_v2 = list(v4.PILOT_3CLASS_V2_DRAFT_RESPONSE_SCHEMA["schema"]["required"])
    assert req_v2.index("observed_exercise") < req_v2.index("decision")
    assert req_v2.index("reasoning_brief") < req_v2.index("decision")

    s1_rec = {"decision": "ASK", "predicted_label": None, "observed_exercise": "dark frame"}
    b_rec = {
        "scope_decision": "OUT_OF_SCOPE",
        "scope_predicted_label": None,
        "raw_22_outside_3class_label": "russian twist",
        "raw_22_top3": [{"label": "russian twist", "score": 0.9395}],
    }
    prompt_a2, prompt_c = v4.build_pilot_3class_v2_draft_stage2_pair(s1_rec, b_rec)
    s1_prompt = v4.build_pilot_3class_v2_draft_stage1_prompt()

    assert "wide-stance / sumo / plie squat" in s1_prompt
    assert "wide-stance / sumo / plie squat" in prompt_a2
    assert "wide-stance / sumo / plie squat" in prompt_c

    # A2 MUST NOT see classifier B outputs
    assert "Auxiliary local classifier IMAGE-001" not in prompt_a2
    assert "uncalibrated_softmax" not in prompt_a2
    assert "b_scope_mapping" not in prompt_a2
    assert "russian twist" not in prompt_a2

    # C MUST see classifier B outputs and share identical rule header with A2
    assert "Auxiliary local classifier IMAGE-001" in prompt_c
    assert "russian twist:0.9395" in prompt_c
    shared_rules = v4.build_pilot_3class_v2_draft_shared_rules()
    assert shared_rules in s1_prompt
    assert shared_rules in prompt_a2
    assert shared_rules in prompt_c


def test_v4_proposals_are_blind_and_include_four_owner_decisions(tmp_path: Path) -> None:
    d1_root = tmp_path / "d1"
    (d1_root / "train").mkdir(parents=True, exist_ok=True)
    pushup_ids = (
        "p3ask-021",
        "c2cand-023",
        "c2cand-016",
        "c2cand-019",
        "c2cand-020",
        "c2cand-021",
        "p3ask-017",
        "p3ask-022",
    )
    plank_extra = ("c2cand-010", "c2cand-011", "c2cand-012", "c2cand-013", "c2cand-014")
    cases: list[dict[str, Any]] = []
    for i, prop in enumerate(v4.V4_PROPOSED_CASE_REVISIONS, start=1):
        cid = prop["case_id"]
        # Ensure blind proposal_reason never leaks AI arm outputs
        reason_lower = prop["visual_evidence_reason"].lower()
        for leak in ("arm a", "arm b", "arm c", "stage 2", "russian twist", "t bar row", "0.9"):
            assert leak not in reason_lower, f"AI prediction leakage in {cid}: {leak}"

        img_p = d1_root / "train" / f"{cid}.png"
        im = Image.new("RGB", (64, 64), color=((i * 7) % 250, (i * 13) % 250, 90))
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        raw = buf.getvalue()
        img_p.write_bytes(raw)
        if cid == "p3ask-001" or cid.startswith("c2cand-00") or cid in plank_extra:
            plbl = "plank"
        elif cid in pushup_ids:
            plbl = "push-up"
        else:
            plbl = "squat"
        cases.append(
            {
                "case_id": cid,
                "source_group": f"sg_{i}",
                "protected_uri": f"D1/train/{cid}.png",
                "image_sha256": hashlib.sha256(raw).hexdigest(),
                "pilot_status": "SUPPORTED",
                "pilot_label": plbl,
            }
        )

    v3_path = tmp_path / "v3.json"
    v3_path.write_text(json.dumps({"manifestVersion": "3class-pilot-v3-dev", "cases": cases}), encoding="utf-8")

    # Minimal empty PREV & inventory inputs
    prev_root = tmp_path / "prev"
    (prev_root / "train").mkdir(parents=True, exist_ok=True)
    empty_m = tmp_path / "empty_prev.json"
    empty_m.write_text(json.dumps({"cases": []}), encoding="utf-8")
    inv_p = tmp_path / "inv.json"
    inv_p.write_text(json.dumps({"cleanSourceGroupsByProposedLabel": {"plank": 20}}), encoding="utf-8")

    out_dir = tmp_path / "out_prep"
    ext_dir = tmp_path / "ext_ui"
    res = v4.prepare_3class_v4_review(
        v3_manifest_path=v3_path,
        out_dir=out_dir,
        external_review_dir=ext_dir,
        unseen75_manifest_path=empty_m,
        ext70_manifest_path=empty_m,
        wave_a_inventory_path=inv_p,
        d1_root=d1_root,
        d2_root=d1_root,
        prev_coco_root=prev_root,
        wave_a_external_review_dir=None,
        ask_external_review_dir=None,
    )

    assert res["reviewCandidatesCount"] == len(v4.V4_PROPOSED_CASE_REVISIONS)
    html_text = (ext_dir / "review-ui.html").read_text(encoding="utf-8")
    assert "PROPOSED_FOR_OWNER_REVIEW_NOT_CONFIRMED_GT" in html_text
    assert "SUPPORTED" in html_text and "OUT_OF_SCOPE" in html_text and "ASK" in html_text
    for key in ("reverse_plank", "wall_plank", "wall_push_up", "static_high_plank_vs_top_pushup"):
        assert key in html_text

    proto = json.loads((out_dir / "prompt-schema-v2-and-aba2c-protocol.json").read_text(encoding="utf-8"))
    assert proto["paidApiCalled"] is False
    assert proto["armsDefinition"]["A2"]["seesClassifierB"] is False
    assert proto["armsDefinition"]["C"]["seesClassifierB"] is True
    assert proto["armsDefinition"]["A2"]["routingTrigger"] == proto["armsDefinition"]["C"]["routingTrigger"]


def test_v4_supplement_blind_dedup_and_shortfall(tmp_path: Path) -> None:
    d1_root = tmp_path / "d1"
    d2_root = tmp_path / "d2"
    prev_root = tmp_path / "prev"
    for r in (d1_root / "train", d2_root / "train", prev_root / "train"):
        r.mkdir(parents=True, exist_ok=True)

    # Create distinct patterned PNG/JPG files (distinct dHash) on disk for every candidate
    specs = list(v4.V4_SUPPLEMENT_PLANK_CANDIDATES) + list(v4.V4_SUPPLEMENT_ASK_CANDIDATES)
    for idx, sp in enumerate(specs, start=1):
        # Ensure zero AI prediction leaks in supplement UI reasons
        reason_lower = sp["visual_evidence_reason"].lower()
        for leak in ("arm a", "arm b", "arm c", "image-001", "russian twist", "t bar row"):
            assert leak not in reason_lower, f"AI prediction leak in {sp['cand_id']}: {leak}"

        uri = sp["protected_uri"]
        if uri.startswith("PREV/train/"):
            p = prev_root / "train" / uri[len("PREV/train/") :]
        elif uri.startswith("D2/train/"):
            p = d2_root / "train" / uri[len("D2/train/") :]
        else:
            p = d1_root / "train" / uri[len("D1/train/") :]
        p.parent.mkdir(parents=True, exist_ok=True)

        im = Image.new("RGB", (96, 96), color=(240, 240, 240))
        dr = ImageDraw.Draw(im)
        # Deterministic unique 8x8 tile intensities so every synthetic image has pairwise dHash > 10
        rng = random.Random(idx * 7919 + 42)
        for gy in range(8):
            for gx in range(8):
                val = rng.randint(10, 245)
                dr.rectangle([gx * 12, gy * 12, gx * 12 + 11, gy * 12 + 11], fill=(val, (val * 3 + idx) % 240, (255 - val)))
        im.save(p, format="JPEG", quality=92)

    # Disjoint v4 image
    v4_img = d2_root / "train" / "v4_dummy.jpg"
    im_v4 = Image.new("RGB", (96, 96), color=(15, 15, 15))
    dr_v4 = ImageDraw.Draw(im_v4)
    dr_v4.line([0, 95, 95, 0], fill=(250, 250, 250), width=8)
    dr_v4.ellipse([30, 10, 80, 60], fill=(200, 100, 50))
    im_v4.save(v4_img, format="JPEG", quality=92)
    v4_sha = hashlib.sha256(v4_img.read_bytes()).hexdigest()

    v4_manifest = tmp_path / "v4.json"
    v4_manifest.write_text(
        json.dumps(
            {
                "manifestVersion": "3class-pilot-v4-dev",
                "counts": {"askTotal": 1},
                "cases": [
                    {
                        "case_id": "v4-dummy-001",
                        "source_group": "v4_dummy_sg",
                        "protected_uri": "D2/train/v4_dummy.jpg",
                        "image_sha256": v4_sha,
                    }
                ],
                "excludedCases": [],
            }
        ),
        encoding="utf-8",
    )

    out_dir = tmp_path / "supp_out"
    ext_dir = tmp_path / "supp_ui"
    res = v4.prepare_3class_v4_supplement(
        v4_manifest_path=v4_manifest,
        out_dir=out_dir,
        external_review_dir=ext_dir,
        d1_root=d1_root,
        d2_root=d2_root,
        prev_coco_root=prev_root,
        wave_a_external_review_dir=None,
        ask_external_review_dir=None,
    )
    assert res["forearmPlankCandidatesPrepared"] == 18
    assert res["askCandidatesPrepared"] == 11
    assert res["deduplicationChecks"]["duplicateSha256WithV4"] == 0
    assert res["deduplicationChecks"]["duplicateVideoClusters"] == 0
    assert res["remainingAskShortfallRange"] == [3, 8]

    html_text = (ext_dir / "review-ui.html").read_text(encoding="utf-8")
    assert "PROPOSED_BY_AGENT_NOT_CONFIRMED_GT" in html_text
    assert "LOẠI (NO)" in html_text
    assert "pilot-3class-v4-supplement-reviewed.csv" in html_text

    # Guard: duplicate SHA with v4 MUST fail closed
    dup_v4 = tmp_path / "v4_dup.json"
    first_cand = v4.V4_SUPPLEMENT_PLANK_CANDIDATES[0]
    first_p = prev_root / "train" / first_cand["protected_uri"][len("PREV/train/") :]
    dup_v4.write_text(
        json.dumps(
            {
                "manifestVersion": "3class-pilot-v4-dev",
                "counts": {"askTotal": 1},
                "cases": [
                    {
                        "case_id": "v4-dup",
                        "source_group": "other_sg",
                        "protected_uri": "D2/train/other.jpg",
                        "image_sha256": hashlib.sha256(first_p.read_bytes()).hexdigest(),
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="Duplicate SHA-256"):
        v4.prepare_3class_v4_supplement(
            v4_manifest_path=dup_v4,
            out_dir=tmp_path / "supp_fail",
            external_review_dir=tmp_path / "supp_fail_ui",
            d1_root=d1_root,
            d2_root=d2_root,
            prev_coco_root=prev_root,
            wave_a_external_review_dir=None,
            ask_external_review_dir=None,
        )
