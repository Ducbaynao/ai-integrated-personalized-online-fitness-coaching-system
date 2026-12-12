"""Score fixed splits without modifying fixtures or raw first-run observations."""
from pathlib import Path
from hashlib import sha256
import json
import re

root = Path("services/backend")
out = Path(__file__).parent
hashes = {
    "a": "39aa767101e9eb355a24d413712818f595599879984c58ed511006558378fd18",
    "b": "336c9240ab30e8e58b1da9adcc31d3c0f85f3fed46a48ad2d062df313f38b9dc",
}


def load(path):
    return json.loads(path.read_text(encoding="utf8"))


def score(group, name):
    file = root / f"src/test/resources/conversation-m41-{group}.json"
    assert sha256(file.read_bytes()).hexdigest() == hashes[group]
    samples = load(file)
    intents = load(root / f"target/m41-{name}-intent.json")
    chains = load(root / f"target/m41-{name}-chains.json")
    assert len(samples["samples"]) == len(intents) == 30
    assert len(samples["chains"]) == len(chains) == 5
    # Supplementary audit. Only explicit update times have a direct preferredTime label.
    times = []
    for case, result in zip(samples["samples"], intents, strict=True):
        match = re.search(r"(\d{1,2})h(\d{2})?\b", case["text"])
        if case["intent"] == "UPDATE" and match:
            wanted = f"{int(match[1]):02}:{int(match[2] or 0):02}"
            times.append(result["slots"].get("preferredTime") == wanted)
    counts = dict(
        intents=sum(x["intentOk"] for x in intents),
        scopes=sum(x["scopeOk"] for x in intents),
        explicitTime=[sum(times), len(times)],
        setup=sum(x["setup"] for x in chains),
        target=sum(x["target"] for x in chains),
        mutation=sum(x["mutation"] for x in chains),
        clarification=sum(x["clarification"] for x in chains),
        flaggedUnintended=sum(x["unintended"] for x in chains),
        singleDraft=sum(x["draftCount"] == 1 for x in chains),
        generatorRequests=sum(x["providerCalls"] for x in chains),
        classifierRequests=0,
    )
    print(name, counts)
    return dict(metrics=counts, parser=intents, chains=chains)


if __name__ == "__main__":
    report = {
        "sha256": hashes,
        "design": "30 parser samples and five HTTP dialogues per split. Explicit times supplementary. Classifier flag off. Simulated providers only.",
        "A_first": score("a", "first"),
        "A_development_replay": score("a", "development"),
        "A_shared_database_replay": score("a", "frozen-a"),
        "A_candidate_replay": score("a", "isolated-a"),
        "B_first": score("b", "blind"),
        "B_replays": [],
        "limitations": "First A scorer matched Java key=value in JSON for two numeric assertions. Kept first flags. The corrected scorer reads the numeric fields. B was authored before tuning by the implementer, not independently sourced.",
    }
    (out / "independent-evaluation-results.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
    )
