"""Paid isolated V27 paired runs. Requires dedicated benchmark ports and synthetic actor."""
import json, sys, threading, time
from datetime import date, timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import langgraph_v21_bench as b

version,label=sys.argv[1:3]
port={'26':31,'27':30,'final':32}[version]
out=Path('scratch/v27')/label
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

def jobs():
    for i in range(100):
        n=i%50
        d=date(2027+n//24,1+(n//2)%12,2+14*(n%2))
        f=[3,4,5,6,4][i%5]
        m=[30,40,45,60,30][(i//5)%5]
        msg=('Soạn lịch tập và thực đơn trong 7 ngày từ ' if i<50 else 'Lập giáo án tập luyện và thực đơn mới 7 ngày từ ')+d.strftime('%d/%m/%Y')
        yield dict(id=i,start=str(d),message=msg,frequency=f,minutes=m,gear='DB' if n%3 else 'BW',
                   goal='Tăng cơ' if (n+i//50)%2 else 'Giảm cân')

def checked_save(c,d,title):
    j=local.job
    p=d['payload']
    if j['id']>=50:
        local.stage='edit'
        active=sorted(k for k,x in p['days'].items() if x['exercises'])
        off=sorted(k for k,x in p['days'].items() if not x['exercises'])
        swap=j['id']%2
        a=active[0]
        z=active[-1] if swap else off[-1]
        def stamp(day):return date.fromisoformat(day).strftime('%d/%m/%Y')
        text=f'hoán đổi buổi tập ngày {stamp(a)} và ngày {stamp(z)}' if swap else f'chuyển lịch tập từ ngày {stamp(a)} sang ngày {stamp(z)}'
        local.edit=text
        r=c.post(f'ai/conversations/{local.cid}/turns',json={'message':text,'operationKey':b.key()}).raise_for_status().json()
        local.reason=r.get('clarificationQuestion')
        updated=c.get(f'ai/workflows/conversations/{local.cid}/drafts').raise_for_status().json()[0]
        assert updated['revision']==d['revision']+1 and updated['status']=='DRAFT_READY'
        days=updated['payload']['days']
        def signature(items):return [{k:v for k,v in e.items() if k!='sessionId'} for e in items]
        for k,day in days.items():
            assert signature(day['exercises'])==signature(p['days'][{a:z,z:a}.get(k,k)]['exercises'])
        for k,original in p['nutritionPlan']['days'].items():
            current=updated['payload']['nutritionPlan']['days'][k]
            if k not in (a,z):
                assert original==current
            else:
                def confirmed(day):
                    return [{field:v for field,v in row.items() if field!='suggestedTime'} for row in day['meals']]
                assert confirmed(current)==confirmed(original)
                local.adjusted += int(original['meals']!=current['meals'])
        d=updated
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
b.verify=lambda c,j,p,t:verify(c,j,local.payload,t)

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
    row=b.one(c,j,'V27 paired')
    c.close()
    row.update(existing=local.existing,suggestionDays=local.adjusted,edit=local.edit,question=local.reason,job=j)
    if local.stage:row['stage']=local.stage
    (dest/'result.json').write_text(json.dumps(row,ensure_ascii=False),encoding='utf8')
    print(j['id'],row['stage'],row.get('error',''),flush=True)
    return row

cases=list(jobs())
ids=set(map(int,sys.argv[3:])) or set(range(100))
with ThreadPoolExecutor(4) as pool:
    for offset in (0,50):
        list(pool.map(run,[j for j in cases[offset:offset+50] if j['id'] in ids]))

