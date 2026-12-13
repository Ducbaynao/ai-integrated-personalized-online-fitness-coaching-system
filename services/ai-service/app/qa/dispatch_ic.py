"""One-shot journal. The dispatch mutex is a separate SQLite writer lock."""

import json
import sqlite3
import time
from contextlib import closing, contextmanager
from pathlib import Path

from app.qa.ledger import RESERVE, Denied, digest, encode


@contextmanager
def writer(path, wait=0):
    with (
        closing(
            sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True, timeout=wait)
        ) as db,
        db,
    ):
        db.execute("pragma synchronous=FULL")
        db.execute("begin immediate")
        yield db


class Journal:
    def __init__(self, path, pin):
        self.path = Path(path)
        self.pin = pin
        self.lock = self.path.with_suffix(".mutex")
        self.active = None
        self.halt = self.path.with_suffix(".stop")

    def create(self, until, order):
        self.path.touch(exist_ok=False)
        self.lock.touch(exist_ok=False)
        with writer(self.path) as db:
            db.execute("create table policy(pin,until,phase,sequence)")
            db.execute("insert into policy values(?,?,'open',?)", (self.pin, until, encode(order)))
            db.execute(
                "create table calls(seq integer primary key,id unique,stage,body,state,reserved,ms,result)"
            )

    def check(self, db):
        pin, until, phase, order = db.execute("select * from policy").fetchone()
        if self.halt.exists() or phase != "open" or pin != self.pin or time.time() >= until:
            raise Denied("stopped")
        return json.loads(order), until

    def seal(self):
        self.halt.touch()
        with writer(self.lock, 65), writer(self.path, 5) as db:
            if db.execute("select pin from policy").fetchone() != (self.pin,):
                raise Denied("digest")
            db.execute(
                "update calls set state=case when state='in_flight' then 'unknown_usage' else 'stopped' end where state!='completed' and state!='unknown_usage'"
            )
            db.execute("update policy set phase='sealed'")

    def send(self, k, stage, body, send, decode):
        ident = k + "." + stage
        with writer(self.path) as db:
            order, _ = self.check(db)
            seq, total, busy = db.execute(
                "select count(*),coalesce(sum(reserved),0),count(*) filter(where state!='completed') from calls"
            ).fetchone()
            fee = RESERVE if stage == "count" else 0
            if (
                busy
                or seq >= min(40, len(order))
                or order[seq] != [ident, digest(body)]
                or total + fee > 64960000
            ):
                raise Denied("sequence or quota")
            db.execute(
                "insert into calls values(?,?,?,?,'reserved',?,null,null)",
                (seq, ident, stage, digest(body), fee),
            )
        with writer(self.lock, 5):
            with writer(self.path, 1) as db:
                _, expiry = self.check(db)
                db.execute("update calls set state='in_flight' where id=?", (ident,))
            start = time.monotonic()
            deadline = min(time.time() + 30, expiry)
            if self.halt.exists() or time.time() >= deadline:
                raise Denied("stop")
            self.active = (stage, digest(body), deadline)
            try:
                data = send(stage, body, deadline)
            finally:
                self.active = None
            result = decode(data)
            with writer(self.path, 1) as db:
                self.check(db)
                if time.time() >= deadline:
                    raise Denied("late")
                db.execute(
                    "update calls set state='completed',ms=?,result=? where id=?",
                    (round((time.monotonic() - start) * 1000, 2), encode(result), ident),
                )
            return result

    def consume(self, stage, body, deadline):
        if (
            self.active != (stage, digest(body), deadline)
            or self.halt.exists()
            or time.time() >= deadline
        ):
            raise Denied("dispatch")
        self.active = None

    def replay(self):
        with closing(sqlite3.connect(self.path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
            if db.execute("select pin,phase from policy").fetchall() != [(self.pin, "sealed")]:
                raise Denied("unsealed")
            return [
                {
                    "id": k,
                    "state": s,
                    "reservedNano": r,
                    "ms": m,
                    "result": json.loads(v) if v else None,
                }
                for k, s, r, m, v in db.execute(
                    "select id,state,reserved,ms,result from calls order by seq"
                )
            ]
