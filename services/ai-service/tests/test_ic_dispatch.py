import http.client
import multiprocessing
import os
import sqlite3
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

import pytest

from app.qa.dispatch_ic import Journal, writer
from app.qa.ledger import RESERVE, Denied, digest

ORDER = [["x.count", digest({})], ["x.generation", digest({})]]


def new(path, seconds=90):
    j = Journal(path / "test.db", "test")
    j.create(time.time() + seconds, ORDER)
    return j


def ok(*args):
    return 1


def worker(j, port, phase, reserved=None):
    if reserved is not None:
        import app.qa.dispatch_ic as dispatch

        def observe(path, wait=0):
            if path == j.lock:
                reserved.set()
            return writer(path, wait)

        dispatch.writer = observe

    def send(*_):
        if phase == "before":
            os._exit(11)
        if phase == "race":
            return 1
        c = http.client.HTTPConnection("127.0.0.1", port)
        c.putrequest("POST", "/fake")
        c.putheader("Content-Length", "2")
        c.endheaders()
        if phase == "headers":
            os._exit(12)
        c.send(b"{}")
        c.getresponse().read()
        if phase == "received":
            os._exit(13)
        return 1

    def decode(data):
        if phase == "persist":
            os._exit(14)
        return data

    try:
        j.send("x", "generation", {}, send, decode)
    except (Denied, sqlite3.OperationalError):
        raise SystemExit(5) from None


def spawn(*args):
    p = multiprocessing.get_context("spawn").Process(target=worker, args=args)
    p.start()
    return p


class Sink(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.rfile.read(2) == b"{}":
            self.server.seen = True
            self.send_response(200)
            self.end_headers()


@pytest.mark.parametrize(
    ("phase", "code"), [("before", 11), ("headers", 12), ("received", 13), ("persist", 14)]
)
def test_crash(tmp_path, phase, code):
    j = new(tmp_path)
    j.send("x", "count", {}, ok, ok)
    with HTTPServer(("127.0.0.1", 0), Sink) as http:
        http.seen = False
        t = Thread(target=http.serve_forever, daemon=True)
        t.start()
        try:
            p = spawn(j, http.server_port, phase)
            p.join(20)
            assert p.exitcode == code
            assert http.seen == (code >= 13)
        finally:
            http.shutdown()
            t.join()
    j.seal()
    rows = j.replay()
    assert rows[-1]["state"] == "unknown_usage" and rows[0]["reservedNano"] == RESERVE
    with pytest.raises(Denied):
        j.send("x", "generation", {}, ok, ok)
    with pytest.raises(FileExistsError):
        j.create(time.time() + 90, ORDER)


def test_last_generation(tmp_path):
    j = new(tmp_path)
    j.send("x", "count", {}, ok, ok)
    ps = [spawn(j, 0, "race") for _ in range(2)]
    for p in ps:
        p.join(20)
    assert sorted(p.exitcode for p in ps) == [0, 5]
    j.seal()
    assert len(j.replay()) == 2


def test_stop(tmp_path):
    j = new(tmp_path)
    with writer(j.path), pytest.raises(sqlite3.OperationalError):
        j.send("x", "count", {}, ok, ok)
    with pytest.raises(Denied):
        j.send("x", "count", {"drift": True}, ok, ok)
    j.send("x", "count", {}, ok, ok)
    with pytest.raises(Denied):
        j.send("x", "count", {}, ok, ok)
    # A read-free barrier releases by rollback, never upgrades to an exclusive commit.
    with closing(sqlite3.connect(j.lock)) as barrier:
        barrier.execute("begin immediate")
        reserved = multiprocessing.get_context("spawn").Event()
        p = spawn(j, 0, "race", reserved)
        assert reserved.wait(10)
        with closing(sqlite3.connect(j.path)) as db:
            assert db.execute("select count(*) from calls").fetchone()[0] == 2
        j.halt.touch()
        barrier.rollback()
    j.seal()
    p.join(20)
    assert p.exitcode == 5 and j.replay()[-1]["state"] == "stopped"


@pytest.mark.parametrize("seconds", [-1, 0.1])
def test_expiry(tmp_path, seconds):
    j = new(tmp_path, seconds)

    def late(*args):
        time.sleep(0.15)
        return 1

    with pytest.raises(Denied):
        j.send("x", "count", {}, late, ok)
    j.seal()
    assert len(j.replay()) == int(seconds > 0)
