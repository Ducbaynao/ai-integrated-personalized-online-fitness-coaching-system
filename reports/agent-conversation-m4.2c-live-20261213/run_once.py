"""Single-use local console for the approved CV13 session only."""
import asyncio
import getpass
import os
import sys
import time
import warnings
from pathlib import Path

PIN = "7e0e2f2d44a92b0ce7111c3fbc0851594de43383798fcc209b39239793865457"


def main():
    if not sys.flags.isolated:
        raise SystemExit("Use python -I")
    for name in list(os.environ):
        if name.upper() not in {"SYSTEMROOT", "WINDIR", "PATH", "TEMP", "TMP", "LOCALAPPDATA"}:
            del os.environ[name]
    os.environ["AI_TEST_MODE"] = "true"
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/ai-service"))
    from app.core.smoke_session import initialize
    from app.evaluation import cv13_responses as qa

    if qa.policy() != PIN or qa.ROOT.exists():
        raise SystemExit("Policy mismatch or existing session. STOP.")
    if sys.argv[1:] == ["--check"]:
        print("Offline preflight OK. No session created.")
        return
    if len(sys.argv) != 1 or not sys.stdin.isatty():
        raise SystemExit("Interactive terminal required")
    warnings.simplefilter("error", getpass.GetPassWarning)
    print("Paste only the QA key with right-click or Ctrl+Shift+V, then press Enter.")
    key = getpass.getpass("CV13_QA_KEY (hidden): ").strip()
    if not key:
        raise SystemExit("EMPTY_INPUT: no key received. No request sent.")
    if "\x16" in key:
        raise SystemExit("PASTE_FAILED: terminal received Ctrl+V. No request sent.")
    if not key.startswith("sk-") or not key.isascii() or any(c.isspace() for c in key):
        raise SystemExit("Invalid key format. No request sent.")
    os.environ["CV13_QA_KEY"] = key
    del key
    try:
        qa.ROOT.parent.mkdir(exist_ok=True)
        initialize(qa.ROOT)
        (qa.ROOT / "approval").write_text(f"{PIN} {int(time.time()) + 600}")
        asyncio.run(qa.Run(qa.ROOT).execute())
        with (qa.ROOT / "comparison.json").open("xb") as file:
            file.write(qa.encode(qa.compare(qa.ROOT)))
        print("CV13 completed. Session closed.")
    finally:
        os.environ.pop("CV13_QA_KEY", None)


def console():
    if sys.argv[1:] == ["--check"] or not sys.stdin.isatty():
        main()
        return
    try:
        main()
    except SystemExit as exc:
        print(exc.code, flush=True)
        raise SystemExit(1) from None
    except (Exception, KeyboardInterrupt) as exc:  # noqa: BLE001 - redact provider errors at console boundary
        print(f"CV13 stopped ({type(exc).__name__}). Do not retry.", flush=True)
        raise SystemExit(1) from None
    finally:
        # Never echo trailing pasted input, even at the close prompt.
        if sys.platform == "win32":
            import msvcrt

            print("Press Esc to close this window.", flush=True)
            while msvcrt.getwch() != "\x1b":
                pass


if __name__ == "__main__":
    console()
