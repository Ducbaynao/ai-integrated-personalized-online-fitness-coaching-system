"""Replay only the reference resolver against the observed Saturday snapshot. No writes to drafts."""
from pathlib import Path
from dotenv import dotenv_values
from langgraph_preview import KEYS
import json,httpx,sys
out=Path("scratch/v32")/sys.argv[1]
out.mkdir(exist_ok=False)
lat="kéo xô ngồi"
old=["Dumbbell Reverse Lunge","Dumbbell Romanian Deadlift","Cable Chest Press","Cable Lat Pulldown","Dumbbell Floor Press","Cable Row"]
day="2026-12-26"
first="thêm bài này vào lịch tập ngày thứ 7 cho tôi"
second="thêm bài tập này vào thứ 7 cho tôi"
third="thêm bài đó vào thứ 7"
history=[]
with httpx.Client(base_url="http://127.0.0.1:18039",headers={"X-Internal-Service-Key":dotenv_values(KEYS)["INTERNAL"]},timeout=22,trust_env=False) as c:
    for i,(msg,key,step,expected) in enumerate([(first,"T5",None,"T5"),(second,"T7",None,"T7"),("ảnh squat","T7","SELECT","T7"),(third,"T10",None,"T10"),("ảnh gần nhất","T10","SELECT","T10"),("Tôi đồng ý","T10","CONFIRM","OKT10")]):
        memory=dict(images={"T5":lat,key:lat if key=="T5" else "squat"},draftRevision=7,dayTools={"WORKOUT":{day:old}},recentTurns=history[-3:],workoutDates=[f"2026-12-{n}" for n in range(25,32)],maxCalls=2,timeoutMs=7600)
        if step:memory["imageTask"]=dict(step=step,date=day,ref=key)
        q=dict(message=msg,today="2026-12-25",context="BOTH",collecting=False,missing=[],pendingScope="BOTH",canRemember=True,allowModel=True,role="STUDENT",media="NONE",durationDays=7,memory=memory,currentFrequency=7,startDate="2026-12-25")
        response=c.post("/internal/v2/dialogue/turn",json=q)
        r=response.json()
        op=(r.get("operations") or [{}])[0]
        ok=op.get("exercise")==expected and op.get("date")==day and op.get("kind")=="ADD_EXERCISE"
        print(i,response.status_code,ok,r,flush=True)
        (out/f"{i}.json").write_text(json.dumps(dict(request=q,response=r,expected=expected,ok=ok),ensure_ascii=False),encoding="utf8")
        history.append(msg)
        if response.status_code!=200:break

