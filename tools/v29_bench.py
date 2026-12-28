"""Paid isolated V29 paired runs. Requires dedicated benchmark ports and synthetic actor."""
import json, sys, threading, time
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import langgraph_v21_bench as b

label=sys.argv[1]
port=35
out=Path('scratch/v29')/label
out.mkdir(parents=True,exist_ok=False)
# Authenticate once before starting concurrent draft requests. Parallel logins
# update the user record while snapshot readers acquire FOR SHARE.
with_client = b.client(port)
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
        h=[10,11,14,16,20][i%5]
        clock=f'{h}:00'

        secs=[20,25,30,35,40][i%5]
        group=i//20
        prefix=['Giúp mình','Bạn','Cho mình','Làm ơn','Hãy'][i%5]
        day=["thứ 2","thứ 3","thứ 4","thứ 5","thứ 6","thứ 7","chủ nhật"][d.weekday()]
        if label.startswith("sunday"):
            day="chủ nhật"
        ref=day if i%2==0 else "ngày "+labeldate
        skip=["tôi muốn nghỉ tập ngày ","Cho tôi nghỉ tập ","Mình muốn nghỉ tập ","Tôi muốn bỏ buổi tập vào ","Cho mình nghỉ tập vào "][group]+ref
        if ref.startswith("ngày "): skip=skip.replace("ngày ngày ","ngày ")
        add=[f"hãy thêm bài nhảy dây vào {ref}", f"{prefix} thêm nhảy dây vào {ref} nhé",
             f"Thêm bài nhảy dây ngày {labeldate}, 1 hiệp mỗi hiệp {secs} giây",
             f"Ngày {labeldate}, thêm bài nhảy dây giúp mình",
             f"Bổ sung nhảy dây lúc {clock} ngày {labeldate}"][group]
        solo=group in (0,2,4)
        answer=(["1","Chỉ nhảy dây","Chỉ tập bài mới","Chỉ tập nhảy dây","Chỉ thêm nhảy dây"][i%5]
                if solo else ["2","Khôi phục buổi cũ và thêm bài","Khôi phục buổi cũ và thêm nhảy dây"][i%3])
        if label.startswith("sunday"):
            skip="tôi muốn nghỉ tập ngày chủ nhật"
            add="hãy thêm bài nhảy dây vào chủ nhật"
            solo=i==0
            answer="1" if solo else "2"
        yield dict(id=i,start=str(d),message=msg,frequency=[3,4,5,6][i%4],minutes=60,
                   gear="DB",goal="Tăng cơ" if i%2 or label.startswith("sunday") else "Giảm cân",
                   turns=[skip,add,answer],solo=solo,clock=clock if group==4 else None,
                   sets=1,seconds=secs if group==2 else 30)

def checked_save(c,d,title):
    j=local.job
    p=d["payload"]
    key=j["start"]
    old=p["days"][key]["exercises"]
    original=d["revision"]
    for k,text in enumerate(j["turns"]):
        local.stage=["skip","confirm","choice"][k]
        local.edit=text
        r=c.post(f'ai/conversations/{local.cid}/turns',json={'message':text,'operationKey':b.key()}).raise_for_status().json()
        local.reason=r.get('clarificationQuestion')
        updated=c.get(f'ai/workflows/conversations/{local.cid}/drafts').raise_for_status().json()[0]
        assert updated["draftId"]==d["draftId"]
        assert updated["revision"]==original+(2 if k==2 else 1),local.stage
        assert updated["status"]=="DRAFT_READY"
        days=updated["payload"]["days"]
        assert all(days[t]==p["days"][t] for t in days if t!=key)
        assert updated["payload"]["nutritionPlan"]["days"]==p["nutritionPlan"]["days"]
        if k<2:
            assert days[key]["isRestDay"] and not days[key]["exercises"]
            if k:assert "Ngày nghỉ (bản" in (local.reason or "")
    d=updated
    new=days[key]["exercises"]
    assert not days[key]["isRestDay"]
    assert len(new)==(1 if j["solo"] else len(old)+1)
    rope,=[x for x in new if x["displayName"]=="Nhảy dây"]
    assert (rope["sets"],rope["count"],rope["kind"])==(1,j["seconds"],"DURATION")
    if j["solo"]:assert rope["time"]==(j["clock"] or old[0]["time"])
    else:assert [x["displayName"] for x in new if x!=rope]==[x["displayName"] for x in old]
    local.stage=None
    local.payload=d['payload']
    month='planner/months/'+j['start'][:7]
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
            print(json.dumps([r.request.url.path,r.request.content.decode(),r.status_code,r.text],ensure_ascii=False),file=f)
    c.event_hooks['response'].append(log)
    row=b.one(c,j,'V29 paired')
    c.close()
    row.update(existing=local.existing,suggestionDays=local.adjusted,edit=local.edit,question=local.reason,job=j)
    if local.stage:row['stage']=local.stage
    (dest/'result.json').write_text(json.dumps(row,ensure_ascii=False),encoding='utf8')
    print(j['id'],row['stage'],row.get('error',''),flush=True)
    return row

cases=list(jobs())
ids=set(map(int,sys.argv[2:])) or set(range(100))
with ThreadPoolExecutor(4) as pool:
    for offset in (0,50):
        list(pool.map(run,[j for j in cases[offset:offset+50] if j['id'] in ids]))

