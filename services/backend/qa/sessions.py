"""Exercises the actual cancel endpoint and independent sessions via two replicas."""
from concurrent.futures import ThreadPoolExecutor
import json
import time

def exercise(q,issue):
    base="/api/v1/ai/conversations"
    def call(tok,path="/qa/session",data=None,port=q.api):
        return q.request(port,path,data,{"Authorization":"Bearer "+tok})
    def gate(action):
        assert q.request(q.worker,"/gate/"+action,{},{"X-Internal-Service-Key":q.key})[0]==200
    def state(c):
        return q.sql(f"select body from public.qa_preview where chat='{c}'")
    survivor=issue(q.owner)
    a,b=q.chat(),q.chat()
    for c in (a,b,a):
        assert call(survivor,base+"/"+c)[0]==200
    assert call(issue(q.other),base+"/"+a)[0] in (403,404)
    for event in ("cancel","logout","expire"):
        c=q.chat()
        path=f"{base}/{c}/turns"
        payload=dict(message="Tạo giáo án giảm cân trong 2 tuần.",operationKey=q.uid())
        tok=issue(q.owner,2 if event=="expire" else 600)
        assert call(tok)[0]==204
        with ThreadPoolExecutor(1) as pool:
            gate("arm")
            pending=pool.submit(call,tok,path,payload)
            try:
                gate("entered")
                if event=="cancel":
                    code,dup=call(survivor,path,payload,q.secondary)
                    assert code==200 and dup["status"]=="PENDING"
                    url=path+"/"+dup["turnId"]+"/cancel"
                    code,out=call(survivor,url,{},q.secondary)
                    assert code==200 and out["status"]=="CANCELLED"
                elif event=="logout":
                    assert call(tok,"/qa/session/logout",{},q.secondary)[0]==204
                else:
                    deadline=time.monotonic()+2.1
                    while call(tok)[0]==204:
                        assert time.monotonic()<deadline
                        time.sleep(.025)
            finally:
                gate("release")
            code,out=pending.result()
        if event=="cancel":
            assert code==200 and out["status"]=="CANCELLED" and not out.get("assistantMessage")
            assert call(survivor,path,payload)[1]["turnId"]==dup["turnId"]
        else:
            assert code==401 and call(tok)[0]==401
        assert not state(c) and call(survivor)[0]==204
        assert q.sql(f"select count(*) from ai_conversation_turns where conversation_id='{c}'")=="1"
        print(event,"PASS",flush=True)
    q.turn(a,"Tạo giáo án trong 14 ngày.")
    answer=q.turn(a,"Tôi tập ở nhà.")["assistantMessage"]
    print(answer,flush=True)
    assert "nhà" in answer and "14" in answer
    for msg in ["Tôi không biết","Tùy bạn","Bỏ qua"]:
        q.turn(a,msg)
        mem=json.loads(state(a))
        assert mem["dialoguePhase"]=="PAUSED" and not mem["fields"].get("goal")
    before=state(a)
    q.start("spring")
    assert call(tok)[0]==401 and call(survivor,base+"/"+a)[0]==200 and state(a)==before
    assert call(survivor,"/qa/session/logout",{})[0]==204
    assert call(survivor,port=q.secondary)[0]==401
    print("switch, deferred fields, restart, history, logout PASS",flush=True)
