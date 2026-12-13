"""USB and Wi-Fi QA operator. No tokens in files, logs, adb or process arguments."""
import hashlib
import json
import subprocess
import sys
import time
import tkinter as tk
from tkinter import messagebox
import queue
from wifi_bridge import Bridge

import runtime as q
import runtime_ic as sessions
import integration
import plans_smoke
import usb_metro

digest = "b90f7b55dffdc41269e14dc11c65f8292094c4c14a4a9fdbb11054a08068212b"
if q.blocks:
    sys.argv.remove("--blocks")
    digest = (q.base/"qa"/"blocks.sha256").read_text().strip()
jar = q.target / ("chat-qa-" + digest[:12] + ".jar")
mobile = q.base.parents[1] / "apps/mobile"
smoke = "--smoke" in sys.argv
wifi = Bridge(sys.argv[2], q.offset) if sys.argv[1:2] == ["--wifi"] else None


def matrix(token, expires):
    payload = "CHATQA1:" + json.dumps(dict(actor=q.owner, expires=expires, bearer=token))
    return qr(payload)


def qr(payload):
    js = """const m=require('qrcode').create(require('fs').readFileSync(0,'utf8'),
        {errorCorrectionLevel:'L'}).modules;
        process.stdout.write(JSON.stringify([m.size,Array.from(m.data)]))"""
    return json.loads(subprocess.run(["node", "-e", js], input=payload.encode(),
        cwd=mobile, env=q.env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True).stdout)


def call(token, path="/qa/session", data=None):
    return q.request(q.api, path, data, {"Authorization": "Bearer " + token})


def panel():
    window = tk.Tk()
    window.title("ChatGiHiHi M4.3C · Offline Wi-Fi" if q.blocks else "ChatGiHiHi M4.3B · Wi-Fi" if wifi else "ChatGiHiHi QA · USB")
    canvas = tk.Canvas(window, width=530, height=530, bg="white")
    canvas.pack()
    label = tk.StringVar(value="Chỉ quét bằng ứng dụng QA. Không chia sẻ mã.")
    tk.Label(window, textvariable=label).pack()
    pending = None

    def draw(n, cells):
        canvas.delete("all")
        step = 530 // (n + 8)
        origin = (530 - n * step) // 2
        for i, on in enumerate(cells):
            if on:
                x, y = origin + i % n * step, origin + i // n * step
                canvas.create_rectangle(x, y, x + step, y + step, fill="black", width=0)
    def issue():
        nonlocal pending
        if pending:
            window.after_cancel(pending)
        canvas.delete("all")
        end = int(time.time()) + 600
        token = sessions.issue(q.owner)
        draw(*matrix(token, end * 1000))
        pending = window.after(60000, canvas.delete, "all")
        label.set("Mã ẩn sau 60 giây · Phiên tối đa 10 phút")
        def revoke():
            if call(token, "/qa/session/logout", {})[0] in (204, 401):
                button.destroy()
                canvas.delete("all")
        button = tk.Button(window, text="Thu hồi phiên " + str(len(window.winfo_children())-3)
                           + time.strftime(" · hết hạn %H:%M:%S", time.localtime(end)), command=revoke)
        button.pack()
        window.after(601000, button.destroy)

    issue_button = tk.Button(window, text="Cấp phiên QA", command=issue)
    issue_button.pack()
    if wifi:
        url = f"exp://{wifi.host}:{wifi.metro}"
        issue_button.config(state="disabled")

        def show_expo():
            nonlocal pending
            if pending:
                window.after_cancel(pending)
                pending = None
            draw(*qr(url))
            label.set("1. Mở Expo Go → Scan QR code   ·   " + url)

        def check_phone():
            try:
                peer = wifi.pending.get_nowait()
            except queue.Empty:
                window.after(200, check_phone)
                return
            allow = messagebox.askyesno("Kết nối điện thoại", f"Cho phép {peer} truy cập QA?\nChỉ đồng ý nếu bạn vừa quét mã trong Expo Go.", parent=window)
            wifi.decide(peer, allow)
            if allow:
                issue_button.config(state="normal")
                label.set("2. Khi thấy ChatGiHiHi · QA, bấm Cấp phiên QA rồi quét mã trong app.")
            else:
                window.after(200, check_phone)

        tk.Button(window, text="Hiện mã Expo Go", command=show_expo).pack()
        show_expo()
        check_phone()
        print("Expo Go QR ready", url, flush=True)
    tk.Button(window, text="Ẩn mã", command=lambda: canvas.delete("all")).pack()
    window.mainloop()


def operate(runtime):
    assert hashlib.sha256((q.root / "agent.jar").read_bytes()).hexdigest() == digest
    print("Running SHA256", digest, flush=True)
    plans_smoke.seed(q)
    if q.blocks:
        q.sql("""insert into fitness.exercises(code,name) values
        ('QA43_8','Chùng chân tại chỗ'),('QA43_9_DB','Nâng tạ sang hai bên')""")
        if "--integration" in original_args:
            import blocks_smoke
            return blocks_smoke.exercise(q)
    if "--integration" in original_args:
        return plans_smoke.exercise(q)
    for title in (("QA · Chọn giáo án",) if smoke else ()):
        c = q.post("", dict(actorRole="STUDENT", title=title))["conversationId"]
        q.seed(c)
    if not smoke:
        with usb_metro.metro(mobile, wifi.host if wifi else None), (wifi.running() if wifi else usb_metro.usb()):
            panel()
        return
    with usb_metro.metro(mobile, wifi.host if wifi else None):
        if wifi:
            assert qr(f"exp://{wifi.host}:{wifi.metro}")[0] > 0
    base = "/api/v1/ai/conversations"
    a, b = sessions.issue(q.owner), sessions.issue(q.owner)
    assert matrix(a, (int(time.time())+600)*1000)[0] > 0
    assert q.request(q.api, "/qa/session")[0] == 401
    assert call(a)[0] == 204
    assert call(a, "/qa/session/logout", {})[0] == 204
    assert call(a)[0] == 401 and call(b)[0] == 204
    status, page = call(b, base+"?limit=20")
    assert status == 200 and c in json.dumps(page)
    print("QR, session, logout, seeded history PASS", flush=True)
    q.start("ai")
    tid = q.uid()
    cmd=dict(turnId=tid, operationKey=q.uid(), message="Đổi buổi 2 sang 6h.")
    if q.blocks:
        jobs="/api/v1/ai/qa-plans/"+c+"/jobs"
        status,job=call(b,jobs,dict(cmd,version=0))
        end=time.monotonic()+18
        while job.get("state") in ("QUEUED","RUNNING"):
            assert time.monotonic()<end
            time.sleep(.2)
            status,job=call(b,jobs+"/"+tid)
        assert job.get("state")=="DONE",job.get("reason")
        turn=job["answer"]
    else:
        status,turn=call(b,base+"/"+c+"/turns",cmd)
    assert status == 200 and turn.get("assistantMessage"), status
    assert turn["resultType"] in ("INFORMATION","CLARIFICATION_REQUIRED","PROPOSAL_DRAFT")
    assert turn["userMessage"] == "Đổi buổi 2 sang 6h."
    assert call(sessions.issue(q.other),base+"/"+c)[0] in (403, 404)
    status, detail = call(b, base+"/"+c+"?limit=20")
    assert status == 200 and tid in json.dumps(detail)
    print("FastAPI restart + mobile payload + history PASS", turn["resultType"], turn["status"])


original_args=sys.argv.copy()
if __name__ == "__main__":
    if not __debug__ or sys.argv[1:]!=["--integration"] and (sys.argv[3 if wifi else 1:] not in ([], ["--smoke"]) or (q.api,q.worker,q.fake)!=tuple(port+q.offset for port in (18080,18081,18083))):
        raise SystemExit("Invalid QA configuration")
    if hashlib.sha256(jar.read_bytes()).hexdigest() != digest:
        raise SystemExit("Artifact mismatch")
    # Docker Postgres starts a socket-only initialization server before the
    # persistent TCP server. Only accept the latter for the bootstrap probe.
    sql = q.sql
    def ready_sql(statement):
        if statement == "select 1":
            return sql("select 1 where current_setting('listen_addresses') <> ''")
        return sql(statement)

    q.sql = ready_sql
    q.provision, q.token = sessions.provision, sessions.token
    integration.exercise = operate
    sys.argv = [__file__, str(jar), "--integration"]
    q.run()
