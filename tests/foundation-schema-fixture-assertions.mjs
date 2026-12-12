import {readFileSync} from 'node:fs';
const recruitmentNotificationReview=readFileSync(new URL('../database/review/recruitment-status-notifications.sql',import.meta.url),'utf8');
const applicationMessagingReview=readFileSync(new URL('../database/review/application-messaging.sql',import.meta.url),'utf8');
const communicationBarrierReview=readFileSync(new URL('../database/review/communication-direct-access-barrier.sql',import.meta.url),'utf8');
const communicationCapabilitiesReview=readFileSync(new URL('../database/review/communication-server-capabilities.sql',import.meta.url),'utf8');
const communicationLocksReview=readFileSync(new URL('../database/review/communication-scoped-locks.sql',import.meta.url),'utf8');
// The legacy download must never create or change Foundation's candidate draft relation.
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const setup=html.match(/<script type="text\/plain" id="pkaaSetupSql">([\s\S]*?)<\/script>/);
if(!setup||/\bpk_drafts\b/i.test(setup[1]))throw Error('Legacy setup must leave Foundation drafts untouched');
const draftContract=readFileSync(new URL('./candidate-draft-contract-db.sql',import.meta.url),'utf8');
// Compile the actual counter and admission function inside the guarded rollback.
const reservationReview=readFileSync(new URL('../database/review/candidate-alert-notification-reservation.sql',import.meta.url),'utf8');
const admission=reservationReview.match(/^create table private\.candidate_alert_review_rate_limits \([\s\S]*?^revoke all on function private\.review_admit_candidate_alert\(\) from public,anon,authenticated,service_role;$/m);
if(!admission)throw Error('Candidate admission review SQL missing');
const quotaOrder=readFileSync(new URL('./candidate-alert-quota-order-db.sql',import.meta.url),'utf8');
// Assertions run after the actual recovered schema candidate has compiled.
process.stdout.write(String.raw`
\set ON_ERROR_STOP on
begin;
do $guard$ begin
 if current_database()<>'pkaa_foundation_fixture' or current_user<>'postgres' then raise exception 'Refusing nondisposable acceptance database';end if;
end $guard$;
do $counts$ begin
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity)<>25 then raise exception 'Table/RLS mismatch';end if;
 if (select count(*) from pg_policies where schemaname='public' or (schemaname='storage' and tablename='objects'))<>77 then raise exception 'Policy mismatch';end if;
 if (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind='f')<>51 then raise exception 'Function mismatch';end if;
 if (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('auth','public'))<>22 then raise exception 'Trigger mismatch';end if;
 if (select count(*) from storage.buckets)<>4 then raise exception 'Bucket count mismatch';end if;
 -- Compare every storage boundary, not only candidate CV visibility.
 if exists (
  select 1 from (values
   ('application-documents',false,10485760::bigint,array['application/pdf']),
   ('candidate-cvs',false,10485760::bigint,array['application/pdf']),
   ('company-logos',true,5242880::bigint,array['image/png','image/jpeg','image/webp']),
   ('employer-verification',false,10485760::bigint,array['application/pdf','image/jpeg','image/png'])
  ) as expected(id,is_public,max_bytes,mimes)
  left join storage.buckets b on b.id=expected.id
  where b.id is null or b.name is distinct from expected.id
   or b.public is distinct from expected.is_public
   or b.file_size_limit is distinct from expected.max_bytes
   or b.allowed_mime_types is distinct from expected.mimes
 ) then raise exception 'Storage visibility, size or MIME configuration mismatch';end if;
end $counts$;
insert into auth.users(id,raw_user_meta_data) values
 ('10000000-0000-4000-8000-000000000001','{"full_name":"Synthetic Admin"}'),
 ('10000000-0000-4000-8000-000000000002','{"full_name":"Synthetic Candidate","role":"admin"}'),
 ('10000000-0000-4000-8000-000000000003','{"full_name":"Synthetic Employer"}');
do $signup$ begin
 if (select count(*) from public.profiles)<>3 or (select count(*) from public.user_roles where role='candidate')<>3 or (select count(*) from public.notification_preferences)<>3 then raise exception 'Signup trigger mismatch or metadata role escalation';end if;
end $signup$;
update public.user_roles set role='admin' where user_id='10000000-0000-4000-8000-000000000001';
update public.user_roles set role='employer' where user_id='10000000-0000-4000-8000-000000000003';
savepoint quota_order;
${admission[0]}
${quotaOrder}
rollback to savepoint quota_order;
release savepoint quota_order;
do $$ begin
 if to_regclass('private.candidate_alert_review_rate_limits') is not null
 or to_regprocedure('private.review_admit_candidate_alert()') is not null
 or to_regprocedure('private.candidate_alert_lock_active_session()') is not null
 then raise exception 'Candidate quota fixture cleanup failed';end if;
end $$;
select 'PASS candidate quota timestamp inversion, final slot, future window denial and rollback' as result;
set local role authenticated;
do $admin$ declare r jsonb;begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 r:=public.admin_control_overview();
 if (r->>'accounts_with_roles')::int<>3 or (r->>'administrators')::int<>1 or (r->>'candidates')::int<>1 or (r->>'employers')::int<>1 then raise exception 'Admin overview mismatch';end if;
 if (public.admin_vacancy_health()->>'total')::int<>0 or (public.admin_security_incident_summary()->>'total')::int<>0 or (public.admin_audit_integrity_health()->>'live_events')::int<>0 or (public.admin_audit_activity_summary()#>>'{total,last_30d}')::int<>0 then raise exception 'Admin summary mismatch';end if;
 if (select count(*) from public.user_roles)<>3 then raise exception 'Admin directory mismatch';end if;
end $admin$;
do $ordinary$ declare actor uuid;begin
 foreach actor in array array['10000000-0000-4000-8000-000000000002'::uuid,'10000000-0000-4000-8000-000000000003'::uuid] loop
 perform set_config('fixture.actor',actor::text,true);
 if (select count(*) from public.user_roles)<>1 then raise exception 'Cross-account role disclosure';end if;
 begin perform public.admin_control_overview();raise exception 'Overview bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_vacancy_health();raise exception 'Vacancy bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_security_incident_summary();raise exception 'Incident bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_audit_integrity_health();raise exception 'Audit integrity bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_audit_activity_summary();raise exception 'Audit activity bypass';exception when insufficient_privilege then null;end;
 begin insert into public.user_roles(user_id,role) values(actor,'admin');raise exception 'Role escalation bypass';exception when insufficient_privilege then null;end;
 end loop;
end $ordinary$;
reset role;
set local role anon;
do $anon$ begin
 perform set_config('fixture.actor','',true);
 begin perform public.admin_control_overview();raise exception 'Anonymous overview bypass';exception when insufficient_privilege then null;end;
end $anon$;
reset role;
-- All mutations below run only inside the disposable CI transaction.
set local role authenticated;
do $lifecycle$
declare
 target uuid:='10000000-0000-4000-8000-000000000002';
 incident uuid:='30000000-0000-4000-8000-000000000001';
 first_event uuid; second_event uuid; payload jsonb;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 first_event:=public.admin_change_ordinary_account_role(target,'employer',false,true,'Synthetic role grant');
 if (select count(*) from public.user_roles where user_id=target)<>2 then raise exception 'Role grant missing';end if;
 begin perform public.admin_change_ordinary_account_role(target,'employer',false,true,'Stale request');raise exception 'Stale grant accepted';exception when serialization_failure then null;end;
 second_event:=public.admin_change_ordinary_account_role(target,'employer',true,false,'Synthetic role revoke');
 if first_event=second_event or (select count(*) from public.user_roles where user_id=target)<>1 then raise exception 'Role revoke mismatch';end if;
 begin perform public.admin_change_ordinary_account_role(target,'candidate',true,false,'Last role');raise exception 'Last role removed';exception when invalid_parameter_value then null;end;
 if (select count(*) from public.admin_integrated_audit(p_source=>'account_role',p_subject=>target))<>2 then raise exception 'Integrated role audit missing';end if;
 if (select count(*) from public.admin_audit_evidence_page(p_source=>'account_role',p_state=>'matched'))<>2 then raise exception 'Evidence capture mismatch';end if;
 payload:=public.admin_integrated_audit_export(p_source=>'account_role',p_subject=>target);
 if payload->>'status'<>'complete' or jsonb_array_length(payload->'rows')<>2 then raise exception 'Audit export mismatch';end if;
 if (public.admin_audit_integrity_health()->>'missing_evidence')::int<>0 then raise exception 'Missing evidence';end if;
 if public.admin_create_security_incident_once(incident,'authorization','high','Synthetic incident','Synthetic reason')<>incident then raise exception 'Incident creation mismatch';end if;
 if public.admin_create_security_incident_once(incident,'authorization','high','Synthetic incident','Synthetic reason')<>incident then raise exception 'Incident retry mismatch';end if;
 begin perform public.admin_create_security_incident_once(incident,'authorization','high','Different title','Synthetic reason');raise exception 'Conflicting incident retry accepted';exception when invalid_parameter_value then null;end;
 perform public.admin_manage_security_incident(incident,'open','investigating',null,null,null,'Synthetic investigation');
 begin perform public.admin_manage_security_incident(incident,'open','resolved',null,null,null,'Stale transition');raise exception 'Stale transition accepted';exception when serialization_failure then null;end;
 perform public.admin_manage_security_incident(incident,'investigating','resolved',null,null,null,'Synthetic resolution');
 perform public.admin_manage_security_incident(incident,'resolved','reopened',null,null,null,'Synthetic reopening');
 if (select count(*) from public.security_incident_events where incident_id=incident)<>4 then raise exception 'Incident history mismatch';end if;
 if (public.admin_security_incident_summary()->>'open')::int<>1 then raise exception 'Incident summary mismatch';end if;
 perform set_config('fixture.actor',target::text,true);
 begin perform public.admin_integrated_audit();raise exception 'Candidate audit bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_integrated_audit_export();raise exception 'Candidate export bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_audit_evidence_page();raise exception 'Candidate evidence bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_manage_security_incident(incident,'open','resolved',null,null,null,'Unauthorized transition');raise exception 'Candidate incident bypass';exception when insufficient_privilege then null;end;
 begin perform public.admin_change_ordinary_account_role('10000000-0000-4000-8000-000000000003','candidate',false,true,'Unauthorized grant');raise exception 'Candidate role bypass';exception when insufficient_privilege then null;end;
end $lifecycle$;
reset role;
-- Populate historical audit rows directly as the disposable fixture owner.
-- This tests recovered schema policies, triggers and RPCs, not hosted Auth.
insert into public.account_role_events(target_user_id,actor_id,role,action,reason,created_at)
select '10000000-0000-4000-8000-000000000002'::uuid,
 '10000000-0000-4000-8000-000000000001'::uuid,'employer',
 case when g%2=0 then 'granted' else 'revoked' end,
 'Synthetic export boundary', '2025-01-01T00:00:00Z'::timestamptz
from generate_series(1,498) g;
set local role authenticated;
do $audit_boundary$
declare
 payload jsonb; cursor_time timestamptz; cursor_source text; cursor_id uuid;
 seen uuid[]:=array[]::uuid[]; page_count integer; item record;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 payload:=public.admin_integrated_audit_export(p_source=>'account_role');
 if payload->>'status' is distinct from 'complete' or jsonb_array_length(payload->'rows') is distinct from 500 then raise exception '500 row export boundary failed';end if;
 loop
  page_count:=0;
  for item in select * from public.admin_integrated_audit(p_source=>'account_role',p_before_time=>cursor_time,p_before_source=>cursor_source,p_before_id=>cursor_id) loop
   page_count:=page_count+1;
   exit when page_count=26;
   if item.event_id=any(seen) then raise exception 'Duplicate audit page event';end if;
   seen:=array_append(seen,item.event_id);
   cursor_time:=item.event_at;cursor_source:=item.source;cursor_id:=item.event_id;
  end loop;
  exit when page_count<26;
  if cardinality(seen)>500 then raise exception 'Audit pagination overflow';end if;
 end loop;
 if cardinality(seen)<>500 then raise exception 'Audit pagination omitted rows';end if;
 if (public.admin_audit_integrity_health()->>'missing_evidence')::int is distinct from 0 then raise exception 'Bulk evidence capture failed';end if;
end $audit_boundary$;
reset role;
insert into public.account_role_events(target_user_id,actor_id,role,action,reason)
values ('10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','employer','granted','Synthetic overflow');
set local role authenticated;
do $overflow$ declare payload jsonb;begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 payload:=public.admin_integrated_audit_export(p_source=>'account_role');
 if payload->>'status' is distinct from 'record_limit' or payload->'rows' is distinct from '[]'::jsonb then raise exception '501 row export must fail without partial data';end if;
end $overflow$;
reset role;
-- Deliberate damage simulations only in the disposable rollback transaction.
insert into public.account_role_events(id,target_user_id,actor_id,role,action,reason,created_at)
select ('40000000-0000-4000-8000-00000000000'||g)::uuid,
 '10000000-0000-4000-8000-000000000002'::uuid,
 '10000000-0000-4000-8000-000000000001'::uuid,'employer','granted',
 'Synthetic evidence integrity case','2025-01-01T00:00:00Z'::timestamptz
from generate_series(1,3) g;
delete from public.audit_evidence_register where source='account_role' and event_id='40000000-0000-4000-8000-000000000001';
delete from public.account_role_events where id='40000000-0000-4000-8000-000000000002';
update public.audit_evidence_register set action='revoked' where source='account_role' and event_id='40000000-0000-4000-8000-000000000003';
set local role authenticated;
do $integrity$
declare health jsonb; actual text; item record; seen uuid[]:=array[]::uuid[];
 cursor_source text; cursor_id uuid; page_count integer;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 health:=public.admin_audit_integrity_health();
 if (health->>'missing_evidence')::int is distinct from 1 or (health->>'retained_without_source')::int is distinct from 1 or (health->>'metadata_mismatch')::int is distinct from 1 then raise exception 'Integrity summary classification failed';end if;
 select integrity_state into actual from public.admin_audit_evidence_page(p_source=>'account_role',p_event=>'40000000-0000-4000-8000-000000000001');
 if actual is distinct from 'missing' then raise exception 'Missing evidence classification failed';end if;
 select integrity_state into actual from public.admin_audit_evidence_page(p_source=>'account_role',p_event=>'40000000-0000-4000-8000-000000000002');
 if actual is distinct from 'source_absent' then raise exception 'Retained evidence after source deletion failed';end if;
 select integrity_state into actual from public.admin_audit_evidence_page(p_source=>'account_role',p_event=>'40000000-0000-4000-8000-000000000003');
 if actual is distinct from 'mismatch' then raise exception 'Evidence mismatch classification failed';end if;
 loop
  page_count:=0;
  for item in select * from public.admin_audit_evidence_page(p_source=>'account_role',p_after_source=>cursor_source,p_after_id=>cursor_id) loop
   page_count:=page_count+1;exit when page_count=26;
   if item.event_id=any(seen) then raise exception 'Duplicate evidence page event';end if;
   seen:=array_append(seen,item.event_id);cursor_source:=item.source;cursor_id:=item.event_id;
  end loop;
  exit when page_count<26;
  if cardinality(seen)>504 then raise exception 'Evidence pagination overflow';end if;
 end loop;
 if cardinality(seen)<>504 then raise exception 'Evidence pagination omitted rows';end if;
 begin perform public.admin_audit_evidence_page(p_after_source=>'account_role');raise exception 'Partial cursor accepted';exception when invalid_parameter_value then null;end;
 begin perform public.admin_audit_evidence_page(p_state=>'invalid');raise exception 'Invalid evidence filter accepted';exception when invalid_parameter_value then null;end;
end $integrity$;
reset role;
-- Historical four-source fixtures, isolated from the preceding boundary dates.
-- No managed Auth or hosted data is used.
select set_config('fixture.actor','',true);
insert into public.companies(id,owner_id,name) values
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Synthetic audit company');
insert into public.jobs(id,company_id,created_by,title,description) values
 ('50000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Synthetic vacancy','Synthetic audit fixture');
insert into public.job_review_events(id,job_id,reviewer_id,action,created_at) values
 ('50000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','approved','2024-01-01T00:00:00Z');
insert into public.employer_verifications(id,company_id,employer_id,status,reviewed_by,reviewed_at) values
 ('50000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','approved','10000000-0000-4000-8000-000000000001','2024-01-01T00:00:00Z'),
 ('50000000-0000-4000-8000-000000000005','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','pending',null,null);
insert into public.company_verification_events(id,company_id,reviewer_id,action,reason,closed_vacancies,created_at) values
 ('50000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','revoked','Synthetic revocation',0,'2024-01-01T00:00:00Z');
insert into public.account_role_events(id,target_user_id,actor_id,role,action,reason,created_at) values
 ('50000000-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','employer','granted','Synthetic role event','2024-01-01T00:00:00Z');
set local role authenticated;
do $cross_source$
declare lo timestamptz:='2024-01-01T00:00:00Z';hi timestamptz:='2024-01-02T00:00:00Z';payload jsonb; row_ids uuid[]; cursor_row record; n integer; src text; expected uuid;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 select array_agg(event_id order by event_at desc,source collate "C" desc,event_id desc) into row_ids from public.admin_integrated_audit(p_from=>lo,p_to=>hi);
 if row_ids is distinct from array['50000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000007']::uuid[] then raise exception 'Four-source ordering mismatch';end if;
 select * into cursor_row from public.admin_integrated_audit(p_from=>lo,p_to=>hi) where event_id=row_ids[2];
 if (select count(*) from public.admin_integrated_audit(p_from=>lo,p_to=>hi,p_before_time=>cursor_row.event_at,p_before_source=>cursor_row.source,p_before_id=>cursor_row.event_id))<>2 then raise exception 'Cross-source cursor mismatch';end if;
 payload:=public.admin_integrated_audit_export(p_from=>lo,p_to=>hi);
 if payload->>'status' is distinct from 'complete' or jsonb_array_length(payload->'rows') is distinct from 4 then raise exception 'Four-source export mismatch';end if;
 select array_agg((r.value->>'event_id')::uuid order by r.ordinality) into row_ids from jsonb_array_elements(payload->'rows') with ordinality r(value,ordinality);
 if row_ids is distinct from array['50000000-0000-4000-8000-000000000003','50000000-0000-4000-8000-000000000006','50000000-0000-4000-8000-000000000004','50000000-0000-4000-8000-000000000007']::uuid[] then raise exception 'Export order mismatch';end if;
 if (select count(*) from public.admin_integrated_audit(p_from=>lo,p_to=>hi,p_action=>'approved'))<>2 then raise exception 'Action filter mismatch';end if;
 if (select count(*) from public.admin_integrated_audit(p_from=>lo,p_to=>hi,p_subject=>'50000000-0000-4000-8000-000000000001'))<>2 then raise exception 'Subject filter mismatch';end if;
 if (select count(*) from public.admin_integrated_audit(p_from=>lo,p_to=>hi,p_actor=>'10000000-0000-4000-8000-000000000001'))<>4 then raise exception 'Actor filter mismatch';end if;
 for src,expected in select * from (values ('vacancy','50000000-0000-4000-8000-000000000003'::uuid),('company_review','50000000-0000-4000-8000-000000000004'::uuid),('company_revocation','50000000-0000-4000-8000-000000000006'::uuid),('account_role','50000000-0000-4000-8000-000000000007'::uuid)) s(source,id) loop
  select count(*) into n from public.admin_integrated_audit(p_source=>src,p_from=>lo,p_to=>hi) where event_id=expected;
  if n<>1 then raise exception 'Source filter mismatch';end if;
  select count(*) into n from public.admin_audit_evidence_page(p_source=>src,p_event=>expected,p_state=>'matched');
  if n<>1 then raise exception 'Source evidence capture mismatch';end if;
 end loop;
 if exists(select 1 from public.admin_audit_evidence_page(p_source=>'company_review',p_event=>'50000000-0000-4000-8000-000000000005')) then raise exception 'Pending company review incorrectly captured';end if;
end $cross_source$;
-- Capture the existing activity totals before adding deterministic relative-time fixtures.
-- These rows model retained evidence independently of source-row availability.
select set_config('fixture.activity_baseline',public.admin_audit_activity_summary()::text,true);
reset role;
insert into public.audit_evidence_register(source,event_id,action,event_at)
select s.source,gen_random_uuid(),s.action,
 (current_setting('fixture.activity_baseline')::jsonb->>'as_of')::timestamptz+d.offset_time
from (values ('vacancy','approved'),('company_review','approved'),('company_revocation','revoked'),('account_role','granted')) s(source,action)
cross join (values (interval '-1 hour'),(interval '-3 days'),(interval '-15 days'),(interval '-31 days'),(interval '2 days')) d(offset_time);
set local role authenticated;
do $activity_windows$
declare before_summary jsonb:=current_setting('fixture.activity_baseline')::jsonb;
 after_summary jsonb; src text; window_name text; expected_delta integer; actual_delta integer;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 after_summary:=public.admin_audit_activity_summary();
 foreach src in array array['vacancy','company_review','company_revocation','account_role'] loop
  for window_name,expected_delta in select * from (values ('last_24h',1),('last_7d',2),('last_30d',3)) w(label,delta) loop
   actual_delta:=(after_summary#>>array['sources',src,window_name])::int-(before_summary#>>array['sources',src,window_name])::int;
   if actual_delta is distinct from expected_delta then raise exception 'Activity source/window mismatch: % %',src,window_name;end if;
  end loop;
 end loop;
 for window_name,expected_delta in select * from (values ('last_24h',4),('last_7d',8),('last_30d',12)) w(label,delta) loop
  actual_delta:=(after_summary#>>array['total',window_name])::int-(before_summary#>>array['total',window_name])::int;
  if actual_delta is distinct from expected_delta then raise exception 'Activity total/window mismatch: %',window_name;end if;
 end loop;
 if (after_summary->>'as_of')::timestamptz < (before_summary->>'as_of')::timestamptz then raise exception 'Activity snapshot moved backwards';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 begin perform public.admin_audit_activity_summary();raise exception 'Activity summary disclosed to candidate';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000003',true);
 begin perform public.admin_audit_activity_summary();raise exception 'Activity summary disclosed to employer';exception when insufficient_privilege then null;end;
end $activity_windows$;
select set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
select set_config('fixture.incident_baseline',public.admin_security_incident_summary()::text,true);
reset role;
-- Historical and future timestamps are synthetic dashboard fixtures only.
insert into public.security_incidents(id,category,severity,title,status,created_by,created_at)
select ('60000000-0000-4000-8000-00000000000'||s.n)::uuid,'authorization',s.severity,'Synthetic incident metric',s.status,
 '10000000-0000-4000-8000-000000000001'::uuid,
 (current_setting('fixture.incident_baseline')::jsonb->>'as_of')::timestamptz+s.age
from (values (1,'critical','open',interval '-1 hour'),(2,'high','investigating',interval '-2 days'),(3,'critical','resolved',interval '-1 hour'),(4,'low','open',interval '2 days'),(5,'high','resolved',interval '-2 days')) s(n,severity,status,age);
set local role authenticated;
do $incident_metrics$
declare baseline jsonb:=current_setting('fixture.incident_baseline')::jsonb;
 current_summary jsonb; metric text; delta integer; observed integer;
 incident uuid:='60000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 current_summary:=public.admin_security_incident_summary();
 for metric,delta in select * from (values ('total',5),('open',2),('investigating',1),('resolved',2),('active_critical',1),('active_high',1),('created_24h',2)) m(label,expected) loop
  observed:=(current_summary->>metric)::int-(baseline->>metric)::int;
  if observed is distinct from delta then raise exception 'Incident metric mismatch: %',metric;end if;
 end loop;
 if (current_summary->>'as_of')::timestamptz < (baseline->>'as_of')::timestamptz then raise exception 'Incident snapshot moved backwards';end if;
 perform public.admin_manage_security_incident(incident,'open','investigating',null,null,null,'Synthetic investigation');
 perform public.admin_manage_security_incident(incident,'investigating','resolved',null,null,null,'Synthetic resolution');
 current_summary:=public.admin_security_incident_summary();
 for metric,delta in select * from (values ('total',5),('open',1),('investigating',1),('resolved',3),('active_critical',0),('active_high',1),('created_24h',2)) m(label,expected) loop
  observed:=(current_summary->>metric)::int-(baseline->>metric)::int;
  if observed is distinct from delta then raise exception 'Post-resolution incident metric mismatch: %',metric;end if;
 end loop;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 begin perform public.admin_security_incident_summary();raise exception 'Candidate incident summary disclosure';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000003',true);
 begin perform public.admin_security_incident_summary();raise exception 'Employer incident summary disclosure';exception when insufficient_privilege then null;end;
end $incident_metrics$;
-- Verify populated, read-only administrator relations using the recovered
-- grants and RLS policies, not merely catalog inspection.
do $admin_relation_matrix$
declare actor uuid; rel text; id_column text; visible_count bigint; admin_actor constant uuid:='10000000-0000-4000-8000-000000000001';
begin
 foreach actor in array array[admin_actor,'10000000-0000-4000-8000-000000000002'::uuid,'10000000-0000-4000-8000-000000000003'::uuid] loop
  perform set_config('fixture.actor',actor::text,true);
  for rel,id_column in select * from (values ('account_role_events','id'),('audit_evidence_register','event_id'),('company_verification_events','id'),('job_review_events','id'),('security_incident_events','id'),('security_incidents','id')) r(relation_name,key_name) loop
   execute format('select count(*) from public.%I',rel) into visible_count;
   if actor=admin_actor and visible_count=0 then raise exception 'Administrator cannot read populated relation: %',rel;end if;
   if actor<>admin_actor and visible_count<>0 then raise exception 'Ordinary user can read protected relation: %',rel;end if;
   begin execute format('insert into public.%I select * from public.%I where false',rel,rel);raise exception 'Direct insert privilege exposed: %',rel;exception when insufficient_privilege then null;end;
   begin execute format('update public.%I set %I=%I where false',rel,id_column,id_column);raise exception 'Direct update privilege exposed: %',rel;exception when insufficient_privilege then null;end;
   begin execute format('delete from public.%I where false',rel);raise exception 'Direct delete privilege exposed: %',rel;exception when insufficient_privilege then null;end;
  end loop;
 end loop;
end $admin_relation_matrix$;
reset role;
set local role anon;
do $anonymous_relation_matrix$
declare rel text;
begin
 perform set_config('fixture.actor','',true);
 foreach rel in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents'] loop
  begin execute format('select count(*) from public.%I',rel);raise exception 'Anonymous relation read privilege exposed: %',rel;exception when insufficient_privilege then null;end;
 end loop;
end $anonymous_relation_matrix$;
reset role;
-- Private Storage metadata/RLS fixture, not a live Storage API upload.
insert into auth.users(id,raw_user_meta_data) values ('10000000-0000-4000-8000-000000000004','{"full_name":"Synthetic unrelated candidate"}');
insert into public.applications(id,job_id,applicant_id,status) values
 ('70000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','draft');
insert into storage.objects(bucket_id,name) values
 ('candidate-cvs','10000000-0000-4000-8000-000000000002/private.pdf'),
 ('employer-verification','10000000-0000-4000-8000-000000000003/50000000-0000-4000-8000-000000000001/70000000-0000-4000-8000-000000000002.pdf'),
 ('application-documents','10000000-0000-4000-8000-000000000002/70000000-0000-4000-8000-000000000001/cv.pdf'),
 ('application-documents','10000000-0000-4000-8000-000000000002/unlinked.pdf');
insert into public.application_documents(application_id,owner_id,storage_path,original_filename) values
 ('70000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002/70000000-0000-4000-8000-000000000001/cv.pdf','synthetic.pdf');
set local role authenticated;
do $private_storage_matrix$
declare a uuid; b text; observed bigint; n integer;
begin
 for a,b,n in select * from (values
 ('10000000-0000-4000-8000-000000000001'::uuid,'candidate-cvs',0),
 ('10000000-0000-4000-8000-000000000001'::uuid,'employer-verification',1),
 ('10000000-0000-4000-8000-000000000001'::uuid,'application-documents',2),
 ('10000000-0000-4000-8000-000000000002'::uuid,'candidate-cvs',1),
 ('10000000-0000-4000-8000-000000000002'::uuid,'employer-verification',0),
 ('10000000-0000-4000-8000-000000000002'::uuid,'application-documents',2),
 ('10000000-0000-4000-8000-000000000003'::uuid,'candidate-cvs',0),
 ('10000000-0000-4000-8000-000000000003'::uuid,'employer-verification',1),
 ('10000000-0000-4000-8000-000000000003'::uuid,'application-documents',1),
 ('10000000-0000-4000-8000-000000000004'::uuid,'candidate-cvs',0),
 ('10000000-0000-4000-8000-000000000004'::uuid,'employer-verification',0),
 ('10000000-0000-4000-8000-000000000004'::uuid,'application-documents',0)
 ) m(actor,bucket,expected) loop
  perform set_config('fixture.actor',a::text,true);
  select count(*) into observed from storage.objects where bucket_id=b;
  if observed is distinct from n::bigint then raise exception 'Private storage visibility mismatch: % %',a,b;end if;
 end loop;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 insert into storage.objects(bucket_id,name) values ('candidate-cvs','10000000-0000-4000-8000-000000000002/new.pdf');
 update storage.objects set name='10000000-0000-4000-8000-000000000002/updated.pdf' where bucket_id='candidate-cvs' and name like '%/new.pdf';
 get diagnostics observed=row_count;if observed<>1 then raise exception 'Owner CV update denied';end if;
 delete from storage.objects where bucket_id='candidate-cvs' and name like '%/updated.pdf';
 get diagnostics observed=row_count;if observed<>1 then raise exception 'Owner CV delete denied';end if;
 begin insert into storage.objects(bucket_id,name) values ('candidate-cvs','10000000-0000-4000-8000-000000000002/wrong.exe');raise exception 'Invalid CV extension accepted';exception when insufficient_privilege then null;end;
 begin insert into storage.objects(bucket_id,name) values ('candidate-cvs','10000000-0000-4000-8000-000000000004/cross.pdf');raise exception 'Cross-user CV upload accepted';exception when insufficient_privilege then null;end;
 delete from storage.objects where bucket_id='application-documents' and name like '%/cv.pdf';
 get diagnostics observed=row_count;if observed<>0 then raise exception 'Linked CV deletion allowed';end if;
 update storage.objects set name='10000000-0000-4000-8000-000000000002/replaced.pdf' where bucket_id='application-documents' and name like '%/cv.pdf';
 get diagnostics observed=row_count;if observed<>0 then raise exception 'Linked CV replacement allowed';end if;
 delete from storage.objects where bucket_id='application-documents' and name like '%/unlinked.pdf';
 get diagnostics observed=row_count;if observed<>1 then raise exception 'Unlinked owner cleanup denied';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000003',true);
 delete from storage.objects where bucket_id='application-documents';
 get diagnostics observed=row_count;if observed<>0 then raise exception 'Employer can delete candidate attachment';end if;
 delete from storage.objects where bucket_id='employer-verification';
 get diagnostics observed=row_count;if observed<>0 then raise exception 'Verification document deletion allowed';end if;
end $private_storage_matrix$;
reset role;
-- Exercise the actual candidate submission RPC and employer status policies.
-- Use the synthetic administrator identity for review-field trigger checks.
select set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
update public.companies set verification_status='verified' where id='50000000-0000-4000-8000-000000000001';
insert into public.jobs(id,company_id,created_by,title,description,status,expires_at) values
 ('80000000-0000-4000-8000-000000000001','50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Synthetic application vacancy','Disposable acceptance fixture','approved',now()+interval '7 days');
set local role authenticated;
do $application_lifecycle$
declare vacancy constant uuid:='80000000-0000-4000-8000-000000000001';
 application constant uuid:='80000000-0000-4000-8000-000000000002';
 missing_cv constant uuid:='80000000-0000-4000-8000-000000000003';
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
 unrelated constant uuid:='10000000-0000-4000-8000-000000000004';
 company constant uuid:='50000000-0000-4000-8000-000000000001';
 result_id uuid; affected bigint; transitions text[];
begin
 perform set_config('fixture.actor',candidate::text,true);
 insert into storage.objects(bucket_id,name) values ('application-documents',candidate::text||'/'||application::text||'/cv.pdf');
 begin
  perform public.submit_application_with_cv_verified(vacancy,missing_cv,'Missing CV',company,'Synthetic audit company');
  raise exception 'Application without attachment accepted';
 exception when invalid_parameter_value then null;end;
 if exists(select 1 from public.applications where id=missing_cv) then raise exception 'Failed submission left application';end if;
 begin
  perform public.submit_application_with_cv_verified(vacancy,application,'Identity test',company,'Wrong company');
  raise exception 'Company identity mismatch accepted';
 exception when invalid_parameter_value then null;end;
 result_id:=public.submit_application_with_cv_verified(vacancy,application,'Synthetic cover letter',company,'Synthetic audit company');
 if result_id is distinct from application then raise exception 'Unexpected submission ID';end if;
 if not exists(select 1 from public.applications where id=application and applicant_id=candidate and company_id=company and status='submitted') then raise exception 'Submission missing';end if;
 if not exists(select 1 from public.application_documents where application_id=application and owner_id=candidate) then raise exception 'Submission CV linkage missing';end if;
 begin
  update public.applications set status='hired' where id=application;
  raise exception 'Candidate self-hiring accepted';
 exception when insufficient_privilege then null;end;
 begin
  update public.applications set applicant_id=unrelated where id=application;
  raise exception 'Candidate identity mutation accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',unrelated::text,true);
 if exists(select 1 from public.applications where id=application) or exists(select 1 from public.application_documents where application_id=application) or exists(select 1 from public.application_status_history where application_id=application) then raise exception 'Unrelated candidate application disclosure';end if;
 update public.applications set status='withdrawn' where id=application;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Unrelated candidate mutation';end if;
 perform set_config('fixture.actor',employer::text,true);
 update public.applications set status='reviewing' where id=application;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Employer review denied';end if;
 update public.applications set status='shortlisted' where id=application;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Employer shortlisting denied';end if;
 update public.applications set status='interview' where id=application;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Employer interview update denied';end if;
 begin
  update public.applications set status='withdrawn' where id=application;
  raise exception 'Employer candidate withdrawal accepted';
 exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',candidate::text,true);
 update public.applications set status='withdrawn' where id=application;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Candidate withdrawal denied';end if;
 perform set_config('fixture.actor',employer::text,true);
 update public.applications set status='hired' where id=application;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Employer can reopen withdrawn application';end if;
 select array_agg(new_status order by new_status) into transitions from public.application_status_history where application_id=application;
 if transitions is distinct from array['interview','reviewing','shortlisted','submitted','withdrawn']::text[] then raise exception 'Application history mismatch';end if;
 if not exists(select 1 from public.application_status_history where application_id=application and new_status='withdrawn' and changed_by=candidate and old_status='interview') then raise exception 'Withdrawal actor/history mismatch';end if;
end $application_lifecycle$;
reset role;
-- Three synthetic vacancies: two available, one approved but past its expiry.
select set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
insert into public.jobs(id,company_id,created_by,title,description,status,expires_at)
select ('81000000-0000-4000-8000-00000000000'||g)::uuid,
 '50000000-0000-4000-8000-000000000001'::uuid,'10000000-0000-4000-8000-000000000003'::uuid,
 'Synthetic recruitment outcome','Disposable acceptance fixture','approved',now()+interval '7 days'
from generate_series(1,3) g;
update public.jobs set expires_at=now()-interval '1 day' where id='81000000-0000-4000-8000-000000000003';
${draftContract}
${recruitmentNotificationReview}
set local role authenticated;
do $recruitment_outcomes$
declare
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
 company constant uuid:='50000000-0000-4000-8000-000000000001';
 hire_job constant uuid:='81000000-0000-4000-8000-000000000001';
 reject_job constant uuid:='81000000-0000-4000-8000-000000000002';
 expired_job constant uuid:='81000000-0000-4000-8000-000000000003';
 hired_app constant uuid:='82000000-0000-4000-8000-000000000001';
 rejected_app constant uuid:='82000000-0000-4000-8000-000000000002';
 expired_app constant uuid:='82000000-0000-4000-8000-000000000003';
 duplicate_app constant uuid:='82000000-0000-4000-8000-000000000004';
 app uuid; affected bigint;
begin
 perform set_config('fixture.actor',candidate::text,true);
 foreach app in array array[hired_app,rejected_app,expired_app,duplicate_app] loop
  insert into storage.objects(bucket_id,name) values('application-documents',candidate::text||'/'||app::text||'/cv.pdf');
 end loop;
 if public.submit_application_with_cv_verified(hire_job,hired_app,'Hire fixture',company,'Synthetic audit company') is distinct from hired_app then raise exception 'Hire fixture submission failed';end if;
 if public.submit_application_with_cv_verified(reject_job,rejected_app,'Rejection fixture',company,'Synthetic audit company') is distinct from rejected_app then raise exception 'Rejection fixture submission failed';end if;
 begin perform public.submit_application_with_cv_verified(hire_job,duplicate_app,'Duplicate fixture',company,'Synthetic audit company');raise exception 'Duplicate application accepted';exception when unique_violation then null;end;
 begin perform public.submit_application_with_cv_verified(expired_job,expired_app,'Expired fixture',company,'Synthetic audit company');raise exception 'Expired application accepted';exception when invalid_parameter_value then null;end;
 if exists(select 1 from public.applications where id in (duplicate_app,expired_app)) or exists(select 1 from public.application_documents where application_id in (duplicate_app,expired_app)) or exists(select 1 from public.application_status_history where application_id in (duplicate_app,expired_app)) then raise exception 'Failed submission left database records';end if;
 perform set_config('fixture.actor',employer::text,true);
 update public.applications set status='hired' where id=hired_app;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Employer hiring denied';end if;
 perform set_config('fixture.actor',candidate::text,true);
 update public.notification_preferences set in_app_enabled=false where user_id=candidate;
 perform set_config('fixture.actor',employer::text,true);
 update public.applications set status='rejected' where id=rejected_app;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Employer rejection denied';end if;
 if exists(select 1 from public.notifications where type='recruitment_status') then raise exception 'Employer can see candidate notification';end if;
 perform set_config('fixture.actor',candidate::text,true);
 if (select count(*) from public.notifications where type='recruitment_status')<>1 or not exists(select 1 from public.notifications where user_id=candidate and type='recruitment_status' and message like '%Hired%' and read_at is null) then raise exception 'Recruitment notification or opt-out mismatch';end if;
 update public.notification_preferences set in_app_enabled=true where user_id=candidate;
 perform set_config('fixture.actor',employer::text,true);
 if not exists(select 1 from public.application_status_history where application_id=hired_app and old_status='submitted' and new_status='hired' and changed_by=employer) or not exists(select 1 from public.application_status_history where application_id=rejected_app and old_status='submitted' and new_status='rejected' and changed_by=employer) then raise exception 'Recruitment outcome history missing';end if;
 perform set_config('fixture.actor',candidate::text,true);
 if (select status from public.applications where id=hired_app) is distinct from 'hired' or (select status from public.applications where id=rejected_app) is distinct from 'rejected' then raise exception 'Candidate cannot see recruitment outcomes';end if;
 update public.applications set status='withdrawn' where id in (hired_app,rejected_app);
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Candidate changed final recruitment outcome';end if;
end $recruitment_outcomes$;
reset role;
do $notification_privileges$
begin
 if has_function_privilege('authenticated','private.notify_candidate_recruitment_status()','EXECUTE') or has_function_privilege('anon','private.notify_candidate_recruitment_status()','EXECUTE') or has_function_privilege('service_role','private.notify_candidate_recruitment_status()','EXECUTE') then raise exception 'Recruitment notification trigger callable by API role';end if;
 if (select count(*) from public.notifications where type='recruitment_status')<>1 then raise exception 'Unexpected recruitment notices';end if;
end $notification_privileges$;
set local role authenticated;
do $notification_isolation$
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 if exists(select 1 from public.notifications where type='recruitment_status') then raise exception 'Recruitment notification exposed to unrelated candidate';end if;
end $notification_isolation$;
reset role;
insert into public.notifications(id,user_id,title,message) values
 ('83000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','Synthetic candidate notification','Disposable fixture'),
 ('83000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000004','Synthetic unrelated notification','Disposable fixture');
set local role authenticated;
do $candidate_account$
declare candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 other_user constant uuid:='10000000-0000-4000-8000-000000000004';
 available_job constant uuid:='81000000-0000-4000-8000-000000000001';
 expired_job constant uuid:='81000000-0000-4000-8000-000000000003';
 notice constant uuid:='83000000-0000-4000-8000-000000000001';
 affected bigint;
begin
 perform set_config('fixture.actor',candidate::text,true);
 update public.profiles set full_name='Synthetic updated candidate',skills='AutoCAD',experience='3–5 years',education='Synthetic education',job_preferences='Synthetic preference' where id=candidate;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Profile save denied';end if;
 if not exists(select 1 from public.profiles where id=candidate and skills='AutoCAD' and experience='3–5 years') then raise exception 'Profile persistence mismatch';end if;
 begin update public.profiles set skills=repeat('x',1001) where id=candidate;raise exception 'Oversized skills accepted';exception when check_violation then null;end;
 begin update public.profiles set experience='invalid' where id=candidate;raise exception 'Invalid experience accepted';exception when check_violation then null;end;
 if exists(select 1 from public.profiles where id=other_user) then raise exception 'Other profile disclosed';end if;
 update public.profiles set full_name='Forbidden' where id=other_user;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Cross-profile update allowed';end if;
 insert into public.saved_jobs(user_id,job_id) values(candidate,available_job);
 begin insert into public.saved_jobs(user_id,job_id) values(candidate,available_job);raise exception 'Duplicate saved job accepted';exception when unique_violation then null;end;
 begin insert into public.saved_jobs(user_id,job_id) values(candidate,expired_job);raise exception 'Expired saved job accepted';exception when insufficient_privilege then null;end;
 begin insert into public.saved_jobs(user_id,job_id) values(other_user,available_job);raise exception 'Cross-account bookmark accepted';exception when insufficient_privilege then null;end;
 update public.notification_preferences set email_enabled=false,push_enabled=true where user_id=candidate;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Preference update denied';end if;
 if not exists(select 1 from public.notification_preferences where user_id=candidate and not email_enabled and push_enabled) then raise exception 'Preference persistence failed';end if;
 update public.notification_preferences set email_enabled=false where user_id=other_user;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Cross-user preference update';end if;
 update public.notifications set read_at=now() where id=notice;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Mark notification read denied';end if;
 begin update public.notifications set message='Forbidden' where id=notice;raise exception 'Notification content mutation accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',other_user::text,true);
 if exists(select 1 from public.saved_jobs where user_id=candidate) or exists(select 1 from public.notifications where id=notice) or exists(select 1 from public.notification_preferences where user_id=candidate) or exists(select 1 from public.profiles where id=candidate) then raise exception 'Candidate account data disclosed';end if;
 delete from public.saved_jobs where user_id=candidate;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Cross-user bookmark deletion allowed';end if;
 update public.notifications set read_at=null where id=notice;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Cross-user notification update allowed';end if;
 perform set_config('fixture.actor',candidate::text,true);
 if not exists(select 1 from public.notifications where id=notice and read_at is not null) then raise exception 'Notification read state lost';end if;
 delete from public.saved_jobs where user_id=candidate and job_id=available_job;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Owner bookmark deletion denied';end if;
end $candidate_account$;
reset role;
-- Dedicated company fixtures keep earlier application and audit checks intact.
select set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
insert into public.companies(id,owner_id,name) values
 ('84000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','Synthetic moderation company');
insert into public.employer_verifications(id,company_id,employer_id,document_path) values
 ('84000000-0000-4000-8000-000000000002','84000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003/84000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000002.pdf');
insert into storage.objects(bucket_id,name,metadata) values
 ('employer-verification','10000000-0000-4000-8000-000000000003/84000000-0000-4000-8000-000000000001/84000000-0000-4000-8000-000000000002.pdf','{"mimetype":"application/pdf"}');
insert into public.jobs(id,company_id,created_by,title,description,status,expires_at)
select ('85000000-0000-4000-8000-00000000000'||g)::uuid,
 '84000000-0000-4000-8000-000000000001'::uuid,'10000000-0000-4000-8000-000000000003'::uuid,
 'Synthetic moderation vacancy','Disposable acceptance fixture','pending',now()+interval '7 days'
from generate_series(1,2) g;
set local role authenticated;
do $moderation_lifecycle$
declare
 admin_actor constant uuid:='10000000-0000-4000-8000-000000000001';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
 company constant uuid:='84000000-0000-4000-8000-000000000001';
 request constant uuid:='84000000-0000-4000-8000-000000000002';
 approve_job constant uuid:='85000000-0000-4000-8000-000000000001';
 reject_job constant uuid:='85000000-0000-4000-8000-000000000002';
 revision timestamptz; affected bigint;
begin
 perform set_config('fixture.actor',employer::text,true);
 update public.notification_preferences set in_app_enabled=true where user_id=employer;
 begin perform public.review_employer_verification(request,'approved',null);raise exception 'Employer self-review accepted';exception when insufficient_privilege then null;end;
 select updated_at into revision from public.jobs where id=approve_job;
 if revision is null then raise exception 'Employer cannot see own pending vacancy';end if;
 begin perform public.review_pending_vacancy(approve_job,revision,'approved',null);raise exception 'Employer vacancy self-review accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',admin_actor::text,true);
 begin perform public.review_pending_vacancy(approve_job,revision,'approved',null);raise exception 'Unverified company vacancy approved';exception when raise_exception then if sqlerrm<>'Verified company required' then raise;end if;end;
 if public.review_employer_verification(request,'approved','Synthetic verification') is distinct from request then raise exception 'Company approval ID mismatch';end if;
 if not exists(select 1 from public.companies where id=company and verification_status='verified') or not exists(select 1 from public.employer_verifications where id=request and status='approved' and reviewed_by=admin_actor) then raise exception 'Atomic company approval missing';end if;
 begin perform public.review_pending_vacancy(approve_job,revision-interval '1 day','approved',null);raise exception 'Stale vacancy review accepted';exception when raise_exception then if sqlerrm<>'Pending vacancy changed or unavailable' then raise;end if;end;
 if public.review_pending_vacancy(approve_job,revision,'approved','Synthetic approval') is distinct from approve_job then raise exception 'Vacancy approval ID mismatch';end if;
 select updated_at into revision from public.jobs where id=reject_job;
 begin perform public.review_pending_vacancy(reject_job,revision,'rejected','');raise exception 'Empty rejection reason accepted';exception when raise_exception then if sqlerrm<>'Rejection reason required' then raise;end if;end;
 if public.review_pending_vacancy(reject_job,revision,'rejected','Synthetic rejection') is distinct from reject_job then raise exception 'Vacancy rejection ID mismatch';end if;
 if not exists(select 1 from public.jobs where id=approve_job and status='approved' and published_at is not null) or not exists(select 1 from public.jobs where id=reject_job and status='rejected') then raise exception 'Vacancy review status mismatch';end if;
 if public.revoke_company_verification(company,'Synthetic moderation company','Synthetic revocation') is distinct from company then raise exception 'Revocation ID mismatch';end if;
 if not exists(select 1 from public.companies where id=company and verification_status='unverified') or not exists(select 1 from public.jobs where id=approve_job and status='closed') or not exists(select 1 from public.company_verification_events where company_id=company and closed_vacancies=1 and reviewer_id=admin_actor) then raise exception 'Atomic revocation mismatch';end if;
 if (select count(*) from public.job_review_events where job_id in (approve_job,reject_job))<>3 then raise exception 'Moderation history mismatch';end if;
 if (select count(*) from public.admin_integrated_audit(p_source=>'company_review',p_subject=>company))<>1 or (select count(*) from public.admin_integrated_audit(p_source=>'company_revocation',p_subject=>company))<>1 then raise exception 'Company moderation audit missing';end if;
 if exists(select 1 from public.admin_audit_evidence_page(p_source=>'company_review',p_event=>request,p_state=>'missing')) then raise exception 'Company review evidence missing';end if;
end $moderation_lifecycle$;
reset role;
-- Review-only vacancy notifications must be driven by the successful audit decisions.
do $vacancy_notice_privileges$
begin
 if has_function_privilege('authenticated','private.notify_vacancy_review_event()','EXECUTE') or has_function_privilege('anon','private.notify_vacancy_review_event()','EXECUTE') or has_function_privilege('service_role','private.notify_vacancy_review_event()','EXECUTE') then raise exception 'Vacancy notification trigger callable by API role';end if;
end $vacancy_notice_privileges$;
set local role authenticated;
do $vacancy_notice_decisions$
declare employer constant uuid:='10000000-0000-4000-8000-000000000003';
begin
 perform set_config('fixture.actor',employer::text,true);
 if (select count(*) from public.notifications where type='vacancy_review')<>2 then raise exception 'Expected exactly two successful vacancy decision notices';end if;
 if (select count(*) from public.notifications where type='vacancy_review' and title='Vacancy approved' and user_id=employer and read_at is null)<>1
 or (select count(*) from public.notifications where type='vacancy_review' and title='Vacancy rejected' and user_id=employer and read_at is null)<>1 then raise exception 'Vacancy decision notice mismatch';end if;
 if exists(select 1 from public.notifications where type='vacancy_review' and (message like '%Synthetic rejection%' or message like '%Synthetic approval%')) then raise exception 'Private moderation notes exposed in notification';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.notifications where type='vacancy_review') then raise exception 'Vacancy notice exposed to candidate';end if;
 perform set_config('fixture.actor',employer::text,true);
 update public.notification_preferences set in_app_enabled=false where user_id=employer;
end $vacancy_notice_decisions$;
reset role;
-- The public feed must hide expired, rejected, closed and pending vacancies,
-- including approved vacancies belonging to an unverified company.
set local role anon;
do $public_feed$
begin
 perform set_config('fixture.actor','',true);
 if not exists(select 1 from public.jobs where id='81000000-0000-4000-8000-000000000001') then raise exception 'Approved current vacancy hidden';end if;
 if exists(select 1 from public.jobs where id in ('81000000-0000-4000-8000-000000000003','85000000-0000-4000-8000-000000000001','85000000-0000-4000-8000-000000000002','50000000-0000-4000-8000-000000000002')) then raise exception 'Nonpublic vacancy disclosed';end if;
end $public_feed$;
reset role;
-- Temporarily enable the synthetic employer's inbox to verify worker delivery.
update public.notification_preferences set in_app_enabled=true where user_id='10000000-0000-4000-8000-000000000003';
select set_config('fixture.actor','',true);
do $expiration_worker$
declare n integer;
begin
 n:=private.expire_due_vacancies();
 if n<>1 then raise exception 'Unexpected expiration count: %',n;end if;
 if private.expire_due_vacancies()<>0 then raise exception 'Expiration worker not idempotent';end if;
 if not exists(select 1 from public.jobs where id='81000000-0000-4000-8000-000000000003' and status='expired') then raise exception 'Expired state missing';end if;
 if (select count(*) from public.job_review_events where job_id='81000000-0000-4000-8000-000000000003' and action='expired' and reviewer_id is null)<>1 then raise exception 'Expiration audit missing or duplicated';end if;
end $expiration_worker$;
set local role authenticated;
do $expiry_notice$
declare employer constant uuid:='10000000-0000-4000-8000-000000000003';
begin
 perform set_config('fixture.actor',employer::text,true);
 if (select count(*) from public.notifications where type='vacancy_expiry')<>1 then raise exception 'Expiration notice missing or duplicated';end if;
 if not exists(select 1 from public.notifications where type='vacancy_expiry' and title='Vacancy expired' and user_id=employer and read_at is null) then raise exception 'Expiration notice recipient or content mismatch';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 if exists(select 1 from public.notifications where type='vacancy_expiry') then raise exception 'Expiration notice exposed to candidate';end if;
 perform set_config('fixture.actor',employer::text,true);
 -- Restore opt-out for the existing renewal and approval suppression test.
 update public.notification_preferences set in_app_enabled=false where user_id=employer;
end $expiry_notice$;
reset role;
set local role authenticated;
do $renewal$
declare j constant uuid:='81000000-0000-4000-8000-000000000003'; revision timestamptz;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000003',true);
 select updated_at into revision from public.jobs where id=j;
 if revision is null then raise exception 'Owner cannot see expired vacancy';end if;
 begin perform public.renew_expired_vacancy(j,revision,now()-interval '1 day');raise exception 'Past renewal date accepted';exception when raise_exception then if sqlerrm<>'New closing date must be within the next 366 days' then raise;end if;end;
 begin perform public.renew_expired_vacancy(j,revision-interval '1 day',now()+interval '7 days');raise exception 'Stale renewal accepted';exception when raise_exception then if sqlerrm<>'Expired vacancy changed or unavailable' then raise;end if;end;
 if public.renew_expired_vacancy(j,revision,now()+interval '7 days') is distinct from j then raise exception 'Renewal ID mismatch';end if;
 if not exists(select 1 from public.jobs where id=j and status='pending' and expires_at>now()) then raise exception 'Renewal did not return vacancy to pending';end if;
end $renewal$;
reset role;
set local role anon;
do $pending_visibility$
begin
 perform set_config('fixture.actor','',true);
 if exists(select 1 from public.jobs where id='81000000-0000-4000-8000-000000000003') then raise exception 'Renewed vacancy published before review';end if;
end $pending_visibility$;
reset role;
set local role authenticated;
do $renewed_review$
declare j constant uuid:='81000000-0000-4000-8000-000000000003'; revision timestamptz;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 select updated_at into revision from public.jobs where id=j;
 if public.review_pending_vacancy(j,revision,'approved','Synthetic renewed review') is distinct from j then raise exception 'Renewed approval failed';end if;
 if (select count(*) from public.job_review_events where job_id=j and action in ('expired','reopened','approved'))<>3 then raise exception 'Renewal lifecycle audit mismatch';end if;
end $renewed_review$;
reset role;
set local role authenticated;
do $vacancy_notice_optout$
declare employer constant uuid:='10000000-0000-4000-8000-000000000003';
begin
 perform set_config('fixture.actor',employer::text,true);
 if (select count(*) from public.notifications where type='vacancy_review')<>2 then raise exception 'Opted-out employer received a renewal or approval notice';end if;
 update public.notification_preferences set in_app_enabled=true where user_id=employer;
end $vacancy_notice_optout$;
reset role;
set local role anon;
do $republished_visibility$
begin
 perform set_config('fixture.actor','',true);
 if not exists(select 1 from public.jobs where id='81000000-0000-4000-8000-000000000003' and status='approved') then raise exception 'Renewed approved vacancy hidden';end if;
end $republished_visibility$;
reset role;
${applicationMessagingReview}

-- Server-only proposal tests. Nested rollback preserves existing messaging fixtures.
do $message_request_review$
declare
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
 company constant uuid:='50000000-0000-4000-8000-000000000001';
 j constant uuid:='81000000-0000-4000-8000-000000000003';
 app constant uuid:='86000000-0000-4000-8000-000000000001';
 req constant uuid:='87000000-0000-4000-8000-000000000001';
 next_req constant uuid:='87000000-0000-4000-8000-000000000002';
 first_result jsonb; replay_result jsonb;
begin
 if has_function_privilege('authenticated','private.record_application_message(uuid,uuid,text)','EXECUTE')
 or has_function_privilege('anon','private.record_application_message(uuid,uuid,text)','EXECUTE')
 or has_function_privilege('service_role','private.record_application_message(uuid,uuid,text)','EXECUTE')
 or has_table_privilege('authenticated','private.application_message_requests','SELECT') then
   raise exception 'Private request persistence exposed';
 end if;
 begin
   perform set_config('fixture.actor',candidate::text,true);
   insert into storage.objects(bucket_id,name) values('application-documents',candidate::text||'/'||app::text||'/cv.pdf');
   if public.submit_application_with_cv_verified(j,app,'Messaging fixture',company,'Synthetic audit company') is distinct from app then raise exception 'Request fixture submission failed';end if;
   first_result:=private.record_application_message(app,req,'Synthetic idempotent message');
   replay_result:=private.record_application_message(app,req,'Synthetic idempotent message');
   if first_result->>'status' is distinct from 'recorded' or replay_result->>'status' is distinct from 'replayed'
      or first_result->'message' is distinct from replay_result->'message' then raise exception 'Message replay mismatch';end if;
   if private.record_application_message(app,req,'Changed payload')->>'status' is distinct from 'conflict' then raise exception 'Changed request accepted';end if;
   if (select count(*) from public.application_messages where application_id=app)<>1
      or (select count(*) from private.application_message_requests where sender_id=candidate)<>1
      or not exists(select 1 from private.application_message_quota where sender_id=candidate and minute_count=1 and day_count=1) then raise exception 'Replay changed storage or quota';end if;

   if has_function_privilege('authenticated','private.mark_application_messages_read(uuid,uuid[])','EXECUTE')
    or has_function_privilege('anon','private.application_message_inbox(timestamptz,uuid,integer)','EXECUTE')
    or has_table_privilege('authenticated','private.application_message_reads','SELECT') then raise exception 'Private inbox exposed';end if;
   if not exists(select 1 from private.application_message_inbox(null,null,25) i where i.application_id=app and i.unread_count=0) then raise exception 'Own message counted unread';end if;
   if has_function_privilege('authenticated','private.application_message_inbox_for_role(text,timestamptz,uuid,integer)','EXECUTE')
    or has_function_privilege('anon','private.application_message_inbox_for_role(text,timestamptz,uuid,integer)','EXECUTE')
    or has_function_privilege('service_role','private.application_message_inbox_for_role(text,timestamptz,uuid,integer)','EXECUTE') then raise exception 'Role inbox exposed';end if;
   if not exists(select 1 from private.application_message_inbox_for_role('candidate',null,null,25) i where i.application_id=app and i.unread_count=0) then raise exception 'Candidate role inbox missing thread';end if;
   begin perform private.application_message_inbox_for_role('admin',null,null,25);raise exception 'Invalid inbox role accepted';exception when insufficient_privilege then null;end;
   -- Add a second role within this rollback-only fixture; the opposite
   -- role must not see a conversation in which this actor is the applicant.
   insert into public.user_roles(user_id,role) values(candidate,'employer') on conflict do nothing;
   if exists(select 1 from private.application_message_inbox_for_role('employer',null,null,25) where application_id=app) then raise exception 'Dual-role candidate thread leaked into employer inbox';end if;
   delete from public.user_roles where user_id=candidate and role='employer';

   perform set_config('fixture.actor',employer::text,true);
   if not exists(select 1 from private.application_message_inbox(null,null,25) i where i.application_id=app and i.unread_count=1) then raise exception 'Incoming message not counted';end if;
   if not exists(select 1 from private.application_message_inbox_for_role('employer',null,null,25) i where i.application_id=app and i.unread_count=1) then raise exception 'Employer role inbox missing thread';end if;
   insert into public.user_roles(user_id,role) values(employer,'candidate') on conflict do nothing;
   if exists(select 1 from private.application_message_inbox_for_role('candidate',null,null,25) where application_id=app) then raise exception 'Dual-role employer thread leaked into candidate inbox';end if;
   delete from public.user_roles where user_id=employer and role='candidate';

   if private.mark_application_messages_read(app,array[(first_result->'message'->>'id')::uuid])<>1 then raise exception 'Read marker not recorded';end if;
   if private.mark_application_messages_read(app,array[(first_result->'message'->>'id')::uuid])<>0 then raise exception 'Duplicate read marker';end if;
   if not exists(select 1 from private.application_message_inbox(null,null,25) i where i.application_id=app and i.unread_count=0) then raise exception 'Read marker did not clear unread';end if;
   insert into public.application_messages(application_id,body) values(app,'Synthetic unread reply');
   perform set_config('fixture.actor',candidate::text,true);
   if not exists(select 1 from private.application_message_inbox(null,null,25) i where i.application_id=app and i.unread_count=1) then raise exception 'Counterparty read marker affected own unread';end if;
   begin perform private.mark_application_messages_read(app,array[(first_result->'message'->>'id')::uuid]);raise exception 'Own message marked read';exception when insufficient_privilege then null;end;
   begin perform private.mark_application_messages_read(app,array[(select id from public.application_messages where application_id=app and sender_id=employer),'ffffffff-ffff-4fff-8fff-ffffffffffff'::uuid]);raise exception 'Invalid batch accepted';exception when insufficient_privilege then null;end;
   if exists(select 1 from private.application_message_reads where reader_id=candidate) then raise exception 'Invalid batch partially marked';end if;
   if private.mark_application_messages_read(app,array[(select id from public.application_messages where application_id=app and sender_id=employer)])<>1 then raise exception 'Incoming reply not marked';end if;
   if not exists(select 1 from private.application_message_inbox(null,null,25) i where i.application_id=app and i.unread_count=0) then raise exception 'Candidate unread mismatch';end if;
   if exists(select 1 from private.application_message_inbox((select last_message_at from private.application_message_inbox(null,null,25) where application_id=app),(select last_message_id from private.application_message_inbox(null,null,25) where application_id=app),25) where application_id=app) then raise exception 'Inbox cursor repeated thread';end if;
   perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
   if exists(select 1 from private.application_message_inbox(null,null,25) where application_id=app) then raise exception 'Admin inbox bypass';end if;
   begin perform private.mark_application_messages_read(app,array[(first_result->'message'->>'id')::uuid]);raise exception 'Admin read marker bypass';exception when insufficient_privilege then null;end;
   perform set_config('fixture.actor',employer::text,true);
   insert into public.application_message_blocks(application_id) values(app);
   perform set_config('fixture.actor',candidate::text,true);
   if private.record_application_message(app,next_req,'Blocked send')->>'status' is distinct from 'denied' then raise exception 'Blocked request accepted';end if;
   if (select count(*) from public.application_messages where application_id=app)<>2 then raise exception 'Blocked request mutated thread';end if;
   raise exception using errcode='PZ001',message='Rollback isolated request fixture';
 exception when sqlstate 'PZ001' then null;
 end;
 if exists(select 1 from public.applications where id=app) or exists(select 1 from private.application_message_requests where request_id=req) then raise exception 'Request fixture rollback incomplete';end if;
end $message_request_review$;
set local role authenticated;
do $application_messaging$
declare
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
 company constant uuid:='50000000-0000-4000-8000-000000000001';
 other_user constant uuid:='10000000-0000-4000-8000-000000000004';
 admin_actor constant uuid:='10000000-0000-4000-8000-000000000001';
 j constant uuid:='81000000-0000-4000-8000-000000000003';
 app constant uuid:='86000000-0000-4000-8000-000000000001';
 terminal_app constant uuid:='82000000-0000-4000-8000-000000000001';
begin
 perform set_config('fixture.actor',candidate::text,true);
 insert into storage.objects(bucket_id,name) values('application-documents',candidate::text||'/'||app::text||'/cv.pdf');
 if public.submit_application_with_cv_verified(j,app,'Messaging fixture',company,'Synthetic audit company') is distinct from app then raise exception 'Messaging fixture submission failed';end if;
 insert into public.application_messages(application_id,body) values(app,'Synthetic candidate message');
 if (select count(*) from public.application_messages where application_id=app and sender_id=candidate)<>1 then raise exception 'Candidate message sender mismatch';end if;
 begin insert into public.application_messages(application_id,sender_id,body) values(app,employer,'Spoofed sender');raise exception 'Sender impersonation allowed';exception when insufficient_privilege then null;end;
 begin insert into public.application_messages(application_id,body) values(app,'   ');raise exception 'Blank message accepted';exception when check_violation then null;end;
 begin insert into public.application_messages(application_id,body) values(app,repeat('x',2001));raise exception 'Oversized message accepted';exception when check_violation then null;end;
 begin insert into public.application_messages(application_id,body) values(terminal_app,'Terminal message');raise exception 'Terminal message accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',employer::text,true);
 if (select count(*) from public.application_messages where application_id=app)<>1 then raise exception 'Employer cannot see candidate message';end if;
 insert into public.application_messages(application_id,body) values(app,'Synthetic employer reply');
 begin update public.application_messages set body='Changed' where application_id=app;raise exception 'Message edit accepted';exception when insufficient_privilege then null;end;
 begin delete from public.application_messages where application_id=app;raise exception 'Message delete accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',other_user::text,true);
 if exists(select 1 from public.application_messages where application_id=app) then raise exception 'Unrelated account sees messages';end if;
 begin insert into public.application_messages(application_id,body) values(app,'Unauthorized message');raise exception 'Unrelated send accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',admin_actor::text,true);
 if exists(select 1 from public.application_messages where application_id=app) then raise exception 'Unexpected administrator chat access';end if;
 perform set_config('fixture.actor',candidate::text,true);
 if (select count(*) from public.application_messages where application_id=app)<>2 then raise exception 'Candidate cannot see employer reply';end if;
 insert into public.application_message_reports(message_id,category,reason)
 select id,'spam','Synthetic abuse report' from public.application_messages where application_id=app and sender_id=employer;
 if (select count(*) from public.application_message_reports)<>1 then raise exception 'Reporter cannot see own report';end if;
 begin
   insert into public.application_message_reports(message_id,category,reason)
   select id,'spam','Duplicate report' from public.application_messages where application_id=app and sender_id=employer;
   raise exception 'Duplicate report accepted';
 exception when unique_violation then null;end;
 begin
   insert into public.application_message_reports(message_id,category,reason)
   select id,'spam','Self report' from public.application_messages where application_id=app and sender_id=candidate;
   raise exception 'Self report accepted';
 exception when insufficient_privilege then null;end;
 insert into public.application_message_blocks(application_id) values(app);
 if (select count(*) from public.application_message_blocks where application_id=app)<>1 then raise exception 'Block owner cannot see block';end if;
 begin insert into public.application_messages(application_id,body) values(app,'Send while blocked');raise exception 'Blocking candidate send accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',employer::text,true);
 if exists(select 1 from public.application_message_reports) or exists(select 1 from public.application_message_blocks) then raise exception 'Private report or block disclosed to counterparty';end if;
 if (select count(*) from public.application_messages where application_id=app)<>2 then raise exception 'Block destroyed history';end if;
 delete from public.application_message_blocks where application_id=app;
 begin insert into public.application_messages(application_id,body) values(app,'Blocked employer send');raise exception 'Blocked employer send accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',other_user::text,true);
 begin insert into public.application_message_blocks(application_id) values(app);raise exception 'Unrelated account block accepted';exception when insufficient_privilege then null;end;
 begin insert into public.application_message_reports(message_id,category,reason)
 values((select id from public.application_messages where application_id=app limit 1),'spam','Unrelated report');
 raise exception 'Unrelated report accepted';
 exception when insufficient_privilege or not_null_violation then null;end;
 perform set_config('fixture.actor',admin_actor::text,true);
 if (select count(*) from public.application_message_reports)<>1 then raise exception 'Administrator report review denied';end if;
 if exists(select 1 from public.application_messages where application_id=app) then raise exception 'Report gave administrator unrestricted history';end if;
 declare
   v_report_id uuid;
   evidence jsonb;
 begin
   select id into v_report_id from public.application_message_reports where status='pending';
   evidence:=public.application_message_report_evidence(v_report_id);
   if evidence->>'body'<>'Synthetic employer reply' or evidence->>'sender_id'<>employer::text or evidence->>'report_id'<>v_report_id::text then raise exception 'Reported evidence mismatch';end if;
   begin perform public.application_message_report_evidence('ffffffff-ffff-4fff-8fff-ffffffffffff');raise exception 'Unknown report returned evidence';exception when invalid_parameter_value then null;end;
   perform set_config('fixture.actor',candidate::text,true);
   begin perform public.application_message_report_evidence(v_report_id);raise exception 'Candidate accessed admin evidence';exception when insufficient_privilege then null;end;
   begin perform public.resolve_application_message_report(v_report_id,'resolved','Unauthorized resolution');raise exception 'Candidate resolved report';exception when insufficient_privilege then null;end;
   begin update public.application_message_reports set status='resolved' where id=v_report_id;raise exception 'Direct report status update allowed';exception when insufficient_privilege then null;end;
   perform set_config('fixture.actor',admin_actor::text,true);
   begin perform public.resolve_application_message_report(v_report_id,'resolved','  ');raise exception 'Empty decision reason accepted';exception when invalid_parameter_value then null;end;
   if public.resolve_application_message_report(v_report_id,'resolved','Synthetic moderation decision') is distinct from v_report_id then raise exception 'Resolution ID mismatch';end if;
   if (select count(*) from public.application_message_report_events e where e.report_id=v_report_id and e.reviewer_id=admin_actor and e.decision='resolved')<>1 then raise exception 'Report resolution audit missing';end if;
   begin perform public.resolve_application_message_report(v_report_id,'dismissed','Conflicting decision');raise exception 'Duplicate resolution allowed';exception when serialization_failure then null;end;
   perform set_config('fixture.actor',candidate::text,true);
   if not exists(select 1 from public.application_message_reports r where r.id=v_report_id and r.status='resolved') then raise exception 'Reporter cannot see resolution status';end if;
   if exists(select 1 from public.application_message_report_events) then raise exception 'Internal moderation notes exposed';end if;
   perform set_config('fixture.actor',employer::text,true);
   if exists(select 1 from public.application_message_reports) or exists(select 1 from public.application_message_report_events) then raise exception 'Report resolution disclosed to counterparty';end if;
 end;
 perform set_config('fixture.actor',candidate::text,true);
 delete from public.application_message_blocks where application_id=app;
 if exists(select 1 from public.application_message_blocks where application_id=app) then raise exception 'Owner unblock failed';end if;
 -- Two independent blocks: neither party may remove the other's pause.
 insert into public.application_message_blocks(application_id) values(app);
 perform set_config('fixture.actor',employer::text,true);
 insert into public.application_message_blocks(application_id) values(app);
 delete from public.application_message_blocks where application_id=app;
 if exists(select 1 from public.application_message_blocks where application_id=app) then raise exception 'Independent block removal failed';end if;
 begin insert into public.application_messages(application_id,body) values(app,'Other participant still blocks');raise exception 'Second block removal bypassed first block';exception when insufficient_privilege then null;end;
 insert into public.application_message_blocks(application_id) values(app);
 perform set_config('fixture.actor',candidate::text,true);
 delete from public.application_message_blocks where application_id=app;
 begin insert into public.application_messages(application_id,body) values(app,'Employer still blocks');raise exception 'Candidate unblock bypassed employer block';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',employer::text,true);
 delete from public.application_message_blocks where application_id=app;
 perform set_config('fixture.actor',candidate::text,true);
 if (select count(*) from public.application_messages where application_id=app)<>2 then raise exception 'Blocking altered message history';end if;
 for i in 1..9 loop
   insert into public.application_messages(application_id,body) values(app,'Quota fixture '||i);
 end loop;
 begin
   insert into public.application_messages(application_id,body) values(app,'Over limit');
   raise exception 'Sender exceeded minute quota';
 exception when raise_exception then
   if sqlerrm<>'Message rate limit reached' then raise;end if;
 end;
 perform set_config('fixture.actor',employer::text,true);
 insert into public.application_messages(application_id,body) values(app,'Independent employer quota');
 perform set_config('fixture.actor',candidate::text,true);
 if (select count(*) from public.application_messages where application_id=app)<>12 then raise exception 'Quota message count mismatch';end if;
 update public.applications set status='withdrawn' where id=app;
 if (select count(*) from public.application_messages where application_id=app)<>12 then raise exception 'Terminal thread history lost';end if;
 begin insert into public.application_messages(application_id,body) values(app,'After withdrawal');raise exception 'Withdrawn candidate send accepted';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',employer::text,true);
 begin insert into public.application_messages(application_id,body) values(app,'After withdrawal');raise exception 'Withdrawn employer send accepted';exception when insufficient_privilege then null;end;
end $application_messaging$;
reset role;
set local role anon;
do $anonymous_messaging$
begin
 perform set_config('fixture.actor','',true);
 begin perform count(*) from public.application_messages;raise exception 'Anonymous message read accepted';exception when insufficient_privilege then null;end;
 begin perform count(*) from public.application_message_blocks;raise exception 'Anonymous block read accepted';exception when insufficient_privilege then null;end;
 begin perform count(*) from public.application_message_reports;raise exception 'Anonymous report read accepted';exception when insufficient_privilege then null;end;
 begin perform count(*) from public.application_message_report_events;raise exception 'Anonymous moderation audit read accepted';exception when insufficient_privilege then null;end;
 begin perform public.application_message_report_evidence('ffffffff-ffff-4fff-8fff-ffffffffffff');raise exception 'Anonymous report evidence RPC accepted';exception when insufficient_privilege then null;end;
end $anonymous_messaging$;
reset role;
do $messaging_quota$
declare candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
begin
 if not exists(select 1 from private.application_message_quota where sender_id=candidate and minute_count=10 and day_count=10) then raise exception 'Candidate quota mismatch or failed inserts consumed quota';end if;
 if not exists(select 1 from private.application_message_quota where sender_id=employer and minute_count=2 and day_count=2) then raise exception 'Employer quota mismatch';end if;
 if (select count(*) from private.application_message_quota)<>2 then raise exception 'Unauthorized quota records';end if;
 if has_table_privilege('authenticated','private.application_message_quota','SELECT') or has_table_privilege('authenticated','private.application_message_quota','UPDATE') or has_function_privilege('authenticated','private.enforce_application_message_quota()','EXECUTE') then raise exception 'Quota implementation exposed';end if;
end $messaging_quota$;
${communicationBarrierReview}
set local role authenticated;
do $communication_direct_denial$
declare actor uuid;
begin
 foreach actor in array array['10000000-0000-4000-8000-000000000002'::uuid,
 '10000000-0000-4000-8000-000000000003'::uuid,
 '10000000-0000-4000-8000-000000000001'::uuid] loop
  perform set_config('fixture.actor',actor::text,true);
  begin perform id from public.application_messages limit 1;raise exception 'Direct message read accepted';exception when insufficient_privilege then null;end;
  begin insert into public.application_messages(application_id,body) values('86000000-0000-4000-8000-000000000001','Direct bypass');raise exception 'Direct send accepted';exception when insufficient_privilege then null;end;
  begin insert into public.application_message_blocks(application_id) values('86000000-0000-4000-8000-000000000001');raise exception 'Direct block accepted';exception when insufficient_privilege then null;end;
  begin delete from public.application_message_blocks where blocker_id=actor;raise exception 'Direct unblock accepted';exception when insufficient_privilege then null;end;
  begin insert into public.application_message_reports(message_id,category,reason) values('ffffffff-ffff-4fff-8fff-ffffffffffff','spam','Direct bypass');raise exception 'Direct report accepted';exception when insufficient_privilege then null;end;
  begin perform count(*) from public.application_message_report_events;raise exception 'Direct audit read accepted';exception when insufficient_privilege then null;end;
  begin perform public.application_message_report_evidence('ffffffff-ffff-4fff-8fff-ffffffffffff');raise exception 'Direct evidence accepted';exception when insufficient_privilege then null;end;
  begin perform public.resolve_application_message_report('ffffffff-ffff-4fff-8fff-ffffffffffff','resolved','Direct bypass');raise exception 'Direct moderation accepted';exception when insufficient_privilege then null;end;
 end loop;
end $communication_direct_denial$;
reset role;
${communicationCapabilitiesReview}
set local role pkaa_communication_participant;
do $participant_capability$
declare app constant uuid:='86000000-0000-4000-8000-000000000001';
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
 incoming uuid;
begin
 perform set_config('fixture.actor',candidate::text,true);
 if (select count(*) from public.application_messages where application_id=app)<>12 then raise exception 'Participant role cannot see own conversation';end if;
 select id into incoming from public.application_messages where application_id=app and sender_id=employer order by id limit 1;
 if private.mark_application_messages_read(app,array[incoming])<>1 then raise exception 'Participant read marker unavailable';end if;
 if private.mark_application_messages_read(app,array[incoming])<>0 then raise exception 'Participant marker not idempotent';end if;
 insert into public.application_message_blocks(application_id,blocker_id) values(app,candidate);
 if not exists(select 1 from public.application_message_blocks where application_id=app) then raise exception 'Participant block unavailable';end if;
 perform set_config('fixture.actor',employer::text,true);
 if exists(select 1 from public.application_message_blocks where application_id=app) then raise exception 'Other block exposed';end if;
 if exists(select 1 from private.application_message_reads) then raise exception 'Other read marker exposed';end if;
 if exists(select 1 from public.application_message_reports) then raise exception 'Other report exposed';end if;
 delete from public.application_message_blocks where application_id=app and blocker_id=candidate;
 if found then raise exception 'Cross-actor block deletion';end if;
 begin
  insert into public.application_message_blocks(application_id,blocker_id) values(app,candidate);
  raise exception 'Cross-actor block insertion';
 exception when insufficient_privilege then null;end;
 begin perform reason from public.application_message_reports;raise exception 'Participant raw reason privilege';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor',candidate::text,true);
 if not exists(select 1 from public.application_message_blocks where application_id=app and blocker_id=candidate) then raise exception 'Candidate block was altered by another actor';end if;
 delete from public.application_message_blocks where application_id=app;
 begin perform private.application_message_report_evidence('ffffffff-ffff-4fff-8fff-ffffffffffff');raise exception 'Participant evidence privilege';exception when insufficient_privilege then null;end;
 begin perform count(*) from public.application_message_report_events;raise exception 'Participant audit privilege';exception when insufficient_privilege then null;end;
 begin update public.application_messages set body='Changed' where application_id=app;raise exception 'Participant message update privilege';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 if exists(select 1 from public.application_messages where application_id=app) then raise exception 'Unrelated participant capability read';end if;
end $participant_capability$;
reset role;
set local role pkaa_communication_moderator;
do $moderator_capability$
declare report uuid; evidence jsonb;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 select id into report from public.application_message_reports where status='resolved';
 if report is null then raise exception 'Moderation queue unavailable';end if;
 evidence:=private.application_message_report_evidence(report);
 if evidence->>'body'<>'Synthetic employer reply' then raise exception 'Restricted evidence mismatch';end if;
 if not exists(select 1 from public.application_message_report_events where report_id=report and decision='resolved') then raise exception 'Audit metadata unavailable';end if;
 begin perform body from public.application_messages;raise exception 'Moderator unrestricted message privilege';exception when insufficient_privilege then null;end;
 begin perform reason from public.application_message_reports;raise exception 'Moderator raw reason privilege';exception when insufficient_privilege then null;end;
 begin perform reporter_id from public.application_message_reports;raise exception 'Moderator reporter identity privilege';exception when insufficient_privilege then null;end;
 begin perform count(*) from private.application_message_reads;raise exception 'Moderator private read marker privilege';exception when insufficient_privilege then null;end;
 begin perform count(*) from private.application_message_requests;raise exception 'Moderator private request privilege';exception when insufficient_privilege then null;end;
 begin perform private.record_application_message('86000000-0000-4000-8000-000000000001','ffffffff-ffff-4fff-8fff-ffffffffffff','Forbidden');raise exception 'Moderator send privilege';exception when insufficient_privilege then null;end;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 if exists(select id from public.application_message_reports) then raise exception 'Non-admin sees moderation queue';end if;
 if exists(select id from public.application_message_report_events) then raise exception 'Non-admin sees moderation audit';end if;
 begin perform private.application_message_report_evidence(report);raise exception 'Non-admin reads evidence';exception when insufficient_privilege then null;end;
end $moderator_capability$;
reset role;
${communicationLocksReview}
set local role pkaa_communication_participant;
do $scoped_participant_lock$
declare app constant uuid:='86000000-0000-4000-8000-000000000001';
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 employer constant uuid:='10000000-0000-4000-8000-000000000003';
begin
 perform set_config('fixture.actor',candidate::text,true);
 if not exists(select 1 from private.communication_lock_application(app,'candidate') a where a.id=app and a.applicant_id=candidate and a.owner_id=employer) then raise exception 'Scoped candidate lock missing';end if;
 if not exists(select 1 from private.application_message_inbox_for_role('candidate',null,null,25) i where i.application_id=app) then raise exception 'Scoped participant inbox unavailable';end if;
 begin perform private.communication_lock_application(app,'employer');raise exception 'Wrong role lock allowed';exception when insufficient_privilege then null;end;
 begin insert into public.application_messages(application_id,body) values(app,'Direct server bypass');raise exception 'Direct server send accepted';exception when insufficient_privilege then null;end;
 if private.record_application_message(app,'ffffffff-ffff-4fff-8fff-ffffffffffff','Terminal send')->>'status' is distinct from 'denied' then raise exception 'Terminal message bypass';end if;
 perform set_config('fixture.actor',employer::text,true);
 if not exists(select 1 from private.communication_lock_application(app,'employer') a where a.owner_id=employer) then raise exception 'Scoped employer lock missing';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000004',true);
 begin perform private.communication_lock_application(app,'candidate');raise exception 'Unrelated application lock accepted';exception when insufficient_privilege then null;end;
end $scoped_participant_lock$;
reset role;
set local role pkaa_communication_moderator;
do $scoped_moderator_lock$
declare report uuid;
begin
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000001',true);
 select id into report from public.application_message_reports where status='resolved';
 if report is null or not exists(select 1 from private.communication_lock_report(report) r where r.id=report and r.status='resolved') then raise exception 'Scoped moderator lock missing';end if;
 perform set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
 begin perform private.communication_lock_report(report);raise exception 'Non-admin report lock allowed';exception when insufficient_privilege then null;end;
end $scoped_moderator_lock$;
reset role;
rollback;
select 'PASS recovered schema compiled; signup, authorization, role lifecycle, integrated audit, 500/501 export, audit and evidence pagination, integrity classification, activity windows, incident lifecycle, dashboard metrics and protected administrator relations and private storage metadata RLS and application lifecycle, recruitment outcomes, candidate accounts, moderation, public visibility, expiration/renewal and recruitment notification and participant messaging review checks' as result;
`);
