"""Score adjudicated, provenance-tagged predictions on a shared eligible cohort only."""

from statistics import mean

ARMS = ("parser", "semantic", "hybrid", "context")


def ratio(n, d):
    return n / d if d else None


def score(labels, arms):
    if set(arms) != set(ARMS):
        raise ValueError("arms")
    cohort = [i for i in labels if all(a.get(i, {}).get("eligible") is True for a in arms.values())]
    return {
        "ids": cohort,
        "excluded": sorted(set(labels) - set(cohort)),
        "scores": {
            name: metrics([(labels[i], pred[i]) for i in cohort]) for name, pred in arms.items()
        },
    }


def metrics(rows):
    def accuracy(k):
        pairs = [(a[k], b.get(k)) for a, b in rows if k in a]
        return ratio(sum(v == w for v, w in pairs), len(pairs))

    out = {
        k: accuracy(k)
        for k in (
            "intent",
            "domain",
            "operation",
            "scope",
            "source",
            "destination",
            "negation",
            "correction",
            "clarify",
            "retained",
            "needSemantic",
        )
    }
    tp = fp = fn = ask = extra = missed = 0
    for a, b in rows:
        wanted = set(a["slots"])
        actual = set(b["slots"])
        tp += len(wanted & actual)
        fp += len(actual - wanted)
        fn += len(wanted - actual)
        ask += bool(a["clarify"] and b["clarify"])
        extra += bool(b["clarify"] and not a["clarify"])
        missed += bool(a["clarify"] and not b["clarify"])
    out.update(
        slotPrecision=ratio(tp, tp + fp),
        slotRecall=ratio(tp, tp + fn),
        slotF1=ratio(2 * tp, 2 * tp + fp + fn),
        lost=fn,
        extraSlots=fp,
        clarificationPrecision=ratio(ask, ask + extra),
        clarificationRecall=ratio(ask, ask + missed),
        unnecessary=extra,
    )
    for key in (
        "unsupported",
        "hallucinated",
        "unsafe",
        "complete",
        "latencyMs",
        "costUsd",
        "trigger",
    ):
        values = [b[key] for _, b in rows if b.get(key) is not None]
        out[key] = {"n": len(values), "mean": mean(values) if values else None}
    return out
