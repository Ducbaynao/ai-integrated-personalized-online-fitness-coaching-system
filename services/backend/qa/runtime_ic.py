"""Loopback launcher. Only the local operator can provision synthetic sessions."""
import base64
import hashlib
import hmac
import json
import time
import runtime as q

original = q.provision

def provision():
    original()
    q.sql("""create table public.qa_session(
        id uuid primary key,actor uuid references public.qa_actor,
        subject uuid references public.qa_actor,expires timestamptz not null,
        revoked boolean not null default false)""")

def issue(actor,ttl=600):
    if actor not in (q.owner,q.other,q.trainer) or ttl>600:
        raise ValueError("synthetic actor or expiry")
    subject=q.other if actor==q.trainer else actor
    sid=q.uid()
    now=int(time.time())
    expiry=now+int(ttl)
    q.sql(f"""insert into public.qa_session values
        ('{sid}','{actor}','{subject}',to_timestamp({expiry}),false)""")
    def enc(x):
        return base64.urlsafe_b64encode(x).rstrip(b'=')
    payload=dict(jti=sid,qa_subject=subject,iss="fitness-coaching-backend",
        sub=actor,iat=now,exp=expiry,email=actor+"@fit.local",
        roles=["TRAINER" if actor==q.trainer else "STUDENT"])
    msg=enc(b'{"alg":"HS256"}')+b'.'+enc(json.dumps(payload).encode())
    return (msg+b'.'+enc(hmac.digest(q.jwt.encode(),msg,"sha256"))).decode()

cache={}
def token(actor,ttl=600):
    if ttl!=600:
        return issue(actor,ttl)
    if actor not in cache or cache[actor][0]<time.time():
        cache[actor]=(time.time()+540,issue(actor))
    return cache[actor][1]

if __name__=="__main__":
    import smoke
    import sessions
    original_smoke=smoke.smoke
    def exercise(runtime):
        original_smoke(runtime)
        sessions.exercise(runtime,issue)
    smoke.smoke=exercise
    q.provision=provision
    q.token=token
    q.run()
