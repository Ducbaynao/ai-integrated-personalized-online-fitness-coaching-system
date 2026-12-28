"""Synthetic Android runner. Start Metro on 18231 and use the sandbox only."""

import json
import secrets
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from uuid import uuid4

import httpx
from dotenv import dotenv_values
from langgraph_preview import KEYS, ROOT

out = ROOT / "docs/08-ai/v24"


def generate():
    verbs = [
        "Lên",
        "Tạo cho mình",
        "Soạn",
        "Lập giúp tôi",
        "Xếp cho em",
        "Tạo",
        "Lập",
        "Lên cho tôi",
        "Soạn giúp mình",
        "Xếp",
    ]
    goals = [
        "Tăng cơ",
        "Giảm cân",
        "Tôi muốn tăng cơ",
        "Mình muốn giảm cân",
        "Mục tiêu của tôi là tăng cơ",
        "Em chọn giảm cân",
        "Tăng khối cơ",
        "Giảm cân nhé",
        "Ưu tiên tăng cơ",
        "Mình cần giảm cân",
    ]
    rows = []
    for i, v in enumerate(verbs):
        for j, g in enumerate(goals):
            days = 7 if i == j == 0 else 4 + (i * 3 + j) % 7
            start = "ngày mai" if i == j == 0 else f"{1 + (i * 7 + j) % 27:02}/02/2027"
            kind = [
                "lịch tập và thực đơn",
                "giáo án tập và thực đơn",
                "lịch tập kèm thực đơn",
            ][(i + j) % 3]
            suffix = " cho tôi" if i == j == 0 else ""
            rows.append(
                {
                    "id": f"g{i}{j}",
                    "messages": [f"{v} {kind} trong {days} ngày từ {start}{suffix}", g],
                    "goal": "MUSCLE_GAIN" if j % 2 == 0 else "WEIGHT_LOSS",
                    "days": days,
                    "start": start,
                }
            )
    return rows


def main():
    label = sys.argv[1]
    cases = generate()
    global out
    if label.startswith("v24-"):
        out = ROOT / "scratch/v24/android" / label
        out.mkdir(parents=True, exist_ok=True)
        cases = [{"id":"v24","messages":["Lên lịch tập và thực đơn trong 7 ngày từ 06/04/2029", "Tăng cơ"]}]
    if label.startswith("probe"):
        cases = json.loads((out / "extra.json").read_text(encoding="utf8"))
    inputs = out / ("extra.json" if label.startswith("probe") else "inputs.json")
    if not inputs.exists():
        inputs.write_text(
            json.dumps(cases, ensure_ascii=False, indent=2), encoding="utf8"
        )
    assert cases == json.loads(inputs.read_text(encoding="utf8"))
    path = out / (label + ".jsonl")
    done = (
        {json.loads(x)["id"] for x in path.read_text(encoding="utf8").splitlines()}
        if path.exists()
        else set()
    )
    jobs = [
        x
        for x in cases
        if x["id"] not in done and (not sys.argv[2:] or x["id"] in sys.argv[2:])
    ]
    if not jobs:
        return
    c = httpx.Client(trust_env=False, timeout=30)
    m = (
        c.get(
            "http://127.0.0.1:18231/",
            headers={"expo-platform": "android", "Accept": "application/expo+json"},
        )
        .raise_for_status()
        .json()
    )
    nonce = secrets.token_hex(18)
    m["id"] = str(uuid4())
    m["launchAsset"]["key"] = "bundle-" + m["id"]
    m["extra"]["expoClient"].setdefault("extra", {})["v24"] = nonce
    m["launchAsset"]["url"] = "http://127.0.0.1:18231/scripts/ExpoV24.bundle?" + m[
        "launchAsset"
    ]["url"].split("?")[1].replace("lazy=true", "lazy=false")
    token = (
        c.post(
            "http://127.0.0.1:18324/api/v1/auth/sessions",
            json={
                "email": "s-dom1@synthetic.fit.local",
                "password": dotenv_values(KEYS)["STUDENT"],
                "deviceName": "Expo V24 QA",
            },
        )
        .raise_for_status()
        .json()["accessToken"]
    )
    lock = threading.Lock()
    received = set()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, obj, typ="application/json"):
            b = json.dumps(obj).encode()
            self.send_response(200)
            self.send_header("expo-protocol-version", "0")
            self.send_header("expo-sfv-version", "0")
            self.send_header("Content-Type", typ)
            self.send_header("Content-Length", str(len(b)))
            self.end_headers()
            self.wfile.write(b)

        def do_GET(self):
            if self.path.split("?")[0].rstrip("/") == "/" + nonce:
                print("manifest", flush=True)
                return self.reply(m, "application/expo+json")
            if self.path == "/" + nonce + "/jobs":
                print("android ready", flush=True)
                return self.reply(
                    {
                        "token": token,
                        "jobs": [
                            {"id": x["id"], "messages": x["messages"]} for x in jobs
                        ],
                        "parallel": 3,
                        "label": label,
                    }
                )
            self.send_error(404)

        def do_POST(self):
            if self.path != "/" + nonce + "/row":
                return self.send_error(404)
            row = json.loads(
                self.rfile.read(min(int(self.headers["Content-Length"]), 32000))
            )
            with lock:
                if row["id"] in received or row["id"] not in [j["id"] for j in jobs]:
                    return self.send_error(409)
                received.add(row["id"])
                with path.open("a", encoding="utf8") as f:
                    f.write(json.dumps(row, ensure_ascii=False) + "\n")
                print(row["id"], len(row["turns"]), row.get("error"), flush=True)
                self.reply({})
                if len(received) == len(jobs) or row.get("error"):
                    threading.Thread(target=self.server.shutdown).start()

    with ThreadingHTTPServer(("127.0.0.1", 18230), Handler) as server:

        def adb(*args):
            subprocess.run(
                ["adb", "-s", "emulator-5580", *args],
                check=True,
                stdout=subprocess.DEVNULL,
            )

        adb("reverse", "tcp:18231", "tcp:18231")
        adb("reverse", "tcp:18230", "tcp:18230")
        adb(
            "shell",
            "am",
            "start",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            "exp://127.0.0.1:18230/" + nonce,
            "host.exp.exponent",
        )
        timer = threading.Timer(1200, server.shutdown)
        timer.daemon = True
        timer.start()
        server.serve_forever()


if __name__ == "__main__":
    main()
