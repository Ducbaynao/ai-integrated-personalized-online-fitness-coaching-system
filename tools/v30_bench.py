"""Paid isolated V30 paired runs. Requires dedicated benchmark ports and synthetic actor."""
import json, sys, threading, time
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import langgraph_v21_bench as b

label=sys.argv[1]
port=37 if label.startswith("base") else 36
out=Path('scratch/v30')/label
out.mkdir(parents=True,exist_ok=False)
# Authenticate once before starting concurrent draft requests. Parallel logins
# update the user record while snapshot readers acquire FOR SHARE.
with_client = b.client(port,retest=label.startswith(("release","rerun","photofinal")))
auth = with_client.headers["Authorization"]
base_url = with_client.base_url
with_client.close()
local=threading.local()
save=b.save
verify=b.verify

def apply(c, t, start):
    month = start[:7]
    m = c.get("planner/months/" + month).raise_for_status().json()
    active = c.get("planner/active-selection").raise_for_status().json()
    body = {
        "expectedVersion": m["version"],
        "templateVersion": t["version"],
        "month": month,
        "timezone": t.get("timezone") or "Asia/Ho_Chi_Minh",
        "commandKey": b.key(),
        "expectedSelectionVersion": active["selectionVersion"]
        if active["active"]
        else 0,
        "expectedMonthVersions": {month: m["version"]},
        "scopeMode": "REPLACE_ALL",
        "startDate": start,
        "replaceConfirmed": True,
        "useSuggestedTimes": True,
    }
    end=(date.fromisoformat(start)+timedelta(days=6)).isoformat()[:7]
    if end!=month:
        body["expectedMonthVersions"][end]=c.get("planner/months/"+end).raise_for_status().json()["version"]
    return c.post(f"planner/templates/{t['id']}/apply-range", json=body)


b.apply=apply

def jobs():
    for i in range(100):
        d=date(2027+i//48,1+(i//4)%12,1+7*(i%4))
        if label.startswith('sunday'):d=date(2026,12,27)
        msg=['Soạn cho mình lịch tập và thực đơn 7 ngày','Lên lịch tập và thực đơn trong 7 ngày cho tôi',
             'Tạo giáo án tập luyện và thực đơn 7 ngày','Mình cần lịch tập và thực đơn cho 7 ngày'][i%4]+d.strftime(' từ %d/%m/%Y')
        labeldate=d.strftime('%d/%m/%Y')
        if label.startswith("photo"):
            d=date(2026,12,26)
            msg="Lên lịch tập và thực đơn 7 ngày từ 26/12/2026"
            labeldate="26/12/2026"
        day=["thứ 2","thứ 3","thứ 4","thứ 5","thứ 6","thứ 7","chủ nhật"][d.weekday()]
        ref=day if i%2==0 else "ngày "+labeldate
        group=i//20
        actions=["thêm bài tập này vào {} cho tôi","Đưa động tác vừa thấy vào buổi {} giúp mình","Cho tôi tập thêm cái đó vào {}",
                 "Lịch {} thêm giúp mình bài bạn vừa nhận diện","{} mình muốn tập thêm giống hình trên",
                 "Ghép luôn nó vào buổi {} nhé","Bổ sung bài trong hình cho {}","Xếp thêm động tác ấy vào {}",
                 "Tôi muốn bổ sung bài vừa hỏi vào {}","Cho bài trong ảnh vào chương trình {} giúp tôi"]
        add=actions[(i//2+group)%10].format(ref)
        yes=["Tôi có xà đơn và đồng ý thêm bài này","Có xà rồi, thêm giúp mình nhé","Đồng ý, tôi có xà đơn","Mình có sẵn xà, cứ thêm vào","Tôi xác nhận có xà và muốn tập bài đó"][i%5]
        turns=[["đây là bài tập gì","Nhận diện động tác trong ảnh giúp tôi","Bài này tên gì?","Động tác trong hình là gì?","Bạn xem đây là bài gì"][group]]
        if group==1:turns+=["Bài này tác động vào nhóm cơ nào?"]
        if group==2:turns+=["Tôi nên nghỉ bao lâu giữa các hiệp?"]
        if group==3:turns+=["Cho tôi hỏi về cách khởi động trước khi tập"]
        if group==4:turns+=["Thêm bài trong hình vào lịch giúp tôi"]
        turns.extend([add,yes])
        yield dict(id=i,start=str(d),message=msg,frequency=[3,4,5,6][i%4],minutes=60,
                   gear="DB",goal="Tăng cơ" if i%2 else "Giảm cân",turns=turns)

with b.client(35).stream("GET","ai/media/exercise-images/b71bfece-82e7-41c9-a7d5-e19999c4fd30/bytes") as source:
    photo=source.raise_for_status().read()
import hashlib
assert hashlib.sha256(photo).hexdigest()=="896a82bc31958d946f392f8a7078c7b3a3c499f649c8ae0e429d40267472f596"

def checked_save(c,d,title):
    j=local.job
    p=d["payload"]
    key=j["start"]
    old=p["days"][key]["exercises"]
    local.stage="upload"
    media=c.post("ai/media/exercise-images",files={"file":("exercise.jpg",photo,"image/jpeg")}).raise_for_status().json()["mediaId"]
    for k,text in enumerate(j["turns"]):
        last=k==len(j["turns"])-1
        local.stage="vision" if not k else "choice" if last else "reference" if k==len(j["turns"])-2 else "intermediate"
        local.edit=text
        body=dict(message=text,operationKey=b.key())
        if not k:body["mediaId"]=media
        r=c.post(f'ai/conversations/{local.cid}/turns',json=body).raise_for_status().json()
        local.reason=r.get("clarificationQuestion") or r.get("assistantMessage")
        if (label.startswith(("release","rerun")) and local.stage=="reference"
                and "số thứ tự buổi" in (local.reason or "")):
            mid=c.get(f'ai/workflows/conversations/{local.cid}/drafts').raise_for_status().json()[0]
            assert mid["revision"]==d["revision"] and mid["payload"]==p
            local.clarified=True
            more="Ý tôi là thêm bài trong ảnh vào ngày "+date.fromisoformat(key).strftime("%d/%m/%Y")
            r=c.post(f'ai/conversations/{local.cid}/turns',json=dict(message=more,operationKey=b.key())).raise_for_status().json()
            local.reason=r.get("clarificationQuestion") or r.get("assistantMessage")
        updated=c.get(f'ai/workflows/conversations/{local.cid}/drafts').raise_for_status().json()[0]
        assert updated["draftId"]==d["draftId"] and updated["status"]=="DRAFT_READY"
        if not last:
            assert updated["revision"]==d["revision"] and updated["payload"]==p
            if not k:assert any(n in (local.reason or "").lower() for n in ["pull-up","pull up","kéo xà"])
            if local.stage=="reference":assert "Pull Up" in (local.reason or "") and key in local.reason
        else:
            assert updated["revision"]==d["revision"]+1
    days=updated["payload"]["days"]
    assert all(days[t]==p["days"][t] for t in days if t!=key)
    assert updated["payload"]["nutritionPlan"]["days"]==p["nutritionPlan"]["days"]
    d=updated
    new=days[key]["exercises"]
    assert len(new)==len(old)+1
    pull,=[x for x in new if x["displayName"]=="Pull Up"]
    assert (pull["sets"],pull["count"],pull["kind"])==(1,1,"REPS")
    assert [x["displayName"] for x in new if x!=pull]==[x["displayName"] for x in old]
    local.stage=None
    local.payload=d['payload']
    month='planner/months/'+j['start'][:7]
    calendar_lock.acquire()
    local.held=True
    before=c.get(month).raise_for_status().json()
    local.existing=any(before['days'].get(str(day),{}).get('exercises')
                       for day in range(int(j['start'][-2:]),int(j['start'][-2:])+7))
    r=save(c,d,title)
    assert c.get(month).raise_for_status().json()==before,'calendar mutated by save'
    return r

b.save=checked_save
def readback(c,j,p,t):
    import copy
    payload=copy.deepcopy(local.payload)
    for day in payload['days'].values():
        for row in day['exercises']:
            row.setdefault('catalogVariationId','')
    month=c.get('planner/months/'+j['start'][:7]).raise_for_status().json()
    active=c.get('planner/active-selection').raise_for_status().json()
    assert active['templateId']==t['id'] and active['appliedStartDate']==j['start']
    counts=[]
    for key,day in payload['days'].items():
        if key[:7]!=j['start'][:7]:
            month=c.get('planner/months/'+key[:7]).raise_for_status().json()
        actual=month['days'][str(int(key[-2:]))]
        def sig(x):return (x.get('displayName') or x.get('name'),x['time'],int(x['sets']),int(x['count']),x.get('catalogVariationId') or '',x.get('sessionId'),x['restSeconds'])
        assert sorted(map(sig,day['exercises']))==sorted(map(sig,actual['exercises']))
        meals=payload['nutritionPlan']['days'][key]['meals']
        assert len(meals)==3 and sorted((x['title'],x.get('time') or x.get('suggestedTime')) for x in meals)==sorted((x['name'],x['time']) for x in actual['meals'])
        counts.append(len(actual['exercises']))
    return dict(exercises=counts,meals=21)
b.verify=readback

def run(j):
    local.job=j
    local.adjusted=0
    local.clarified=False
    local.existing=None
    local.stage=local.edit=local.reason=None
    dest=out/str(j['id'])
    dest.mkdir()
    c=b.httpx.Client(base_url=base_url,headers={"Authorization":auth},timeout=150,trust_env=False)
    def log(r):
        r.read()
        if r.request.url.path.endswith('/ai/conversations') and r.is_success:
            local.cid=r.json()['conversationId']
        with (dest/'trace.jsonl').open('a',encoding='utf8') as f:
            print(json.dumps([r.request.url.path,"[multipart omitted]" if r.request.url.path.endswith("/exercise-images") else r.request.content.decode(),r.status_code,r.text],ensure_ascii=False),file=f)
    c.event_hooks['response'].append(log)
    local.held=False
    try:
        row=b.one(c,j,'V30 paired')
    finally:
        if local.held:calendar_lock.release()
    c.close()
    row.update(clarified=local.clarified,existing=local.existing,suggestionDays=local.adjusted,edit=local.edit,question=local.reason,job=j)
    if local.stage:row['stage']=local.stage
    (dest/'result.json').write_text(json.dumps(row,ensure_ascii=False),encoding='utf8')
    print(j['id'],row['stage'],row.get('error',''),flush=True)
    return row

import contextlib
calendar_lock=threading.Lock()
b.lock=contextlib.nullcontext()
cases=list(jobs())
ids=set(map(int,sys.argv[2:])) or set(range(100))
with ThreadPoolExecutor(4) as pool:
    for offset in range(0,100,25):
        if offset and any(j["id"] in ids for j in cases[offset:offset+25]):
            renewed=b.client(port,retest=label.startswith(("release","rerun","photofinal")))
            auth=renewed.headers["Authorization"]
            renewed.close()
        list(pool.map(run,[j for j in cases[offset:offset+25] if j['id'] in ids]))

