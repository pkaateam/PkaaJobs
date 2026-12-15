-- Disposable fixture only. Roll back every synthetic row.
begin;
do $$
declare t text; r text; p text;
begin
 foreach t in array array['privacy_review_requests','privacy_review_events','privacy_intake_quota','privacy_read_quota'] loop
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

 -- Isolated fixture auth.uid reads fixture.actor. No hosted identity is used.
 perform set_config('fixture.actor',a::text,true);
 for attempt in 1..3 loop
  if not private.consume_privacy_intake_quota(a) then raise exception 'Quota rejected allowed request'; end if;
 end loop;
 if private.consume_privacy_intake_quota(a) then raise exception 'Quota exceeded'; end if;
 if (select request_count from private.privacy_intake_quota where owner_id=a)<>3 then raise exception 'Unexpected quota count'; end if;
 begin
  perform private.consume_privacy_intake_quota(b);
  raise exception 'Foreign owner quota accepted';
 exception when insufficient_privilege then null; end;
 perform set_config('fixture.actor',b::text,true);
 if not private.consume_privacy_intake_quota(b) then raise exception 'Owner quota not independent'; end if;
 perform set_config('fixture.actor',a::text,true);
 update private.privacy_intake_quota set window_start=window_start-interval '1 hour' where owner_id=a;
 if not private.consume_privacy_intake_quota(a) then raise exception 'Quota rollover rejected'; end if;
 if (select request_count from private.privacy_intake_quota where owner_id=a)<>1 then raise exception 'Quota rollover failed'; end if;
 begin
  perform private.consume_privacy_intake_quota(a);
  raise exception 'Synthetic rollback' using errcode='P0002';
 exception when sqlstate 'P0002' then null; end;
 if (select request_count from private.privacy_intake_quota where owner_id=a)<>1 then raise exception 'Quota rollback failed'; end if;
 if has_function_privilege('anon','private.consume_privacy_intake_quota(uuid)','EXECUTE') or has_function_privilege('authenticated','private.consume_privacy_intake_quota(uuid)','EXECUTE') or has_function_privilege('service_role','private.consume_privacy_intake_quota(uuid)','EXECUTE') then raise exception 'Unexpected quota function grant'; end if;
 raise notice 'PASS private quota owner isolation, cap, rollover, rollback and no client grants';
 perform set_config('fixture.actor',a::text,true);
 for attempt in 1..5 loop
  if not private.consume_privacy_read_quota(a,'profile-export') then raise exception 'Export quota rejected permitted request'; end if;
 end loop;
 if private.consume_privacy_read_quota(a,'profile-export') then raise exception 'Export cap exceeded'; end if;
 for attempt in 1..30 loop
  if not private.consume_privacy_read_quota(a,'privacy-status') then raise exception 'Status quota rejected permitted request'; end if;
 end loop;
 if private.consume_privacy_read_quota(a,'privacy-status') then raise exception 'Status cap exceeded'; end if;
 if (select request_count from private.privacy_read_quota where owner_id=a and operation='profile-export')<>5 then raise exception 'Export count incorrect'; end if;
 if (select request_count from private.privacy_read_quota where owner_id=a and operation='privacy-status')<>30 then raise exception 'Status count incorrect'; end if;
 begin
  perform private.consume_privacy_read_quota(b,'profile-export');
  raise exception 'Foreign owner read quota accepted';
 exception when insufficient_privilege then null; end;
 begin
  perform private.consume_privacy_read_quota(a,'delete');
  raise exception 'Invalid operation accepted';
 exception when invalid_parameter_value then null; end;
 perform set_config('fixture.actor',b::text,true);
 if not private.consume_privacy_read_quota(b,'profile-export') then raise exception 'Independent owner denied'; end if;
 perform set_config('fixture.actor',a::text,true);
 update private.privacy_read_quota set window_start=window_start-interval '1 hour' where owner_id=a and operation='profile-export';
 if not private.consume_privacy_read_quota(a,'profile-export') then raise exception 'Read rollover denied'; end if;
 if (select request_count from private.privacy_read_quota where owner_id=a and operation='profile-export')<>1 then raise exception 'Read rollover count incorrect'; end if;
 begin
  perform private.consume_privacy_read_quota(a,'profile-export');
  raise exception 'Synthetic rollback' using errcode='P0002';
 exception when sqlstate 'P0002' then null; end;
 if (select request_count from private.privacy_read_quota where owner_id=a and operation='profile-export')<>1 then raise exception 'Read quota rollback failed'; end if;
 if has_function_privilege('anon','private.consume_privacy_read_quota(uuid,text)','EXECUTE') or has_function_privilege('authenticated','private.consume_privacy_read_quota(uuid,text)','EXECUTE') or has_function_privilege('service_role','private.consume_privacy_read_quota(uuid,text)','EXECUTE') then raise exception 'Unexpected read quota function grant'; end if;
 raise notice 'PASS independent read quotas, owner isolation, rollover, rollback and private grants';
 raise notice 'PASS private privacy schema, owner-bound identity, constrained states/events, no direct client permissions';
end $$;

do $$
declare
 a uuid := '92000000-0000-4000-8000-000000000001';
 b uuid := '92000000-0000-4000-8000-000000000002';
 reviewer uuid := '92000000-0000-4000-8000-000000000003';
 req uuid := '92000000-0000-4000-8000-000000000004';
 req2 uuid := '92000000-0000-4000-8000-000000000005';
 evt2 uuid := '92000000-0000-4000-8000-000000000007';
 bucket timestamptz := date_trunc('hour',statement_timestamp(),'UTC');
 inventory jsonb;
begin
 update private.privacy_review_requests set state='under_review' where owner_id=a and request_id=req2;
 update private.privacy_review_requests set state='closed_without_action' where owner_id=b and request_id=req;
 insert into private.privacy_review_events(event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code)
 values(evt2,b,req,reviewer,'pending_review','closed_without_action','duplicate_request');
 update private.privacy_intake_quota set window_start=bucket;
 update private.privacy_read_quota set window_start=bucket;
 update private.privacy_intake_quota set window_start=bucket-interval '1 hour' where owner_id=b;
 update private.privacy_read_quota set window_start=bucket-interval '1 hour' where owner_id=b and operation='profile-export';
 inventory:=private.privacy_retention_inventory();
 if inventory is distinct from '{"scope":"privacy-review-metadata-only","retentionApproved":false,"deletionEnabled":false,"pendingRequests":1,"underReviewRequests":1,"closedRequests":1,"reviewEvents":2,"previousIntakeBuckets":1,"previousReadBuckets":1}'::jsonb then
  raise exception 'Retention inventory count or projection mismatch';
 end if;
 if (select count(*) from private.privacy_review_requests)<>3 or (select count(*) from private.privacy_review_events)<>2 or (select count(*) from private.privacy_intake_quota)<>2 or (select count(*) from private.privacy_read_quota)<>3 then raise exception 'Retention inventory mutated records';end if;
 if has_function_privilege('anon','private.privacy_retention_inventory()','EXECUTE') or has_function_privilege('authenticated','private.privacy_retention_inventory()','EXECUTE') or has_function_privilege('service_role','private.privacy_retention_inventory()','EXECUTE') then raise exception 'Unexpected retention inventory grant';end if;
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='privacy_retention_inventory' and p.provolatile='s' and not p.prosecdef) then raise exception 'Retention inventory privilege or volatility mismatch';end if;
 raise notice 'PASS aggregate retention inventory, no deletion, no client grants';
end $$;
rollback;
