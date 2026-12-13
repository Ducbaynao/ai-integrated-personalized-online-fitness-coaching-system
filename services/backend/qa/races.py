"""Synthetic actors only. HTTP requests are real. Deliberate competing writes are SQL fixtures."""

import concurrent.futures
import json
import subprocess


def races(q):
    def gate(action):
        assert (
            q.request(
                q.worker, "/gate/" + action, {}, {"X-Internal-Service-Key": q.key}
            )[0]
            == 200
        )

    def version(c):
        return q.sql(
            f"select coalesce(max(version),0) from public.qa_preview where chat='{c}'"
        )

    student = q.other
    trainer = q.trainer
    rel = q.uid()
    q.sql(f"""insert into coaching_relationships(id,student_id,trainer_id,status,requested_by,requested_at,accepted_at,started_at)
    values('{rel}','{student}','{trainer}','ACTIVE','{student}',now()-interval '2 days',now()-interval '2 days',now()-interval '2 days');
    insert into coaching_periods(id,student_id,mode,coaching_relationship_id,trainer_id,started_at,created_by)
    values(gen_random_uuid(),'{student}','HUMAN_COACH','{rel}','{trainer}',now()-interval '2 days','{trainer}');
    insert into data_sharing_permissions(relationship_id,student_id,trainer_id,data_scope,decision,access_level,valid_from,granted_by)
    select '{rel}','{student}','{trainer}',x::fitness.data_scope_code,'ALLOW','MANAGE',now()-interval '1 day','{student}' from unnest(array['WORKOUT_PLAN','WORKOUT_HISTORY']) x;""")
    changes = {
        "allergy": f"update public.qa_actor set allergies='EGG' where id='{q.owner}'",
        "goal": f"insert into fitness_goals(student_id,title,created_by) values('{q.owner}','QA','{q.owner}')",
        "equipment": f"with e as (insert into equipment(code,name) values('QA_BAND','QA band') returning id) insert into student_equipment(student_id,equipment_id) select '{q.owner}',id from e",
        "period": f"insert into coaching_periods(student_id,mode,started_at,created_by) values('{q.owner}','SELF_DIRECTED',now()-interval '1 minute','{q.owner}')",
        "revoke": f"update data_sharing_permissions set revoked_at=now(),version=version+1 where relationship_id='{rel}' and data_scope='WORKOUT_PLAN'",
        "end": f"update coaching_relationships set status='ENDED',ended_at=now(),version=version+1 where id='{rel}'",
    }
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        for event, change in changes.items():
            coaching = event in ("revoke", "end")
            user = trainer if coaching else q.owner
            if event == "end":
                q.sql(
                    f"insert into data_sharing_permissions(relationship_id,student_id,trainer_id,data_scope,decision,access_level,valid_from,granted_by) values('{rel}','{student}','{trainer}','WORKOUT_PLAN','ALLOW','MANAGE',now(),'{student}')"
                )
            c = (
                q.post(
                    "", dict(actorRole="TRAINER", subjectId=student, title="QA"), user
                )["conversationId"]
                if coaching
                else q.chat()
            )
            gate("arm")
            task = pool.submit(q.turn, c, "Đổi giờ buổi 3 sang 8h", q.uid(), user)
            try:
                gate("entered")
                q.sql(change)
            finally:
                gate("release")
            result = task.result()
            assert "08:00" not in str(result) and version(c) == "0"
            print("discard", event, flush=True)
        for event in ("selection", "revision", "replacement", "erase"):
            c = q.chat()
            q.seed(c)
            q.turn(c, "Đổi buổi 2 sang 6h.")
            q.turn(c, "Giáo án vừa tạo.")
            assert version(c) == "2"
            draft = q.sql(
                f"select body::jsonb->>'plan' from public.qa_preview where chat='{c}'"
            )
            assert draft
            next_chat = q.chat() if event == "replacement" else None
            gate("arm")
            task = pool.submit(q.turn, c, "Đổi giờ buổi 3 sang 8h")
            try:
                gate("entered")
                if event == "selection":
                    # Select a different actual draft with a unique goal.
                    assert "06:00" in q.turn(c, "Giáo án tăng cơ.")["assistantMessage"]
                elif event == "revision":
                    q.sql(f"""begin;
                    insert into ai_workflow_draft_revisions(draft_id,revision,payload_json,created_by_actor_id)
                    select draft_id,2,payload_json,created_by_actor_id from ai_workflow_draft_revisions where draft_id='{draft}';
                    update ai_workflow_drafts set current_revision=2 where id='{draft}';commit;""")
                elif event == "replacement":
                    q.sql(
                        f"update ai_workflow_drafts set conversation_id='{next_chat}' where id='{draft}'"
                    )
                else:
                    erasure = q.uid()
                    q.sql(f"""insert into account_erasure_requests(id,user_id,command_key,status_key_hash,target_at)
                    values('{erasure}','{q.owner}',gen_random_uuid(),md5(random()::text)||md5(random()::text),now()+interval '24 hours');
                    update ai_workflow_drafts set erased_at=now(),erasure_request_id='{erasure}',creation_operation_key=null,expires_at=null where id='{draft}'""")
            finally:
                gate("release")
            result = task.result()
            assert "08:00" not in str(result)
            after = q.sql(
                f"select body::jsonb->>'plan' from public.qa_preview where chat='{c}'"
            )
            assert version(c) == ("3" if event == "selection" else "2")
            assert (after != draft) == (event == "selection")
            print("discard", event, flush=True)
        barrier(q, pool)
        q.start("ai2")
        q.start("spring2")
        c = q.chat()
        q.seed(c)
        op = q.uid()
        gate("arm")
        task = pool.submit(q.turn, c, "Đổi giờ buổi 3 sang 8h", op)
        try:
            gate("entered")

            def second(text, k):
                return q.request(
                    q.secondary,
                    "/api/v1/ai/conversations/" + c + "/turns",
                    dict(message=text, operationKey=k),
                    {"Authorization": "Bearer " + q.token(q.owner)},
                )

            code, duplicate = second("Đổi giờ buổi 3 sang 8h", op)
            assert code == 200
            code, cancel = second("Hủy", q.uid())
            assert code == 200 and "dừng" in cancel["assistantMessage"]
        finally:
            gate("release")
        result = task.result()
        assert (
            result["turnId"] == duplicate["turnId"]
            and "08:00" not in str(result)
            and version(c) == "1"
        )
        print("two JVM duplicate and cancel PASS", flush=True)


def barrier(q, pool):
    # Block the INSERT itself, after application-level validation, using a separate session.
    c = q.chat()
    q.sql("""create function public.qa_barrier() returns trigger language plpgsql as $$
    begin perform pg_advisory_xact_lock(733155); return new; end $$;
    create trigger qa_barrier before insert on public.qa_preview for each row execute function public.qa_barrier();""")
    proc = subprocess.Popen(
        [
            "docker",
            "exec",
            "-i",
            q.cid,
            "psql",
            "-X",
            "-qAt",
            "-U",
            "qa_owner",
            "-d",
            "chat_qa",
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        proc.stdin.write("select pg_advisory_lock(733155); select 'armed';\n")
        proc.stdin.flush()
        assert (
            proc.stdout.readline().strip() == ""
            and proc.stdout.readline().strip() == "armed"
        )
        task = pool.submit(q.turn, c, "Tạo giáo án giảm cân trong 2 tuần.")
        q.sql(f"""do $$ declare stop_at timestamptz:=clock_timestamp()+interval '2 seconds'; begin
        loop exit when exists(select from pg_locks where locktype='advisory' and objid=733155 and not granted);
        if clock_timestamp()>stop_at then raise exception 'missing barrier'; end if; end loop;
        perform 1 from public.qa_epoch where id='{q.other}' for update nowait;
        begin perform 1 from public.qa_epoch where id='{q.owner}' for update nowait;
        raise exception 'unlocked'; exception when lock_not_available then null; end; end $$;""")
    finally:
        proc.stdin.close()
        proc.wait(timeout=5)
    assert task.result().get("assistantMessage")
    assert q.sql(f"select version from public.qa_preview where chat='{c}'") == "1"
    print("barrier PASS")
