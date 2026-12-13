"""Local presentation adapter for the two prompts in the pinned I-C CLI."""

import hashlib
import sys
import tkinter as tk
from pathlib import Path
from tkinter import ttk
from unittest.mock import patch

PIN = "7ea4dcf25962f7c0c83b39b5d54941905a19d4e5c76d6411ac53f88ec88f49c2"
RUNNER = "6c57e7f90c9c9dfe9efadd81bb0ba81cf8e31bcefe399cb26671a1043c0668ac"
APPROVAL = "APPROVE cv13-m42ic " + PIN


def prompt(secret, test=None):
    win = tk.Tk()
    win.title("ChatGiHiHi · cv13-m42ic" if not test else "Offline test")
    win.attributes("-topmost", True)
    frame = ttk.Frame(win, padding=22)
    frame.pack(fill="both", expand=True)
    title = "2/2  Nhập khóa dự án QA" if secret else "1/2  Xác nhận phiên cv13-m42ic"
    ttk.Label(frame, text=title, font=("Segoe UI", 14, "bold")).pack(anchor="w")
    ttk.Label(frame, text="GPT-6 Luna · 20 câu · tối đa 0,065 USD · không thử lại").pack(
        anchor="w", pady=8
    )
    hint = (
        "Chỉ dùng khóa QA mới. Nhấn Ctrl + V rồi kiểm tra có dấu ••••."
        if secret
        else "Dán nguyên dòng APPROVE từ chat. Không nhập khóa ở bước này."
    )
    ttk.Label(frame, text=hint).pack(anchor="w")
    entry = ttk.Entry(frame, show="•" if secret else "", width=92, exportselection=False)
    entry.pack(fill="x", pady=12)
    result = []

    def finish():
        value = entry.get()
        if not secret and value != APPROVAL:
            win.quit()
            return
        if secret and (
            not value.startswith("sk-proj-")
            or not value.isascii()
            or not value.isprintable()
            or any(c.isspace() for c in value)
        ):
            win.quit()
            return
        result.append(value)
        win.quit()

    def paste(event):
        try:
            value = test[0] if test else entry.clipboard_get()
        except tk.TclError:
            win.quit()
            return "break"
        entry.delete(0, "end")
        if not secret and value != APPROVAL:
            win.quit()
            return "break"
        entry.insert(0, value)
        return "break"

    entry.bind("<Control-v>", paste)
    entry.bind("<Control-V>", paste)
    entry.bind("<<Paste>>", paste)
    if secret:
        for action in ("<<Copy>>", "<<Cut>>", "<Control-c>", "<Control-x>"):
            entry.bind(action, lambda event: "break")
    win.protocol("WM_DELETE_WINDOW", win.quit)
    win.bind("<Escape>", lambda event: win.quit())
    ttk.Button(frame, text="Hủy", command=win.quit).pack(side="left")
    confirm = ttk.Button(frame, text="Xác nhận", command=finish)
    confirm.pack(side="right")
    win.after(50, entry.focus_force)
    if test:

        def simulate():
            entry.event_generate("<Control-v>")
            if entry.cget("show") != ("•" if secret else ""):
                win.quit()
            elif test[1]:
                confirm.invoke()
            else:
                win.quit()

        win.after(180, simulate)
        win.after(2000, win.quit)
    try:
        win.mainloop()
    finally:
        entry.delete(0, "end")
        win.destroy()
    if not result:
        raise SystemExit("Đã hủy hoặc dữ liệu nhập không hợp lệ. Dừng trước khi gửi.")
    return result.pop()


def test_dialog():
    fake = "sk-proj-" + "SYNTHETIC" * 10
    assert prompt(False, (APPROVAL, True)) == APPROVAL
    assert prompt(True, (fake, True)) == fake
    try:
        prompt(False, (fake, True))
    except SystemExit:
        pass
    else:
        raise AssertionError("Unexpected input in approval field")
    for case in [(fake, False), ("invalid", True)]:
        try:
            prompt(True, case)
        except SystemExit:
            continue
        raise AssertionError("Expected cancellation")
    print("Offline dialog PASS: approval, masked Ctrl+V, confirm, cancel, invalid")


def launch():
    if hashlib.sha256(Path("app/qa/runner_ic.py").read_bytes()).hexdigest() != RUNNER:
        raise SystemExit("Runner drift")
    from app.qa import runner_ic

    def approve(message):
        if not message.startswith("Type APPROVE cv13-m42ic"):
            raise SystemExit("Unexpected prompt")
        return prompt(False)

    def get_key(message):
        if message != "Fresh isolated QA project only: ":
            raise SystemExit("Unexpected prompt")
        return prompt(True)

    with (
        patch.object(runner_ic, "input", approve, create=True),
        patch.object(runner_ic.getpass, "getpass", get_key),
        patch.object(sys, "argv", ["runner_ic", "live", PIN]),
    ):
        runner_ic.main()


if __name__ == "__main__":
    if sys.argv[1:] == ["--test"]:
        test_dialog()
    elif sys.argv[1:] == ["--operator"]:
        launch()
    else:
        raise SystemExit("Select --test or --operator")
