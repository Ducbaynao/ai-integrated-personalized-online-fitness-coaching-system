"""One fixed synthetic workout. No CLI accepts credentials or an arbitrary URL."""

import hashlib
import json
import secrets
import time
from pathlib import Path

import httpx

from app.core.qa_budget import unique
from app.qa.ledger import INPUT, MODEL, OUTPUT, RESERVE, Denied, Ledger, digest, encode
from app.qa.plan_provider import Client, bodies

ROOT = Path(__file__).resolve().parents[4]
QA = ROOT / "services/backend/qa"
MAN = ROOT / "reports/agent-conversation-m4.3c-20261213/workout-v1.json"
LIVE = ROOT / "services/ai-service/target/m43d-workout-v1"
DATA = {
    "days": [0, 1, 2, 3],
    "minutes": 45,
    "kg": 0,
    "goal": "tăng cơ",
    "previous": "",
    "options": {
        "E0": "Squat không tạ",
        "E1": "Chống đẩy gối",
        "E2": "Nâng hông",
        "E3": "Bird dog",
        "E4": "Nhón bắp chân",
        "E5": "Chùng chân tại chỗ",
    },
}
PATHS = {"count": "responses/input_tokens", "generation": "responses"}
ORIGIN = "https://api.openai.com/v1/"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def manifest():
    jar = (QA / "blocks.sha256").read_text().strip()
    if sha(QA.parent / "target" / ("chat-qa-" + jar[:12] + ".jar")) != jar:
        raise Denied("jar")
    files = [
        Path(__file__).with_name(n + ".py")
        for n in ("plan_pilot", "plan_provider", "ledger", "responses_ic", "plan_fake")
    ]
    common, body = bodies("workout", DATA)
    return {
        "version": "m43d-workout-v1",
        "jar": jar,
        "code": {p.name: sha(p) for p in files},
        "case": "Tạo lịch tập tăng cơ 7 ngày từ tuần sau, tập ở nhà 4 buổi mỗi tuần, mỗi buổi 45 phút, không có tạ.",
        "model": MODEL,
        "url": {k: ORIGIN + v for k, v in PATHS.items()},
        "count": digest(common),
        "generation": digest(body),
        "request": body,
        "max": {
            "count": 1,
            "generation": 1,
            "semantic": 0,
            "meals": 0,
            "wording": 0,
            "retry": 0,
            "input": INPUT,
            "output": OUTPUT,
            "nanoUSD": RESERVE,
        },
        "valid_until_utc": "2026-12-20T00:00:00Z",
        "session_seconds": 300,
        "pair_seconds": 11,
        "stop": "first error, mismatch, revocation or exhaustion",
    }


def check(pin):
    if (
        not pin
        or sha(MAN) != pin
        or json.loads(MAN.read_bytes(), object_pairs_hook=unique) != manifest()
    ):
        raise Denied("manifest")
    return pin


class Pilot(Client):
    def __init__(self, path, pin, port=None, approval=None, secret=None):
        check(pin)
        self.pin = pin
        self.remaining = list(PATHS)
        self.port = port
        if port is None:
            if (
                not secret
                or not secret.startswith("sk-proj-")
                or not secret.isascii()
                or not secret.isprintable()
                or approval != "APPROVE M43D " + pin
                or path != LIVE / "session.db"
                or time.time() >= 1797724800
                or LIVE.exists()
            ):
                raise Denied("new isolated QA approval required")
            LIVE.mkdir(exist_ok=False)
            self.source = "LIVE_QA"
        elif type(port) is not int or not 10240 <= port <= 65535 or secret or approval:
            raise Denied("mixed")
        self.secret = secret
        self.ledger = Ledger(path, secrets.token_hex(32), pin)
        self.ledger.create(1, seconds=300, cap=RESERVE)

    def send(self, stage, body, deadline):
        check(self.pin)
        if (
            not self.remaining
            or stage != self.remaining.pop(0)
            or digest(body) != manifest()[stage]
        ):
            raise Denied("payload")
        origin = ORIGIN if self.port is None else f"http://127.0.0.1:{self.port}/v1/"
        headers = {"Content-Type": "application/json", "Accept-Encoding": "identity"}
        if self.port is None:
            if not self.secret or (LIVE / "STOP").exists() or time.time() >= 1797724800:
                raise Denied("revoked")
            headers["Authorization"] = "Bearer " + self.secret
        with httpx.Client(
            transport=httpx.HTTPTransport(retries=0, trust_env=False),
            trust_env=False,
            follow_redirects=False,
        ) as client:
            with self.ledger.transaction():
                remaining = deadline - time.time()
                if remaining <= 0:
                    raise Denied("deadline")
            with client.stream(
                "POST",
                origin + PATHS[stage],
                headers=headers,
                content=encode(body),
                timeout=remaining,
            ) as response:
                if response.status_code != 200:
                    raise Denied("http")
                result = bytearray()
                for part in response.iter_bytes(8192):
                    if time.time() >= deadline or len(result) + len(part) > 65536:
                        raise Denied("size/time")
                    result.extend(part)
                return json.loads(result, object_pairs_hook=unique)

    def run(self):
        try:
            n = self.exchange("one", "workout", DATA, "count", 0)["tokens"]
            result = self.exchange("one", "workout", DATA, "generation", n)
            if self.port is None and (LIVE / "STOP").exists():
                raise Denied("revoked")
            return result
        finally:
            self.secret = None
            self.ledger.seal()


def operator():
    """Separate M4.3D entry only. No credentials in argv, files or environment."""
    import os
    import sys
    import tkinter as tk
    from tkinter.simpledialog import askstring

    if (
        len(sys.argv) != 3
        or sys.argv[1] != "LIVE_QA"
        or LIVE.exists()
        or any("PROVIDER" in name or name.endswith(("API_KEY", "QA_KEY")) for name in os.environ)
    ):
        raise Denied("isolated session only")
    pin = check(sys.argv[2])
    if time.time() >= 1797724800:
        raise Denied("expired")
    root = tk.Tk()
    root.withdraw()
    try:
        approval = askstring(
            "M4.3D · 1 count + 1 generation · $0.003248",
            "Chỉ khi chủ dự án đã duyệt đúng manifest. Nhập APPROVE M43D và SHA256.",
            parent=root,
        )
        if approval != "APPROVE M43D " + pin:
            raise Denied("approval")
        key = askstring(
            "M4.3D", "Chỉ key dự án QA mới, không dùng production. Ctrl + V", show="•", parent=root
        )
        if not key or not key.isascii() or not key.strip() or any(ch.isspace() for ch in key):
            raise Denied("credential")
        pilot = Pilot(LIVE / "session.db", pin, approval=approval, secret=key)
        del key
    finally:
        root.destroy()
    result = pilot.run()
    (LIVE / "validated.json").write_bytes(encode(result))
    print("Validated. Ledger sealed.")


if __name__ == "__main__":
    try:
        operator()
    except (Denied, ValueError, TypeError, KeyError, OSError, httpx.HTTPError):
        raise SystemExit("STOP. No retry.") from None
