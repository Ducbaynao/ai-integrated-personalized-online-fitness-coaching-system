-- Disposable QA schema only. Serialize affected principals in deterministic order.
create table public.qa_epoch(id uuid primary key, version bigint not null default 0);
insert into public.qa_epoch(id) select id from public.qa_actor;
create function public.qa_bump() returns trigger language plpgsql as $$
declare ids uuid[]:='{}'; rec jsonb; k text; u uuid;
begin
 foreach rec in array array[to_jsonb(old),to_jsonb(new)] loop
  if rec is null then continue; end if;
  foreach k in array tg_argv loop
   ids:=array_append(ids,(rec->>k)::uuid);
  end loop;
  if tg_table_name in ('ai_runs','ai_conversations') and tg_op='INSERT' then
    insert into public.qa_epoch(id) values((rec->>'id')::uuid) on conflict do nothing;
  end if;
  if rec ? 'draft_id' then
    ids:=ids || array(select conversation_id from fitness.ai_workflow_drafts where id=(rec->>'draft_id')::uuid);
  end if;
 end loop;
 for u in select id from public.qa_epoch where id=any(ids) order by id loop
    update public.qa_epoch set version=version+1 where id=u;
 end loop;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
do $$ declare r record; begin
 for r in select * from (values
 ('public.qa_actor','id'),('fitness.users','id'),('fitness.user_roles','user_id'),
 ('fitness.student_profiles','user_id'),('fitness.student_equipment','student_id'),('fitness.fitness_goals','student_id'),
 ('fitness.coaching_periods','student_id,trainer_id'),('fitness.coaching_relationships','student_id,trainer_id'),
 ('fitness.data_sharing_permissions','student_id,trainer_id'),('fitness.ai_conversations','id'),
 ('fitness.ai_conversation_contexts','conversation_id'),('fitness.ai_conversation_turns','conversation_id'),
 ('fitness.ai_runs','id'),('fitness.ai_workflow_drafts','conversation_id'),
 ('fitness.ai_workflow_draft_revisions','draft_id'),('fitness.monthly_planner_templates','owner_id'),
 ('fitness.monthly_planner_selections','student_id,actor_id')) as sources(tbl,cols)
 loop
 execute format('create trigger qa_guard before insert or update or delete on %s for each row execute function public.qa_bump(%s)',r.tbl,
 (select string_agg(quote_literal(v),',') from unnest(string_to_array(r.cols,',')) v));
 end loop;
end $$;
