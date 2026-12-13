"""Single-use local dialog for the approved CV13 session only."""

import asyncio
import os
import sys
import time
from pathlib import Path

PIN = "887a53cf6914ae5f6f0e1d228c464aba143d20b149c1f01c90042405b8041e2c"


def restrict(qa):
    # Dedicated process. Never claim or modify the original run.
    qa.ROOT = qa.ROOT.with_name("cv13-luna-q1-only")
    qa.MESSAGES = qa.MESSAGES[:1]
    qa.BUDGET = 2439

    class QuestionOne(qa.Run):
        def reserve(self, db, i, body):
            qa.require(i in (0, 1) and qa.policy() == PIN)
            super().reserve(db, i, body)

    return QuestionOne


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
        return "Đã hoàn tất câu 1 và khóa phiên."

    dialog(submit).mainloop()


def dialog(submit):
    import tkinter as tk
    from concurrent.futures import ThreadPoolExecutor
    from tkinter import ttk

    root = tk.Tk()
    root.title("ChatGiHiHi • CV13 QA • Câu 1")
    panel = ttk.Frame(root, padding=22, name="panel")
    panel.pack(fill="both", expand=True)
    ttk.Label(panel, text="Chỉ chạy câu 1", font=("Segoe UI", 15, "bold")).pack(
        anchor="w"
    )
    ttk.Label(
        panel, text="Tối đa 1 lần đếm token và 1 lần sinh kết quả. Không thử lại."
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
        status.configure(text="Đang chạy câu 1…")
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
