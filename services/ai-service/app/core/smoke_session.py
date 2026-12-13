"""One supervisor-owned directory per offline run. Workers can only attach."""

import hashlib
import json
import os
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path

import httpx

MODEL = "gpt-6-luna"
MESSAGES = (
    "Tôi muốn giảm cân trong hai tuần, mỗi tuần tập được ba buổi tối, ở nhà có đôi tạ 5kg.",
    "Không phải 4 buổi, tôi chỉ tập được 3 buổi thôi, cũng không có tạ, chỉ có dây kháng lực.",
    "Lịch này ổn rồi, chỉ có điều thứ tư tuần sau tôi bận, thứ năm thì tôi rảnh.",
)


def size(body):
    return len(
        httpx.Request("POST", "https://api.openai.com/v1/chat/completions", json=body).content
    )


def initialize(root):
    root.mkdir(exist_ok=False)
    (root / "gate").write_bytes(b"0")
    path = root / "session.db"
    with closing(sqlite3.connect(path)) as db:
        db.execute("CREATE TABLE sent(ordinal INTEGER PRIMARY KEY, digest TEXT UNIQUE)")
    (root / "identity").write_text(str(path.stat().st_ino), encoding="ascii")


class Session:
    def __init__(self, root: Path):
        self.path = root.resolve(strict=True) / "session.db"
        self.identity = int((self.path.parent / "identity").read_text(encoding="ascii"))
        self.check(self.path)

    def check(self, path):
        if (
            path != self.path
            or path.is_symlink()
            or not self.identity
            or path.stat().st_ino != self.identity
        ):
            raise ValueError("wrong session")

    @contextmanager
    def gate(self):
        # Same byte region as Java FileChannel.lock. Closing the handle releases it.
        with self.path.with_name("gate").open("r+b") as file:
            if os.name == "nt":
                import msvcrt

                msvcrt.locking(file.fileno(), msvcrt.LK_LOCK, 1)
            else:
                import fcntl

                fcntl.lockf(file, fcntl.LOCK_EX, 1)
            yield

    def dispatch(self, request, body):
        self.check(self.path)
        index = MESSAGES.index(body["messages"][1]["content"]) + 1
        if (
            json.loads(request.content) != body
            or body["model"] != MODEL
            or body["max_completion_tokens"] != 1600
            or size(body) > 15360
            or "tools" in body
            or "stream" in body
        ):
            raise ValueError("request mismatch")
        with (
            self.gate(),
            closing(sqlite3.connect(self.path.as_uri() + "?mode=rw", uri=True, timeout=0)) as db,
        ):
            db.execute("BEGIN IMMEDIATE")
            if self.path.with_name("session.db.stop").exists() or db.execute(
                "SELECT calls,locked FROM quota"
            ).fetchone() != (index, 1):
                raise ValueError("stopped or out of order")
            db.execute(
                "INSERT INTO sent VALUES(?,?)", (index, hashlib.sha256(request.content).hexdigest())
            )
            db.commit()
        return index
