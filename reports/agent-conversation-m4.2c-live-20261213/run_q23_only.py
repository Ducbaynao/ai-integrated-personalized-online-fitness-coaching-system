"""Single-use local dialog for the approved CV13 session only."""

import asyncio
import os
import sys
import time
from pathlib import Path

PIN = "2e68191a765fd0de0a377d1cea741adee2df1699fffd5020b89cfbfbc6b4456b"


def check_history(qa):
    frozen = {
        "cv13-luna-first": "f292de6c6e51c42963553a971e0baf26275b903f71adbf2b7453b9a268877435",
        "cv13-luna-q1-only": "b8d477612092db95acc7e97a283b804f36b867e1d832ca80125f204190bb8c6b",
    }
    qa.require(qa.RESERVE == 2439 and qa.CAP == 16384 and qa.OUTPUT == 1600)
    qa.require(qa.BUDGET == 4878 and 4878 + qa.BUDGET <= 10000)
    for name, expected in frozen.items():
        root = qa.ROOT.with_name(name)
        qa.require((root / "session.db.stop").is_file())
        qa.require(qa.digest((root / "session.db").read_bytes()) == expected)


def restrict(qa):
    # Dedicated process. Never claim or modify the original run.
    qa.ROOT = qa.ROOT.with_name("cv13-luna-q23-only")
    qa.MESSAGES = qa.MESSAGES[1:3]
    qa.BUDGET = 4878

    class QuestionsTwoThree(qa.Run):
        def reserve(self, db, i, body):
            qa.require(i in range(4) and qa.policy() == PIN)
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
    if len(sys.argv) != 1:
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
    import tkinter as tk
    from concurrent.futures import ThreadPoolExecutor
    from tkinter import ttk

    root = tk.Tk()
    root.title("ChatGiHiHi • CV13 QA • Câu 2 và 3")
    panel = ttk.Frame(root, padding=22, name="panel")
    panel.pack(fill="both", expand=True)
    ttk.Label(panel, text="Chỉ chạy câu 2 và 3", font=("Segoe UI", 15, "bold")).pack(
        anchor="w"
    )
    ttk.Label(
        panel, text="Tối đa 2 lần đếm token và 2 lần sinh kết quả. Không thử lại."
    ).pack(anchor="w", pady=(4, 16))
    ttk.Label(panel, text="Key mới của dự án QA • Dán bằng Ctrl + V").pack(anchor="w")
    field = ttk.Entry(
        panel,
        name="key",
        show="•",
        width=52,
        exportselection=False,
        font=("Segoe UI", 12),
    )
    field.pack(fill="x", pady=8)

    def paste(_):
        field.event_generate("<<Paste>>")
        return "break"

    field.bind("<Control-v>", paste)
    field.bind("<Control-V>", paste)
    status = ttk.Label(
        panel, text="Key chỉ được dùng trong tiến trình này.", wraplength=440
    )
    status.pack(anchor="w", pady=(0, 16))
    close = ttk.Button(panel, text="Hủy", command=root.destroy)
    close.pack(side="left")
    confirm = ttk.Button(panel, name="confirm", text="Xác nhận")
    confirm.pack(side="right")

    def start():
        if confirm.instate(["disabled"]):
            return
        key = field.get().strip()
        if (
            not key.startswith("sk-")
            or not key.isascii()
            or any(c.isspace() for c in key)
        ):
            status.configure(text="Key trống hoặc sai định dạng. Chưa gửi yêu cầu.")
            return
        field.delete(0, "end")
        for widget in (field, confirm, close):
            widget.state(["disabled"])
        root.protocol("WM_DELETE_WINDOW", lambda: None)
        status.configure(text="Đang chạy câu 2 và 3…")
        pool = ThreadPoolExecutor(max_workers=1)
        job = pool.submit(submit, key)

        def poll():
            if not job.done():
                root.after(100, poll)
                return
            pool.shutdown(wait=False)
            error = job.exception()
            status.configure(
                text=f"Đã dừng ({type(error).__name__}). Không thử lại."
                if error
                else job.result()
            )
            close.configure(text="Đóng")
            close.state(["!disabled"])
            root.protocol("WM_DELETE_WINDOW", root.destroy)

        root.after(100, poll)

    confirm.configure(command=start)
    root.update_idletasks()
    root.geometry(
        f"+{max(0, (root.winfo_screenwidth() - root.winfo_width()) // 2)}+{max(0, (root.winfo_screenheight() - root.winfo_height()) // 2)}"
    )
    root.lift()
    field.focus_force()
    return root


if __name__ == "__main__":
    main()
