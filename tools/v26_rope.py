"""Synthetic replay only. Requires a fresh isolated V26 database and the original local date."""
import json, time, sys
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path
import langgraph_v21_bench as b

if datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date().isoformat() != "2026-12-24":
    raise SystemExit("Select a fresh Thursday fixture and its Friday/Monday before replay.")
out = Path('scratch/v26/rope') / str(int(time.time()))
out.mkdir(parents=True)
c = b.client(29)
if c.get("planner/active-selection").raise_for_status().json()["active"]:
    raise SystemExit("Use a fresh isolated test account with no active calendar.")
def trace(r):
    r.read()
    with (out/'trace.jsonl').open('a',encoding='utf8') as f:
        print(json.dumps([r.request.url.path,r.request.content.decode(),r.status_code,r.text],ensure_ascii=False),file=f)
c.event_hooks['response'].append(trace)
def write(name,data):
    (out/(name+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
def draft():
    return c.get(f'ai/workflows/conversations/{cid}/drafts').raise_for_status().json()[0]
def turn(msg):
    r=c.post(f'ai/conversations/{cid}/turns',json=dict(message=msg,operationKey=b.key()))
    print(r.status_code,r.text[:450],flush=True)
    r.raise_for_status()
    return draft()

if len(sys.argv)==1:
    cid=c.post('ai/conversations',json={'actorRole':'STUDENT','title':'V26 rope'}).raise_for_status().json()['conversationId']
    print(out,cid,flush=True)
    turn('lên lịch tập luyện và thực đơn dinh dưỡng trong 7 ngày cho tôi')
    d=turn('Tăng cơ')
    for item in [dict(preferredDaysPerWeek=7),dict(preferredSessionMinutes=60),
                 dict(equipment=['BARBELL'],allowBodyweight=True,bodyweightOnly=False),dict(noLimitations=True)]:
        r=c.post('ai/workflows/drafts/'+d['draftId']+'/clarify',json=dict(expectedRevision=d['revision'],commandKey=b.key(),
            clarificationType='PROVIDE_RANGE_PREFERENCES',selection=item))
        r.raise_for_status()
        d=draft()
        print(d['revision'],d['status'],(d.get('clarification') or {}).get('graphAction'),flush=True)
    if (d.get('clarification') or {}).get('graphAction')=='RETRY':
        d=turn('Thử lại')
    d=turn('Không dị ứng')
    assert d['status']=='DRAFT_READY'
    d=turn('thứ 2 tôi bận rồi nghỉ nhé')
else:
    cid=sys.argv[1]
    d=draft()
write('before',d)
days=d['payload']['days']
fri='2026-12-25'
old=days[fri]['exercises']
assert old and not days['2026-12-28']['exercises']
d=turn('hãy thêm bài nhảy dây vào 10 giờ ngày thứ 6')
write('after',d)
new=d['payload']['days'][fri]['exercises']
print([(x['displayName'],x['time']) for x in new],flush=True)
assert new[:-1]==old and new[-1]['time']=='10:00' and new[-1]['displayName']=='Nhảy dây'
assert new[-1]['sessionId']!=old[0]['sessionId']
assert all(d['payload']['days'][key]==day for key,day in days.items() if key!=fri)
assert d["status"]=="DRAFT_READY",d.get("missingData")
title='V26 '+b.key()[:6]
r=b.save(c,d,title)
print('save',r.status_code,r.text[:220])
r.raise_for_status()
t=next(t for t in c.get('planner/templates?includeDated=true').json() if t['name']==title)
write('template',t)
r=b.apply(c,t,'2026-12-24')
print('apply',r.status_code,r.text[:250])
r.raise_for_status()
m=c.get('planner/months/2026-12').raise_for_status().json()
write('month',m)
ex=m['days']['25']['exercises']
print([(e.get('name'),e.get('time'),e.get('sessionId')) for e in ex])
assert len(ex)==len(new) and any(e['time']=='10:00' and 'Nhảy dây' in str(e) for e in ex)
assert not m['days']['28']['exercises']
assert sorted(x['time'] for x in new)==sorted(x['time'] for x in ex)
print('VERIFIED')

