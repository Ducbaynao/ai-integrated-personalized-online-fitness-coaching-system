from pathlib import Path
import sys, os, socket, subprocess
from dotenv import dotenv_values
sys.path.insert(0,str(Path.cwd()/"tools"))
import run_domain_agent_eval as qa
args=qa.build_parser().parse_args()
assert not Path(args.run_dir).exists()
assert not subprocess.check_output(["docker","ps","-a","--filter",f"name=ag-dom-eval-{args.pg_port}","--format","{{.Names}}"]).strip()
for port in [args.pg_port,args.fastapi_port,args.backend_port,args.proxy_port]:
    with socket.socket() as sock: sock.bind(("127.0.0.1",port))
os.environ["SPRING_APPLICATION_JSON"]='{"VERIFICATION_EMAIL_MODE":"mailpit","server.address":"127.0.0.1"}'
os.environ["PLAN_RANGE_PROVIDER"]="openai"
os.environ["OPENAI_API_KEY"]=dotenv_values(qa.DEFAULT_AI_ENV)["OPENAI_API_KEY"]
assert os.environ["OPENAI_API_KEY"]
original=qa.build_synthetic_fixture_Bundle
from secrets import token_hex
from uuid import UUID
password=token_hex(18)
original_http=qa.http_json
def request(method,url,headers=None,body=None,timeout=30.0):
    if url.endswith("/publish"):
        vid=UUID(url.split("/")[-2])
        digest=qa.run_psql(f"ag-dom-eval-{args.pg_port}","fitness_app","dom_eval",f"SELECT content_hash FROM fitness.knowledge_versions WHERE id='{vid}'")
        body=dict(reason="Isolated QA published corpus",expectedContentHash=digest,stepUpPassword=password)
    return original_http(method,url,headers,body,timeout)
qa.http_json=request
def seed(*a,**kw):
    bundle=original(*a,**kw)
    student=qa.SYNTHETIC_ACTORS['s_dom2']
    trainer=qa.SYNTHETIC_ACTORS['t_dom2']
    bundle["seed_sql"]+=f"""
    SET search_path TO fitness,public;
    UPDATE users SET password_hash=crypt('{password}',gen_salt('bf',10)) WHERE id='{qa.SYNTHETIC_ACTORS["admin_eval"]}';
    INSERT INTO measurements(id,student_id,metric_definition_id,numeric_value,unit_id,measured_at,source_id,method_id,entered_by,validation_status,created_at)
    SELECT gen_random_uuid(),'{student}',d.id,83.47,d.default_unit_id,now()-interval '2 days',s.id,m.id,'{student}','VALID',now()
    FROM metric_definitions d, measurement_sources s,measurement_methods m WHERE d.code='WEIGHT' AND s.code='MANUAL_STUDENT' AND m.code='USER_SCALE';
    INSERT INTO data_sharing_permissions(id,relationship_id,student_id,trainer_id,data_scope,decision,access_level,valid_from,granted_by)
    VALUES(gen_random_uuid(),'{bundle["rel_id"]}','{student}','{trainer}','BODY_METRICS','ALLOW','VIEW',now()-interval '10 days','{student}');
    """
    return bundle
qa.build_synthetic_fixture_Bundle=seed
import json
os.environ["NUTRITION_MEAL_PLAN_PROVIDER"]="openai"
user=qa.SYNTHETIC_ACTORS['s_dom1']
def setup(*a,**kw):
    b=seed(*a,**kw)
    # Legacy grants without history_from do not authorize check-in details.
    b["seed_sql"]=b["seed_sql"].replace("access_level, valid_from, granted_by)\nVALUES\n  (","access_level, history_from, valid_from, granted_by)\nVALUES\n  (").replace("::data_access_level, clock_timestamp() - interval '19 days',","::data_access_level, clock_timestamp() - interval '19 days', clock_timestamp() - interval '19 days',")
    b["seed_sql"]+=f"""
    UPDATE student_profiles SET training_experience_level='INTERMEDIATE',training_experience_months=12,available_days_per_week=4,preferred_session_minutes=35,onboarding_completed_at=now() WHERE user_id='{user}';
    INSERT INTO user_settings(user_id,week_starts_on) VALUES ('{user}',1) ON CONFLICT DO NOTHING;
    INSERT INTO equipment(code,name,is_active) VALUES ('DUMBBELL','Dumbbell',true) ON CONFLICT DO NOTHING;
    INSERT INTO muscle_groups(code,name) VALUES ('QA_PRIMARY','QA primary') ON CONFLICT DO NOTHING;
    WITH times AS (SELECT ((now() at time zone 'Asia/Ho_Chi_Minh')::date+2)+time '18:00' AS local_start)
    INSERT INTO planned_workouts(id,student_id,workout_plan_session_id,planned_start_at,planned_end_at,original_planned_start_at,
            status,version,created_by,schedule_timezone,schedule_local_start,schedule_local_end,schedule_start_utc_offset,schedule_end_utc_offset)
    SELECT gen_random_uuid(),'{user}',s.id,local_start at time zone 'Asia/Ho_Chi_Minh',
        (local_start+interval '50 minutes') at time zone 'Asia/Ho_Chi_Minh',local_start at time zone 'Asia/Ho_Chi_Minh',
        'SCHEDULED',1,'{user}','Asia/Ho_Chi_Minh',local_start,local_start+interval '50 minutes','+07:00','+07:00'
    FROM workout_plan_sessions s CROSS JOIN times WHERE s.session_focus='Upper Push & Squat' LIMIT 1;
    UPDATE exercises SET difficulty='BEGINNER' WHERE code LIKE 'SYN_%';
    UPDATE exercise_variations SET difficulty='BEGINNER' WHERE code LIKE 'SYN_%';
    INSERT INTO exercises(id,code,name,difficulty,admin_status,created_by)
    SELECT gen_random_uuid(),'COMBO_'||x, x,'BEGINNER','ACTIVE','{user}' FROM unnest(ARRAY['Floor Press','Shoulder Press','Romanian Deadlift','Biceps Curl','Lateral Raise','Reverse Lunge','Calf Raise']) x;
    INSERT INTO exercise_variations(id,exercise_id,code,name,difficulty,is_default,is_active)
    SELECT gen_random_uuid(),id,code||'_VAR','Dumbbell '||name,'BEGINNER',true,true FROM exercises WHERE code LIKE 'COMBO_%';
    INSERT INTO exercise_equipment(exercise_variation_id,equipment_id,requirement)
    SELECT v.id,e.id,'REQUIRED' FROM exercise_variations v,equipment e WHERE e.code='DUMBBELL' AND (v.code LIKE 'COMBO_%' OR v.code LIKE 'SYN_%') ON CONFLICT DO NOTHING;
    INSERT INTO exercises(id,code,name,difficulty,admin_status,created_by)
    SELECT gen_random_uuid(),'FREE_'||x, x,'BEGINNER','ACTIVE','{user}' FROM unnest(ARRAY['Air Squat','Push Up','Plank','Bird Dog','Dead Bug','Glute Bridge','Wall Sit','Side Plank','Jumping Jack','Step Back Lunge','Mountain Climber','Superman']) x;
    INSERT INTO exercise_variations(id,exercise_id,code,name,difficulty,is_default,is_active)
    SELECT gen_random_uuid(),id,code||'_VAR',name,'BEGINNER',true,true FROM exercises WHERE code LIKE 'FREE_%';
    INSERT INTO equipment(code,name,is_active) VALUES ('BODYWEIGHT','Bodyweight',true) ON CONFLICT DO NOTHING;
    INSERT INTO exercise_equipment(exercise_variation_id,equipment_id,requirement)
    SELECT v.id,e.id,'REQUIRED' FROM exercise_variations v,equipment e WHERE e.code='BODYWEIGHT' AND v.code LIKE 'FREE_%' ON CONFLICT DO NOTHING;
    INSERT INTO exercise_muscles(exercise_variation_id,muscle_group_id,involvement)
    SELECT v.id,g.id,'PRIMARY' FROM exercise_variations v CROSS JOIN muscle_groups g WHERE g.code='QA_PRIMARY' ON CONFLICT DO NOTHING;
    """
    return b
qa.build_synthetic_fixture_Bundle=setup
def cases(student,trainer,empty):
    from datetime import datetime, timedelta, timezone
    overlap = (datetime.now(timezone(timedelta(hours=7))) + timedelta(days=2)).strftime("%d/%m/%Y")
    result=[("REVIEW19",student,{"actorRole":"STUDENT","title":"REVIEW19"},[
        "Này","Tạo lịch tập và thực đơn trong 19 ngày tiếp theo cho tôi",
        "Tôi bảo lên cả thực đơn cơ mà","Vào bản hiện tại","Tăng cơ","Không có"])]
    return result
qa.build_focused_dev_cases=cases
def monitor(method,url,headers=None,body=None,timeout=30):
    if method=='POST' and url.endswith('/turns') and body.get('message')!='cross-user check':
        res=request(method,url,headers,body,70)
        if body['message'].startswith("Tạo lịch tập"):
            doc=res[1]['workflowDraftSummary']
            api=url.split('/conversations/')[0]+'/workflows/drafts/'+doc['draftId']+'/clarify'
            def step(doc,sel,kind="PROVIDE_RANGE_PREFERENCES"):
                data=dict(expectedRevision=doc['revision'],commandKey="review19-"+str(doc['revision']),clarificationType=kind,selection=sel)
                status,out,_=request("POST",api,headers,data,70)
                print("FORM",status,out.get("revision"),out.get("operationStatus"),out.get("missingData"),(out.get("clarification") or {}).get("reasonCode"),out.get("errorCode"),flush=True)
                if status!=200:
                    print(str(out.get("message"))[:140],flush=True)
                    return doc
                return out
            doc=step(doc,dict(preferredDaysPerWeek=7))
            doc=step(doc,dict(preferredSessionMinutes=75))
            doc=step(doc,dict(equipment=["DUMBBELL","BARBELL","BENCH","CABLE_MACHINE","RESISTANCE_BAND"],bodyweightOnly=False,allowBodyweight=True))
            doc=step(doc,dict(noLimitations=True,limitations=[],requireGeneration=True))
            codes=doc.get('missingData',[])
            if codes and set(codes)<=set(["WF22_EXISTING_WORKOUT_ON_DATE_TIME_UNKNOWN","WF22_CONSECUTIVE_SAME_PRIMARY_MUSCLE_REVIEW","WF22_LIMITATIONS_REQUIRE_HUMAN_REVIEW"]):
                report=doc['payload']['validationReport']
                doc=step(doc,dict(reviewForReferenceSave=True,reviewedFindingCodes=codes,reviewedPlanDigest=report['planDigest'],reviewedCatalogDigest=report['catalogMetadataDigest']),"REVALIDATE_PLAN_RANGE")
        sql="SELECT coalesce(json_agg(json_build_object('draft',draft_id,'rev',revision,'payload',payload_json,'missing',missing_data_json) ORDER BY created_at,revision),'[]') FROM fitness.ai_workflow_draft_revisions WHERE created_by_actor_id='"+user+"'"
        raw=qa.run_psql(f"ag-dom-eval-{args.pg_port}","fitness_app","dom_eval",sql)
        qa.atomic_write_json(Path(args.run_dir)/'versions.json',json.loads(raw))
        code,answer,_=res
        if isinstance(answer,dict):
            print(code,body['message'][:32],str(answer.get('reasonCode')),str(answer.get('assistantMessage') or answer.get('answer') or answer.get('clarificationQuestion') or answer.get('message'))[:250],flush=True)
        return res
    return request(method,url,headers,body,timeout)
qa.http_json=monitor
raise SystemExit(qa.execute_suite(args))


