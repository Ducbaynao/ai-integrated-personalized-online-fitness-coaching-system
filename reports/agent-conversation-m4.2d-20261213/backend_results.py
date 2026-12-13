"""Summarize top-level Surefire suites once, using complete runs only."""
from pathlib import Path
import xml.etree.ElementTree as ET
from collections import Counter
import hashlib
import zipfile

out = Path(__file__).parent
root = Path("services/backend")
expected = {p.stem for p in (root/"src/test/java").rglob("*.java") if p.name.endswith(("Test.java","Tests.java"))}
suites = {}
for folder in ["m42d-all","m42d-final"]:
    for p in (root/"target"/folder/"surefire-reports").glob("TEST-*.xml"):
        node=ET.parse(p).getroot()
        name=node.attrib["name"].split(".")[-1]
        if name not in expected:
            print("Nested or other",name)
            continue
        counts=Counter({k:int(node.attrib[k]) for k in ["tests","skipped","failures","errors"]})
        counts["passed"]=counts["tests"]-counts["skipped"]-counts["failures"]-counts["errors"]
        suites[name]=(counts,folder)
total=sum((v[0] for v in suites.values()),Counter())
missing=sorted(expected-set(suites))
print(len(suites),total,"missing",len(missing),missing[:4])
if missing:
    raise SystemExit(1)
rows=["# Backend regression M4.2D","",f"{len(suites)} lớp. {dict(total)}.","",
      "Mỗi lớp tính một lần từ XML Surefire. Ưu tiên m42d-final cho các lớp chạy lại đầy đủ. Không cộng lượt lọc riêng hoặc lần chạy lại. Các nhóm m42d-all dùng snapshot biên dịch trước khi chốt nhánh QA, mặc định OFF.","",
      "|Lớp|Nguồn|Đạt|Bỏ qua|Thất bại|Lỗi|","|---|---|---:|---:|---:|---:|"]
for name,(counts,folder) in sorted(suites.items()):
    rows.append(f"|{name}|{folder}|{counts['passed']}|{counts['skipped']}|{counts['failures']}|{counts['errors']}|")
(out/"backend-full-regression.md").write_text("\n".join(rows)+"\n",encoding="utf8")
jar,=(root/"target/m42d-final").glob("*.jar")
with zipfile.ZipFile(jar) as z:
    for component in ["HybridPlan","PlanAvailability","HybridHttpProvider","AiAgentConversationService"]:
        entry,=[x for x in z.namelist() if x.endswith("/"+component+".class")]
        assert z.read(entry)==(jar.parent/"classes"/entry.removeprefix("BOOT-INF/classes/")).read_bytes()
print(jar,hashlib.sha256(jar.read_bytes()).hexdigest())
