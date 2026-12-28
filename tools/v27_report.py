from pathlib import Path
from collections import Counter
import json, statistics
root=Path('scratch/v27')
def read(f): return json.loads(f.read_text(encoding='utf8'))
def group(name):
    return {r['id']:r for f in (root/name).glob('*/result.json') if (r:=read(f))}
def summarize(g):
    stages=Counter(r['stage'] for r in g.values())
    return dict(count=len(g),passed=sum(r['ok'] for r in g.values()),stages=stages,
        medianPassedMs=statistics.median([r['ms'] for r in g.values() if r['ok']] or [0]),
        create=sum(r['ok'] for i,r in g.items() if i<50),
        move=sum(r['ok'] for i,r in g.items() if i>=50 and i%2==0),
        swap=sum(r['ok'] for i,r in g.items() if i>=50 and i%2==1),
        suggestions=sum(r.get('suggestionDays',0) for r in g.values()),
        overlap=sum(bool(r.get('existing')) for r in g.values() if r['ok'] and r['id']>=50))
data={s:group(s) for s in ['baseline','baseline-retry','main','final','retry']}
stats={s:summarize(g) for s,g in data.items()}
for original,replay in [('baseline','baseline-retry'), ('final','retry')]:
    combined={i:data[replay].get(i,row) if not row['ok'] else row for i,row in data[original].items()}
    stats[original+'-with-retries']=summarize(combined)
print(json.dumps(stats,ensure_ascii=False,indent=1))
paired=[]
for i in range(100):
    row={s:g[i] for s,g in data.items() if i in g}
    if row:
        assert all(r['job']==next(iter(row.values()))['job'] for r in row.values())
        paired.append(row)
for key,value in [('metrics',stats),('paired',paired)]:
    (root/(key+'.json')).write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf8')

