import sys,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"qa"))
sys.argv.append("--integration")
import runtime as q
import runtime_ic as sessions
import integration
start=q.start

def launch(kind):
    if kind=="fake":return
    if kind=="ai":
        dst=q.root/"app/standalone_qa.py"
        prefix=dst.read_text().split("import uvicorn")[0]
        local=Path(__file__).with_name("replay_service_id.py")
        (q.root/"app/replay_service_id.py").write_bytes(local.read_bytes())
        dst.write_text(prefix+"from app.replay_service_id import main\nmain()",encoding="utf8")
    start(kind)
def exercise(q):
    def fingerprint():
        return q.sql(
            "select md5(string_agg(x,'' order by x)) from ("
            + " union all ".join(
                "select to_jsonb(t)::text x from fitness." + n + " t"
                for n in "ai_workflow_drafts ai_workflow_draft_revisions monthly_planner_templates monthly_planner_months fitness_goals student_profiles food_log_items daily_nutrition_targets".split()
            )
            + ") z"
        )

    before=fingerprint()
    c=q.chat()
    msg=q.turn(c,"Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi.")["assistantMessage"]
    assert fingerprint()==before
    data=json.loads(q.sql(f"select body from public.qa_preview where chat='{c}'"))
    print(msg,data.get("blocker"),data.get("fields"))
    assert not data.get("target") and not data.get("proposal")
    core={"frequency":["3"],"goal":["GAIN"],"location":["HOME"],"days":["35"]}
    assert data["fields"]==core and data["semanticStatus"]=="PARTIAL" and data["mode"]=="CREATE"
    assert data["blocker"]=="START" and "bắt đầu" in msg and "5 tuần" in msg
    print({k:e["reason"] for k,e in data["evidence"].items()})
    for text in ["Bắt đầu từ tuần sau.","Tôi có hai quả tạ 5kg.","Mỗi buổi khoảng 45 phút.","Tôi muốn tập vào buổi tối.","À đổi thành 4 buổi mỗi tuần.","Tôi không tập được thứ tư."]:
        answer=q.turn(c,text)["assistantMessage"]
        data=json.loads(q.sql(f"select body from public.qa_preview where chat='{c}'"))
        print("FAKE",answer,data["fields"],data["blocker"],flush=True)
        assert not data.get("target") and not data.get("proposal") and fingerprint()==before
        if text.startswith("À"):core["frequency"]=["4"]
        assert "thử lại" not in answer and not data["executable"]
        assert core.items()<=data["fields"].items()
    fields=data["fields"]
    assert {"equipment":["WEIGHTS"],"count":["2"],"kg":["5"],"minutes":["45"],"window":["EVENING"],"busy":["WED"]}.items()<=fields.items()
    import datetime
    trace=(q.root/"ai.log").read_text()
    assert "REPLAY PARTIAL" in trace and trace.count("FAKE ")==6
    today=datetime.date.fromisoformat(next(x for x in trace.splitlines() if x.startswith("FAKE ")).split()[-1])
    assert fields["endDate"]==[(datetime.date.fromisoformat(fields["date"][0])+datetime.timedelta(days=34)).isoformat()]
    assert data["semanticStatus"]=="PARTIAL" and not data["unresolved"]
    assert fields["date"]==[(today+datetime.timedelta(days=7-today.weekday())).isoformat()]
    print("REPLAY PASS",before,fingerprint())
q.start=launch
q.provision=sessions.provision
q.token=sessions.token
integration.exercise=exercise
q.run()
