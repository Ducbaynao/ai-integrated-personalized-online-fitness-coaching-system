import json,time,sys
from pathlib import Path
import langgraph_v21_bench as b
out=Path("scratch/v28")/("cases-"+str(int(time.time())))
out.mkdir()
from datetime import date
if date.today()!=date(2026,12,25):
    raise SystemExit("Replay fixture requires 25 December 2026 in Asia/Ho_Chi_Minh")
c=b.client(34,retest=True)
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
    cid=c.post('ai/conversations',json={'actorRole':'STUDENT','title':'V28 replay'}).raise_for_status().json()['conversationId']
    print(out,cid,flush=True)
    turn('lên lịch tập luyện và thực đơn dinh dưỡng trong 6 ngày cho tôi')
    d=turn('Tăng cơ')
    for item in [dict(preferredDaysPerWeek=7),dict(preferredSessionMinutes=60),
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
write("created",d)
for i,msg in enumerate(["thêm bài nhảy dây vào thứ 6 cho tôi","thêm bài nhảy dây vào thứ 6 tuần này 4 hiệp","nhảy dây 25/6/2026 20:00 5 hiệp","tạo thêm lịch tập vào thứ 4 tuần sau","Nhảy dây lúc 10:00 nhé"],1):
    previous=d
    d=turn(msg)
    write(str(i),d)
    print(i,d['revision']-previous['revision'],[(k,sum(x['sets'] for x in v['exercises']),[x['time'] for x in v['exercises'] if x['displayName']=='Nhảy dây']) for k,v in d['payload']['days'].items()],flush=True)
