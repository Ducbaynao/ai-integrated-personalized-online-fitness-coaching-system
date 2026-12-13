"""Synthetic loopback bridge. Run only behind standalone_qa's network guard."""

import sys
import time
from functools import partial
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx
import uvicorn
from fastapi import Depends, FastAPI, HTTPException

from app.api.routes import context_qa as qa
from app.qa.ledger import digest
from app.qa.r2.contract import Snapshot2
from app.qa.r2.diagnostics import Stop
from app.qa.r2.session import Recovery, bodies, stream


def main():
    qa.settings.environment = "qa"
    qa.settings.internal_service_key = sys.stdin.readline().strip()
    assert len(qa.settings.internal_service_key) == 64
    app = FastAPI()

    @app.get("/health")
    def health():
        return {"mode": "synthetic"}

    @app.post(
        "/internal/v1/workflows/intent/interpret/context",
        dependencies=[Depends(qa.verify_internal_service_key)],
    )
    def interpret(q: Snapshot2):
        order = [
            ["IB01." + s, digest(b)]
            for s, b in zip(("count", "generation"), bodies(q), strict=True)
        ]
        with (
            TemporaryDirectory(dir=".") as d,
            httpx.Client(
                base_url=f"http://127.0.0.1:{int(sys.argv[2])}/v1/", trust_env=False
            ) as client,
        ):
            book = Recovery(Path(d) / "test.db", "fake")
            try:
                book.execute(q, partial(stream, client), time.time() + 1.8, order)
            except Stop:
                print("REJECTED", flush=True)
                raise HTTPException(422) from None
            result = book.replay()[-1]["result"]["answer"]
            print(result["decision"], result["conflicts"], flush=True)
            return result

    uvicorn.run(app, host="127.0.0.1", port=int(sys.argv[1]), access_log=False)
