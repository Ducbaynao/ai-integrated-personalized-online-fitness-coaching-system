def dialog(submit, option, mode):
    import tkinter as tk
    from concurrent.futures import ThreadPoolExecutor
    from tkinter import ttk

    root = tk.Tk()
    root.title("ChatGiHiHi • CV13 QA • M4.2E")
    panel = ttk.Frame(root, padding=22, name="panel")
    panel.pack(fill="both", expand=True)
    ttk.Label(
        panel, text=f"M4.2E {option} · {mode}", font=("Segoe UI", 15, "bold")
    ).pack(anchor="w")
    ttk.Label(
        panel,
        text=f"Tối đa {19 if option == 'A' else 20} cặp đếm và sinh. Không thử lại.",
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
        status.configure(text="Đang chạy M4.2E…")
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
