"""Isolated integration probe. Reapply a known synthetic template, then create another for its dates."""
import sys,json,time
from pathlib import Path
import langgraph_v21_bench as b
v=sys.argv[1]
root=Path('scratch/v27')
ref=json.loads((root/v/'18/result.json').read_text(encoding='utf8'))
out=root/f'overlap-{v}-{int(time.time())}'
out.mkdir()
job=ref['job']
c=b.client({'baseline':31,'final':32}[v])
def log(r):
    r.read()
    with (out/'trace.jsonl').open('a',encoding='utf8') as f:
        print(json.dumps([r.request.url.path,r.request.content.decode(),r.status_code,r.text],ensure_ascii=False),file=f)
c.event_hooks['response'].append(log)
def templates():
    return c.get('planner/templates?includeDated=true').raise_for_status().json()
def state():
    return dict(month=c.get('planner/months/2027-10').raise_for_status().json(),
                active=c.get('planner/active-selection').raise_for_status().json())
def write(key,val):
    (out/(key+'.json')).write_text(json.dumps(val,ensure_ascii=False,indent=2),encoding='utf8')
t=next(x for x in templates() if x['id']==ref['template'])
assert job['start']=='2027-10-02' and t['name'].startswith('V27 paired')
b.apply(c,t,job['start']).raise_for_status()
before=state()
write('before',before)
assert before['active']['templateId']==t['id']
assert all(before['month']['days'][str(n)]['exercises'][0]['time']=='06:00' for n in range(2,8))
save=b.save
apply=b.apply
def safe_save(c,d,title):
    write('draft',d)
    assert state()==before
    r=save(c,d,title)
    after=state()
    write('after-save',after)
    assert after==before
    return r
def safe_apply(c,t,start):
    old=c.post
    def guard(url,**kw):
        body=kw['json']
        for override in [dict(replaceConfirmed=False),dict(expectedSelectionVersion=body['expectedSelectionVersion']-1)]:
            r=old(url,json={**body,**override,'commandKey':b.key()})
            print('rejected',r.status_code,r.text[:100],flush=True)
            assert r.status_code in (400,409,422) and state()==before
        return old(url,**kw)
    c.post=guard
    try:return apply(c,t,start)
    finally:c.post=old
b.save=safe_save
b.apply=safe_apply
job['message']='Tạo giáo án tập luyện và thực đơn mới trong 7 ngày từ 02/10/2027'
r=b.one(c,job,'Overlap')
write('after',state())
write('result',r)
print(out,r)
if r['ok']:
    assert state()['active']['templateId']==r['template']!=t['id']
    assert {t['id'],r['template']}<={x['id'] for x in templates()}
else:
    assert state()==before

