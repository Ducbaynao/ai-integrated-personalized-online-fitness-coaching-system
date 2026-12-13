"""Real HTTP through the packaged candidate; each fatal fault owns a distinct temporary test ledger."""
import concurrent.futures
import json
import sqlite3
import time
from contextlib import closing

def exercise(q):
    def read(c):
        body=q.sql(f"select body from public.qa_preview where chat='{c}'")
        return json.loads(body) if body else {}
    def control(mode):
        assert q.request(q.fake,"/control/"+mode,{},{"X-Internal-Service-Key":q.key})[0]==200
    def get(path,tok):
        return q.request(q.api,"/api/v1/ai/conversations"+path,None,{"Authorization":"Bearer "+tok})[0]
    c=q.chat()
    t=q.token(q.owner)
    q.turn(c,"Tạo giáo án giảm cân trong 2 tuần.")
    assert get("",t)==get("/"+c,t)==200
    assert get("",q.token(q.owner,-90))==401
    q.sql(f"update public.qa_actor set enabled=false where id='{q.other}'")
    assert get("",q.token(q.other))==401
    q.sql(f"update public.qa_actor set enabled=true where id='{q.other}'")
    print("mobile list detail expiry revoke PASS",flush=True)
    for actors in [(q.owner,q.other),(q.owner,q.owner)]:
        chats=[q.chat(u) for u in actors]
        st=time.monotonic()
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            calls=[pool.submit(q.turn,c,"Tôi tập ở nhà",q.uid(),u) for c,u in zip(chats,actors,strict=True)]
            answers=[v.result()["assistantMessage"] for v in calls]
        assert all(answers)
        assert all(read(c) for c in chats)
        print("parallel",actors[0]==actors[1],round((time.monotonic()-st)*1000),sum(bool(read(c)) for c in chats),flush=True)
    c=q.chat()
    q.seed(c)
    q.turn(c,"Đổi buổi 2 sang 6h.")
    q.turn(c,"Giáo án giảm cân.")
    pick=read(c)["choices"][0]
    q.sql(f"update ai_workflow_drafts set status='CANCELLED' where id='{pick}'")
    assert "thay đổi" in q.turn(c,"Cái thứ hai.")["assistantMessage"]
    state=read(c)
    assert pick not in state["choices"] and state["time"]=="06:00" and state["session"]=="2"
    print("redisplay PASS",flush=True)
    library(q,read)
    for mode,text,expected in [
        ("home","Tôi chỉ tập được trong phòng khách.",{"location":["HOME"]}),
        ("wrong","Tôi chỉ tập tại nhà.",{}),
        ("partial","Tôi tập trong phòng khách 35 min.",{"minutes":["35"]}),
        ("negative","Không có tạ.",{}),
        ("invent","Tôi muốn tập vào buổi chiều.",{}),
        ("extra","Tôi thích vận động.",{})]:
        c=q.chat()
        control(mode)
        response=q.turn(c,text)["assistantMessage"]
        assert read(c)["fields"]==expected and response and "08:00" not in response
        print(mode,response,flush=True)
    control("stop")
    for mode in ["id","wrong_domain","scope","tool","oversize"]:
        q.stop("ai");q.stop("fake")
        session=mode.replace("_","")
        q.start("fake",session);q.start("ai",session)
        control(mode)
        c=q.chat()
        r=q.turn(c,"Đổi giờ buổi 2 sang 6h.")["assistantMessage"]
        with closing(sqlite3.connect(q.root/(session+".db"))) as db:
            sealed=db.execute("select sealed from session").fetchone()[0]
        print(mode,r,sealed,flush=True)
        assert not read(c) and sealed==1 and r and "06:00" not in r

def library(q,read):
    tid=q.uid()
    def day(keys):
        return {"exercises":[{"id":q.uid(),"name":"Squat","sets":"3","kind":"REPS","count":"10","load":"","time":"17:00","source":"CUSTOM","itemId":q.uid(),"order":i,"sessionId":k} for i,k in enumerate(keys)],"meals":[]}
    days={str(i):day([]) for i in range(1,31)}
    days["1"]=day(["s1","s1","s8"])
    days["3"]=day(["s19"])
    days["2"]["meals"]=[{"name":"Bữa sáng","itemId":q.uid(),"order":1,"food":"Cơm, trứng","time":"07:00","kcal":""}]
    body=json.dumps(days)
    q.sql(f"insert into monthly_planner_templates(id,owner_id,name,version,days) values('{tid}','{q.owner}','Lịch cũ',1,'{body}')")
    def selection(v):
        q.sql(f"""update monthly_planner_selections set status='SUPERSEDED',superseded_at=now() where student_id='{q.owner}' and status='ACTIVE';
        insert into monthly_planner_selections(id,student_id,template_id,template_version,template_kind,applied_start_date,applied_end_exclusive,applied_timezone,snapshot_days,status,selection_version,actor_id,command_key)
        values(gen_random_uuid(),'{q.owner}','{tid}',1,'LEGACY_30_DAY',current_date-2,current_date+28,'Asia/Ho_Chi_Minh','{body}','ACTIVE',{v},'{q.owner}','{q.uid()}')""")
    selection(1)
    for ref in ["Giáo án trong kho.","Giáo án đang sử dụng."]:
        c=q.chat()
        q.turn(c,"Đổi buổi 2 sang 6h.")
        answer=q.turn(c,ref)["assistantMessage"]
        print(ref,answer,flush=True)
        assert json.loads(read(c)["target"])["id"]=="s8"
    selection(2)
    assert "chọn" in q.turn(c,"À 6h30.")["assistantMessage"]
    assert read(c)["plan"] is None
    print("active replacement PASS",flush=True)
