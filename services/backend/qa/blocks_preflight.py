"""Operator offline preflight. Run from repo with AI test interpreter, -B."""
import os,sys,shutil,sqlite3,zipfile
from pathlib import Path
import runtime as q

if not __debug__ or len(sys.argv)!=3:
    raise SystemExit("need manifest SHA256 and completed integration run")
sys.addaudithook(lambda event,args: local(event,args))
def local(event,args):
    if event in ("socket.connect","socket.getaddrinfo"):
        host=args[1][0] if event=="socket.connect" else args[0]
        if host not in ("127.0.0.1","::1","localhost"):raise PermissionError("loopback")
os.environ.clear()
os.environ.update(q.env)
os.chdir(q.root)
sys.path.insert(0,str(q.ai))
from app.qa.plan_pilot import MAN, Pilot, check, manifest, Denied, sha

pin=check(sys.argv[1])
m=manifest()
assert sys.argv[2].startswith("ia-run-") and Path(sys.argv[2]).name==sys.argv[2]
db=(q.target/sys.argv[2]/"plan-c.db").resolve()
with sqlite3.connect(db.as_uri()+"?mode=ro",uri=True) as source:
    assert source.execute("select count(*) from calls where request=? and stage='done'",(m["generation"],)).fetchone()==(1,)
jar=q.target/("chat-qa-"+m["jar"][:12]+".jar")
with zipfile.ZipFile(jar) as z:
    for name in ("QaJobs","QaBlocks","QaPreview","QaPlans","QaMain"):
        assert any(x.endswith("/"+name+".class") for x in z.namelist())
for digest,approval in [(pin,None),(pin,"APPROVE M43D "+pin),("0"*64,None)]:
    try: Pilot(q.root/"blocked.db",digest,approval=approval)
    except Denied:pass
    else:raise AssertionError("grant bypass")
assert not (q.root/"blocked.db").exists()
shutil.copytree(q.ai/"app",q.root/"app",ignore=shutil.ignore_patterns("__pycache__",".env*"))
try:
    q.start("fake")
    client=Pilot(q.root/"preflight.db",pin,port=q.fake)
    result=client.run()
    assert result["source"]=="LOOPBACK" and len(result["result"]["days"])==4 and not client.remaining
    with client.ledger.transaction(True) as (conn,_,_):
        assert conn.execute("select sealed from session").fetchone()==(1,)
        assert conn.execute("select request,stage,reserved from calls").fetchall()==[(m["generation"],"done",3248000)]
    print(q.root.name,sha(MAN),"loopback only, 1 count + 1 generation, sealed PASS")
finally:
    q.stop("fake")
