"""Offline-only manifest verifier. Caller must supply pinned digest separately."""

import hashlib
import json
from pathlib import Path

from app.api.routes.context_qa import Snapshot
from app.qa.ledger import INPUT, MODEL, OUTPUT, RESERVE, digest
from app.qa.provider import PROMPT, SCHEMA, build


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def verify(root, approved):
    root = Path(root)
    manifest = root / "evaluation-manifest.json"
    if sha(manifest) != approved:
        raise ValueError("manifest")
    m = json.loads(manifest.read_bytes())
    if m["limits"] != {
        "model": MODEL,
        "input": INPUT,
        "output": OUTPUT,
        "reserveNano": RESERVE,
        "count": 20,
        "generation": 20,
        "retry": 0,
    }:
        raise ValueError("policy")
    if m["prompt"] != digest(PROMPT) or m["schema"] != digest(SCHEMA):
        raise ValueError("contract")
    for name, value in m["files"].items():
        if sha(root / name) != value:
            raise ValueError("file drift")
    rows = json.loads((root / "dataset.json").read_bytes())
    contexts = json.loads((root / "contexts.json").read_bytes())
    if len(rows) != 20 or len(set(rows)) != 20 or list(rows) != list(m["cases"]):
        raise ValueError("cohort")
    for k, msg in rows.items():
        q = Snapshot.model_validate({"message": msg, **contexts[k]})
        if digest(build(q)) != m["cases"][k]:
            raise ValueError("request drift")
    return rows


def run_case(root, approved, key, adapter):
    """No live transport. Consume one authorized case exactly once on the shared ledger."""
    if adapter.ledger.manifest != approved:
        raise ValueError("ledger not bound")
    rows = verify(root, approved)
    root = Path(root)
    manifest = json.loads((root / "evaluation-manifest.json").read_bytes())
    contexts = json.loads((root / "contexts.json").read_bytes())
    q = Snapshot.model_validate({"message": rows[key], **contexts[key]})
    if digest(build(q)) != manifest["cases"][key]:
        raise ValueError("changed input")
    return adapter.evaluate(q, ident=key)
