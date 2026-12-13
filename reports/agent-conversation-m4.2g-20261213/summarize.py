"""Read synthetic test output only. Run at repository root."""

from pathlib import Path
from statistics import mean
from math import ceil
import json, re

d = Path(__file__).resolve().parent
t = d.parents[1] / "services/backend/target"


def read(path):
    return path.read_text(encoding="utf8")


def write(name, items):
    (d / name).write_text("\n".join(items) + "\n", encoding="utf8")


log = read(t / "g-last.log")
off = read(t / "g-off-post.log")
assert "BUILD SUCCESS" in log and "BUILD SUCCESS" in off
r = json.loads(read(t / "g-chains.json"))
assert len(r) == 122 and not json.loads(read(t / "g-errors.json"))
write("observations.json", [json.dumps(r, ensure_ascii=False, indent=2)])
lines = (
    read(d.parent / "agent-conversation-m4.2f-20261213/chains.txt").strip()
    + "\n\n"
    + read(d / "chains.txt").strip()
).split("\n\n")
out = [
    "# 24 chuỗi · kiểm tra dữ kiện tách khỏi hỏi lại",
    "",
    "1–12 giữ fixture F. 13–24 là G. Dùng HTTP giữa adapter Java trong Spring test và FastAPI, không có model thật. Không phải 122 request API chat. @ là lựa chọn test host. Cột giữ đếm khi kiểm lại cùng cặp khóa-giá trị trong chuỗi.",
    "",
    "|Chuỗi|Lượt|Điều kiện trường|Giữ|Lượt hỏi|Phạm vi cuối|",
    "|---|---|---|---|---|---|",
]
retained = checks = 0
for i, block in enumerate(lines, 1):
    seen = set()
    count = keep = 0
    group = [x for x in r if x["key"].startswith(str(i) + ".")]
    for turn, row in zip(block.splitlines(), group, strict=True):
        for pair in turn.split("|")[1].split():
            count += 1
            if pair.startswith("!"):
                assert pair[1:] not in row["fields"]
            else:
                k, v = pair.split("=")
                assert v in row["fields"][k]
                keep += int(pair in seen)
                seen.add(pair)
    retained += keep
    checks += count
    asks = ", ".join(x["key"].split(".")[1] for x in group if x.get("ask"))
    out.append(
        f"|{i}|{len(group)}|{count}/{count}|{keep}/{keep}|{asks or '—'}|{group[-1].get('scope', 'chọn draft')}|"
    )
out += [
    "",
    f"Đạt {checks}/{checks} điều kiện có nhãn, gồm cả vắng mặt. Retention {retained}/{retained} lần kiểm lại. Không chấm những dữ kiện fixture không yêu cầu.",
    "",
    "Phần có nhãn hỏi là 60 lượt F. Đếm có/không, chưa chấm câu chữ.",
]
for want, got in [(True, True), (False, True), (True, False), (False, False)]:
    keys = [x["key"] for x in r[:60] if x["expectedQuestion"] == want and bool(x.get("ask")) == got]
    out.append(
        f"- Cần hỏi {want}, thực tế {got} có {len(keys)} lượt. "
        + (", ".join(keys) if want != got else "")
    )
out += ["", "Trong 62 lượt G chưa có nhãn hỏi độc lập. Danh sách thực tế để review.", ""]
out += [x["key"] + " · " + x["ask"] + "\n" for x in r[60:] if x.get("ask")]
write("multi-turn-results.md", out)
traces = [x for x in r if "http" in x]
rows = [
    "# Độ trễ giả lập, mili giây",
    "",
    f"{len(traces)} request trên 122 sự kiện. {len(r) - len(traces)} lựa chọn draft không qua HTTP. Tỷ lệ gọi trên tin nhắn {len(traces)}/{len(traces)}, bỏ qua 0%, timeout 0. Bộ câu có chủ đích, routing rộng. Không suy ra chi phí hoặc tốc độ model.",
    "",
    "|Lớp|TB|P50|P95|",
    "|---|---|---|---|",
]
for field in ["parser", "snapshot", "http", "validation", "merge", "total"]:
    vals = sorted(x[field] / 1e6 for x in traces)
    rows.append(
        f"|{field}|{mean(vals):.3f}|{vals[ceil(len(vals) * 0.5) - 1]:.3f}|{vals[ceil(len(vals) * 0.95) - 1]:.3f}|"
    )
rows += [
    "",
    "P50/P95 theo nearest rank. parser gồm tạo clock test. snapshot gồm dựng và serialize HTTP request. http gồm FastAPI validation. validation phía Java gồm decode và kiểm envelope, merge gồm kiểm từng field. total tính từ trước parse qua quyết định, không gồm I/O DB và Mobile.",
    "",
    "Kiểm riêng từng độ trễ, mỗi mức một mẫu gồm kết nối mới.",
    "",
]
for delay, elapsed in re.findall(r"G_DELAY (\d+) (\d+)", log):
    rows.append(
        f"- Fake {delay} ms, đo {elapsed} ms. "
        + ("Client hết hạn 300 ms như thiết kế." if delay == "2600" else "Có kết quả.")
    )
rows += [
    "",
    f"Chat OFF {re.search('G_OFF ([0-9]+)', off)[1]} ms, SHADOW {re.search('G_CHAT ([0-9]+)', log)[1]} ms với fake chờ 500 ms. Một mẫu mỗi chế độ, JVM riêng, không kết luận tăng giảm tốc độ. Timeout chủ đích ngoài chuỗi là 1/4. Không tính vào P95.",
]
write("performance-results.md", rows)
