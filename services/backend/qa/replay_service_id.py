"""QA replay service, copied under the standalone network guard."""
import sqlite3, hashlib, json, sys
from pathlib import Path
from fastapi import FastAPI, Depends
import uvicorn
from app.api.routes import context_qa as qa
from app.qa.r2.contract import Snapshot2,Result2

def main():
    qa.settings.environment="qa"
    qa.settings.internal_service_key=sys.stdin.readline().strip()
    assert len(qa.settings.internal_service_key)==64
    app=FastAPI()
    @app.get("/health")
    def health():return {"mode":"synthetic"}
    @app.post("/internal/v1/workflows/intent/interpret/context",dependencies=[Depends(qa.verify_internal_service_key)])
    def replay(q:Snapshot2):
        p=Path('../../..').resolve()/'ai-service/target/cv13-m42ic-recovery2-ib01/session.db'
        assert hashlib.sha256(p.read_bytes()).hexdigest()=='59da75f9a9cefee9d7ab00ea6e2ab960843dbbda8a2c7a61def9ab37d41ec9f7'
        db=sqlite3.connect(p.as_uri()+'?mode=ro&immutable=1',uri=True)
        result=Result2.model_validate_json(json.dumps(json.loads(db.execute("select result from calls where stage='generation'").fetchone()[0])['answer']))
        db.close()
        if q.temporary:
            from app.qa.r2.fake import observation
            from app.qa.r2.contract import evaluate
            from app.qa.r2.diagnostics import Trace,Stop
            cases={
                "Bắt đầu từ tuần sau.":[("start","NEXT_WEEK","tuần sau")],
                "Tôi có hai quả tạ 5kg.":[("equipment","WEIGHTS","hai quả tạ 5kg"),("count","2","hai quả tạ 5kg"),("kg","5","5kg")],
                "Mỗi buổi khoảng 45 phút.":[("minutes","45","45 phút")],
                "Tôi muốn tập vào buổi tối.":[("window","EVENING","buổi tối")],
                "À đổi thành 4 buổi mỗi tuần.":[("frequency","4","4 buổi mỗi tuần")],
                "Tôi không tập được thứ tư.":[]
            }
            facts=[observation(*v) for v in cases[q.message]]
            if q.message.startswith("À"):facts[0]["corrected"]=True
            obj={"intent":"INFORM","operation":"INFORM","scope":"PLAN","domain":"WORKOUT","facts":facts,"changes":[],"clarification":False}
            ans=evaluate(Trace("offline","fake"),obj,q,Stop)["answer"]
            print("FAKE",ans["decision"],q.today,flush=True)
            return ans
        assert q.message=="Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi." and not q.confirmed and not q.temporary
        print("REPLAY",result.decision,flush=True)
        return result
    uvicorn.run(app,host="127.0.0.1",port=int(sys.argv[1]),access_log=False)
