-- Disposable fixture only. Roll back every synthetic row.
begin;
do $$
declare t text; r text; p text;
begin
 foreach t in array array['privacy_review_requests','privacy_review_events'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relrowsecurity) then raise exception 'RLS missing: %',t; end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,'private.'||t,p) then raise exception 'Unexpected % permission for % on %',p,r,t; end if;
   end loop;
  end loop;
  if exists(select 1 from pg_policies where schemaname='private' and tablename=t) then raise exception 'Unexpected policy'; end if;
 end loop;
 if exists(select 1 from private.privacy_review_requests) or exists(select 1 from private.privacy_review_events) then raise exception 'Expected empty queue'; end if;
end $$;
do $$
declare
 a uuid := '92000000-0000-4000-8000-000000000001';
 b uuid := '92000000-0000-4000-8000-000000000002';
 reviewer uuid := '92000000-0000-4000-8000-000000000003';
 req uuid := '92000000-0000-4000-8000-000000000004';
 req2 uuid := '92000000-0000-4000-8000-000000000005';
 evt uuid := '92000000-0000-4000-8000-000000000006';
 evt2 uuid := '92000000-0000-4000-8000-000000000007';
begin
 insert into auth.users(id,raw_user_meta_data) values(a,'{"full_name":"Synthetic owner A"}'),(b,'{"full_name":"Synthetic owner B"}'),(reviewer,'{"full_name":"Synthetic reviewer"}');
 insert into private.privacy_review_requests(owner_id,request_id,request_type) values(a,req,'account-erasure-review'),(b,req,'data-access-review'),(a,req2,'data-correction-review');
 if (select count(*) from private.privacy_review_requests where request_id=req and state='pending_review')<>2 then raise exception 'Owner-scoped request identity failed'; end if;
 begin
  insert into private.privacy_review_requests(owner_id,request_id,request_type) values(a,req,'data-access-review');
  raise exception 'Duplicate owner request accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.privacy_review_requests(owner_id,request_id,request_type,state) values(a,evt,'account-erasure-review','deleted');
  raise exception 'Deletion state accepted';
 exception when check_violation then null; end;
 begin
  insert into private.privacy_review_requests(owner_id,request_id,request_type) values(a,evt,'delete-now');
  raise exception 'Invalid request type accepted';
 exception when check_violation then null; end;
 insert into private.privacy_review_events(event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code) values(evt,a,req2,reviewer,'pending_review','under_review','review_started');
 begin
  insert into private.privacy_review_events(event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code) values(evt2,b,req2,reviewer,'pending_review','under_review','review_started');
  raise exception 'Cross-owner reference accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into private.privacy_review_events(event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code) values(evt2,a,req2,reviewer,'pending_review','under_review','review_started');
  raise exception 'Duplicate transition accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.privacy_review_events(event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code) values(evt2,a,req2,reviewer,'under_review','closed_without_action','review_started');
  raise exception 'Invalid transition accepted';
 exception when check_violation then null; end;
 raise notice 'PASS private privacy schema, owner-bound identity, constrained states/events, no direct client permissions';
end $$;
rollback;
