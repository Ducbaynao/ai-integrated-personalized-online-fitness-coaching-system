import sys,json
sys.argv.append("--integration")
import runtime as q
import runtime_ic as sessions
import integration
start=q.start

def launch(kind):
    if kind=="fake":
        for name,module in [("qa/fake","fake"),("standalone_qa","server")]:
            p=q.root/("app/"+name+".py")
            prefix=(q.ai/"app/standalone_qa.py").read_text().split("import uvicorn")[0]
            p.write_text(prefix+"from app.qa.r2."+module+" import main\nmain()\n")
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

    for mode in "ABCDEFGHIJKLMNOPQRSTUV":
        before=fingerprint()
        assert q.request(q.fake,"/control/"+mode,{},{"X-Internal-Service-Key":q.key})[0]==200
        c=q.chat()
        text="Lên khung tập tăng cơ 5 tuần ở nhà, tuần 3 buổi."+{"M":" Giảm cân.","U":" Ăn cá hồi áp chảo.","V":" Không phải 4 buổi, chỉ 3 buổi."}.get(mode,"")
        msg=q.turn(c,text)["assistantMessage"]
        assert fingerprint()==before
        if mode in "KNOP":
            print(mode,msg,flush=True)
            assert "chưa kiểm tra" in msg
            continue
        data=json.loads(q.sql(f"select body from public.qa_preview where chat='{c}'"))
        fields=data["fields"]
        print(mode,fields,msg,data.get("blocker"),flush=True)
        assert not data.get("target") and not data.get("proposal")
        assert fields["days"]==["35"] and fields["location"]==["HOME"] and fields["frequency"]==["3"]
        if mode in "JLMT":
            assert "mục tiêu" in msg and data["blocker"]=="CONFLICT"
        else:
            assert fields["goal"]==["GAIN"] and "?" in msg
        if mode=="U":assert fields["food"]==["cá hồi áp chảo"]
        if mode=="Q":assert "time" not in fields and data["blocker"]=="CONFLICT"
        if mode=="S":assert "chỉnh" in msg
        if mode in "ABCDEFGHIRV":assert data["blocker"]=="START" and "bắt đầu" in msg
    ai=(q.root/"ai.log").read_text()
    assert ai.count("VALID []")==13 and ai.count("PARTIAL [")==5 and ai.count("REJECTED")==4

q.start=launch
q.provision=sessions.provision
q.token=sessions.token
integration.exercise=exercise
q.run()
