-- Disposable synthetic fixture only.
begin;
do $$
declare
 t text; r text; p text;
 a uuid:='94000000-0000-4000-8000-000000000001';
 b uuid:='94000000-0000-4000-8000-000000000002';
 e uuid:='94000000-0000-4000-8000-000000000003';
begin
 foreach t in array array['vacancy_import_sources','vacancy_import_batches','vacancy_import_review_rows','vacancy_import_review_events'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relrowsecurity) then raise exception 'RLS missing: %',t; end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,'private.'||t,p) then raise exception 'Unexpected privilege % % %',r,t,p; end if;
   end loop;
  end loop;
 end loop;
 insert into auth.users(id,raw_user_meta_data) values(a,'{"full_name":"Synthetic import reviewer"}');
 insert into private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by) values('fixture','https://jobs.example','synthetic-only','2026-12-31',a);
 if (select import_allowed from private.vacancy_import_sources where source_id='fixture') is distinct from false then raise exception 'Source enabled by default'; end if;
 insert into private.vacancy_import_batches(batch_id,actor_id,review_date,expected_rows) values(b,a,'2026-12-03',2);
 insert into private.vacancy_import_review_rows(batch_id,row_index,source_id,external_id,content_digest,source_url_digest,title,company,location,closing_date,outcome,reason)
 values(b,0,'fixture','1',repeat('a',64),repeat('b',64),'工程师','Synthetic company','Phnom Penh','2026-12-10','pending-review','new');
 insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason) values(b,1,'rejected','expired');
 begin
  insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason) values(b,0,'rejected','expired');
  raise exception 'Duplicate row accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason,title) values(b,2,'rejected','expired','untrusted payload');
  raise exception 'Rejected data retained';
 exception when check_violation then null; end;
 begin
  insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values(e,b,0,a,'publish');
  raise exception 'Publication accepted';
 exception when check_violation then null; end;
 insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values(e,b,0,a,'retain-for-draft');
 begin
  insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values('94000000-0000-4000-8000-000000000004',b,0,a,'reject');
  raise exception 'Second decision accepted';
 exception when unique_violation then null; end;
 raise notice 'PASS private import review schema: no direct grants, disabled sources, bounded review records, no publication';
end $$;

-- New feed event table stays inaccessible to client roles.
do $$
begin
 if not (select relrowsecurity from pg_class where oid='private.vacancy_import_feed_events'::regclass) then raise exception 'feed audit RLS disabled'; end if;
 if has_table_privilege('anon','private.vacancy_import_feed_events','SELECT') or has_table_privilege('authenticated','private.vacancy_import_feed_events','INSERT') or has_table_privilege('service_role','private.vacancy_import_feed_events','SELECT') then raise exception 'feed audit client grant'; end if;
end $$;


do $$
declare a uuid:='94000000-0000-4000-8000-000000000001';
begin
 if not (select relrowsecurity from pg_class where oid='private.vacancy_sync_attempts'::regclass) then raise exception 'attempt RLS missing'; end if;
 if has_table_privilege('authenticated','private.vacancy_sync_attempts','SELECT') or has_table_privilege('anon','private.vacancy_sync_attempts','INSERT') or has_table_privilege('service_role','private.vacancy_sync_attempts','UPDATE') then raise exception 'attempt grant'; end if;
 insert into private.vacancy_import_feed_configs(source_id,feed_url) values('fixture','https://jobs.example/feed.json');
 insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id) values('94000000-0000-4000-8000-000000000010','fixture',a);
 begin
  insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id) values('94000000-0000-4000-8000-000000000011','fixture',a);
  raise exception 'Concurrent source reservation accepted';
 exception when unique_violation then null; end;
 update private.vacancy_sync_attempts set state='uncertain' where source_id='fixture';
 begin
  insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id) values('94000000-0000-4000-8000-000000000012','fixture',a);
  raise exception 'Uncertain source reservation bypassed';
 exception when unique_violation then null; end;
end $$;


do $$
declare a uuid:='94000000-0000-4000-8000-000000000001';
begin
 if not (select relrowsecurity from pg_class where oid='private.vacancy_source_renewal_events'::regclass) then raise exception 'renewal RLS missing'; end if;
 if has_table_privilege('anon','private.vacancy_source_renewal_events','SELECT') or has_table_privilege('authenticated','private.vacancy_source_renewal_events','INSERT') or has_table_privilege('service_role','private.vacancy_source_renewal_events','SELECT') then raise exception 'renewal grant'; end if;
 begin
  insert into private.vacancy_source_renewal_events(event_id,source_id,actor_id,prior_reference,next_reference,prior_through,next_through) values('94000000-0000-4000-8000-000000000020','fixture',a,'old','new','2026-12-31','2026-12-31');
  raise exception 'Non-extending renewal accepted';
 exception when check_violation then null; end;
 insert into private.vacancy_source_renewal_events(event_id,source_id,actor_id,prior_reference,next_reference,prior_through,next_through) values('94000000-0000-4000-8000-000000000020','fixture',a,'old','new','2026-12-31','2027-12-31');
end $$;


do $$
declare a uuid:='94000000-0000-4000-8000-000000000001'; e uuid:='94000000-0000-4000-8000-000000000030';
begin
 if not (select relrowsecurity from pg_class where oid='private.vacancy_sync_schedules'::regclass) or not (select relrowsecurity from pg_class where oid='private.vacancy_sync_schedule_events'::regclass) then raise exception 'schedule RLS missing'; end if;
 if has_table_privilege('authenticated','private.vacancy_sync_schedules','UPDATE') or has_table_privilege('anon','private.vacancy_sync_schedule_events','SELECT') or has_table_privilege('service_role','private.vacancy_sync_schedule_events','INSERT') then raise exception 'schedule grants'; end if;
 begin
  insert into private.vacancy_sync_schedules(source_id,revision,utc_minute) values('fixture',e,1440);
  raise exception 'Invalid minute accepted';
 exception when check_violation then null; end;
 insert into private.vacancy_sync_schedules(source_id,revision,utc_minute) values('fixture',e,600);
 if (select enabled from private.vacancy_sync_schedules where source_id='fixture') is distinct from false then raise exception 'Schedule enabled by default'; end if;
 begin
  insert into private.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) values(e,'fixture',a,true,600);
  raise exception 'Enabled initial audit accepted';
 exception when check_violation then null; end;
 insert into private.vacancy_sync_schedule_events(event_id,source_id,actor_id,next_enabled,next_utc_minute) values(e,'fixture',a,false,600);
end $$;

-- A completed scheduled attempt must not release the daily slot.
do $$
declare a uuid:='94000000-0000-4000-8000-000000000001';
 b uuid:='94000000-0000-4000-8000-000000000010';
 b2 uuid:='94000000-0000-4000-8000-000000000040';
 e uuid:='94000000-0000-4000-8000-000000000030';
 started timestamptz; d date; r text; p text;
begin
 if not (select relrowsecurity from pg_class where oid='private.vacancy_sync_daily_slots'::regclass) then raise exception 'daily slot RLS missing'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
   if has_table_privilege(r,'private.vacancy_sync_daily_slots',p) then raise exception 'daily slot privilege % %',r,p; end if;
  end loop;
 end loop;
 select started_at into strict started from private.vacancy_sync_attempts where batch_id=b;
 d:=(started at time zone 'UTC')::date;
 begin
  insert into private.vacancy_sync_daily_slots values('fixture',d+1,b,e,started);
  raise exception 'Mismatched UTC day accepted';
 exception when check_violation then null; end;
 begin
  insert into private.vacancy_sync_daily_slots values('fixture',d,b,e,started+interval '1 second');
  raise exception 'Unbound journal timestamp accepted';
 exception when foreign_key_violation then null; end;
 insert into private.vacancy_sync_daily_slots values('fixture',d,b,e,started);
 update private.vacancy_sync_attempts set state='empty',finished_at=now() where batch_id=b;
 insert into private.vacancy_sync_attempts(batch_id,source_id,actor_id,started_at) values(b2,'fixture',a,started);
 begin
  insert into private.vacancy_sync_daily_slots values('fixture',d,b2,e,started);
  raise exception 'Duplicate UTC daily slot accepted after terminal attempt';
 exception when unique_violation then null; end;
 if (select count(*) from private.vacancy_sync_daily_slots where source_id='fixture' and slot_date=d)<>1 then raise exception 'Daily slot lost'; end if;
 raise notice 'PASS daily slot: private, exact journal binding, UTC date and durable uniqueness';
end $$;


-- Reconciliation digest constraint acceptance: review records cannot release admission.
do $$
declare
 a uuid:='94000000-0000-4000-8000-000000000001';
 i uuid:='94000000-0000-4000-8000-000000000071';
 v uuid:='94000000-0000-4000-8000-000000000072';
 e uuid:='94000000-0000-4000-8000-000000000073';
 started timestamptz:='2026-12-04 10:05:00+00';
 digest text; r text; p text;
begin
 if not (select relrowsecurity from pg_class where oid='private.vacancy_scheduler_reconciliation_reviews'::regclass) then raise exception 'Reconciliation review RLS missing'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
   if has_table_privilege(r,'private.vacancy_scheduler_reconciliation_reviews',p) then raise exception 'Unexpected reconciliation review privilege % %',r,p; end if;
  end loop;
 end loop;
 insert into private.vacancy_scheduler_invocations(invocation_id,actor_id,started_at,max_sources) values(i,a,started,1);
 foreach digest in array array[repeat('a',63),repeat('a',65),repeat('A',64),repeat('g',64),'prefix'||repeat('a',64)] loop
  begin
   insert into private.vacancy_scheduler_reconciliation_reviews(review_id,invocation_id,started_at,reviewer_id,evidence_id,terminated_at,observed_at,reviewed_at,evidence_digest,recorded_count,empty_count)
   values(v,i,started,a,e,started+interval '1 second',started+interval '2 seconds',started+interval '3 seconds',digest,1,0);
   raise exception 'Invalid reconciliation digest accepted';
  exception when check_violation then null; end;
 end loop;
 insert into private.vacancy_scheduler_reconciliation_reviews(review_id,invocation_id,started_at,reviewer_id,evidence_id,terminated_at,observed_at,reviewed_at,evidence_digest,recorded_count,empty_count)
 values(v,i,started,a,e,started+interval '1 second',started+interval '2 seconds',started+interval '3 seconds',repeat('a',64),1,0);
 if (select count(*) from private.vacancy_scheduler_reconciliation_reviews where invocation_id=i)<>1 then raise exception 'Audit persistence mismatch'; end if;
 if (select state from private.vacancy_scheduler_invocations where invocation_id=i) is distinct from 'running' then raise exception 'Audit changed invocation state'; end if;
 raise notice 'PASS reconciliation digest format, private audit privileges and held admission';
end $$;

rollback;
