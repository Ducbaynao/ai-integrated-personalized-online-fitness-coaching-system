"""Paid isolated V28 paired runs. Requires dedicated benchmark ports and synthetic actor."""
import json, sys, threading, time
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import langgraph_v21_bench as b

version,label=sys.argv[1:3]
port={'27':33,'28':34}[version]
out=Path('scratch/v28')/label
out.mkdir(parents=True,exist_ok=False)
# Authenticate once before starting concurrent draft requests. Parallel logins
# update the user record while snapshot readers acquire FOR SHARE.
with_client = b.client(port,retest=label.startswith('retest'))
auth = with_client.headers["Authorization"]
base_url = with_client.base_url
with_client.close()
local=threading.local()
save=b.save
verify=b.verify

def jobs():
    for i in range(100):
        d=date(2027+i//48,1+(i//4)%12,1+7*(i%4))
        msg=['Soạn cho mình lịch tập và thực đơn 7 ngày','Lên lịch tập và thực đơn trong 7 ngày cho tôi',
             'Tạo giáo án tập luyện và thực đơn 7 ngày','Mình cần lịch tập và thực đơn cho 7 ngày'][i%4]+d.strftime(' từ %d/%m/%Y')
        label=d.strftime('%d/%m/%Y')
        h=[10,11,14,16,20][i%5]
        clock=f'{h}:00'
        n=i%2+1
        secs=[20,25,30,35,40][i%5]
        group=i//20
        prefix=['Giúp mình','Bạn','Cho mình','Làm ơn','Hãy'][i%5]
        texts=[
          [f'thêm bài nhảy dây vào ngày {label} cho tôi',f'{prefix} thêm nhảy dây ngày {label} nhé',f'Ngày {label}, thêm bài nhảy dây giúp mình',f'thêm bài nhảy dây vào ngày {label}'],
          [f'{prefix} thêm bài nhảy dây lúc {clock} ngày {label}, {n} hiệp mỗi hiệp {secs} giây',
           f'Ngày {label} lúc {h} giờ, thêm nhảy dây {n} hiệp, {secs} giây mỗi hiệp nhé',
           f'Bổ sung nhảy dây {n} hiệp x {secs} giây vào {clock} ngày {label}',
           f'thêm nhảy dây ngày {label}, {clock}, {n} hiệp mỗi hiệp {secs} giây cho mình'],
          ['Thêm bài nhảy dây giúp mình','Bổ sung nhảy dây vào giáo án nhé','Mình muốn thêm bài nhảy dây','Cho tôi thêm nhảy dây nhé'],
          ['nhảy dây 25/6/2026 20:00 5 hiệp','thêm bài nhảy dây vào 25/06/2026','Bổ sung nhảy dây vào ngày 25/6/2026','Thêm nhảy dây ngày 25/06/2026 giúp mình'],
          [f'tạo thêm lịch tập vào ngày {label}',f'Thêm một buổi tập ngày {label} nhé',f'Ngày {label} mình muốn thêm buổi tập',f'Bạn thêm lịch tập ngày {label} giúp mình']
        ]
        turns=[texts[group][(i//5)%4]]
        if group==2:turns.append(f'Ngày {label} lúc {clock} nhé')
        if group==3:turns.append(f'Ý tôi là thêm nhảy dây ngày {label}, {clock}, 1 hiệp')
        if group==4:turns.append(f'Nhảy dây lúc {clock} nhé')
        yield dict(id=i,start=str(d),message=msg,frequency=[3,4,5,6][i%4],minutes=60,
                   gear='DB',goal='Tăng cơ' if i%2 else 'Giảm cân',turns=turns,
                   clock=clock if group else None,sets=n if group==1 else 1,seconds=secs if group==1 else 30)

def checked_save(c,d,title):
    j=local.job
    p=d['payload']
    local.stage='edit'
    for k,text in enumerate(j['turns']):
        local.edit=text
        r=c.post(f'ai/conversations/{local.cid}/turns',json={'message':text,'operationKey':b.key()}).raise_for_status().json()
        local.reason=r.get('clarificationQuestion')
        updated=c.get(f'ai/workflows/conversations/{local.cid}/drafts').raise_for_status().json()[0]
        if k<len(j['turns'])-1:
            assert local.reason and d['revision']==updated['revision'], 'expected safe clarification'
    assert updated['revision']==d['revision']+1 and updated['status']=='DRAFT_READY','no valid update'
    d=updated
    days=d['payload']['days']
    key=j['start']
    assert all(days[t]==p['days'][t] for t in days if t!=key)
    old=p['days'][key]['exercises']
    new=days[key]['exercises']
    assert len(new)==len(old)+1
    rope,=[x for x in new if x['displayName']=='Nhảy dây']
    assert (rope['sets'],rope['count'],rope['kind'])==(j['sets'],j['seconds'],'DURATION')
    assert [x['displayName'] for x in new if x!=rope]==[x['displayName'] for x in old]
    if j['clock']:
        assert rope['time']==j['clock'] and rope['sessionId']!=old[0]['sessionId'] and new[:-1]==old
    else:assert rope['sessionId']==old[0]['sessionId']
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
        actual=month['days'][str(int(key[-2:]))]
        def sig(x):return (x.get('displayName') or x.get('name'),x['time'],int(x['sets']),int(x['count']),x.get('catalogVariationId') or '',x.get('sessionId'),x['restSeconds'])
        assert sorted(map(sig,day['exercises']))==sorted(map(sig,actual['exercises']))
        meals=payload['nutritionPlan']['days'][key]['meals']
        assert len(meals)==3 and sorted((x['title'],x.get('time') or x.get('suggestedTime')) for x in meals)==sorted((x['name'],x['time']) for x in actual['meals'])
        counts.append(len(actual['exercises']))
    return dict(exercises=counts,meals=21)
b.verify=readback

def resume(c,j,dest):
    initial=json.loads((out.parent/"retest2"/str(j["id"])/"result.json").read_text(encoding="utf8"))
    assert initial["stage"]=="RETRY" and initial["job"]==j
    local.cid=initial["cid"]
    path=f"ai/workflows/conversations/{local.cid}/drafts"
    before=c.get(path).raise_for_status().json()[0]
    assert before["draftId"]==initial["draft"] and before["clarification"]["graphAction"]=="RETRY"
    c.post(f"ai/conversations/{local.cid}/turns",json={"message":"Thử lại","operationKey":b.key()}).raise_for_status()
    d=c.get(path).raise_for_status().json()[0]
    assert d["draftId"]==initial["draft"] and d["status"]=="DRAFT_READY"
    assert d["payload"]["days"]==before["payload"]["days"]
    title="V28 recovery "+b.key()[:8]
    assert checked_save(c,d,title).raise_for_status().json()["status"]=="SAVED_TO_LIBRARY"
    t=next(x for x in c.get("planner/templates?includeDated=true").raise_for_status().json() if x["name"]==title)
    assert t["startDate"]==j["start"]
    b.apply(c,t,j["start"]).raise_for_status()
    return dict(id=j["id"],cid=local.cid,ok=True,stage="verified",preserved=True,**readback(c,j,d["payload"],t))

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
    if label.startswith("retest-recovery"):
        start=time.monotonic()
        row=resume(c,j,dest)
        row["ms"]=int((time.monotonic()-start)*1000)
    else:
        row=b.one(c,j,'V28 paired')
    c.close()
    row.update(existing=local.existing,suggestionDays=local.adjusted,edit=local.edit,question=local.reason,job=j)
    if local.stage:row['stage']=local.stage
    (dest/'result.json').write_text(json.dumps(row,ensure_ascii=False),encoding='utf8')
    print(j['id'],row['stage'],row.get('error',''),flush=True)
    return row

cases=list(jobs())
ids=set(map(int,sys.argv[3:])) or set(range(100))
with ThreadPoolExecutor(1 if label.startswith("retest-recovery") else 4) as pool:
    for offset in (0,50):
        list(pool.map(run,[j for j in cases[offset:offset+50] if j['id'] in ids]))

