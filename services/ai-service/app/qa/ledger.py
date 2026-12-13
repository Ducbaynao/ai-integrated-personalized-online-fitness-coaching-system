"""Local synthetic sessions only. Persist reservations before dispatch. Never reopen or refund."""

import hashlib
import hmac
import json
import sqlite3
import time
from contextlib import closing, contextmanager
from pathlib import Path

MODEL = "gpt-6-luna"
INPUT = 16384
OUTPUT = 2400
# nano-USD. Worst-case cache write rate on every input, no credits.
RESERVE = INPUT * 125 + OUTPUT * 500


def encode(v):
    return json.dumps(
        v, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
    ).encode()


def digest(v):
    return hashlib.sha256(encode(v)).hexdigest()


class Denied(ValueError):
    pass


class Ledger:
    def __init__(self, path, grant, manifest):
        self.path = Path(path)
        self.grant = digest(grant)
        self.manifest = manifest

    def create(self, limit, seconds=900, cap=None):
        if not 1 <= limit <= 500 or not 0 < seconds <= 3600:
            raise Denied("limits")
        self.path.touch(exist_ok=False)
        with closing(sqlite3.connect(self.path)) as db:
            db.executescript("""
            create table session(grant_hash text,manifest text,deadline real,quota int,budget int,sealed int);
            create table calls(id text primary key,request text,context text,prompt text,schema_hash text,
            reserved int,stage text,deadline real,input int,output int,actual int);
            """)
            db.execute(
                "insert into session values(?,?,?,?,?,0)",
                (
                    self.grant,
                    self.manifest,
                    time.time() + seconds,
                    limit,
                    limit * RESERVE if cap is None else cap,
                ),
            )
            db.commit()

    @contextmanager
    def transaction(self, stop=False):
        with closing(
            sqlite3.connect(self.path.resolve().as_uri() + "?mode=rw", uri=True, timeout=2)
        ) as db:
            db.execute("begin immediate")
            grant, manifest, end, limit, cap, sealed = db.execute(
                "select * from session"
            ).fetchone()
            if (
                not hmac.compare_digest(self.grant, grant)
                or self.manifest != manifest
                or (not stop and (sealed or time.time() >= end))
            ):
                raise Denied("session")
            yield db, limit, cap
            db.commit()

    def seal(self):
        with self.transaction(True) as (db, _, _):
            db.execute("update session set sealed=1")

    def reserve(self, ident, body, deadline):
        with self.transaction() as (db, limit, cap):
            n, total = db.execute("select count(*),coalesce(sum(reserved),0) from calls").fetchone()
            if (
                body["model"] != MODEL
                or n >= limit
                or total + RESERVE > cap
                or not 0 < deadline - time.time() <= 12
            ):
                raise Denied("quota")
            db.execute(
                "insert into calls values(?,?,?,?,?,?,'reserved',?,null,null,null)",
                (
                    ident,
                    digest(body),
                    digest(body["input"]),
                    digest(body["instructions"]),
                    digest(body["text"]),
                    RESERVE,
                    deadline,
                ),
            )

    def advance(self, ident, body, old, new, count=None, output=None):
        if (old, new) not in {
            ("reserved", "count"),
            ("count", "generation"),
            ("generation", "done"),
        }:
            raise Denied("sequence")
        if new != "count" and (type(count) is not int or not 1 <= count <= INPUT):
            raise Denied("input")
        if new == "done" and (type(output) is not int or not 1 <= output <= OUTPUT):
            raise Denied("output")
        with self.transaction() as (db, _, _):
            n = db.execute(
                """update calls set stage=?,input=?,output=?,actual=? where id=? and request=? and stage=?
                and deadline>? and (input is null or input=?)""",
                (
                    new,
                    count,
                    output,
                    count * 100 + output * 500 if output else None,
                    ident,
                    digest(body),
                    old,
                    time.time(),
                    count,
                ),
            ).rowcount
            if n != 1:
                raise Denied("stale")
