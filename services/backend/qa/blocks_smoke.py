"""Fresh synthetic PostgreSQL; exercise provider tasks via HTTP, including real Mobile adapters."""
import json
import subprocess
import time
from pathlib import Path

from runtime_ic import issue

ONE = "Tạo cho tôi giáo án tăng cơ trong 5 tuần, bắt đầu từ tuần sau, mỗi tuần 4 buổi, mỗi buổi 90 phút, tôi tập ở nhà, có đôi tạ 5kg và bận thứ tư."


def exercise(q):
    assert q.api==18480 and q.sql("select nonce from public.synthetic_marker")==q.nonce
    token=issue(q.owner)
    def api(path,data=None,key=token,code=200):
        status,value=q.request(q.api,"/api/v1/ai/qa-plans/"+path,data,{"Authorization":"Bearer "+key})
        assert status==code,(status,code)
        return value
    def send(chat,text,wait=True):
        path=chat+"/jobs"
        payload=dict(message=text,turnId=q.uid(),operationKey=q.uid(),version=api(path)["version"])
        start=time.monotonic()
        job=api(path,payload)
        assert time.monotonic()-start<5
        assert api(path,payload)["id"]==job["id"]
        if not wait:return job
        deadline=time.monotonic()+110
        while job["state"] in ("QUEUED","RUNNING"):
            assert time.monotonic()<deadline
            time.sleep(.15)
            job=api(path+"/"+job["id"])
        print(job["state"],job["reason"],job["diagnostics"],flush=True)
        assert job["state"]=="DONE"
        return api(chat)
    ib=q.chat()
    fields=send(ib,"Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.")
    assert fields["domain"]=="WORKOUT" and fields["length"]==35
    assert fields["frequency"]==3 and fields["location"]=="nhà" and fields["phase"]=="COLLECTING"
    assert "wording:LOOPBACK" in api(ib+"/jobs")["diagnostics"]
    fields=send(ib,"Bắt đầu từ tuần sau.")
    assert fields["domain"]=="WORKOUT" and fields["frequency"]==3
    print("IB01 PASS",flush=True)
    c=q.chat()
    assert send(c,ONE)["phase"]=="AWAITING_CONFIRMATION"
    plan=send(c,"Xếp lịch đi")
    assert len(plan["days"])==35
    days=sorted(plan["days"])
    assert sum(bool(d["exercises"]) for d in plan["days"].values())==20
    from datetime import date
    assert not any(plan["days"][k]["exercises"] for k in days if date.fromisoformat(k).weekday()==2)
    edit=send(c,"Tuần hai tôi đi công tác, không tạ, tối đa 45 phút.")
    assert edit["revision"]==2
    for i,k in enumerate(days):
        d=edit["days"][k]
        if i not in range(7,14):assert d==plan["days"][k]
        elif d["exercises"]:assert "45 phút" in d["title"] and all(not e["load"] for e in d["exercises"])
    print("35 days / travel PASS",flush=True)
    for prompt,n,training,food in [
        ("Tạo lịch tập tăng cơ 7 ngày từ tuần sau, tập ở nhà 4 buổi mỗi tuần, mỗi buổi 45 phút, không có tạ.",7,4,0),
        ("Tạo thực đơn chay 7 ngày tới.",7,0,21),
        ("Tạo giáo án giảm cân gồm lịch tập và thực đơn trong 2 tuần, từ tuần sau, 4 buổi mỗi tuần, mỗi buổi 45 phút, tập ở nhà không có tạ.",14,8,42)]:
        chat=q.chat()
        assert send(chat,prompt)["phase"]=="AWAITING_CONFIRMATION"
        out=send(chat,"Đồng ý")
        assert len(out["days"])==n
        assert sum(bool(d["exercises"]) for d in out["days"].values())==training
        assert sum(len(d["meals"]) for d in out["days"].values())==food
        assert all(not e["load"] for d in out["days"].values() for e in d["exercises"])
        if not training:assert "Thịt gà" not in json.dumps(out,ensure_ascii=False)
        print(n,training,food,"PASS",flush=True)
    ticket=json.dumps(dict(actor=q.owner,bearer=token,expires=int(time.time()+500)*1000))
    subprocess.run(["node",str(Path(__file__).resolve().with_name("mobile_plans.cjs")),"--blocks"],
        cwd=q.base.parents[1]/"apps/mobile",env=q.env,input=ticket.encode(),check=True,timeout=85)
    def scenario(name):
        assert q.request(q.fake,"/control/"+name,{},{"X-Internal-Service-Key":q.key})[0]==200
    import sqlite3
    def status():
        with sqlite3.connect((q.root/"plan-c.db").resolve().as_uri()+"?mode=ro",uri=True) as db:
            return db.execute("select count(*),sum(stage='generation'),sum(stage='done') from calls").fetchone()
    def until(condition):
        end=time.monotonic()+22
        while not condition():
            assert time.monotonic()<end
            time.sleep(.15)
    api(c,key=issue(q.other),code=404)
    vegan=send(q.chat(),"Tạo thực đơn ăn thuần thực vật cho chín ngày tới.")
    assert vegan["vegetarian"] and vegan["length"]==9
    restricted=send(q.chat(),"Tạo thực đơn 7 ngày tới, không ăn chuối.")
    assert restricted["unsafe"] and not restricted.get("id")
    print("ownership, evidence and exclusion PASS",flush=True)
    slow=q.chat()
    before=send(slow,"Tạo thực đơn chay 14 ngày tới.")
    assert before["phase"]=="AWAITING_CONFIRMATION"
    scenario("slow")
    start=time.monotonic()
    done=send(slow,"Đồng ý")
    assert time.monotonic()-start>15 and len(done["days"])==14
    print("slow >15s PASS",flush=True)
    scenario("default")
    blocked=q.chat()
    prior=send(blocked,"Tạo thực đơn chay 7 ngày tới.")
    scenario("slow")
    total=status()[0]
    op=send(blocked,"Đồng ý",False)
    path=blocked+"/jobs/"+op["id"]
    api(blocked+"/jobs",dict(message="Đồng ý",turnId=q.uid(),operationKey=q.uid(),version=op["version"]),code=409)
    until(lambda:status()[1]==1)
    assert api(path+"/cancel",{})["state"]=="CANCELLED"
    until(lambda:status()[1]==0)
    assert status()==(total+1,0,total+1)
    assert api(path)["state"]=="CANCELLED"
    assert api(blocked)==prior
    short=issue(q.owner)
    op=api(blocked+"/jobs",dict(message="Đồng ý",turnId=q.uid(),operationKey=q.uid(),version=api(path)["version"]),key=short)
    until(lambda:status()[1]==1)
    assert q.request(q.api,"/qa/session/logout",{},{"Authorization":"Bearer "+short})[0]==204
    path=blocked+"/jobs/"+op["id"]
    until(lambda:api(path)["state"]=="FAILED")
    assert api(blocked)==prior and status()==(total+2,0,total+2)
    print("revoked during generation / usage PASS",flush=True)
    scenario("default")
    q.start("spring")
    assert api(blocked)==prior and api(slow)==done
    assert status()[0]==total+2
    print("job restart no redispatch PASS",flush=True)
    print("cancel / two clients PASS",flush=True)
    scenario("missing")
    op=send(blocked,"Đồng ý",False)
    path=blocked+"/jobs/"+op["id"]
    end=time.monotonic()+20
    while api(path)["state"] in ("QUEUED","RUNNING"):
        assert time.monotonic()<end
        time.sleep(.2)
    assert api(path)["state"]=="FAILED" and api(blocked)==prior
    assert api(path)["reason"]=="PROVIDER_422" and status()[0]==total+3
    print("BLOCKS PASS",flush=True)
