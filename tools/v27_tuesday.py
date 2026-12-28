import json,time,sys
from pathlib import Path
import langgraph_v21_bench as b
out=Path("scratch/v27")/("tuesday-"+str(int(time.time())))
out.mkdir()
from datetime import date
if date.today()!=date(2026,12,25):
    raise SystemExit("Replay fixture requires 25 December 2026 in Asia/Ho_Chi_Minh")
c=b.client(32)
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
    cid=c.post('ai/conversations',json={'actorRole':'STUDENT','title':'V27 Tuesday'}).raise_for_status().json()['conversationId']
    print(out,cid,flush=True)
    turn('lên lịch tập luyện và thực đơn dinh dưỡng trong 7 ngày cho tôi')
    d=turn('Tăng cơ')
    for item in [dict(preferredDaysPerWeek=6),dict(preferredSessionMinutes=60),
                 dict(equipment=['DUMBBELL'],allowBodyweight=True,bodyweightOnly=False),dict(noLimitations=True)]:
        r=c.post('ai/workflows/drafts/'+d['draftId']+'/clarify',json=dict(expectedRevision=d['revision'],commandKey=b.key(),
            clarificationType='PROVIDE_RANGE_PREFERENCES',selection=item))
        r.raise_for_status()
        d=draft()
        print(d['revision'],d['status'],(d.get('clarification') or {}).get('graphAction'),flush=True)
    if (d.get('clarification') or {}).get('graphAction')=='RETRY':
        d=turn('Thử lại')
    d=turn('Không dị ứng')
    assert d['status']=='DRAFT_READY'
else:
    cid=sys.argv[1]
    d=draft()
a,z,thu="2026-12-29","2026-12-30","2026-12-31"
assert a in d['payload']['days']
write('created',d)
def items(d,key):return d['payload']['days'][key]['exercises']
msg='đổi lịch tập từ thứ 3 tuần sau sang thứ 4 tuần sau'
if items(d,z):
    assert items(d,a) and not items(d,thu)
    blocked=turn(msg)
    assert blocked['revision']==d['revision']
    d=turn('chuyển lịch tập từ ngày 30/12/2026 sang ngày 31/12/2026')
assert items(d,a) and not items(d,z)
write('before',d)
e=turn(msg)
write('after',e)
assert e['status']=='DRAFT_READY' and not items(e,a)
def sig(rows):return [{k:v for k,v in row.items() if k!='sessionId'} for row in rows]
assert sig(items(e,z))==sig(items(d,a))
assert all(day==e['payload']['days'][k] for k,day in d['payload']['days'].items() if k not in (a,z))
def confirmed(plan):
    return {key:[{k:v for k,v in m.items() if k!='suggestedTime'} for m in day['meals']]
            for key,day in plan['payload']['nutritionPlan']['days'].items()}
assert confirmed(d)==confirmed(e)
month='planner/months/2026-12'
before=c.get(month).raise_for_status().json()
title='Tuesday '+b.key()[:6]
b.save(c,e,title).raise_for_status()
assert before==c.get(month).raise_for_status().json()
t=next(t for t in c.get('planner/templates?includeDated=true').json() if t['name']==title)
b.apply(c,t,'2026-12-25').raise_for_status()
write('calendar',c.get(month).raise_for_status().json())
write('verified',b.verify(c,dict(start='2026-12-25',frequency=6),e['payload'],t))
print('VERIFIED')
