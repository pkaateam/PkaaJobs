import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
// Emit SQL only for a fresh, disposable PostgreSQL CI database.
// This is a mock Auth schema, NOT a Supabase migration or live fixture loader.
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const gate=read('database/proposals/account-access-gate.sql');
const audit=read('database/proposals/account-access-audit.sql');
const cutoff=gate.indexOf('-- Privileged entrypoint coverage.');
const auditEnd=audit.indexOf('do $guard$');
assert.ok(cutoff>0&&auditEnd>0&&gate.trimEnd().endsWith('rollback;'));
const core=gate.slice(0,cutoff);
const evidence=audit.slice(audit.indexOf('/*')+2,auditEnd);
const relations=[...core.matchAll(/'(public|storage)\.([a-z_]+)'/g)].map(x=>x[1]+'.'+x[2]);
assert.equal(new Set(relations).size,26);
const fixture=String.raw`
\set ON_ERROR_STOP on
do $$ begin
 if current_database()<>'pkaa_access_fixture' or to_regnamespace('auth') is not null or to_regnamespace('private') is not null
 then raise exception 'Refusing non-disposable fixture database'; end if;
end $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create schema private;
create schema storage;
create table auth.users(id uuid primary key,is_anonymous boolean not null default false,banned_until timestamptz);
create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),created_at timestamptz,not_after timestamptz);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.actor',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',current_setting('fixture.session',true))$$;
create table public.user_roles(user_id uuid not null,role text not null,primary key(user_id,role));
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.user_roles where user_id=auth.uid() and role='admin')$$;
create table public.audit_evidence_register(source text not null,event_id uuid not null,action text not null,event_at timestamptz not null,captured_at timestamptz not null default clock_timestamp(),primary key(source,event_id),
 constraint audit_evidence_register_source_check check(source in ('vacancy','company_review','company_revocation','account_role')),
 constraint audit_evidence_register_action_check check(action in ('approved','rejected','returned','closed','reopened','expired','revoked','granted')));
grant usage on schema auth,private,storage to authenticated;
grant select on public.user_roles to authenticated;
insert into auth.users(id) values('10000000-0000-4000-8000-000000000001'),('10000000-0000-4000-8000-000000000002'),('10000000-0000-4000-8000-000000000003');
insert into auth.sessions(id,user_id,created_at) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001',now()-interval '1 day'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002',now()-interval '1 day'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003',now()-interval '1 day');
insert into public.user_roles values('10000000-0000-4000-8000-000000000001','admin'),('10000000-0000-4000-8000-000000000002','candidate'),('10000000-0000-4000-8000-000000000003','moderator');
`;
const tableFixtures=relations.map(r=>(['public.user_roles','public.audit_evidence_register'].includes(r)?'':'create table '+r+'(id uuid);\n')+'alter table '+r+' enable row level security;\n').join('');

const allRelationTests=String.raw`
-- Verify all 26 restrictive policies exist with both USING and WITH CHECK,
-- including the two tables with specialized fixture schemas.
do $coverage$
begin
 if (select count(*) from pg_policy p join pg_class c on c.oid=p.polrelid join pg_namespace n on n.oid=c.relnamespace
 where p.polname='account_active_gate' and n.nspname in ('public','storage') and not p.polpermissive
 and p.polcmd='*' and p.polqual is not null and p.polwithcheck is not null
 and p.polroles=array[(select oid from pg_roles where rolname='authenticated')])<>26
 then raise exception 'Incomplete restrictive policy coverage';end if;
end $coverage$;
`;
const genericRelations=relations.filter(r=>!['public.user_roles','public.audit_evidence_register'].includes(r));
const allRelationSetup=genericRelations.map(r=>
 "grant select,insert,update,delete on "+r+" to authenticated;\n"+
 "create policy fixture_all_commands on "+r+" for all to authenticated using (true) with check (true);\n").join('');
const allRelationAssertions=String.raw`
set local role authenticated;
do $all$
declare
 target uuid:='10000000-0000-4000-8000-000000000002';
 old_session uuid:='20000000-0000-4000-8000-000000000002';
 fresh_session uuid:='20000000-0000-4000-8000-000000000004';
 row_id uuid:='40000000-0000-4000-8000-000000000001';
 other_id uuid:='40000000-0000-4000-8000-000000000002';
 rel text; affected bigint;
begin
 perform set_config('fixture.actor',target::text,true);
 foreach rel in array array[`+genericRelations.map(r=>"'"+r+"'").join(',')+String.raw`]
 loop
  perform set_config('fixture.session',fresh_session::text,true);
  execute format('insert into %s(id) values($1)',rel) using row_id;
  execute format('update %s set id=$1 where id=$2',rel) using other_id,row_id;
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'Fresh session update denied: %',rel;end if;
  perform set_config('fixture.session',old_session::text,true);
  execute format('select count(*) from %s where id=$1',rel) into affected using other_id;
  if affected<>0 then raise exception 'Old session read bypass: %',rel;end if;
  execute format('update %s set id=$1 where id=$2',rel) using row_id,other_id;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Old session update bypass: %',rel;end if;
  execute format('delete from %s where id=$1',rel) using other_id;
  get diagnostics affected=row_count;
  if affected<>0 then raise exception 'Old session delete bypass: %',rel;end if;
  begin
   execute format('insert into %s(id) values($1)',rel) using row_id;
   raise exception 'Old session insert bypass: %',rel;
  exception when insufficient_privilege then null;end;
  perform set_config('fixture.session',fresh_session::text,true);
  execute format('delete from %s where id=$1',rel) using other_id;
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'Fresh session delete denied: %',rel;end if;
 end loop;
end $all$;
reset role;
select 'PASS 26 restrictive policy definitions and 24 synthetic relation CRUD permission checks' as result;
`;

 // Compile and run the actual proposed audit RPC bodies in a mock schema.
 // Fingerprint assertions refer to the real existing Foundation functions;
 // intentionally omit those assertions ONLY in this disposable fixture.
const auditBodies=[...audit.matchAll(/CREATE OR REPLACE FUNCTION public\.[\s\S]*?end \$function\$;/g)].map(m=>m[0]);
assert.equal(auditBodies.length,5);
const auditFixture=String.raw`
alter table public.job_review_events add column job_id uuid,add column reviewer_id uuid,add column action text,add column notes text,add column created_at timestamptz;
alter table public.employer_verifications add column company_id uuid,add column reviewed_by uuid,add column status text,add column notes text,add column reviewed_at timestamptz;
alter table public.company_verification_events add column company_id uuid,add column reviewer_id uuid,add column action text,add column closed_vacancies integer,add column reason text,add column created_at timestamptz;
alter table public.account_role_events add column target_user_id uuid,add column actor_id uuid,add column action text,add column role text,add column reason text,add column created_at timestamptz;
grant select on public.job_review_events,public.employer_verifications,public.company_verification_events,public.account_role_events,public.audit_evidence_register to authenticated;
`+['job_review_events','employer_verifications','company_verification_events','account_role_events','audit_evidence_register'].map(t=>"create policy fixture_admin_audit_read on public."+t+" for select to authenticated using ((select private.is_admin()));\n").join('');
const auditTests=String.raw`
-- Synthetic rows from the actual gate transaction must appear in all five RPCs.
set local role authenticated;
do $audit$
declare payload jsonb; health jsonb; activity jsonb; n integer;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 select count(*) into n from public.admin_integrated_audit(p_source=>'account_access');
 if n<>2 then raise exception 'Missing account access audit rows';end if;
 if exists(select 1 from public.admin_integrated_audit(p_source=>'account_access') where notes is not null) then raise exception 'Private audit reason exposed';end if;
 if (select count(*) from public.admin_integrated_audit(p_source=>'account_access',p_action=>'suspended'))<>1 then raise exception 'Suspension filter mismatch';end if;
 payload:=public.admin_integrated_audit_export(p_source=>'account_access');
 if payload->>'status'<>'complete' or jsonb_array_length(payload->'rows')<>2 then raise exception 'Audit export mismatch';end if;
 if (select count(*) from public.admin_audit_evidence_page(p_source=>'account_access',p_state=>'matched'))<>2 then raise exception 'Evidence mismatch';end if;
 health:=public.admin_audit_integrity_health();
 if (health->>'live_events')::int<>2 or (health->>'retained_events')::int<>2 or (health->>'metadata_mismatch')::int<>0 then raise exception 'Integrity metrics mismatch';end if;
 activity:=public.admin_audit_activity_summary();
 if (activity#>>'{sources,account_access,last_30d}')::int<>2 or (activity#>>'{total,last_30d}')::int<>2 then raise exception 'Activity totals mismatch';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000004',true);
 if (select count(request_id) from private.account_access_events)<>0 then raise exception 'Candidate sees private event metadata';end if;
 begin perform public.admin_integrated_audit();raise exception 'Candidate audit access accepted';exception when insufficient_privilege then null;end;
 begin perform public.admin_integrated_audit_export();raise exception 'Candidate export accepted';exception when insufficient_privilege then null;end;
 begin perform public.admin_audit_evidence_page();raise exception 'Candidate evidence access accepted';exception when insufficient_privilege then null;end;
 begin perform public.admin_audit_integrity_health();raise exception 'Candidate health access accepted';exception when insufficient_privilege then null;end;
 begin perform public.admin_audit_activity_summary();raise exception 'Candidate activity access accepted';exception when insufficient_privilege then null;end;
end $audit$;
reset role;
-- Retention behaviour: remove one synthetic source and check preserved evidence.
delete from private.account_access_events where request_id='30000000-0000-4000-8000-000000000001';
set local role authenticated;
do $retained$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 if (select count(*) from public.admin_audit_evidence_page(p_source=>'account_access',p_state=>'source_absent'))<>1 then raise exception 'Retained evidence lost';end if;
end $retained$;
reset role;
select 'PASS five proposed audit RPCs, candidate denial and evidence retention in synthetic fixture' as result;

-- Populate the precise export boundary with synthetic historical records.
insert into private.account_access_events(request_id,target_user_id,actor_id,old_revision,new_revision,action,reason,occurred_at)
select md5('fixture-access-'||i::text)::uuid,
 '10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',
 i+2,i+3,'suspended','synthetic boundary',statement_timestamp()-interval '1 minute'
from generate_series(1,499) i;
set local role authenticated;
do $boundary$
declare
 payload jsonb; first_count int; second_count int;
 cursor_time timestamptz; cursor_source text; cursor_id uuid;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 payload:=public.admin_integrated_audit_export(p_source=>'account_access');
 if payload->>'status'<>'complete' or jsonb_array_length(payload->'rows')<>500 then
  raise exception '500 record export boundary failed';end if;
 select count(*) into first_count from public.admin_integrated_audit(p_source=>'account_access');
 if first_count<>26 then raise exception 'First keyset page mismatch';end if;
 select event_at,source,event_id into cursor_time,cursor_source,cursor_id
 from public.admin_integrated_audit(p_source=>'account_access')
 order by event_at desc,source collate "C" desc,event_id desc offset 24 limit 1;
 select count(*) into second_count from public.admin_integrated_audit(p_source=>'account_access',p_before_time=>cursor_time,p_before_source=>cursor_source,p_before_id=>cursor_id);
 if second_count<>26 then raise exception 'Second keyset page mismatch';end if;
 if exists(select 1 from public.admin_integrated_audit(p_source=>'account_access',p_before_time=>cursor_time,p_before_source=>cursor_source,p_before_id=>cursor_id) e
 where (e.event_at,e.source collate "C",e.event_id)>=(cursor_time,cursor_source collate "C",cursor_id))
 then raise exception 'Keyset cursor overlap';end if;
end $boundary$;
reset role;
insert into private.account_access_events(request_id,target_user_id,actor_id,old_revision,new_revision,action,reason)
values('30000000-0000-4000-8000-000000000099','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001',502,503,'restored','synthetic overflow');
set local role authenticated;
do $overflow$
declare payload jsonb;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 payload:=public.admin_integrated_audit_export(p_source=>'account_access');
 if payload->>'status'<>'record_limit' or jsonb_array_length(payload->'rows')<>0 then
  raise exception '501 record export must fail without partial data';end if;
end $overflow$;
reset role;
select 'PASS synthetic 500/501 export boundary and keyset cursor checks' as result;

`;
const tests=String.raw`
do $test$
declare
 admin_id constant uuid:='10000000-0000-4000-8000-000000000001';
 target constant uuid:='10000000-0000-4000-8000-000000000002';
 moderator_id constant uuid:='10000000-0000-4000-8000-000000000003';
 admin_session constant uuid:='20000000-0000-4000-8000-000000000001';
 target_session constant uuid:='20000000-0000-4000-8000-000000000002';
 fresh_session constant uuid:='20000000-0000-4000-8000-000000000004';
 suspend_id constant uuid:='30000000-0000-4000-8000-000000000001';
 restore_id constant uuid:='30000000-0000-4000-8000-000000000002';
 competing_id constant uuid:='30000000-0000-4000-8000-000000000003';
begin
 perform set_config('fixture.actor',target::text,true);
 perform set_config('fixture.session',target_session::text,true);
 if not private.account_access_allowed() then raise exception 'Valid candidate denied';end if;
 perform set_config('fixture.session',admin_session::text,true);
 if private.account_access_allowed() then raise exception 'Cross-account session accepted';end if;
 perform set_config('fixture.session','invalid',true);
 if private.account_access_allowed() then raise exception 'Malformed session accepted';end if;
 perform set_config('fixture.session',target_session::text,true);
 begin
  perform private.begin_account_access_operation(suspend_id,target,'suspend',0,'fixture');
  raise exception 'Candidate operation accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',admin_id::text,true);
 perform set_config('fixture.session',admin_session::text,true);
 begin
  perform private.begin_account_access_operation(suspend_id,moderator_id,'suspend',0,'fixture');
  raise exception 'Protected target accepted';
 exception when insufficient_privilege then null;end;
 if (private.begin_account_access_operation(suspend_id,target,'suspend',0,'fixture')).phase<>'begin' then raise exception 'Invalid initial phase';end if;
 begin
  perform private.begin_account_access_operation(competing_id,target,'suspend',0,'competing');
  raise exception 'Concurrent request accepted';
 exception when unique_violation then null;end;
 begin
  perform private.advance_account_access_operation(suspend_id,'begin','complete');
  raise exception 'Skipped phase accepted';
 exception when invalid_parameter_value then null;end;
 perform private.advance_account_access_operation(suspend_id,'begin','gate_closed');
 if not exists(select 1 from private.account_access_state where user_id=target and suspended and revision=1) then raise exception 'Gate not closed';end if;
 if not exists(select 1 from public.audit_evidence_register where source='account_access' and event_id=suspend_id and action='suspended') then raise exception 'Audit capture missing';end if;
 perform set_config('fixture.actor',target::text,true);
 perform set_config('fixture.session',target_session::text,true);
 if private.account_access_allowed() then raise exception 'Suspended candidate accepted';end if;
 perform set_config('fixture.actor',admin_id::text,true);
 perform set_config('fixture.session',admin_session::text,true);
 -- Synthetic Auth table changes in the disposable PostgreSQL database only.
 -- No provider API calls or real account changes occur in this harness.
 begin
  perform private.advance_account_access_operation(suspend_id,'gate_closed','auth_banned');
  raise exception 'Unverified ban accepted';
 exception when object_not_in_prerequisite_state then null;end;
 update auth.users set banned_until=clock_timestamp()+interval '1 day' where id=target;
 perform private.advance_account_access_operation(suspend_id,'gate_closed','auth_banned');
 begin
  perform private.advance_account_access_operation(suspend_id,'auth_banned','sessions_revoked');
  raise exception 'Unverified session revocation accepted';
 exception when object_not_in_prerequisite_state then null;end;
 delete from auth.sessions where user_id=target;
 perform private.advance_account_access_operation(suspend_id,'auth_banned','sessions_revoked');
 perform private.advance_account_access_operation(suspend_id,'sessions_revoked','complete');
 perform private.begin_account_access_operation(restore_id,target,'restore',1,'fixture restore');
 perform private.advance_account_access_operation(restore_id,'begin','sessions_revoked');
 begin
  perform private.advance_account_access_operation(restore_id,'sessions_revoked','auth_unbanned');
  raise exception 'Unverified unban accepted';
 exception when object_not_in_prerequisite_state then null;end;
 update auth.users set banned_until=null where id=target;
 perform private.advance_account_access_operation(restore_id,'sessions_revoked','auth_unbanned');
 insert into auth.sessions(id,user_id,created_at) values(fresh_session,target,clock_timestamp());
 begin
  perform private.advance_account_access_operation(restore_id,'auth_unbanned','complete');
  raise exception 'Restoration accepted with unconfirmed session cleanup';
 exception when object_not_in_prerequisite_state then null;end;
 if not exists(select 1 from private.account_access_state where user_id=target and suspended and revision=1) then raise exception 'Gate reopened after failed restoration';end if;
 delete from auth.sessions where user_id=target;
 perform private.advance_account_access_operation(restore_id,'auth_unbanned','complete');
 -- Reintroduce a synthetic pre-restoration session to test the cutoff independently
 -- of the absence check. This is deliberately impossible in normal fixture flow.
 insert into auth.sessions(id,user_id,created_at) values(target_session,target,clock_timestamp()-interval '1 day');
 if not exists(select 1 from private.account_access_state where user_id=target and not suspended and revision=2) then raise exception 'Gate not restored';end if;
 if (select count(*) from public.audit_evidence_register where source='account_access')<>2 then raise exception 'Incorrect evidence count';end if;
 perform set_config('fixture.actor',target::text,true);
 perform set_config('fixture.session',target_session::text,true);
 if private.account_access_allowed() then raise exception 'Pre-restoration session revived';end if;
 insert into auth.sessions(id,user_id,created_at) values(fresh_session,target,clock_timestamp()+interval '1 second');
 perform set_config('fixture.session',fresh_session::text,true);
 if not private.account_access_allowed() then raise exception 'Fresh login denied';end if;
end $test$;

-- Exercise the restrictive policies as a real non-owner database role.
-- The permissive fixture policies alone would expose these synthetic rows.
insert into public.profiles(id) values('10000000-0000-4000-8000-000000000002');
insert into storage.objects(id) values('10000000-0000-4000-8000-000000000002');
grant select on public.profiles,storage.objects to authenticated;
create policy fixture_profile_read on public.profiles for select to authenticated using (true);
create policy fixture_storage_read on storage.objects for select to authenticated using (true);
set local role authenticated;
do $rls$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000004',true);
 if (select count(*) from public.profiles)<>1 or (select count(*) from storage.objects)<>1 then
  raise exception 'Fresh session denied by restrictive policies';end if;
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000002',true);
 if (select count(*) from public.profiles)<>0 or (select count(*) from storage.objects)<>0 then
  raise exception 'Old session bypassed restrictive policies';end if;
 if has_table_privilege(current_user,'private.account_access_state','SELECT')
 or has_table_privilege(current_user,'private.account_access_operations','SELECT')
 or has_column_privilege(current_user,'private.account_access_events','reason','SELECT')
 or has_function_privilege(current_user,'private.advance_account_access_operation(uuid,text,text)','EXECUTE')
 then raise exception 'Private operation permissions exposed';end if;
end $rls$;
reset role;
select 'PASS isolated synthetic SQL transaction and evidence tests (not live Supabase acceptance)' as result;
`;

const rateProposal=read('database/proposals/account-access-rate-limit.sql');
assert.ok(rateProposal.startsWith('/*')&&rateProposal.trimEnd().endsWith('*/'));
const rateSQL=rateProposal.trim().slice(2,-2);
const rateTests=String.raw`
do $rate_test$
declare actor uuid:='10000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor',actor::text,true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 for i in 1..10 loop
   if private.consume_account_access_rate_limit() is distinct from true then raise exception 'Allowed request denied: %',i;end if;
 end loop;
 if private.consume_account_access_rate_limit() is distinct from false then raise exception 'Rate limit bypass';end if;
 if (select request_count from private.account_access_rate_limits where actor_id=actor)<>10 then raise exception 'Invalid counter';end if;
 update private.account_access_rate_limits set window_start=window_start-interval '1 minute' where actor_id=actor;
 if private.consume_account_access_rate_limit() is distinct from true then raise exception 'Window reset denied';end if;
 if (select request_count from private.account_access_rate_limits where actor_id=actor)<>1 then raise exception 'Window reset count invalid';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000004',true);
 begin
  perform private.consume_account_access_rate_limit();
  raise exception 'Candidate rate limit access accepted';
 exception when insufficient_privilege then null;end;
end $rate_test$;
set local role authenticated;
do $rate_grants$
begin
 if has_table_privilege(current_user,'private.account_access_rate_limits','SELECT') or
 has_function_privilege(current_user,'private.consume_account_access_rate_limit()','EXECUTE')
 then raise exception 'Browser rate limiter permissions exposed';end if;
end $rate_grants$;
reset role;
select 'PASS private per-administrator request rate limit and window reset' as result;
`;

const provenanceProposal=read('database/proposals/account-access-ban-provenance.sql');
assert.ok(provenanceProposal.startsWith('/*')&&provenanceProposal.trimEnd().endsWith('*/'));
const provenanceSQL=provenanceProposal.trim().slice(2,-2);
const provenanceTests=String.raw`
do $ownership_test$
declare
 actor constant uuid:='10000000-0000-4000-8000-000000000001';
 target constant uuid:='10000000-0000-4000-8000-000000000002';
 sid constant uuid:='60000000-0000-4000-8000-000000000001';
 rid constant uuid:='60000000-0000-4000-8000-000000000002';
 expiry timestamptz:=clock_timestamp()+interval '1 day';
begin
 perform set_config('fixture.actor',actor::text,true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 update private.account_access_state set suspended=true,revision=3 where user_id=target;
 update auth.users set banned_until=expiry where id=target;
 insert into private.account_access_operations(request_id,target_user_id,actor_id,action,expected_revision,reason,phase)
 values(sid,target,actor,'suspend',2,'synthetic provenance','complete'),
 (rid,target,actor,'restore',3,'synthetic provenance','sessions_revoked');
 if private.account_access_owns_ban(rid,target) then raise exception 'External ban adopted without evidence';end if;
 insert into private.account_access_ban_provenance(target_user_id,suspend_request_id,state) values(target,sid,'pending');
 if private.account_access_owns_ban(rid,target) then raise exception 'Pending ban adopted';end if;
 update private.account_access_ban_provenance set state='confirmed',observed_banned_until=expiry where target_user_id=target;
 if private.account_access_owns_ban(rid,target) is distinct from true then raise exception 'Matching confirmed ban denied';end if;
 update auth.users set banned_until=expiry+interval '1 second' where id=target;
 if private.account_access_owns_ban(rid,target) then raise exception 'Changed external ban accepted';end if;
 update auth.users set banned_until=expiry where id=target;
 update private.account_access_ban_provenance set state='release_pending',restore_request_id=rid where target_user_id=target;
 if private.account_access_owns_ban(rid,target) then raise exception 'Ambiguous release accepted';end if;
end $ownership_test$;
set local role authenticated;
do $ownership_grants$
begin
 if has_table_privilege(current_user,'private.account_access_ban_provenance','SELECT') or has_function_privilege(current_user,'private.account_access_owns_ban(uuid,uuid)','EXECUTE')
 then raise exception 'Provenance permissions exposed';end if;
end $ownership_grants$;
reset role;
select 'PASS private ban provenance guard, mismatch rejection and pending ownership denial (synthetic fixture)' as result;

do $transition_test$
declare
 actor constant uuid:='10000000-0000-4000-8000-000000000001';
 target constant uuid:='10000000-0000-4000-8000-000000000002';
 sid constant uuid:='60000000-0000-4000-8000-000000000003';
 rid constant uuid:='60000000-0000-4000-8000-000000000004';
 expiry timestamptz:=clock_timestamp()+interval '2 days';
begin
 perform set_config('fixture.actor',actor::text,true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 -- Reset only synthetic provenance fixture records, never real accounts.
 delete from private.account_access_ban_provenance where target_user_id=target;
 update private.account_access_operations set phase='complete' where target_user_id=target and phase<>'complete';
 update private.account_access_state set suspended=true,revision=5 where user_id=target;
 insert into private.account_access_operations(request_id,target_user_id,actor_id,action,expected_revision,reason,phase)
 values(sid,target,actor,'suspend',4,'synthetic transition','gate_closed');
 update auth.users set banned_until=expiry where id=target;
 begin
  perform private.advance_account_ban_provenance(sid,target,'prepare_ban');
  raise exception 'Existing ban preparation accepted';
 exception when object_not_in_prerequisite_state then null;end;
 update auth.users set banned_until=null where id=target;
 if private.advance_account_ban_provenance(sid,target,'prepare_ban') is distinct from true then raise exception 'Preparation failed';end if;
 begin
  perform private.advance_account_ban_provenance(sid,target,'prepare_ban');
  raise exception 'Ambiguous preparation replay accepted';
 exception when object_not_in_prerequisite_state then null;end;
 begin
  perform private.advance_account_ban_provenance(sid,target,'confirm_ban',expiry);
  raise exception 'Unobserved ban confirmed';
 exception when object_not_in_prerequisite_state then null;end;
 update auth.users set banned_until=expiry where id=target;
 if private.advance_account_ban_provenance(sid,target,'confirm_ban',expiry) is distinct from true then raise exception 'Confirmation failed';end if;
 if not private.account_access_owns_ban(sid,target) then raise exception 'Confirmed ownership absent';end if;
 update private.account_access_operations set phase='complete' where request_id=sid;
 insert into private.account_access_operations(request_id,target_user_id,actor_id,action,expected_revision,reason,phase)
 values(rid,target,actor,'restore',5,'synthetic transition','sessions_revoked');
 if private.advance_account_ban_provenance(rid,target,'prepare_release',expiry) is distinct from true then raise exception 'Release preparation failed';end if;
 begin
  perform private.advance_account_ban_provenance(rid,target,'confirm_release');
  raise exception 'Release confirmed while banned';
 exception when object_not_in_prerequisite_state then null;end;
 update auth.users set banned_until=null where id=target;
 if private.advance_account_ban_provenance(rid,target,'confirm_release') is distinct from true then raise exception 'Release confirmation failed';end if;
 if not exists(select 1 from private.account_access_ban_provenance where target_user_id=target and state='released') then raise exception 'Released state missing';end if;
 if not exists(select 1 from private.account_access_state where user_id=target and suspended) then raise exception 'Provenance transition reopened gate';end if;
end $transition_test$;
select 'PASS guarded ban provenance transitions in synthetic fixture' as result;

`;

const reconcileProposal=read('database/proposals/account-access-reconciliation.sql');
assert.ok(reconcileProposal.startsWith('/*')&&reconcileProposal.trimEnd().endsWith('*/'));
const reconcileSQL=reconcileProposal.trim().slice(2,-2);
const reconcileTests=String.raw`
do $reconcile_test$
declare
 target constant uuid:='10000000-0000-4000-8000-000000000002';
 rid constant uuid:='60000000-0000-4000-8000-000000000004';
 sid constant uuid:='60000000-0000-4000-8000-000000000003';
 snapshot jsonb;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 snapshot:=private.account_access_reconciliation_status(sid);
 if snapshot->>'status'<>'historical_complete' then raise exception 'Historical operation classification failed';end if;
 snapshot:=private.account_access_reconciliation_status('60000000-0000-4000-8000-000000000099');
 if snapshot is distinct from '{"status":"not_found"}'::jsonb then raise exception 'Unknown request classification failed';end if;
 update private.account_access_ban_provenance set state='release_pending' where target_user_id=target;
 snapshot:=private.account_access_reconciliation_status(rid);
 if snapshot->>'status'<>'release_reconciliation_required' or snapshot->>'gateClosed'<>'true' then raise exception 'Pending release classification failed';end if;
 if snapshot ?| array['reason','actorId','targetId','sessionId','token'] then raise exception 'Sensitive reconciliation fields exposed';end if;
 update private.account_access_ban_provenance set state='confirmed',restore_request_id=null where target_user_id=target;
 snapshot:=private.account_access_reconciliation_status(rid);
 if snapshot->>'status'<>'provider_state_mismatch' then raise exception 'Provider mismatch classification failed';end if;
 if not exists(select 1 from private.account_access_state where user_id=target and suspended) then raise exception 'Status query changed gate';end if;
 perform set_config('fixture.actor',target::text,true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000004',true);
 begin
  perform private.account_access_reconciliation_status(rid);
  raise exception 'Candidate reconciliation access accepted';
 exception when insufficient_privilege then null;end;
end $reconcile_test$;
set local role authenticated;
do $reconcile_grants$
begin
 if has_function_privilege(current_user,'private.account_access_reconciliation_status(uuid)','EXECUTE')
 then raise exception 'Reconciliation RPC exposed to browser';end if;
end $reconcile_grants$;
reset role;
select 'PASS read-only reconciliation status and privacy barrier (synthetic fixture)' as result;
`;

const populatedAdminBaseline=String.raw`
-- Catalog-derived SELECT expressions captured from Foundation 3 Dec 2026.
-- Disposable minimal relations, not full schema/trigger or live Auth acceptance.
begin;
create or replace function private.is_admin() returns boolean language sql stable security definer set search_path='' as $baseline_admin$
 select exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='admin');
$baseline_admin$;
insert into public.user_roles values ('10000000-0000-4000-8000-000000000004','employer');
create policy roles_read_self_admin on public.user_roles for select to authenticated using ((user_id=(select auth.uid())) or (select private.is_admin()));
alter table public.employer_verifications add column employer_id uuid;
do $baseline_setup$
declare relation_name text;
begin
 foreach relation_name in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents'] loop
  execute format('grant select on public.%I to authenticated',relation_name);
  execute format('create policy captured_admin_read on public.%I for select to authenticated using ((select private.is_admin()))',relation_name);
  if relation_name='audit_evidence_register' then
   insert into public.audit_evidence_register(source,event_id,action,event_at) values('account_role','90000000-0000-4000-8000-000000000001','granted',now());
  else
   execute format('insert into public.%I(id) values ($1)',relation_name) using '90000000-0000-4000-8000-000000000001'::uuid;
  end if;
 end loop;
end $baseline_setup$;
grant select on public.employer_verifications to authenticated;
create policy verification_admin_all on public.employer_verifications for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy verification_owner_read on public.employer_verifications for select to authenticated using ((employer_id=(select auth.uid())) or (select private.is_admin()));
insert into public.employer_verifications(id,employer_id) values('90000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004');
set local role authenticated;
do $baseline_matrix$
declare viewer text; relation_name text; actor_id uuid; seen bigint; expected bigint;
begin
 foreach viewer in array array['admin','candidate','moderator','employer'] loop
  actor_id:=('10000000-0000-4000-8000-00000000000'||case viewer when 'admin' then '1' when 'candidate' then '2' when 'moderator' then '3' else '4' end)::uuid;
  perform set_config('fixture.actor',actor_id::text,true);
  foreach relation_name in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents','employer_verifications'] loop
   execute format('select count(*) from public.%I',relation_name) into seen;
   expected:=case when viewer='admin' or (viewer='employer' and relation_name='employer_verifications') then 1 else 0 end;
   if seen<>expected then raise exception 'Sensitive SELECT mismatch: % %',viewer,relation_name;end if;
  end loop;
  select count(*) into seen from public.user_roles;
  if seen<>(case when viewer='admin' then 4 else 1 end) then raise exception 'Role directory visibility mismatch: %',viewer;end if;
  if viewer<>'admin' and exists(select 1 from public.user_roles where user_id<>actor_id) then raise exception 'Foreign role exposed';end if;
 end loop;
end $baseline_matrix$;
reset role;
set local role anon;
do $baseline_guest$
declare relation_name text;
begin
 foreach relation_name in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents','employer_verifications','user_roles'] loop
  begin
   execute format('select count(*) from public.%I',relation_name);
   raise exception 'Anonymous table access accepted: %',relation_name;
  exception when insufficient_privilege then null;end;
 end loop;
end $baseline_guest$;
reset role;
-- The captured Foundation baseline grants SELECT, but not direct INSERT,
-- UPDATE or DELETE, on these six administrator audit/security relations.
-- Employer verification INSERT is intentionally excluded: owner submissions
-- are allowed under a separate policy that this minimal fixture does not model.
set local role authenticated;
do $baseline_write_matrix$
declare viewer text; relation_name text; actor_id uuid; statement_text text;
begin
 foreach viewer in array array['admin','candidate','moderator','employer'] loop
  actor_id:=('10000000-0000-4000-8000-00000000000'||case viewer when 'admin' then '1' when 'candidate' then '2' when 'moderator' then '3' else '4' end)::uuid;
  perform set_config('fixture.actor',actor_id::text,true);
  foreach relation_name in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents'] loop
   foreach statement_text in array array[
    format('insert into public.%I default values',relation_name),
    case when relation_name='audit_evidence_register' then 'update public.audit_evidence_register set action=''revoked''' else format('update public.%I set id=null',relation_name) end,
    format('delete from public.%I',relation_name)
   ] loop
    begin
     execute statement_text;
     raise exception 'Direct sensitive write accepted: % %',viewer,relation_name;
    exception when insufficient_privilege then null;end;
   end loop;
  end loop;
  foreach statement_text in array array['update public.employer_verifications set employer_id=null','delete from public.employer_verifications'] loop
   begin
    execute statement_text;
    raise exception 'Direct verification write accepted: %',viewer;
   exception when insufficient_privilege then null;end;
  end loop;
 end loop;
end $baseline_write_matrix$;
reset role;
set local role anon;
do $baseline_guest_write$
declare relation_name text; statement_text text;
begin
 foreach relation_name in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents','employer_verifications'] loop
  foreach statement_text in array array[
   format('insert into public.%I default values',relation_name),
   case when relation_name='audit_evidence_register' then 'update public.audit_evidence_register set action=''revoked''' else format('update public.%I set id=null',relation_name) end,
   format('delete from public.%I',relation_name)
  ] loop
   begin
    execute statement_text;
    raise exception 'Anonymous sensitive write accepted: %',relation_name;
   exception when insufficient_privilege then null;end;
  end loop;
 end loop;
end $baseline_guest_write$;
reset role;
do $baseline_unchanged$
declare relation_name text; n bigint;
begin
 foreach relation_name in array array['account_role_events','company_verification_events','job_review_events','security_incident_events','security_incidents'] loop
  execute format('select count(*) from public.%I where id=$1',relation_name) into n using '90000000-0000-4000-8000-000000000001'::uuid;
  if n<>1 then raise exception 'Seed record changed: %',relation_name;end if;
  execute format('select count(*) from public.%I',relation_name) into n;
  if n<>1 then raise exception 'Unexpected additional records: %',relation_name;end if;
 end loop;
 if (select count(*) from public.audit_evidence_register)<>1 or not exists(select 1 from public.audit_evidence_register where source='account_role' and event_id='90000000-0000-4000-8000-000000000001' and action='granted') then raise exception 'Audit evidence changed';end if;
 if (select count(*) from public.employer_verifications)<>1 or not exists(select 1 from public.employer_verifications where id='90000000-0000-4000-8000-000000000002' and employer_id='10000000-0000-4000-8000-000000000004') then raise exception 'Employer verification changed';end if;
end $baseline_unchanged$;
select 'PASS 101 direct sensitive-write denials and seed-record preservation (isolated fixtures)' as result;
-- Employer INSERT predicate captured from Foundation catalog, 3 Dec 2026.
-- Minimal synthetic company/storage ownership policies stand in for the
-- related live policies. This exercises the verification predicate, not the
-- full Storage HTTP authorization or production triggers.
alter table public.employer_verifications add column company_id uuid,add column status text,add column reviewed_by uuid,add column reviewed_at timestamptz,add column notes text,add column document_path text;
alter table public.companies add column owner_id uuid;
alter table storage.objects add column bucket_id text,add column name text;
grant select on public.companies,storage.objects to authenticated;
create policy synthetic_company_owner_read on public.companies for select to authenticated using (owner_id=(select auth.uid()));
create policy synthetic_document_owner_read on storage.objects for select to authenticated using (split_part(name,'/',1)=(select auth.uid())::text);
grant insert on public.employer_verifications to authenticated;
create policy verification_owner_insert on public.employer_verifications for insert to authenticated with check (
 employer_id=(select auth.uid())
 and exists(select 1 from public.user_roles r where r.user_id=(select auth.uid()) and r.role='employer')
 and status='pending' and reviewed_by is null and reviewed_at is null and notes is null
 and exists(select 1 from public.companies c where c.id=employer_verifications.company_id and c.owner_id=(select auth.uid()))
 and document_path=employer_id::text||'/'||company_id::text||'/'||id::text||'.pdf'
 and exists(select 1 from storage.objects o where o.bucket_id='employer-verification' and o.name=employer_verifications.document_path)
);
insert into public.companies(id,owner_id) values
 ('91000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004'),
 ('91000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000005');
-- Supply a matching document for the positive case and for negative cases
-- where the tested constraint is unrelated to document existence.
insert into storage.objects(bucket_id,name)
select 'employer-verification','10000000-0000-4000-8000-000000000004/91000000-0000-4000-8000-000000000001/92000000-0000-4000-8000-00000000000'||i||'.pdf' from generate_series(1,6) i;
insert into storage.objects(bucket_id,name) values
 ('employer-verification','10000000-0000-4000-8000-000000000004/91000000-0000-4000-8000-000000000002/92000000-0000-4000-8000-000000000007.pdf'),
 ('candidate-cvs','10000000-0000-4000-8000-000000000004/91000000-0000-4000-8000-000000000001/92000000-0000-4000-8000-000000000009.pdf');
set local role authenticated;
do $verification_submit$
declare employer constant uuid:='10000000-0000-4000-8000-000000000004';
 company constant uuid:='91000000-0000-4000-8000-000000000001';
 event_id uuid;
 test_case integer;
 target_employer uuid;
 target_company uuid;
 submitted_status text;
 reviewer uuid;
 reviewed_time timestamptz;
 submitted_notes text;
 path text;
begin
 perform set_config('fixture.actor',employer::text,true);
 for test_case in 1..10 loop
  event_id:=('92000000-0000-4000-8000-0000000000'||lpad(test_case::text,2,'0'))::uuid;
  target_employer:=employer;target_company:=company;submitted_status:='pending';reviewer:=null;reviewed_time:=null;submitted_notes:=null;
  if test_case=2 then target_employer:='10000000-0000-4000-8000-000000000005';end if;
  if test_case=3 then submitted_status:='approved';end if;
  if test_case=4 then reviewer:='10000000-0000-4000-8000-000000000001';end if;
  if test_case=5 then reviewed_time:=now();end if;
  if test_case=6 then submitted_notes:='forged review';end if;
  if test_case=7 then target_company:='91000000-0000-4000-8000-000000000002';end if;
  path:=target_employer::text||'/'||target_company::text||'/'||event_id::text||'.pdf';
  if test_case=10 then path:=employer::text||'/'||company::text||'/92000000-0000-4000-8000-000000000001.pdf';end if;
  if test_case=1 then
   insert into public.employer_verifications(id,employer_id,company_id,status,reviewed_by,reviewed_at,notes,document_path)
   values(event_id,target_employer,target_company,submitted_status,reviewer,reviewed_time,submitted_notes,path);
  else
   begin
    insert into public.employer_verifications(id,employer_id,company_id,status,reviewed_by,reviewed_at,notes,document_path)
    values(event_id,target_employer,target_company,submitted_status,reviewer,reviewed_time,submitted_notes,path);
    raise exception 'Invalid employer submission accepted: %',test_case;
   exception when insufficient_privilege then null;end;
  end if;
 end loop;
end $verification_submit$;
reset role;
do $verification_preserved$
begin
 if (select count(*) from public.employer_verifications)<>2 or not exists(select 1 from public.employer_verifications where id='92000000-0000-4000-8000-000000000001' and status='pending' and reviewed_by is null and reviewed_at is null and notes is null) then raise exception 'Employer fixture acceptance mismatch';end if;
end $verification_preserved$;
select 'PASS one legitimate employer submission and nine invalid submissions (isolated fixture)' as result;

-- Exercise the actual proposed private review/revoke function bodies on
-- minimal synthetic relations. Gate stub isolates their business rules;
-- this does not validate production triggers or fingerprint compatibility.
alter table public.employer_verifications add column updated_at timestamptz;
alter table public.companies add column verification_status text,add column name text,add column updated_at timestamptz;
alter table public.jobs add column company_id uuid,add column status text;
alter table public.job_review_events add column job_id uuid,add column reviewer_id uuid,add column action text,add column notes text;
alter table public.company_verification_events add column company_id uuid,add column reviewer_id uuid,add column action text,add column reason text,add column closed_vacancies integer;
alter table storage.objects add column metadata jsonb;
update storage.objects set metadata='{"mimetype":"application/pdf"}' where bucket_id='employer-verification';
update public.companies set verification_status='unverified',name='Synthetic Company' where id='91000000-0000-4000-8000-000000000001';
create function private.account_access_allowed() returns boolean language sql stable as $fixture_gate$select coalesce(current_setting('fixture.gate',true),'open')='open'$fixture_gate$;
-- REVIEW_BODIES_INSERT
revoke all on function private.review_employer_verification_atomic(uuid,text,text),private.revoke_company_verification_atomic(uuid,text,text) from public;
grant execute on function private.review_employer_verification_atomic(uuid,text,text),private.revoke_company_verification_atomic(uuid,text,text) to authenticated;
set local role authenticated;
do $review_accept$
declare rid constant uuid:='92000000-0000-4000-8000-000000000001';
 cid constant uuid:='91000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 begin
  perform private.review_employer_verification_atomic(rid,'approved','');
  raise exception 'Employer review accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.gate','closed',true);
 begin
  perform private.review_employer_verification_atomic(rid,'approved','');
  raise exception 'Closed gate review accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('fixture.gate','open',true);
 begin
  perform private.review_employer_verification_atomic(rid,'rejected',' ');
  raise exception 'Blank rejection accepted';
 exception when raise_exception then if sqlerrm<>'Rejection reason required' then raise;end if;end;
 if private.review_employer_verification_atomic(rid,'approved',' reviewed ') is distinct from rid then raise exception 'Approval failed';end if;
 begin
  perform private.review_employer_verification_atomic(rid,'approved','');
  raise exception 'Duplicate decision accepted';
 exception when raise_exception then if sqlerrm<>'Pending request not found' then raise;end if;end;
end $review_accept$;
reset role;
do $approved_state$
begin
 if not exists(select 1 from public.employer_verifications where id='92000000-0000-4000-8000-000000000001' and status='approved' and notes='reviewed' and reviewed_by='10000000-0000-4000-8000-000000000001' and reviewed_at is not null) or not exists(select 1 from public.companies where id='91000000-0000-4000-8000-000000000001' and verification_status='verified') then raise exception 'Approval state inconsistent';end if;
end $approved_state$;
insert into public.jobs(id,company_id,status) values
 ('93000000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','approved'),
 ('93000000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001','pending');
set local role authenticated;
do $revoke_accept$
declare cid constant uuid:='91000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 begin
  perform private.revoke_company_verification_atomic(cid,'Synthetic Company','fixture');
  raise exception 'Candidate revocation accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin
  perform private.revoke_company_verification_atomic(cid,'Synthetic Company',' ');
  raise exception 'Blank revocation accepted';
 exception when raise_exception then if sqlerrm<>'Revocation reason required' then raise;end if;end;
 begin
  perform private.revoke_company_verification_atomic(cid,'Wrong name','fixture');
  raise exception 'Stale company accepted';
 exception when raise_exception then if sqlerrm<>'Verified company changed or unavailable' then raise;end if;end;
 if private.revoke_company_verification_atomic(cid,'Synthetic Company',' fixture revocation ') is distinct from cid then raise exception 'Revocation failed';end if;
end $revoke_accept$;
reset role;
do $revoked_state$
begin
 if not exists(select 1 from public.companies where id='91000000-0000-4000-8000-000000000001' and verification_status='unverified') or not exists(select 1 from public.jobs where id='93000000-0000-4000-8000-000000000001' and status='closed') or not exists(select 1 from public.jobs where id='93000000-0000-4000-8000-000000000002' and status='pending') then raise exception 'Revocation state inconsistent';end if;
 if (select count(*) from public.job_review_events where job_id='93000000-0000-4000-8000-000000000001' and action='closed' and reviewer_id='10000000-0000-4000-8000-000000000001')<>1 then raise exception 'Vacancy audit missing';end if;
 if (select count(*) from public.company_verification_events where company_id='91000000-0000-4000-8000-000000000001' and action='revoked' and reason='fixture revocation' and closed_vacancies=1)<>1 then raise exception 'Company audit missing';end if;
end $revoked_state$;
select 'PASS proposed employer review and company revocation bodies with seeded decision/audit assertions (stub gate)' as result;

-- Additional re-verification rejection and failure atomicity fixtures.
update public.companies set verification_status='verified' where id='91000000-0000-4000-8000-000000000001';
update public.jobs set status='approved' where id='93000000-0000-4000-8000-000000000001';
insert into public.employer_verifications(id,employer_id,company_id,status,document_path) values
 ('94000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004','91000000-0000-4000-8000-000000000001','pending','invalid.pdf');
set local role authenticated;
do $review_document$
declare rid constant uuid:='94000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin
  perform private.review_employer_verification_atomic(rid,'approved','');
  raise exception 'Invalid path accepted';
 exception when raise_exception then if sqlerrm<>'Verification document missing' then raise;end if;end;
end $review_document$;
reset role;
update public.employer_verifications set document_path=employer_id::text||'/'||company_id::text||'/'||id::text||'.pdf' where id='94000000-0000-4000-8000-000000000001';
insert into storage.objects(bucket_id,name,metadata)
select 'employer-verification',document_path,'{"mimetype":"text/plain"}'::jsonb from public.employer_verifications where id='94000000-0000-4000-8000-000000000001';
set local role authenticated;
do $review_mime$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin
  perform private.review_employer_verification_atomic('94000000-0000-4000-8000-000000000001','approved','');
  raise exception 'Invalid MIME accepted';
 exception when raise_exception then if sqlerrm<>'Verification document missing or invalid MIME' then raise;end if;end;
 begin
  perform private.revoke_company_verification_atomic('91000000-0000-4000-8000-000000000001','Synthetic Company','fixture');
  raise exception 'Revocation with pending review accepted';
 exception when raise_exception then if sqlerrm<>'Resolve pending verification request first' then raise;end if;end;
end $review_mime$;
reset role;
-- Force the final audit insert to fail after the decision and vacancy update.
create function private.synthetic_audit_failure() returns trigger language plpgsql as $fault$
begin raise exception 'synthetic audit failure';end $fault$;
create trigger synthetic_audit_failure before insert on public.company_verification_events for each row execute function private.synthetic_audit_failure();
set local role authenticated;
do $review_atomic$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin
  perform private.review_employer_verification_atomic('94000000-0000-4000-8000-000000000001','rejected','synthetic rejection');
  raise exception 'Audit failure ignored';
 exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
end $review_atomic$;
reset role;
do $rollback_check$
begin
 if not exists(select 1 from public.employer_verifications where id='94000000-0000-4000-8000-000000000001' and status='pending' and reviewed_by is null and notes is null) or not exists(select 1 from public.companies where id='91000000-0000-4000-8000-000000000001' and verification_status='verified') or not exists(select 1 from public.jobs where id='93000000-0000-4000-8000-000000000001' and status='approved') then raise exception 'Review partially committed after audit failure';end if;
 if (select count(*) from public.job_review_events where job_id='93000000-0000-4000-8000-000000000001')<>1 then raise exception 'Partial vacancy audit persisted';end if;
end $rollback_check$;
drop trigger synthetic_audit_failure on public.company_verification_events;
set local role authenticated;
do $reject_success$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 if private.review_employer_verification_atomic('94000000-0000-4000-8000-000000000001','rejected',' synthetic rejection ') is distinct from '94000000-0000-4000-8000-000000000001'::uuid then raise exception 'Rejection failed';end if;
end $reject_success$;
reset role;
do $reject_state$
begin
 if not exists(select 1 from public.employer_verifications where id='94000000-0000-4000-8000-000000000001' and status='rejected' and notes='synthetic rejection') or not exists(select 1 from public.companies where id='91000000-0000-4000-8000-000000000001' and verification_status='rejected') or not exists(select 1 from public.jobs where id='93000000-0000-4000-8000-000000000001' and status='closed') or not exists(select 1 from public.jobs where id='93000000-0000-4000-8000-000000000002' and status='pending') then raise exception 'Rejection state inconsistent';end if;
 if (select count(*) from public.company_verification_events where company_id='91000000-0000-4000-8000-000000000001' and action='revoked' and reason='synthetic rejection' and closed_vacancies=1)<>1 then raise exception 'Rejection audit missing';end if;
 if (select count(*) from public.job_review_events where job_id='93000000-0000-4000-8000-000000000001' and action='closed')<>2 then raise exception 'Rejection vacancy audit missing';end if;
end $reject_state$;
select 'PASS proposed review rejection, document validation, pending guard and atomic audit failure rollback' as result;

-- Vacancy review, renewal and resubmission: actual proposed function bodies.
alter table public.jobs add column created_by uuid,add column updated_at timestamptz,add column expires_at timestamptz,add column title text,add column description text;
update public.companies set verification_status='verified' where id='91000000-0000-4000-8000-000000000001';
-- VACANCY_BODIES_INSERT
revoke all on function private.review_pending_vacancy_atomic(uuid,timestamptz,text,text),private.renew_expired_vacancy_atomic(uuid,timestamptz,timestamptz),private.resubmit_closed_vacancy_atomic(uuid,timestamptz) from public;
grant execute on function private.review_pending_vacancy_atomic(uuid,timestamptz,text,text),private.renew_expired_vacancy_atomic(uuid,timestamptz,timestamptz),private.resubmit_closed_vacancy_atomic(uuid,timestamptz) to authenticated;
insert into public.jobs(id,company_id,created_by,status,updated_at,expires_at,title,description)
select ('95000000-0000-4000-8000-00000000000'||i)::uuid,'91000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004',
case when i=5 then 'expired' when i=6 then 'closed' else 'pending' end,
now(),case when i in (3,5) then now()-interval '1 day' else now()+interval '30 days' end,
case when i=4 then '' else 'Synthetic vacancy' end,'Synthetic description'
from generate_series(1,6) i;
set local role authenticated;
do $vacancy_review_accept$
declare
 a constant uuid:='95000000-0000-4000-8000-000000000001';
 b constant uuid:='95000000-0000-4000-8000-000000000002';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 begin perform private.review_pending_vacancy_atomic(a,now(),'approved','');raise exception 'Employer review accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin perform private.review_pending_vacancy_atomic(a,now()-interval '1 second','approved','');raise exception 'Stale decision accepted';exception when raise_exception then if sqlerrm<>'Pending vacancy changed or unavailable' then raise;end if;end;
 begin perform private.review_pending_vacancy_atomic(b,now(),'rejected',' ');raise exception 'Blank rejection accepted';exception when raise_exception then if sqlerrm<>'Rejection reason required' then raise;end if;end;
 begin perform private.review_pending_vacancy_atomic('95000000-0000-4000-8000-000000000003',now(),'approved','');raise exception 'Expired vacancy approved';exception when raise_exception then if sqlerrm<>'Vacancy has expired' then raise;end if;end;
 begin perform private.review_pending_vacancy_atomic('95000000-0000-4000-8000-000000000004',now(),'approved','');raise exception 'Invalid vacancy approved';exception when raise_exception then if sqlerrm<>'Invalid vacancy content' then raise;end if;end;
 if private.review_pending_vacancy_atomic(a,now(),'approved',' fixture approval ') is distinct from a then raise exception 'Approval failed';end if;
 if private.review_pending_vacancy_atomic(b,now(),'rejected',' fixture rejection ') is distinct from b then raise exception 'Rejection failed';end if;
 begin perform private.review_pending_vacancy_atomic(a,now(),'approved','');raise exception 'Duplicate review accepted';exception when raise_exception then if sqlerrm<>'Pending vacancy changed or unavailable' then raise;end if;end;
end $vacancy_review_accept$;
reset role;
update public.companies set verification_status='unverified' where id='91000000-0000-4000-8000-000000000001';
set local role authenticated;
do $vacancy_company_guard$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 begin perform private.renew_expired_vacancy_atomic('95000000-0000-4000-8000-000000000005',now(),now()+interval '30 days');raise exception 'Unverified company renewal accepted';exception when raise_exception then if sqlerrm<>'Verified company required' then raise;end if;end;
end $vacancy_company_guard$;
reset role;
update public.companies set verification_status='verified' where id='91000000-0000-4000-8000-000000000001';
set local role authenticated;
do $vacancy_reopen_accept$
declare
 e constant uuid:='95000000-0000-4000-8000-000000000005';
 c constant uuid:='95000000-0000-4000-8000-000000000006';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 begin perform private.renew_expired_vacancy_atomic(e,now(),now()+interval '30 days');raise exception 'Candidate renewal accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 begin perform private.renew_expired_vacancy_atomic(e,now(),now()+interval '367 days');raise exception 'Invalid closing date accepted';exception when raise_exception then if sqlerrm<>'New closing date must be within the next 366 days' then raise;end if;end;
 begin perform private.resubmit_closed_vacancy_atomic(c,now()-interval '1 second');raise exception 'Stale resubmission accepted';exception when raise_exception then if sqlerrm<>'Closed vacancy changed or unavailable' then raise;end if;end;
 if private.renew_expired_vacancy_atomic(e,now(),now()+interval '30 days') is distinct from e then raise exception 'Renewal failed';end if;
 if private.resubmit_closed_vacancy_atomic(c,now()) is distinct from c then raise exception 'Resubmission failed';end if;
end $vacancy_reopen_accept$;
reset role;
do $vacancy_final_state$
begin
 if not exists(select 1 from public.jobs where id='95000000-0000-4000-8000-000000000001' and status='approved') or not exists(select 1 from public.jobs where id='95000000-0000-4000-8000-000000000002' and status='rejected') then raise exception 'Decision states inconsistent';end if;
 if (select count(*) from public.jobs where id in ('95000000-0000-4000-8000-000000000003','95000000-0000-4000-8000-000000000004','95000000-0000-4000-8000-000000000005','95000000-0000-4000-8000-000000000006') and status='pending')<>4 then raise exception 'Pending state inconsistent';end if;
 if not exists(select 1 from public.jobs where id='95000000-0000-4000-8000-000000000005' and expires_at=now()+interval '30 days') then raise exception 'Renewed deadline inconsistent';end if;
 if (select count(*) from public.job_review_events where job_id in ('95000000-0000-4000-8000-000000000001','95000000-0000-4000-8000-000000000002','95000000-0000-4000-8000-000000000005','95000000-0000-4000-8000-000000000006'))<>4 then raise exception 'Vacancy audit event count inconsistent';end if;
 if (select count(*) from public.job_review_events where job_id in ('95000000-0000-4000-8000-000000000005','95000000-0000-4000-8000-000000000006') and action='reopened' and reviewer_id='10000000-0000-4000-8000-000000000004')<>2 then raise exception 'Reopening audit inconsistent';end if;
end $vacancy_final_state$;
select 'PASS proposed vacancy approval, rejection, renewal and resubmission (synthetic schema, stub gate)' as result;

-- Atomic vacancy decisions: force audit insertion to fail after job updates.
insert into public.jobs(id,company_id,created_by,status,updated_at,expires_at,title,description)
select ('96000000-0000-4000-8000-00000000000'||i)::uuid,'91000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000004',
case when i=3 then 'expired' when i=4 then 'closed' else 'pending' end,
now(),case when i=3 then now()-interval '1 day' else now()+interval '30 days' end,
'Synthetic atomic vacancy','Synthetic description'
from generate_series(1,4) i;
create trigger synthetic_vacancy_audit_failure before insert on public.job_review_events for each row execute function private.synthetic_audit_failure();
set local role authenticated;
do $vacancy_atomic$
declare
 a constant uuid:='96000000-0000-4000-8000-000000000001';
 b constant uuid:='96000000-0000-4000-8000-000000000002';
 e constant uuid:='96000000-0000-4000-8000-000000000003';
 c constant uuid:='96000000-0000-4000-8000-000000000004';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin perform private.review_pending_vacancy_atomic(a,now(),'approved','fixture');raise exception 'Approval audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
 begin perform private.review_pending_vacancy_atomic(b,now(),'rejected','fixture');raise exception 'Rejection audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 begin perform private.renew_expired_vacancy_atomic(e,now(),now()+interval '30 days');raise exception 'Renewal audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
 begin perform private.resubmit_closed_vacancy_atomic(c,now());raise exception 'Resubmission audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
end $vacancy_atomic$;
reset role;
do $vacancy_atomic_state$
begin
 if (select count(*) from public.jobs where id in ('96000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000002') and status='pending')<>2 then raise exception 'Partial review committed';end if;
 if not exists(select 1 from public.jobs where id='96000000-0000-4000-8000-000000000003' and status='expired' and expires_at=now()-interval '1 day') then raise exception 'Partial renewal committed';end if;
 if not exists(select 1 from public.jobs where id='96000000-0000-4000-8000-000000000004' and status='closed') then raise exception 'Partial resubmission committed';end if;
 if exists(select 1 from public.job_review_events where job_id in ('96000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000002','96000000-0000-4000-8000-000000000003','96000000-0000-4000-8000-000000000004')) then raise exception 'Partial audit persisted';end if;
end $vacancy_atomic_state$;
drop trigger synthetic_vacancy_audit_failure on public.job_review_events;
-- Verify the same operations can succeed once the fault has been removed,
-- without duplicating audit events or requiring a new vacancy.
set local role authenticated;
do $vacancy_atomic_retry$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform private.review_pending_vacancy_atomic('96000000-0000-4000-8000-000000000001',now(),'approved','fixture');
 perform private.review_pending_vacancy_atomic('96000000-0000-4000-8000-000000000002',now(),'rejected','fixture');
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 perform private.renew_expired_vacancy_atomic('96000000-0000-4000-8000-000000000003',now(),now()+interval '30 days');
 perform private.resubmit_closed_vacancy_atomic('96000000-0000-4000-8000-000000000004',now());
end $vacancy_atomic_retry$;
reset role;
do $vacancy_retry_state$
begin
 if (select count(*) from public.job_review_events where job_id in ('96000000-0000-4000-8000-000000000001','96000000-0000-4000-8000-000000000002','96000000-0000-4000-8000-000000000003','96000000-0000-4000-8000-000000000004'))<>4 then raise exception 'Retry audit count inconsistent';end if;
 if not exists(select 1 from public.jobs where id='96000000-0000-4000-8000-000000000001' and status='approved') or not exists(select 1 from public.jobs where id='96000000-0000-4000-8000-000000000002' and status='rejected') then raise exception 'Retry review failed';end if;
 if not exists(select 1 from public.jobs where id='96000000-0000-4000-8000-000000000003' and status='pending' and expires_at=now()+interval '30 days') or not exists(select 1 from public.jobs where id='96000000-0000-4000-8000-000000000004' and status='pending') then raise exception 'Retry reopen failed';end if;
end $vacancy_retry_state$;
select 'PASS four vacancy transaction rollbacks and four post-failure retries in isolated fixtures' as result;

-- Ordinary-role management: actual proposed function body, minimal fixture.
alter table public.account_role_events alter column id set default gen_random_uuid();
alter table public.account_role_events add column target_user_id uuid,add column actor_id uuid,add column role text,add column action text,add column reason text;
alter table public.applications add column applicant_id uuid;
insert into auth.users(id) values('10000000-0000-4000-8000-000000000004'),('10000000-0000-4000-8000-000000000006');
insert into public.user_roles(user_id,role) values('10000000-0000-4000-8000-000000000006','candidate');
-- ROLE_BODY_INSERT
revoke all on function private.change_ordinary_account_role(uuid,text,boolean,boolean,text) from public;
grant execute on function private.change_ordinary_account_role(uuid,text,boolean,boolean,text) to authenticated;
set local role authenticated;
do $role_accept$
declare
 admin constant uuid:='10000000-0000-4000-8000-000000000001';
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 moderator constant uuid:='10000000-0000-4000-8000-000000000003';
 employer constant uuid:='10000000-0000-4000-8000-000000000004';
 target constant uuid:='10000000-0000-4000-8000-000000000006';
begin
 perform set_config('fixture.actor',candidate::text,true);
 begin perform private.change_ordinary_account_role(target,'employer',false,true,'fixture');raise exception 'Candidate role mutation accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',admin::text,true);
 perform set_config('fixture.gate','closed',true);
 begin perform private.change_ordinary_account_role(target,'employer',false,true,'fixture');raise exception 'Closed session role mutation accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.gate','open',true);
 begin perform private.change_ordinary_account_role(moderator,'candidate',false,true,'fixture');raise exception 'Privileged account mutation accepted';exception when insufficient_privilege then null;end;
 begin perform private.change_ordinary_account_role(admin,'candidate',false,true,'fixture');raise exception 'Self role mutation accepted';exception when invalid_parameter_value then if sqlerrm<>'Invalid role change' then raise;end if;end;
 begin perform private.change_ordinary_account_role(target,'admin',false,true,'fixture');raise exception 'Privilege escalation accepted';exception when invalid_parameter_value then if sqlerrm<>'Invalid role change' then raise;end if;end;
 begin perform private.change_ordinary_account_role(target,'employer',false,true,' ');raise exception 'Blank reason accepted';exception when invalid_parameter_value then if sqlerrm<>'Invalid role change' then raise;end if;end;
 begin perform private.change_ordinary_account_role(target,'candidate',true,false,'fixture');raise exception 'Last role removal accepted';exception when invalid_parameter_value then if sqlerrm<>'Cannot remove last ordinary role' then raise;end if;end;
 begin perform private.change_ordinary_account_role(target,'employer',true,true,'fixture');raise exception 'Stale role decision accepted';exception when serialization_failure then null;end;
 if private.change_ordinary_account_role(target,'employer',false,true,' fixture grant ') is null then raise exception 'Role grant failed';end if;
 begin perform private.change_ordinary_account_role(target,'employer',false,true,'fixture');raise exception 'Duplicate grant accepted';exception when serialization_failure then null;end;
end $role_accept$;
reset role;
-- Target owns a seeded company, so employer revocation must fail.
insert into public.companies(id,owner_id) values('97000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000006');
insert into public.applications(id,applicant_id) values('97000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000006');
set local role authenticated;
do $role_dependencies$
declare target constant uuid:='10000000-0000-4000-8000-000000000006';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin perform private.change_ordinary_account_role(target,'employer',true,false,'fixture');raise exception 'Employer dependency ignored';exception when invalid_parameter_value then if sqlerrm<>'Employer has company records; lifecycle review required' then raise;end if;end;
 begin perform private.change_ordinary_account_role(target,'candidate',true,false,'fixture');raise exception 'Candidate dependency ignored';exception when invalid_parameter_value then if sqlerrm<>'Candidate has application records; lifecycle review required' then raise;end if;end;
end $role_dependencies$;
reset role;
delete from public.companies where id='97000000-0000-4000-8000-000000000001';
delete from public.applications where id='97000000-0000-4000-8000-000000000002';
create trigger synthetic_role_audit_failure before insert on public.account_role_events for each row execute function private.synthetic_audit_failure();
set local role authenticated;
do $role_atomic$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin perform private.change_ordinary_account_role('10000000-0000-4000-8000-000000000006','employer',true,false,'fixture');raise exception 'Role audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
end $role_atomic$;
reset role;
do $role_rollback$
begin
 if (select count(*) from public.user_roles where user_id='10000000-0000-4000-8000-000000000006')<>2 then raise exception 'Role partially revoked';end if;
 if (select count(*) from public.account_role_events where target_user_id='10000000-0000-4000-8000-000000000006')<>1 then raise exception 'Partial role audit persisted';end if;
end $role_rollback$;
drop trigger synthetic_role_audit_failure on public.account_role_events;
set local role authenticated;
do $role_revoke$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 if private.change_ordinary_account_role('10000000-0000-4000-8000-000000000006','employer',true,false,' fixture revoke ') is null then raise exception 'Role revocation failed';end if;
end $role_revoke$;
reset role;
do $role_final$
begin
 if (select count(*) from public.user_roles where user_id='10000000-0000-4000-8000-000000000006')<>1 or not exists(select 1 from public.user_roles where user_id='10000000-0000-4000-8000-000000000006' and role='candidate') then raise exception 'Final roles inconsistent';end if;
 if (select count(*) from public.account_role_events where target_user_id='10000000-0000-4000-8000-000000000006')<>2 then raise exception 'Role audit count inconsistent';end if;
 if not exists(select 1 from public.account_role_events where target_user_id='10000000-0000-4000-8000-000000000006' and actor_id='10000000-0000-4000-8000-000000000001' and role='employer' and action='granted' and reason='fixture grant') or not exists(select 1 from public.account_role_events where target_user_id='10000000-0000-4000-8000-000000000006' and actor_id='10000000-0000-4000-8000-000000000001' and role='employer' and action='revoked' and reason='fixture revoke') then raise exception 'Role audit contents inconsistent';end if;
end $role_final$;
select 'PASS ordinary role grant/revoke, dependency protection, unauthorized denial and atomic rollback (synthetic fixture)' as result;

-- Security incident lifecycle: actual proposed function bodies. Synthetic
-- tables and stub account gate; no live incident or provider log data.
alter table public.security_incidents alter column id set default gen_random_uuid();
alter table public.security_incidents add primary key(id);
alter table public.security_incidents add column category text,add column severity text,add column title text,add column created_by uuid,add column status text not null default 'open',add column updated_at timestamptz;
alter table public.security_incident_events add column incident_id uuid,add column actor_id uuid,add column action text,add column reason text;
-- INCIDENT_BODIES_INSERT
revoke all on function private.create_security_incident_once(uuid,text,text,text,text),private.manage_security_incident(uuid,text,text,text,text,text,text) from public;
grant execute on function private.create_security_incident_once(uuid,text,text,text,text),private.manage_security_incident(uuid,text,text,text,text,text,text) to authenticated;
set local role authenticated;
do $incident_lifecycle$
declare iid constant uuid:='98000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 begin perform private.create_security_incident_once(iid,'authentication','high','Synthetic incident','fixture');raise exception 'Candidate creation accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.gate','closed',true);
 begin perform private.create_security_incident_once(iid,'authentication','high','Synthetic incident','fixture');raise exception 'Closed gate creation accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.gate','open',true);
 begin perform private.create_security_incident_once(iid,'authentication','high','Synthetic incident',' ');raise exception 'Blank reason accepted';exception when invalid_parameter_value then if sqlerrm<>'Invalid incident' then raise;end if;end;
 if private.create_security_incident_once(iid,'authentication','high',' Synthetic incident ',' fixture ') is distinct from iid then raise exception 'Incident creation failed';end if;
 if private.create_security_incident_once(iid,'authentication','high','Synthetic incident','fixture') is distinct from iid then raise exception 'Exact retry failed';end if;
 begin perform private.create_security_incident_once(iid,'authentication','critical','Synthetic incident','fixture');raise exception 'Conflicting request accepted';exception when invalid_parameter_value then if sqlerrm<>'Incident request conflict' then raise;end if;end;
 begin perform private.manage_security_incident(iid,'open','reopened',null,null,null,'fixture');raise exception 'Invalid transition accepted';exception when invalid_parameter_value then if sqlerrm<>'Invalid incident transition' then raise;end if;end;
 if private.manage_security_incident(iid,'open','investigating',null,null,null,' investigate ') is distinct from iid then raise exception 'Investigation failed';end if;
 begin perform private.manage_security_incident(iid,'open','resolved',null,null,null,'fixture');raise exception 'Stale transition accepted';exception when serialization_failure then null;end;
 perform private.manage_security_incident(iid,'investigating','resolved',null,null,null,'resolve');
 perform private.manage_security_incident(iid,'resolved','reopened',null,null,null,'reopen');
end $incident_lifecycle$;
reset role;
do $incident_state$
begin
 if not exists(select 1 from public.security_incidents where id='98000000-0000-4000-8000-000000000001' and status='open' and title='Synthetic incident' and severity='high' and created_by='10000000-0000-4000-8000-000000000001') then raise exception 'Incident final state inconsistent';end if;
 if (select count(*) from public.security_incident_events where incident_id='98000000-0000-4000-8000-000000000001')<>4 then raise exception 'Incident audit count inconsistent';end if;
 if (select count(distinct action) from public.security_incident_events where incident_id='98000000-0000-4000-8000-000000000001' and actor_id='10000000-0000-4000-8000-000000000001' and action in ('created','investigating','resolved','reopened'))<>4 then raise exception 'Incident audit lifecycle inconsistent';end if;
end $incident_state$;
create trigger synthetic_incident_audit_failure before insert on public.security_incident_events for each row execute function private.synthetic_audit_failure();
set local role authenticated;
do $incident_atomic$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 begin perform private.create_security_incident_once('98000000-0000-4000-8000-000000000002','availability','medium','Synthetic failure','fixture');raise exception 'Creation audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
 begin perform private.manage_security_incident('98000000-0000-4000-8000-000000000001','open','resolved',null,null,null,'fixture');raise exception 'Transition audit failure ignored';exception when raise_exception then if sqlerrm<>'synthetic audit failure' then raise;end if;end;
end $incident_atomic$;
reset role;
do $incident_rollback$
begin
 if exists(select 1 from public.security_incidents where id='98000000-0000-4000-8000-000000000002') then raise exception 'Partial incident created';end if;
 if not exists(select 1 from public.security_incidents where id='98000000-0000-4000-8000-000000000001' and status='open') then raise exception 'Partial incident transition';end if;
 if (select count(*) from public.security_incident_events where incident_id='98000000-0000-4000-8000-000000000001')<>4 then raise exception 'Partial incident audit persisted';end if;
end $incident_rollback$;
drop trigger synthetic_incident_audit_failure on public.security_incident_events;
select 'PASS proposed security incident lifecycle, idempotency, conflict detection and audit rollback (synthetic fixture)' as result;

-- Remaining three private definer predicates. All eleven proposed function
-- bodies are now exercised in this fixture; original fingerprint guards and
-- the real combined gate still require compatible-schema integration.
alter table public.applications add column job_id uuid;
insert into public.applications(id,applicant_id,job_id) values
 ('99000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','95000000-0000-4000-8000-000000000001');
-- HELPER_BODIES_INSERT
revoke all on function private.has_own_application_for_job(uuid),private.owns_company(uuid),private.is_admin() from public;
grant execute on function private.has_own_application_for_job(uuid),private.owns_company(uuid),private.is_admin() to authenticated;
set local role authenticated;
do $private_helper_matrix$
declare
 job constant uuid:='95000000-0000-4000-8000-000000000001';
 company constant uuid:='91000000-0000-4000-8000-000000000001';
 viewer text; actor_id uuid;
begin
 foreach viewer in array array['admin','candidate','moderator','employer','none'] loop
  actor_id:=case viewer when 'none' then null else ('10000000-0000-4000-8000-00000000000'||case viewer when 'admin' then '1' when 'candidate' then '2' when 'moderator' then '3' else '4' end)::uuid end;
  perform set_config('fixture.actor',coalesce(actor_id::text,''),true);
  perform set_config('fixture.gate','open',true);
  if private.is_admin() is distinct from (viewer='admin') then raise exception 'Admin predicate mismatch: %',viewer;end if;
  if private.has_own_application_for_job(job) is distinct from (viewer='candidate') then raise exception 'Application predicate mismatch: %',viewer;end if;
  if private.owns_company(company) is distinct from (viewer='employer') then raise exception 'Company predicate mismatch: %',viewer;end if;
  perform set_config('fixture.gate','closed',true);
  if private.is_admin() is distinct from false or private.has_own_application_for_job(job) is distinct from false or private.owns_company(company) is distinct from false then raise exception 'Closed gate predicate bypass: %',viewer;end if;
 end loop;
 perform set_config('fixture.gate','open',true);
end $private_helper_matrix$;
reset role;
-- Replace the stub only after its independent business-rule tests finish.
-- The gate SQL is extracted verbatim from the inactive proposal.
drop function private.account_access_allowed();
-- REAL_GATE_INSERT
insert into auth.sessions(id,user_id,created_at) values
 ('20000000-0000-4000-8000-000000000014','10000000-0000-4000-8000-000000000004',now()-interval '1 day');
set local role authenticated;
do $real_gate_positive$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 if not private.is_admin() then raise exception 'Active administrator denied';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000002',true);
 if not private.has_own_application_for_job('95000000-0000-4000-8000-000000000001') then raise exception 'Active candidate ownership denied';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000014',true);
 if not private.owns_company('91000000-0000-4000-8000-000000000001') then raise exception 'Active employer ownership denied';end if;
end $real_gate_positive$;
reset role;
insert into private.account_access_state(user_id,suspended) values
 ('10000000-0000-4000-8000-000000000001',true),
 ('10000000-0000-4000-8000-000000000002',true),
 ('10000000-0000-4000-8000-000000000004',true);
set local role authenticated;
do $real_gate_denials$
declare call_sql text;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 if private.is_admin() is distinct from false then raise exception 'Suspended admin predicate bypass';end if;
 foreach call_sql in array array[
 'select private.change_ordinary_account_role(null,null,null,null,null)',
 'select private.create_security_incident_once(null,null,null,null,null)',
 'select private.manage_security_incident(null,null,null,null,null,null,null)',
 'select private.review_employer_verification_atomic(null,null,null)',
 'select private.review_pending_vacancy_atomic(null,null,null,null)',
 'select private.revoke_company_verification_atomic(null,null,null)'
 ] loop
  begin execute call_sql;raise exception 'Suspended admin mutation accepted';exception when insufficient_privilege then if sqlerrm<>'Active account session required' then raise;end if;end;
 end loop;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000002',true);
 if private.has_own_application_for_job('95000000-0000-4000-8000-000000000001') is distinct from false then raise exception 'Suspended candidate ownership bypass';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000014',true);
 if private.owns_company('91000000-0000-4000-8000-000000000001') is distinct from false then raise exception 'Suspended employer ownership bypass';end if;
 foreach call_sql in array array['select private.renew_expired_vacancy_atomic(null,null,null)','select private.resubmit_closed_vacancy_atomic(null,null)'] loop
  begin execute call_sql;raise exception 'Suspended employer mutation accepted';exception when insufficient_privilege then if sqlerrm<>'Active account session required' then raise;end if;end;
 end loop;
end $real_gate_denials$;
reset role;
update private.account_access_state set suspended=false,sessions_valid_after=now();
set local role authenticated;
do $real_gate_cutoff$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000001',true);
 if private.is_admin() is distinct from false then raise exception 'Old admin session revived';end if;
 perform set_config('fixture.session','invalid',true);
 if private.is_admin() is distinct from false then raise exception 'Malformed session accepted';end if;
end $real_gate_cutoff$;
reset role;
insert into auth.sessions(id,user_id,created_at) values ('20000000-0000-4000-8000-000000000015','10000000-0000-4000-8000-000000000001',now()+interval '1 second');
set local role authenticated;
do $real_gate_restored$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','20000000-0000-4000-8000-000000000015',true);
 if not private.is_admin() then raise exception 'New administrator session denied';end if;
end $real_gate_restored$;
reset role;
-- Restore baseline helper for the separate SELECT fault-injection test.
create or replace function private.is_admin() returns boolean language sql stable security definer set search_path='' as $baseline_admin$
 select exists(select 1 from public.user_roles ur where ur.user_id=(select auth.uid()) and ur.role='admin');
$baseline_admin$;
select 'PASS all eleven proposed private entrypoints composed with actual session gate in disposable fixture' as result;
-- Resolve function identities as fixture owner, since anon cannot resolve
-- names in the private schema. Check both privileges and actual denial.
do $helper_guest_grants$
begin
 if has_schema_privilege('anon','private','USAGE') or has_function_privilege('anon','private.has_own_application_for_job(uuid)','EXECUTE') or has_function_privilege('anon','private.owns_company(uuid)','EXECUTE') or has_function_privilege('anon','private.is_admin()','EXECUTE') then raise exception 'Anonymous private helper grant';end if;
end $helper_guest_grants$;
set local role anon;
do $helper_guest$
declare call_sql text;
begin
 foreach call_sql in array array['select private.has_own_application_for_job(null::uuid)','select private.owns_company(null::uuid)','select private.is_admin()'] loop
  begin execute call_sql;raise exception 'Anonymous private helper invocation accepted';
  exception when insufficient_privilege then null;end;
 end loop;
end $helper_guest$;
reset role;
select 'PASS three proposed private predicates across five identities and open/closed stub gate (30 outcomes)' as result;
-- Deliberately break one copied SELECT policy in this isolated transaction,
-- and confirm an ordinary account can now see its seeded confidential row.
create policy synthetic_fault on public.account_role_events for select to authenticated using (true);
set local role authenticated;
do $baseline_fault$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 if (select count(*) from public.account_role_events where id='90000000-0000-4000-8000-000000000001')<>1 then raise exception 'Fault injection did not expose seeded row';end if;
end $baseline_fault$;
reset role;
rollback;
select 'PASS populated catalog-derived sensitive SELECT matrix (40 role/relation outcomes; isolated fixtures only)' as result;
`;
const reviewBodies=['review_employer_verification_atomic','revoke_company_verification_atomic'].map(name=>{
 const start=gate.indexOf('CREATE OR REPLACE FUNCTION private.'+name+'(');
 const end=gate.indexOf('end $function$;',start);
 assert.ok(start>=0&&end>start,name+' body available');
 return gate.slice(start,end+'end $function$;'.length);
}).join('\n');
const vacancyBodies=['review_pending_vacancy_atomic','renew_expired_vacancy_atomic','resubmit_closed_vacancy_atomic'].map(name=>{
 const start=gate.indexOf('CREATE OR REPLACE FUNCTION private.'+name+'(');
 const end=gate.indexOf('end $function$;',start);
 assert.ok(start>=0&&end>start,name+' body available');
 return gate.slice(start,end+'end $function$;'.length);
}).join('\n');
const roleStart=gate.indexOf('CREATE OR REPLACE FUNCTION private.change_ordinary_account_role(');
const roleEnd=gate.indexOf('end $function$;',roleStart);
assert.ok(roleStart>=0&&roleEnd>roleStart);
const roleBody=gate.slice(roleStart,roleEnd+'end $function$;'.length);
const incidentBodies=['create_security_incident_once','manage_security_incident'].map(name=>{
 const start=gate.indexOf('CREATE OR REPLACE FUNCTION private.'+name+'(');
 const end=gate.indexOf('end $function$;',start);
 assert.ok(start>=0&&end>start,name+' body available');
 return gate.slice(start,end+'end $function$;'.length);
}).join('\n');
const helperBodies=['has_own_application_for_job','owns_company','is_admin'].map(name=>{
 const start=gate.indexOf('CREATE OR REPLACE FUNCTION private.'+name+'(');
 const first=gate.indexOf('$function$',start);
 const end=gate.indexOf('$function$;',first+'$function$'.length);
 assert.ok(start>=0&&first>start&&end>first,name+' body available');
 return gate.slice(start,end+'$function$;'.length);
}).join('\n');
const realGateStart=gate.indexOf('create table private.account_access_state');
const realGateEnd=gate.indexOf('-- Restrictive policies intersect',realGateStart);
assert.ok(realGateStart>=0&&realGateEnd>realGateStart);
const realGate=gate.slice(realGateStart,realGateEnd);
process.stdout.write(fixture+tableFixtures+populatedAdminBaseline.replace('-- REVIEW_BODIES_INSERT',()=>reviewBodies).replace('-- VACANCY_BODIES_INSERT',()=>vacancyBodies).replace('-- ROLE_BODY_INSERT',()=>roleBody).replace('-- INCIDENT_BODIES_INSERT',()=>incidentBodies).replace('-- HELPER_BODIES_INSERT',()=>helperBodies).replace('-- REAL_GATE_INSERT',()=>realGate)+core+evidence+tests+allRelationTests+allRelationSetup+allRelationAssertions+auditFixture+auditBodies.join('\n') +auditTests+rateSQL+rateTests+provenanceSQL+provenanceTests+reconcileSQL+reconcileTests+'\nrollback;\n');
