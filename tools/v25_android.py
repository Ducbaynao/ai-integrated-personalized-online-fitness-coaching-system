"""Synthetic Android runner. Start Metro on 18261 and use the sandbox only."""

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

def main():
    label = sys.argv[1]
    if not label.startswith("v25-") or not label.replace("-", "").isalnum():
        raise SystemExit("Supply a V25 label")
    out = ROOT / "scratch/v25/android" / label
    out.mkdir(parents=True, exist_ok=True)
    cases = [{"id": f"2029-{month:02}", "messages":[f"Tạo lịch tập và thực đơn trong 7 ngày từ 06/{month:02}/2029","Tăng cơ"]} for month in range(4,8)]
    inputs = out / "inputs.json"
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
            "http://127.0.0.1:18261/",
            headers={"expo-platform": "android", "Accept": "application/expo+json"},
        )
        .raise_for_status()
        .json()
    )
    nonce = secrets.token_hex(18)
    m["id"] = str(uuid4())
    m["launchAsset"]["key"] = "bundle-" + m["id"]
    m["extra"]["expoClient"].setdefault("extra", {})["v25"] = nonce
    m["launchAsset"]["url"] = "http://127.0.0.1:18261/scripts/ExpoRecovery.bundle?" + m[
        "launchAsset"
    ]["url"].split("?")[1].replace("lazy=true", "lazy=false")
    token = (
        c.post(
            "http://127.0.0.1:18327/api/v1/auth/sessions",
            json={
                "email": "s-dom1@synthetic.fit.local",
                "password": dotenv_values(KEYS)["STUDENT"],
                "deviceName": "Expo V25 QA",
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
                        "parallel": 1,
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
                if len(received) == len(jobs):
                    threading.Thread(target=self.server.shutdown).start()

    with ThreadingHTTPServer(("127.0.0.1", 18260), Handler) as server:

        def adb(*args):
            subprocess.run(
                ["adb", "-s", "emulator-5580", *args],
                check=True,
                stdout=subprocess.DEVNULL,
            )

        adb("reverse", "tcp:18261", "tcp:18261")
        adb("reverse", "tcp:18260", "tcp:18260")
        adb(
            "shell",
            "am",
            "start",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            "exp://127.0.0.1:18260/" + nonce,
            "host.exp.exponent",
        )
        timer = threading.Timer(1200, server.shutdown)
        timer.daemon = True
        timer.start()
        server.serve_forever()


if __name__ == "__main__":
    main()
