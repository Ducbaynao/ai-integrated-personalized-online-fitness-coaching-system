import sys,os,asyncio,json
from pathlib import Path
from types import SimpleNamespace
from dotenv import dotenv_values
base=Path("services/ai-service").resolve()
sys.path[:0]=[str(base),str(base/"tests")]
os.environ.update(OPENAI_API_KEY=dotenv_values(base/'.env')['OPENAI_API_KEY'],AI_V28_TRACE_DIR=str(Path("scratch/v28/probe").resolve()),AI_AGENT_V28_ENABLED='true',AI_AGENT_V26_ENABLED='true',F01_PROVIDER='openai',OPENAI_MODEL='gpt-4o-mini')
from test_semantic_v7 import request
from app.agent_v2.exercise_v28 import plan
for i in [21,25,30]:
    r=json.loads(Path(f"scratch/v28/main/{i}/result.json").read_text(encoding="utf8"))
    q=request(context="BOTH",message=r['edit'],startDate=r['job']['start'],durationDays=7,allowModel=True)
    print(asyncio.run(plan(q,SimpleNamespace(calls=0,input_tokens=0,output_tokens=0))).action)
for p in Path('scratch/v28/probe').glob('*.json'):
    print(json.loads(p.read_text(encoding='utf8'))['response']['choices'][0]['message']['content'])
