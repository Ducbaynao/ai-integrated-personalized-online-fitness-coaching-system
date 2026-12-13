"""Owns only the children and random container started here. No credentials written."""

import base64, hashlib, hmac, http.client, json, os, secrets, shutil, socket, subprocess, sys, tempfile, time, uuid
from pathlib import Path

base = Path(__file__).resolve().parents[1]
ai = base.parent / "ai-service"
target = base / "target"
root = target / ("ia-run-" + secrets.token_hex(5))
root.mkdir()
env = {
    k: v
    for k, v in os.environ.items()
    if k.upper()
    in (
        "PATH",
        "SYSTEMROOT",
        "WINDIR",
        "TEMP",
        "TMP",
        "JAVA_HOME",
        "COMSPEC",
        "USERPROFILE",
        "LOCALAPPDATA",
    )
}
env.update(CHAT_QA="synthetic", PYTHONUTF8="1")


def uid():
    return str(uuid.uuid4())


pw, nonce, jwt, key = [secrets.token_hex(32) for _ in range(4)]
owner, other, trainer = uid(), uid(), uid()


def free(port):
    with socket.socket() as s:
        try:
            s.bind(("127.0.0.1", port))
        except OSError:
            s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


# A second isolated mobile QA run must never stop or claim an existing operator's ports.
offset=100 if "--integration" in sys.argv else 0
if "--wifi" in sys.argv and any(free(port)!=port for port in (18080,18081,18083,18091)):
    offset=200
blocks="--blocks" in sys.argv
if blocks:
    offset=400 if "--integration" in sys.argv else 300
    env["QA_BLOCKS"]="OFFLINE"
    tasks=os.environ.get("QA_OFFLINE_TASKS","semantic,workout,meals,wording")
    if not set(tasks.split(",")).issubset({"semantic","workout","meals","wording","none"}):
        raise RuntimeError("invalid task")
    env["QA_TASKS"]=tasks
api = free(18080+offset)
worker = free(18081+offset)
secondary = free(18082+offset)
fake=free(18083+offset)
worker2=free(18084+offset)
env["AI_TEST_MODE"]="true"
assert api != worker


def docker(*args, data=None):
    r = subprocess.run(
        ["docker", *args],
        input=data,
        text=True,
        capture_output=True,
        encoding="utf8",
        env=dict(os.environ, POSTGRES_PASSWORD=pw),
    )
    if r.returncode:
        raise RuntimeError(
            "docker " + args[0] + " failed " + r.stderr[:120].replace(pw, "***")
        )
    return r.stdout.strip()


def sql(s):
    return docker(
        "exec",
        "-i",
        cid,
        "psql",
        "-X",
        "-qAt",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "qa_owner",
        "-d",
        "chat_qa",
        data="set search_path to fitness,public;\n" + s,
    )


def token(actor,ttl=600):
    def encode(x):
        return base64.urlsafe_b64encode(x).rstrip(b"=")

    now = int(time.time())
    payload = dict(
        iss="fitness-coaching-backend",
        iat=now,
        exp=now + ttl,
        sub=actor,
        email=actor + "@fit.local",
        roles=["TRAINER" if actor == trainer else "STUDENT"],
    )
    msg = encode(b'{"alg":"HS256"}') + b"." + encode(json.dumps(payload).encode())
    return (msg + b"." + encode(hmac.digest(jwt.encode(), msg, "sha256"))).decode()


def request(port, path, data=None, headers=None):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=12)
    try:
        c.request(
            "POST" if data is not None else "GET",
            path,
            json.dumps(data).encode() if data is not None else None,
            {"Content-Type": "application/json", **(headers or {})},
        )
        r = c.getresponse()
        return r.status, json.loads(r.read() or "{}")
    finally:
        c.close()


def post(path, data, user=owner):
    code, obj = request(
        api,
        "/api/v1/ai/conversations" + path,
        data,
        {"Authorization": "Bearer " + token(user)},
    )
    if code not in (200, 201):
        raise RuntimeError("API " + str(code) + " " + str(obj.get("reasonCode")))
    return obj


def chat(user=owner):
    return str(
        uuid.UUID(
            post("", dict(actorRole="STUDENT", subjectId=user, title="QA"), user)[
                "conversationId"
            ]
        )
    )


def turn(chat, text, op=None, user=owner):
    return post(
        "/" + chat + "/turns", dict(message=text, operationKey=op or uid()), user
    )


children = {}


def stop(kind):
    p = children.pop(kind, None)
    if p and p.poll() is None:
        if kind.startswith("spring"):
            p.stdin.close()
        else:
            p.terminate()
        try:
            p.wait(15)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def start(kind,session="synthetic"):
    stop(kind)
    java = kind.startswith("spring")
    port = api if kind == "spring" else secondary
    ai_port=fake if kind=="fake" else worker2 if kind=="ai2" else worker
    args = (
        ["java", "-jar", "agent.jar"]
        if java
        else [
            str(ai / ".venv/Scripts/python.exe"),
            "-s",
            "-m",
            "app.qa.fake" if kind=="fake" else "app.standalone_qa",
            str(ai_port),str(fake),session,
        ]
    )
    p = subprocess.Popen(
        args,
        cwd=root,
        env={k:v for k,v in env.items() if not java or k!="AI_TEST_MODE"},
        stdin=subprocess.PIPE,
        stdout=(root / (kind + ".log")).open("ab"),
        stderr=subprocess.STDOUT,
    )
    children[kind] = p
    p.stdin.write(
        (
            "\n".join(
                [dbport, str(port), str(worker2 if kind=="spring2" else worker), pw, nonce, jwt, key] if java else [key]
            )
            + "\n"
        ).encode()
    )
    p.stdin.flush()
    for _ in range(220):
        if p.poll() is not None:
            raise RuntimeError(kind + " exited")
        try:
            code, info = request(
                port if java else ai_port, "/actuator/health" if java else "/health"
            )
            if code == 200 and (
                info.get("status") == "UP" if java else info.get("mode") == "synthetic"
            ):
                print(kind, "ready", p.pid, flush=True)
                return
        except (OSError, ValueError):
            pass
        time.sleep(0.5)
    raise RuntimeError(kind + " health")


def provision():
    sql("""create table public.qa_actor(id uuid primary key,enabled boolean default true,allergies text default '');
 create table public.qa_preview(chat uuid primary key, actor uuid,version int,body text);""")
    for u, name, role in [
        (owner, "Student A", "STUDENT"),
        (other, "Student B", "STUDENT"),
        (trainer, "Trainer QA", "TRAINER"),
    ]:
        sql(f"""insert into fitness.users(id,email,password_hash,display_name,status,preferred_locale,timezone,created_at,updated_at)
 values('{u}','{u}@fit.local',gen_random_uuid()::text,'{name}','ACTIVE','vi-VN','Asia/Ho_Chi_Minh',now(),now());
 insert into fitness.user_roles(user_id,role_id,assigned_by,assigned_at) select '{u}',id,'{u}',now() from fitness.roles where code='{role}';
 insert into public.qa_actor(id,enabled) values('{u}',true);""")
        if role == "STUDENT":
            sql(
                f"insert into student_profiles(user_id,created_at,updated_at) values('{u}',now(),now())"
            )
        else:
            sql(
                f"insert into trainer_profiles(user_id,verification_status,is_accepting_students,created_at,updated_at) values('{u}','VERIFIED',true,now(),now())"
            )


def seed(c):
    for i, (title, length) in enumerate(
        [("Giảm cân", 14), ("Giảm cân", 28), ("Tăng cơ", 21)]
    ):
        draft = uid()
        days = {}
        for date, ids in [
            ("2026-12-14", ["s3", "s24"]),
            ("2026-12-15", []),
            ("2026-12-16", ["s77"]),
            ("2026-12-17", []),
        ]:
            days[date] = dict(
                exercises=[
                    dict(sessionId=s, itemId=uid(), order=j, name="Squat")
                    for j, s in enumerate(ids)
                ],
                meals=[],
            )
        days["2026-12-17"]["meals"] = [
            dict(
                itemId=uid(),
                order=j,
                name=name,
                items=[
                    dict(itemId=uid(), order=k, name=f)
                    for k, f in enumerate(["Thịt gà", "Cơm"])
                ],
            )
            for j, name in enumerate(["Bữa trưa", "Bữa tối"])
        ]
        payload = json.dumps(
            dict(
                title=title,
                durationDays=length,
                frequency=4 if i == 0 else 3,
                location="HOME" if i == 0 else "GYM",
                days=days,
            )
        )
        sql(f"""insert into ai_workflow_drafts(id,conversation_id,actor_id,actor_role,subject_id,coaching_mode,workflow_type,status,created_at)
 values('{draft}','{c}','{owner}','STUDENT','{owner}','SELF_DIRECTED','PLAN_RANGE_CREATE','DRAFT_READY',now()-interval '{i} days');
 insert into ai_workflow_draft_revisions(draft_id,revision,payload_json,created_by_actor_id) values('{draft}',1,'{payload}','{owner}')""")


def run():
    global cid, dbport
    jar = Path(sys.argv[1]).resolve()
    assert (
        jar.name
        == "chat-qa-" + hashlib.sha256(jar.read_bytes()).hexdigest()[:12] + ".jar"
    )
    shutil.copy(jar, root / "agent.jar")
    shutil.copytree(
        ai / "app",
        root / "app",
        ignore=shutil.ignore_patterns("__pycache__", ".env*", "evaluation"),
    )
    (root/"app/evaluation").mkdir(exist_ok=True)
    shutil.copy(ai/"app/evaluation/safe_diagnostics.py",root/"app/evaluation")
    print(root.name, jar.name, api, worker, flush=True)
    cid = docker(
        "run",
        "--pull=never",
        "--rm",
        "-d",
        "-p",
        "127.0.0.1::5432",
        "-e",
        "POSTGRES_DB=chat_qa",
        "-e",
        "POSTGRES_USER=qa_owner",
        "-e",
        "POSTGRES_PASSWORD",
        "pgvector/pgvector:pg18",
    )
    try:
        dbport = docker("port", cid, "5432/tcp").split(":")[-1]
        for _ in range(70):
            try:
                if sql("select 1") == "1":
                    break
            except RuntimeError:
                pass
            time.sleep(0.4)
        sql(
            f"create table public.synthetic_marker(nonce text);insert into public.synthetic_marker values('{nonce}')"
        )
        if blocks:
            if sql("select nonce from public.synthetic_marker where current_database()='chat_qa'")!=nonce:
                raise RuntimeError("QA only")
            sql("""create table public.qa_job(
              id uuid primary key,actor uuid not null,chat uuid not null,sid uuid not null,op text not null,
              checksum text not null,version integer not null,state text not null,reason text,progress int default 0,
              blocks jsonb not null default '[]',published boolean not null default false,diagnostics text default '',answer text,created timestamptz default clock_timestamp(),unique(actor,chat,op));
              create unique index qa_job_active on public.qa_job(chat) where state in ('RUNNING','QUEUED');""")
        start("fake")
        start("ai")
        start("spring")
        provision()
        sql((Path(__file__).parent/"epochs.sql").read_text())
        if "--integration" in sys.argv:
            from integration import exercise
            exercise(sys.modules[__name__])
        elif "--races" in sys.argv:
            from races import races

            races(sys.modules[__name__])
        elif "--serve" in sys.argv:
            import queue, threading

            lines = queue.Queue()

            def console():
                for line in sys.stdin:
                    lines.put(line.strip())
                lines.put("STOP")

            active = chat()
            seed(active)
            (root / "serving").touch()
            print("Synthetic session ready. NEW / STOP", flush=True)
            threading.Thread(target=console, daemon=True).start()
            while not (root / "stop.request").exists():
                try:
                    line = lines.get(timeout=0.3)
                except queue.Empty:
                    continue
                if line == "STOP":
                    break
                if line == "NEW":
                    active = chat()
                    seed(active)
                elif line:
                    print(turn(active, line)["assistantMessage"], flush=True)
            (root / "serving").rename(root / "finished")
        else:
            from smoke import smoke

            smoke(sys.modules[__name__])
    finally:
        stop("spring2")
        stop("spring")
        stop("ai2")
        stop("ai")
        try:
            if "fake" in children and children["fake"].poll() is None:
                request(fake,"/control/stop",{},{"X-Internal-Service-Key":key})
        finally:
            stop("fake")
            docker("stop", cid)
        print("QA stopped", flush=True)


if __name__ == "__main__":
    run()
