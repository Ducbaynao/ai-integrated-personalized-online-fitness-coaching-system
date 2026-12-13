"""Offline M4.3B fixtures. Run exclusively inside the disposable marked QA database."""
from datetime import date,timedelta
import json
import http.client


def seed(q):
    assert q.sql("select nonce from public.synthetic_marker")==q.nonce
    q.sql("""insert into fitness.exercises(code,name) values
    ('QA43_1','Squat không tạ'),('QA43_2','Chống đẩy gối'),
    ('QA43_3','Nâng hông'),('QA43_4','Bird dog'),('QA43_5','Nhón bắp chân'),
    ('QA43_6_DB','Cuốn tạ đơn'),('QA43_7_DB','Đẩy tạ đơn nằm sàn')""")


def exercise(q):
    from runtime_ic import issue
    base="/api/v1/ai/qa-plans/"
    planner="/api/v1/planner/"
    def api(path,data=None,token=None,expected=200):
        code,obj=q.request(q.api,path,data,{"Authorization":"Bearer "+(token or q.token(q.owner))})
        assert code==expected,(code,path,obj.get("message","")[:130] if isinstance(obj,dict) else "")
        return obj
    def say(c,text):
        turn=q.turn(c,text)
        print(text,turn.get("assistantMessage"),flush=True)
        return api(base+c)
    def check(p,n=20):
        assert p["phase"]=="DRAFT_READY",p["phase"]
        assert len(p["days"])==35
        sessions=[date.fromisoformat(k) for k,d in p["days"].items() if d["exercises"]]
        assert len(sessions)==n and all(d.weekday()!=2 for d in sessions)
        assert p["kg"]==5 and p["minutes"]==90
        for i in range(5):
            assert sum((d-date.fromisoformat(p["start"])).days//7==i for d in sessions)==n//5
    msgs=["Tôi muốn tăng cơ trong 5 tuần, tập ở nhà 3 buổi mỗi tuần.","Bắt đầu từ tuần sau.",
        "Tôi có đôi tạ 5kg.","Đổi thành 4 buổi mỗi tuần.","Tôi không tập được thứ 4.","Mỗi buổi 90p."]
    one="Tạo cho tôi giáo án tăng cơ trong 5 tuần, bắt đầu từ tuần sau, mỗi tuần 4 buổi, mỗi buổi 90 phút, tôi tập ở nhà, có đôi tạ 5kg và bận thứ tư."
    c=q.chat()
    for text in msgs:say(c,text)
    p=say(c,"Đồng ý")
    check(p)
    print("A",len(p["days"]),sum(len(d["exercises"]) for d in p["days"].values()),sum(len(d["meals"]) for d in p["days"].values()),flush=True)
    assert say(c,"Tạo đi")==p
    assert not api(planner+"templates?includeDated=true")
    keys=sorted(p["days"])
    e=say(c,"Chỉ đổi buổi đầu tiên sang 19h.")
    assert [k for k in keys if p["days"][k]!=e["days"][k]]==keys[:1]
    f=say(c,"Đổi bữa sáng ngày thứ ba sang 7h30.")
    assert f["days"][keys[2]]["meals"][0]["time"]=="07:30"
    say(c,"Thêm một quả trứng vào bữa sáng ngày đầu.")
    g=say(c,"Xóa món sữa chua thôi.")
    food=g["days"][keys[0]]["meals"][0]["food"]
    assert "Trứng" in food and "Sữa chua" not in food and "Yến mạch" in food
    for text in ["Whey là gì?","Quay lại giáo án vừa rồi.","Không lưu.","Đừng áp dụng.","Tôi không muốn đổi buổi thứ hai."]:
        assert say(c,text)==g
    cmd=dict(id=p["id"],revision=g["revision"])
    saved=api(base+c+"/save",cmd)
    assert saved==api(base+c+"/save",cmd)
    lib=api(planner+"templates?includeDated=true")
    assert len(lib)==1
    print("K",lib[0]["version"],len(lib[0]["days"]),flush=True)
    start=date.fromisoformat(p["start"])+timedelta(days=7)
    months={str(start+timedelta(days=i))[:7]:0 for i in range(35)}
    body=dict(expectedVersion=0,templateVersion=lib[0]["version"],month=str(start)[:7],
        timezone=p["timezone"],commandKey=q.uid(),expectedSelectionVersion=0,
        expectedMonthVersions=months,scopeMode="REPLACE_ALL",startDate=str(start),replaceConfirmed=True,useSuggestedTimes=True)
    url=planner+"templates/"+p["id"]+"/apply-range"
    api(url,dict(body,startDate=str(start+timedelta(days=1)),commandKey=q.uid()),expected=409)
    api(url,body)
    api(url,body)
    days={}
    for month in months:
        monthdata=api(planner+"months/"+month)
        for k,d in monthdata["days"].items():days[month+"-"+k.zfill(2)]=d
    assert days[str(start)]["workoutTime"]=="19:00"
    assert days[str(start+timedelta(days=2))]["meals"][0]["time"]=="07:30"
    assert len(days)==35
    assert q.sql(f"select count(*) from fitness.monthly_planner_templates where owner_id='{q.owner}'")=="1"
    assert q.sql(f"select count(*) from fitness.monthly_planner_months where student_id='{q.owner}'")==str(len(months))
    assert q.sql("select count(*) from fitness.food_log_items")=="0"
    print("L",len(days),months,flush=True)
    api(base+c,token=issue(q.other),expected=404)
    api(base+c+"/save",dict(id=p["id"],revision=1),expected=409)
    updated=lib[0]
    updated["days"][keys[0]]["title"]="Buổi đầu đã sửa"
    def put(command, expected):
        client=http.client.HTTPConnection("127.0.0.1",q.api,timeout=20)
        try:
            client.request("PUT",planner+"templates/"+p["id"],json.dumps(command).encode(),
                {"Authorization":"Bearer "+q.token(q.owner),"Content-Type":"application/json"})
            res=client.getresponse()
            assert res.status==expected,res.status
        finally:
            client.close()
    manual={k:updated[k] for k in ("name","days","schemaVersion","templateKind","startDate","endExclusive","timezone","sourceMetadata")}
    manual.update(expectedVersion=1,commandKey=q.uid())
    put(manual,200)
    put(dict(manual,commandKey=q.uid()),409)
    assert api(planner+"templates?includeDated=true")[0]["days"][keys[0]]["title"]=="Buổi đầu đã sửa"
    assert api(base+c,token=issue(q.owner))["id"]==p["id"]
    check(say(c,"Tôi chỉ tập được 3 buổi mỗi tuần."),15)
    for phrase in ["Xếp lịch đi.","Tạo đi.","Ok.","Dong y.","Chốt nhé.","Đồng ý"]:
        c=q.chat()
        for text in ([one] if phrase=="Đồng ý" else msgs):say(c,text)
        assert not say(c,"Đồng ý nhưng đừng tạo vội.").get("id")
        check(say(c,phrase))
    for n in ["9","chín"]:
        c=q.chat()
        say(c,"Mình cần thực đơn chay cho "+n+" ngày tới.")
        d=say(c,"Ok")
        assert d["vegetarian"] and len(d["days"])==9 and d["domain"]=="MEALS"
    for label in ("lịch tập","giáo án gồm cả lịch tập và thực đơn"):
        c=q.chat()
        say(c,"Tạo "+label+" giảm cân trong 2 tuần, từ tuần sau, tập ở nhà 4 buổi mỗi tuần, không có tạ, mỗi buổi 45 phút.")
        out=say(c,"Tạo giáo án cho tôi")
        assert len(out["days"])==14
        assert sum(bool(day["exercises"]) for day in out["days"].values())==8
        assert sum(len(day["meals"]) for day in out["days"].values())==(0 if label=="lịch tập" else 42)
    # Separate conversations are explicit targets, never guess across them.
    left,right=q.chat(),q.chat()
    for chat in (left,right):
        say(chat,one)
        say(chat,"Ok nhưng đổi thành 3 buổi.")
        ready=say(chat,"Đồng ý nhưng tôi không có tạ.")
        assert ready["frequency"]==3 and ready["kg"]==0 and not ready.get("id")
        check_plan=say(chat,"Chốt")
        assert sum(bool(d["exercises"]) for d in check_plan["days"].values())==15
    original=api(base+left)
    edited=say(right,"Đổi buổi thứ hai sang 6h.")
    assert api(base+left)==original
    assert edited["revision"]==2 and edited["id"]!=original["id"]
    assert list(d for _,d in sorted(edited["days"].items()) if d["exercises"])[1]["workoutTime"]=="06:00"
    correction=say(right,"À 6h30.")
    assert list(d for _,d in sorted(correction["days"].items()) if d["exercises"])[1]["workoutTime"]=="06:30"
    print("Explicit conversation targeting and corrections PASS",flush=True)
    generation_race(q, api, issue, one)
    import subprocess
    import time
    from pathlib import Path
    assert q.api==18180
    ticket=json.dumps(dict(actor=q.owner,bearer=issue(q.owner),expires=int(time.time()+599)*1000))
    subprocess.run(["node",str(Path(__file__).resolve().with_name("mobile_plans.cjs"))],
        cwd=q.base.parents[1]/"apps/mobile",env=q.env,input=ticket.encode(),check=True,timeout=65)
    print("PLANS PASS",flush=True)

def generation_race(q,api,issue,context):
    """Hold catalog read with a DB lock until the concurrent cancellation commits."""
    import subprocess
    import time
    from concurrent.futures import ThreadPoolExecutor
    c=q.chat()
    path="/api/v1/ai/conversations/"+c+"/turns"
    detail="/api/v1/ai/qa-plans/"+c
    q.turn(c,context)
    before=api(detail)
    assert before["phase"]=="AWAITING_CONFIRMATION"
    payload=dict(turnId=q.uid(),operationKey=q.uid(),message="Đồng ý")
    with subprocess.Popen(["docker","exec","-i",q.cid,"psql","-X","-qAt","-v","ON_ERROR_STOP=1",
        "-U","qa_owner","-d","chat_qa"],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as gate:
        gate.stdin.write("begin; lock table fitness.exercises in access exclusive mode; select 1;\n")
        gate.stdin.flush()
        assert gate.stdout.readline().strip()=="1"
        with ThreadPoolExecutor(1) as pool:
            pending=pool.submit(api,path,payload)
            try:
                deadline=time.monotonic()+7
                while q.sql("select count(*) from pg_locks where relation='fitness.exercises'::regclass and not granted")=="0":
                    assert time.monotonic()<deadline and not pending.done()
                duplicate=api(path,payload)
                assert duplicate["status"]=="PENDING"
                cancelled=api(path+"/"+duplicate["turnId"]+"/cancel",{})
                assert cancelled["status"]=="CANCELLED"
            finally:
                gate.stdin.write("rollback;\n")
                gate.stdin.close()
            assert pending.result()["status"]=="CANCELLED"
    assert api(detail)==before
    print("M cancellation during generation PASS",flush=True)
    payload=dict(turnId=q.uid(),operationKey=q.uid(),message="Tạo đi")
    # Simulate loss of a response after dispatch, then replay the same operation.
    client=http.client.HTTPConnection("127.0.0.1",q.api,timeout=0.01)
    client.connect()
    try:
        client.request("POST",path,json.dumps(payload).encode(),{
            "Authorization":"Bearer "+q.token(q.owner),"Content-Type":"application/json"})
        try:
            client.getresponse()
        except TimeoutError:
            print("Client response timeout observed",flush=True)
    finally:
        client.close()
    deadline=time.monotonic()+8
    while api(detail)["revision"]==0 and time.monotonic()<deadline:
        time.sleep(.05)
    first=api(path,payload)
    assert api(path,payload)["turnId"]==first["turnId"]
    assert q.sql(f"select count(*) from ai_conversation_turns where conversation_id='{c}'")=="3"
    snapshot=api(detail)
    assert snapshot["revision"]==1
    expired=issue(q.owner,1)
    deadline=time.monotonic()+3
    while q.request(q.api,"/qa/session",None,{"Authorization":"Bearer "+expired})[0]==204:
        assert time.monotonic()<deadline
        time.sleep(.05)
    api(detail,token=expired,expected=401)
    q.start("spring")
    assert api(detail,token=issue(q.owner))==snapshot
    print("Retry, expiry, reissue and Spring restart PASS",flush=True)
