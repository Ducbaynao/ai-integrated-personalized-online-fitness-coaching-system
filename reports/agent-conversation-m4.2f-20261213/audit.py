"""Run from this directory in AI_TEST_MODE with services/ai-service on PYTHONPATH."""

import sys
import runpy
from importlib import import_module
from pathlib import Path
from app.evaluation.conversation import Context, Shadow, extract
from app.evaluation.safe_diagnostics import diagnostic

F = Path("../agent-conversation-m4.2e-v41-live-20261213")
sys.path.insert(0, str(F))
r = import_module("runner41")


def save(name, lines):
    Path(name + ".md").write_text("\n".join(lines) + "\n", encoding="utf8")


z = r.read(F / "sealed-v41.json")
rows = r.rows()[:16]
logs = z["logs"]
locked = r.read(F / "manifest-v41.json")["cases"]
audit = [
    "# QA45 · UNKNOWN",
    "",
    "Đối chiếu offline runner41.canonical, JSON encode chính tắc và digest của từng body với cả manifest lẫn sealed. Không mở DB. Hai body chung input, instructions, text.format strict plan_v41, model gpt-6-luna và reasoning none. Generation thêm store=false, service_tier=default và max_output_tokens=2400. Không có lịch sử đầy đủ trong input.",
    "",
    "|Ca|pending/domain|byte count/gen|HTTP|digest count/gen|",
    "|---|---|---|---|---|",
]
for i, row in enumerate(rows):
    q = row["query"]
    a, b = r.canonical(row)
    pair = logs[i * 2 : i * 2 + 2]
    hashes = [r.digest(a), r.digest(b)]
    assert hashes == locked[i]["requests"] == [l["hash"] for l in pair]
    assert all(
        l["context_hash"] == r.context(row)
        and l["prompt_hash"] == r.digest(r.fields.PROMPT.encode())
        for l in pair
    )
    audit.append(
        f"|{row['id']}|{q['pending']}/{q['domain']}|{len(a)}/{len(b)}|{pair[0]['status']}/{pair[1]['status']}|{' / '.join(hashes)}|"
    )
audit += [
    "",
    f"Schema SHA256 {r.digest(r.encode(r.fields.SCHEMA))}, prompt {logs[-1]['prompt_hash']}. Cùng schema và prompt ở 16 cặp. QA45 “Trở lại đề xuất tập”, context {r.context(row)}, count 1498, generation 400. Input/context thay đổi theo ca. Không có mã lỗi, tham số hay request ID cho phép quy nguyên nhân. Không replay HTTP.",
    "Chẩn đoán cho runner sau qua app.evaluation.safe_diagnostics.diagnostic, chỉ nhận trường allowlist, không ghi request ID khi chưa được phép. Ví dụ metadata tái dựng, không phải response gốc.",
    str(diagnostic("generation", 400, b, r.fields.SCHEMA, {})),
]
save("qa45-http400-investigation", audit)

test = runpy.run_path("../../services/ai-service/tests/test_conversation_qa.py")
groups = [list(test["run"](c)) for c in test["cases"]]
turns = sum(groups, [])
assert len(groups) == 12 and all(len(g) == 5 for g in groups)
assert not any(err or f.missing != ask or f.executable for msg, f, ask, err in turns)
asks = sum(ask != "-" for _, _, ask, _ in turns)
selected = [f for m, f, _, _ in turns if m.startswith("@")]
assert all(f.resolved for f in selected)
save(
    "multi-turn-results",
    [
        "# QA nội bộ · 12/12 chuỗi, 60/60 lượt đạt các checkpoint",
        f"Clarification precision và recall {asks}/{asks} mỗi chỉ số, thừa 0. Target resolution {len(selected)}/{len(selected)} lựa chọn tin cậy. 0 lượt executable, không có adapter phát proposal. Retention đo bằng checkpoint bên dưới, không phải toàn bộ state. @ là sự kiện Backend mô phỏng.",
        "|Chuỗi|Lượt|Thông tin kiểm|Hỏi|",
        "|---|---|---|---|",
    ]
    + [
        f"|{i + 1}|{m}|{line.split('|')[1]}|{ask}|"
        for i, g in enumerate(groups)
        for line, (m, f, ask, e) in zip(test["cases"][i].splitlines(), g, strict=True)
    ],
)

labels = {
    "start=NEXT_WEEK": "next_week",
    "intensity=LIGHT": "light",
    "return=YES": "return",
    "concept=MAINTENANCE": "maintenance",
    "location=HOME": "HOME",
    "available=3": "available=3",
    "count=2": "dumbbells=2",
    "afterWork=YES": "after_work",
    "window=EVENING": "evening",
    "busy=WED": "Wednesday",
    "overtime=YES": "overtime",
    "session=2": "session2",
    "time=06:00": "06:00",
    "diet=VEG": "vegetarian",
    "session=LAST": "last",
    "weekday=THU": "Thursday",
    "meal=LUNCH": "lunch",
    "days=14": "14days",
    "day=4": "day4",
    "grams=120": "120g",
}
data = []
out = [
    "# Replay offline · projections derived",
    "",
    "|Ca|A / B / E2.1 slot khớp|QA mới intent/domain/scope|Dữ kiện QA|Hỏi|Routing|",
    "|---|---|---|---|---|---|",
]
for c, row in zip(z["cases"][:15], rows[:15], strict=True):
    assert c["usable"] and c["id"] == row["id"]
    f = Shadow().turn(
        Context("qa", "chat", "subject", 1, frozenset(), 2), 1, row["query"]["message"]
    )
    values = {labels[t] for k, v in f.slots.items() if (t := f"{k}={v}") in labels}
    gold = dict(row["labels"])
    for rule in r.lanes.mapping()["sidecar"].get(row["id"], []):
        gold[rule["field"]] = rule["expected"]
    hist = c["scores"]["derived"]
    lane = ["A", "B", "E2.1"]
    if c["eligible"]:
        for name in lane:
            data.append(
                (name, c["final"][name], set(hist[name]["matchedLabels"]), gold)
            )
        data.append(("QA", vars(f) | {"clarify": bool(f.question)}, values, gold))
    out.append(
        f"|{c['id']}|{' / '.join(', '.join(hist[n]['matchedLabels']) or '—' for n in lane)}|{f.intent}/{f.domain}/{f.scope}|{f.slots} {sorted(f.negative)}|{f.missing}|{', '.join(f.reasons)}|"
    )
out += [
    "",
    "12 ca đủ context. QA28/31/32 chỉ quan sát. QA45 không có kết quả. Raw, evidence, slot bị che, chạy validator lại và tái hợp Luna với state mới đều NOT REPLAYABLE. QA chạy luật trên message độc lập, không gọi semantic.",
    "",
    "|Nhánh|Intent|Domain|Scope cũ|TP nhãn|Bỏ sót|Hỏi đúng/thừa/sót|",
    "|---|---|---|---|---|---|---|",
]
for name in [*lane, "QA"]:
    part = [(p, v, g) for n, p, v, g in data if n == name]

    def stat(k):
        a = [p[k] == g[k] for p, v, g in part if g[k] is not None]
        return f"{sum(a)}/{len(a)}"

    tp = sum(len(v & set(g["slots"])) for p, v, g in part)
    total = sum(len(set(g["slots"])) for p, v, g in part)
    out.append(
        f"|{name}|{stat('intent')}|{stat('domain')}|{stat('scope')}|{tp}/{total}|{total - tp}|{stat('clarify')} / {sum(p['clarify'] and not g['clarify'] for p, v, g in part)} / {sum(not p['clarify'] and g['clarify'] for p, v, g in part)}|"
    )
out += [
    "",
    "Đối chứng edit scope riêng, chỉ trên bốn yêu cầu sửa cục bộ có đối tượng cụ thể. Review thủ công, không đổi gold V4.1.",
    "|Ca|Scope review|A|B|E2.1|QA|",
    "|---|---|---|---|---|---|",
]
review = {"QA18": "SESSION", "QA21": "SESSION", "QA26": "DISH", "QA39": "DISH"}
for c in z["cases"][:15]:
    if c["id"] in review:
        row = next(x for x in rows if x["id"] == c["id"])

        scopes = [c["final"][n]["scope"] for n in lane] + [
            extract(row["query"]["message"]).scope
        ]
        out.append("|" + "|".join([c["id"], review[c["id"]], *scopes]) + "|")
save("offline-replay-results", out)

retained = 0
for chain in test["cases"]:
    seen = set()
    for line in chain.splitlines():
        _, pairs, _ = line.split("|")
        for pair in pairs.split():
            if "=" in pair:
                retained += int(pair in seen)
                seen.add(pair)
with Path("multi-turn-results.md").open("a", encoding="utf8") as stream:
    stream.write(
        f"\nContext retention {retained}/{retained} lần fixture kiểm lại cùng cặp khóa và giá trị đã kỳ vọng trong chuỗi. Không tính phủ định vắng mặt. Không chứng minh giữ mọi dữ kiện ngoài checkpoint.\n"
    )
