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
    b["seed_sql"]+=f"""
    INSERT INTO nutrition_catalog_foods(id,fdc_id,data_type,source_release,source_date,status,created_by)
    SELECT gen_random_uuid(),990000+i,'Foundation','2026-04',CURRENT_DATE,'PUBLISHED','{user}' FROM generate_series(1,12) i;
    INSERT INTO nutrition_catalog_revisions(id,food_id,revision_number,name,energy_kcal_per_100g,protein_g_per_100g,carbohydrate_g_per_100g,fat_g_per_100g,source_record_version,source_url,reviewed_by)
    SELECT gen_random_uuid(),id,1,(ARRAY['Cơm trắng','Ức gà chín','Bông cải xanh','Chuối','Yến mạch','Trứng luộc','Sữa chua','Khoai lang','Cá hồi chín','Đậu phụ','Dầu ô liu','Bánh mì'])[fdc_id-990000],100+fdc_id-990000,fdc_id-990000,15,3,'test','https://fdc.nal.usda.gov/food-details/'||fdc_id||'/nutrients','{user}' FROM nutrition_catalog_foods WHERE fdc_id BETWEEN 990001 AND 990012;
    UPDATE nutrition_catalog_foods f SET current_revision_id=r.id FROM nutrition_catalog_revisions r WHERE r.food_id=f.id AND f.fdc_id BETWEEN 990001 AND 990012;
    UPDATE student_profiles SET training_experience_level='INTERMEDIATE',training_experience_months=12,available_days_per_week=3,preferred_session_minutes=45,onboarding_completed_at=now() WHERE user_id='{user}';
    INSERT INTO user_settings(user_id,week_starts_on) VALUES ('{user}',1) ON CONFLICT DO NOTHING;
    INSERT INTO equipment(code,name,is_active) VALUES ('DUMBBELL','Dumbbell',true) ON CONFLICT DO NOTHING;
    UPDATE exercises SET difficulty='BEGINNER' WHERE code LIKE 'SYN_%';
    UPDATE exercise_variations SET difficulty='BEGINNER' WHERE code LIKE 'SYN_%';
    INSERT INTO exercises(id,code,name,difficulty,admin_status,created_by)
    SELECT gen_random_uuid(),'COMBO_'||x, x,'BEGINNER','ACTIVE','{user}' FROM unnest(ARRAY['Floor Press','Shoulder Press','Romanian Deadlift','Biceps Curl','Lateral Raise','Reverse Lunge','Calf Raise']) x;
    INSERT INTO exercise_variations(id,exercise_id,code,name,difficulty,is_default,is_active)
    SELECT gen_random_uuid(),id,code||'_VAR','Dumbbell '||name,'BEGINNER',true,true FROM exercises WHERE code LIKE 'COMBO_%';
    INSERT INTO exercise_equipment(exercise_variation_id,equipment_id,requirement)
    SELECT v.id,e.id,'REQUIRED' FROM exercise_variations v,equipment e WHERE e.code='DUMBBELL' AND (v.code LIKE 'COMBO_%' OR v.code LIKE 'SYN_%') ON CONFLICT DO NOTHING;
    """
    return b
qa.build_synthetic_fixture_Bundle=setup
def cases(student,trainer,empty):
    global prompts
    prompts=[
    'Tạo lịch tập và thực đơn 3 ngày từ ngày mai, tăng cơ, có tạ đơn, không chấn thương, không dị ứng, tập lúc 17h.',
    'Tập 3 buổi/tuần, mỗi buổi 45 phút.',
    'Đổi giờ tập ngày 1 sang 18h và đổi bữa sáng ngày 1 sang 7h15',
    'Đổi bữa sáng ngày đó sang 7h45',
    'Đổi giờ tập ngày 1 sang 19h và đổi bữa sáng ngày 99 sang 8h',
    'Đổi bữa sáng ngày 1 sang 8h15 và chuyển buổi tập ngày 1 sang 16h',
    'Hoàn tác thao tác vừa rồi']
    result=[]
    for n in (7,14,3):
        cid='LONG'+str(n)
        seq=prompts.copy()
        seq[0]=seq[0].replace("3 ngày",f"{n} ngày")
        if n==14:
            seq+=['Đổi giờ tập ngày 8 sang 18h và đổi bữa sáng ngày 14 sang 7h30','Đổi bữa sáng ngày 14 sang 8h']
        result.append((cid,student,{'actorRole':'STUDENT','title':cid},seq))
    return result
qa.build_focused_dev_cases=cases
def monitor(method,url,headers=None,body=None,timeout=30):
    if method=='POST' and url.endswith('/turns') and body.get('message')!='cross-user check':
        res=request(method,url,headers,body,70)
        sql="SELECT coalesce(json_agg(json_build_object('draft',draft_id,'rev',revision,'payload',payload_json,'missing',missing_data_json) ORDER BY created_at,revision),'[]') FROM fitness.ai_workflow_draft_revisions WHERE created_by_actor_id='"+user+"'"
        raw=qa.run_psql(f"ag-dom-eval-{args.pg_port}","fitness_app","dom_eval",sql)
        qa.atomic_write_json(Path(args.run_dir)/'versions.json',json.loads(raw))
        return res
    return request(method,url,headers,body,timeout)
qa.http_json=monitor
raise SystemExit(qa.execute_suite(args))

