"""Paired planner benchmark. Only synthetic drafts. No business writes."""
import asyncio, datetime as dt, json, os, sys, time, contextvars
from pathlib import Path
from dotenv import dotenv_values

root = Path(__file__).resolve().parents[1]
out = root / 'scratch/v26' / sys.argv[1]
out.mkdir(parents=True, exist_ok=False)
os.chdir(root/'services/ai-service')
sys.path.insert(0,os.getcwd())
os.environ.update(OPENAI_API_KEY=dotenv_values('.env')['OPENAI_API_KEY'], F01_PROVIDER='openai',
                  LANGSMITH_TRACING='false', AI_AGENT_V26_ENABLED=str(sys.argv[1].startswith('26')).lower())
for n in '2 4 5 6 7 8 14 16 17 18 19 20 21 22 221 23 24 25'.split():
    os.environ[f'AI_AGENT_V{n}_ENABLED']='true'
from app.agent_v2 import dialogue_v7 as graph, semantic_v7 as model
from app.agent_v2.planner_v14 import PlannerTrace

trace=contextvars.ContextVar('trace')
post=model._post
async def record(c,url,key,payload):
    event={'input':payload}
    trace.get().append(event)
    event['output']=await post(c,url,key,payload)
    return event['output']
model._post=record

def cases():
    for i in range(100):
        k=i//25
        start=dt.date(2026,12,24)+dt.timedelta(weeks=i//7)
        day=start+dt.timedelta(days=(i+1)%7)
        label=['thứ 2','thứ 3','thứ 4','thứ 5','thứ 6','thứ 7','chủ nhật'][day.weekday()]
        if i%3==1: label=day.strftime('%d/%m/%Y')
        name=['nhảy dây','Push Up','Air Squat','Plank','Bird Dog'][i%5]
        hour=10+i%10
        sets=1+i%4
        msg=[f'hãy thêm bài {name} vào {hour} giờ ngày {label}',
             f'xóa bài {name} ngày {label}',
             f'sửa bài {name} thành {sets} hiệp ngày {label}',
             f'thêm bài {name} vào buổi tập ngày {label}'][k]
        expected=dict(kind=['ADD_SESSION','REMOVE_EXERCISE','UPDATE_EXERCISE','ADD_EXERCISE'][k],
                      date=str(day),exercise=name,time=f'{hour:02}:00' if not k else None,sets=sets if k==2 else None)
        dates=[str(start+dt.timedelta(days=j)) for j in range(7)]
        yield i,expected,dict(message=msg,today=str(start),startDate=str(start),durationDays=7,
            context='BOTH',collecting=False,missing=[],pendingScope='BOTH',canRemember=True,
            role='STUDENT',allowModel=True,media='NONE',currentFrequency=7,
            memory=dict(workoutDates=dates,facts=dict(preferredSessionMinutes=60,preferredDaysPerWeek=7,
               temporaryGoal='MUSCLE_GAIN',equipment=['BARBELL'],allowBodyweight=True,noLimitations=True),
               maxCalls=2,timeoutMs=8000))

async def main():
    sem=asyncio.Semaphore(4)
    async def run(i,expected,data):
        async with sem:
            trace.set([])
            start=time.monotonic()
            row=dict(id=i,expected=expected,request=data,raw=trace.get(),ok=False)
            try:
                d,u=await graph.dialogue(graph.DialogueRequest(**data),usage=PlannerTrace())
                row.update(decision=d.model_dump(mode='json'),calls=u.calls,tokens=(u.input_tokens or 0)+(u.output_tokens or 0))
                ops=row['decision'].get('operations') or []
                row['ok']=d.action=='EDIT' and len(ops)==1 and all(ops[0].get(k)==v for k,v in expected.items())
            except Exception as e:
                row['error']=str(e)[:250]
            row['ms']=round(1000*(time.monotonic()-start))
            (out/f'{i:03}.json').write_text(json.dumps(row,ensure_ascii=False,default=str),encoding='utf8')
            if i==0:print(row.get('error'),row.get('decision'),flush=True)
            return row['ok']
    print(sum(await asyncio.gather(*(run(*case) for case in cases()))))
asyncio.run(main())
