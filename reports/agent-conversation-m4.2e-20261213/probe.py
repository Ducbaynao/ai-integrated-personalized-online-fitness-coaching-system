import json
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
TARGET = HERE.parents[1] / "services/backend/target"


def probe(inputs):
    root = TARGET / "m42d-final"
    xml = next((root / "surefire-reports").glob("TEST-*HybridPlanTest.xml"))
    cp = ET.parse(xml).find(".//property[@name='java.class.path']").get("value")
    out = TARGET / "m42e"
    out.mkdir(exist_ok=True)
    flags = out / "compile.args"
    flags.write_text('-cp "' + cp.replace(chr(92), "/") + '"', encoding="utf8")
    subprocess.run(
        [
            "javac",
            "-proc:none",
            "-encoding",
            "UTF-8",
            "@" + str(flags),
            "-d",
            out,
            HERE / "Probe.java",
        ],
        cwd=out,
        check=True,
    )
    flags = out / "run.args"
    flags.write_text(
        '-cp "' + out.as_posix() + ";" + cp.replace(chr(92), "/") + '"', encoding="utf8"
    )
    result = subprocess.run(
        [
            "java",
            "-Duser.timezone=UTC",
            "-Dfile.encoding=UTF-8",
            "@" + str(flags),
            "com.fitnesscoaching.platform.modules.ai.application.service.Probe",
        ],
        input=json.dumps(inputs).encode(),
        stdout=subprocess.PIPE,
        check=True,
    )
    return json.loads(result.stdout.decode().splitlines()[-1])


if __name__ == "__main__":
    results = probe(json.loads((HERE / "inputs.json").read_text(encoding="utf8")))
    (TARGET / "m42e/parser.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf8"
    )
