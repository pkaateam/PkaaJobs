-- CAN-R07-B04 disposable fixture tests. All synthetic data rolled back.
begin;
do $$ begin
 if current_database() <> 'pkaa_foundation_fixture' then raise exception 'Wrong database'; end if;
 if has_table_privilege('anon','public.candidate_job_alerts','SELECT') or has_table_privilege('service_role','public.candidate_job_alerts','SELECT') or has_column_privilege('authenticated','public.candidate_job_alerts','user_id','UPDATE') then raise exception 'Unexpected grant'; end if;
end $$;
insert into auth.users(id,raw_user_meta_data) values
('97000000-0000-4000-8000-000000000001','{}'),
('97000000-0000-4000-8000-000000000002','{}'),
('97000000-0000-4000-8000-000000000003','{}');
insert into public.user_roles(user_id,role) values
('97000000-0000-4000-8000-000000000001','candidate'),
('97000000-0000-4000-8000-000000000002','candidate') on conflict do nothing;
delete from public.user_roles where user_id='97000000-0000-4000-8000-000000000003';
insert into public.user_roles(user_id,role) values ('97000000-0000-4000-8000-000000000003','employer');
set local role authenticated;
select set_config('fixture.actor','97000000-0000-4000-8000-000000000001',true);
insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000001','Engineer');
do $$ begin
 if (select count(*) from public.candidate_job_alerts where paused)<>1 then raise exception 'Owner read/default pause failed'; end if;
 begin
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000001','engineer');
 raise exception 'Duplicate accepted'; exception when unique_violation then null; end;
 begin
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000001',repeat('x',121));
 raise exception 'Oversize accepted'; exception when check_violation then null; end;
 begin
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000002','Foreign');
 raise exception 'Foreign insert accepted'; exception when insufficient_privilege then null; end;
 update public.candidate_job_alerts set paused=false,frequency='daily';
 if (select count(*) from public.candidate_job_alerts where not paused and frequency='daily')<>1 then raise exception 'Owner update failed'; end if;
end $$;
select set_config('fixture.actor','97000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select 1 from public.candidate_job_alerts) then raise exception 'Foreign read'; end if;
 update public.candidate_job_alerts set paused=true;
 if found then raise exception 'Foreign update'; end if;
 delete from public.candidate_job_alerts;
 if found then raise exception 'Foreign delete'; end if;
end $$;
insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000002','Engineer');
select set_config('fixture.actor','97000000-0000-4000-8000-000000000003',true);
do $$ begin
 begin
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000003','Denied');
 raise exception 'Employer accepted'; exception when insufficient_privilege then null; end;
end $$;
select set_config('fixture.actor','97000000-0000-4000-8000-000000000001',true);
delete from public.candidate_job_alerts;
do $$ begin if exists(select 1 from public.candidate_job_alerts) then raise exception 'Owner deletion failed'; end if; end $$;
select set_config('fixture.actor','97000000-0000-4000-8000-000000000002',true);
do $$ begin if (select count(*) from public.candidate_job_alerts)<>1 then raise exception 'Other owner row lost'; end if; end $$;
-- Quota, slot immutability, reuse and account lifecycle regression.
select set_config('fixture.actor','97000000-0000-4000-8000-000000000001',true);
insert into public.candidate_job_alerts(user_id,keyword)
select '97000000-0000-4000-8000-000000000001', 'Quota '||n from generate_series(1,30) n;
do $alert_test$ begin
 if (select count(*) from public.candidate_job_alerts)<>30 then raise exception 'Quota boundary incorrect'; end if;
 begin
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000001','Overflow');
 raise exception '31st alert accepted'; exception when check_violation then null; end;
 begin
 update public.candidate_job_alerts set quota_slot=31;
 raise exception 'Slot mutation allowed'; exception when insufficient_privilege then null; end;
 begin
 insert into public.candidate_job_alerts(user_id,keyword,quota_slot) values ('97000000-0000-4000-8000-000000000001','Injected',1);
 raise exception 'Slot injection allowed'; exception when insufficient_privilege then null; end;
 delete from public.candidate_job_alerts where keyword='Quota 1';
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000001','Replacement');
 if (select count(*) from public.candidate_job_alerts)<>30 then raise exception 'Slot reuse failed'; end if;
end $alert_test$;
reset role;
delete from public.user_roles where user_id='97000000-0000-4000-8000-000000000001' and role='candidate';
set local role authenticated;
select set_config('fixture.actor','97000000-0000-4000-8000-000000000001',true);
do $alert_test$ begin
 if exists(select 1 from public.candidate_job_alerts) then raise exception 'Revoked role can read'; end if;
 update public.candidate_job_alerts set paused=true;
 if found then raise exception 'Revoked role can update'; end if;
 delete from public.candidate_job_alerts;
 if found then raise exception 'Revoked role can delete'; end if;
 begin
 insert into public.candidate_job_alerts(user_id,keyword) values ('97000000-0000-4000-8000-000000000001','Revoked');
 raise exception 'Revoked role can insert'; exception when insufficient_privilege then null; end;
end $alert_test$;
reset role;
delete from auth.users where id='97000000-0000-4000-8000-000000000001';
do $alert_test$ begin
 if exists(select 1 from public.candidate_job_alerts where user_id='97000000-0000-4000-8000-000000000001') then raise exception 'Account erasure cascade failed'; end if;
 if (select count(*) from public.candidate_job_alerts where user_id='97000000-0000-4000-8000-000000000002')<>1 then raise exception 'Unrelated account affected'; end if;
end $alert_test$;
rollback;
