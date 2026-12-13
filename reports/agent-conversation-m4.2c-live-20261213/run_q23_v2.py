"""Single-use local dialog for the approved CV13 session only."""

import asyncio
import os
import sys
import time
from pathlib import Path

PIN = "826b03db1782800f6721ee2b5146ac9d6dd5705dcccf08fa5ce7a8e0acea3e44"


def check_history(qa):
    frozen = {
        "cv13-luna-first": "f292de6c6e51c42963553a971e0baf26275b903f71adbf2b7453b9a268877435",
        "cv13-luna-q1-only": "b8d477612092db95acc7e97a283b804f36b867e1d832ca80125f204190bb8c6b",
        "cv13-luna-q23-only": "9db39fb9ebc41dd435e566b0b2548f573b6012e7fc429f517be645f540847c85",
    }
    qa.require(qa.PROMPT_VERSION == "cv13-v2")
    qa.require(qa.RESERVE == 2439 and qa.CAP == 16384 and qa.OUTPUT == 1600)
    qa.require(qa.BUDGET == 4878 and 7317 + qa.BUDGET <= 15000)
    for name, expected in frozen.items():
        root = qa.ROOT.with_name(name)
        qa.require((root / "session.db.stop").is_file())
        qa.require(qa.digest((root / "session.db").read_bytes()) == expected)


def restrict(qa):
    # Dedicated process. Never claim or modify the original run.
    qa.ROOT = qa.ROOT.with_name("cv13-luna-q23-v2")
    qa.MESSAGES = qa.MESSAGES[1:3]
    qa.BUDGET = 4878

    class QuestionsTwoThree(qa.Run):
        def reserve(self, db, i, body):
            qa.require(i in range(4) and 6 + i < 10 and qa.policy() == PIN)
            check_history(qa)
            super().reserve(db, i, body)

    return QuestionsTwoThree


def main():
    if not sys.flags.isolated:
        raise SystemExit("Use python -I")
    for name in list(os.environ):
        if name.upper() not in {
            "SYSTEMROOT",
            "WINDIR",
            "PATH",
            "TEMP",
            "TMP",
            "LOCALAPPDATA",
        }:
            del os.environ[name]
    os.environ["AI_TEST_MODE"] = "true"
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/ai-service"))
    from app.core.smoke_session import initialize
    from app.evaluation import cv13_responses as qa

    runner = restrict(qa)
    check_history(qa)
    if qa.policy() != PIN or qa.ROOT.exists():
        raise SystemExit("Policy mismatch or existing session. STOP.")
    if sys.argv[1:] == ["--check"]:
        print("Offline preflight OK. No session created.")
        return
    if sys.argv[1:] != ["--approved-q23-v2"]:
        raise SystemExit("Invalid arguments")

    def submit(key):
        if qa.ROOT.exists() or qa.policy() != PIN:
            return "Đã dừng. Phiên đã tồn tại hoặc cấu hình đã thay đổi."
        qa.ROOT.parent.mkdir(exist_ok=True)
        initialize(qa.ROOT)
        (qa.ROOT / "approval").write_text(f"{PIN} {int(time.time()) + 600}")
        os.environ["CV13_QA_KEY"] = key
        try:
            asyncio.run(runner(qa.ROOT).execute())
        except qa.InvalidResponse as exc:
            return f"Đã dừng khi kiểm tra phản hồi ({exc}). Không thử lại."
        finally:
            os.environ.pop("CV13_QA_KEY", None)
        return "Đã hoàn tất câu 2 và 3 và khóa phiên."

    dialog(submit).mainloop()


def dialog(submit):
    import runpy

    return runpy.run_path(str(Path(__file__).with_name("run_q23_only.py")))["dialog"](
        submit
    )


if __name__ == "__main__":
    main()
