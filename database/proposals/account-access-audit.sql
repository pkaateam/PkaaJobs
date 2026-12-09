/*
-- Account access audit integration proposal. Append BEFORE final rollback of
-- account-access-gate.sql in an isolated test database. Not standalone and not
-- a migration. This file deliberately remains commented outside a test harness.
-- Events represent APPLICATION gate transitions, not proof of Auth revocation.
-- Notes are not exposed to the combined feed; reasons remain in private records.
alter table public.audit_evidence_register drop constraint audit_evidence_register_source_check,
  add constraint audit_evidence_register_source_check check (source in ('vacancy','company_review','company_revocation','account_role','account_access'));
alter table public.audit_evidence_register drop constraint audit_evidence_register_action_check,
  add constraint audit_evidence_register_action_check check (action in ('approved','rejected','returned','closed','reopened','expired','revoked','granted','suspended','restored'));

-- Only the columns needed for existing invoker audit RPCs are readable;
-- preserve the restricted reason field and no direct write grants.
grant select(request_id,target_user_id,actor_id,new_revision,action,occurred_at)
  on private.account_access_events to authenticated;
create policy account_access_event_admin_read on private.account_access_events for select to authenticated
  using ((select private.is_admin()) and (select private.account_access_allowed()));

create function private.capture_account_access_evidence() returns trigger
language plpgsql security definer set search_path='' as $capture$
begin
 insert into public.audit_evidence_register(source,event_id,action,event_at)
 values('account_access',new.request_id,new.action,new.occurred_at);
 return new;
end $capture$;
revoke all on function private.capture_account_access_evidence() from public, anon, authenticated, service_role;
create trigger account_access_evidence_capture after insert on private.account_access_events
 for each row execute function private.capture_account_access_evidence();
-- Existing audit register must preserve evidence after deletion of the source.
-- Trigger errors must abort the gate transaction, not silently drop evidence.

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='admin_audit_activity_summary' and pg_get_function_identity_arguments(p.oid)='' and md5(pg_get_functiondef(p.oid))='9042f50353644bf6ede8459f46c35da5') then raise exception 'Existing definition changed: admin_audit_activity_summary';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.admin_audit_activity_summary()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare result jsonb; snapshot_at timestamptz:=statement_timestamp();
begin
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 with sources(src) as (values ('vacancy'),('company_review'),('company_revocation'),('account_role'),('account_access')),
 counts as (
 select s.src,count(e.event_id) filter(where e.event_at>=snapshot_at-interval '24 hours') as last_24h,
 count(e.event_id) filter(where e.event_at>=snapshot_at-interval '7 days') as last_7d,
 count(e.event_id) as last_30d
 from sources s left join public.audit_evidence_register e on e.source=s.src and e.event_at>=snapshot_at-interval '30 days' and e.event_at<=snapshot_at
 group by s.src
 )
 select jsonb_build_object('as_of',snapshot_at,'sources',jsonb_object_agg(c.src,jsonb_build_object('last_24h',c.last_24h,'last_7d',c.last_7d,'last_30d',c.last_30d)),
 'total',jsonb_build_object('last_24h',sum(c.last_24h),'last_7d',sum(c.last_7d),'last_30d',sum(c.last_30d))) into result from counts c;
 return result;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='admin_audit_evidence_page' and pg_get_function_identity_arguments(p.oid)='p_source text, p_state text, p_event uuid, p_after_source text, p_after_id uuid' and md5(pg_get_functiondef(p.oid))='3180864b279cdf1100beafc3825d4184') then raise exception 'Existing definition changed: admin_audit_evidence_page';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.admin_audit_evidence_page(p_source text DEFAULT NULL::text, p_state text DEFAULT NULL::text, p_event uuid DEFAULT NULL::uuid, p_after_source text DEFAULT NULL::text, p_after_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, event_id uuid, integrity_state text, live_action text, retained_action text, live_at timestamp with time zone, retained_at timestamp with time zone, captured_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if (p_source is not null and p_source not in ('vacancy','company_review','company_revocation','account_role','account_access')) or (p_state is not null and p_state not in ('matched','missing','source_absent','mismatch')) or num_nonnulls(p_after_source,p_after_id) not in (0,2) or (p_after_source is not null and p_after_source not in ('vacancy','company_review','company_revocation','account_role','account_access')) then raise exception 'Invalid evidence filter or cursor' using errcode='22023';end if;
 return query with live as (
 select 'vacancy'::text as src,e.id as eid,e.action as act,e.created_at as at from public.job_review_events e where p_source is null or p_source='vacancy'
 union all select 'company_review',e.id,e.status,e.reviewed_at from public.employer_verifications e where e.status in ('approved','rejected') and e.reviewed_at is not null and (p_source is null or p_source='company_review')
 union all select 'company_revocation',e.id,e.action,e.created_at from public.company_verification_events e where p_source is null or p_source='company_revocation'
 union all select 'account_role',e.id,e.action,e.created_at from public.account_role_events e where p_source is null or p_source='account_role'
 union all select 'account_access',e.request_id,e.action,e.occurred_at from private.account_access_events e where p_source is null or p_source='account_access'
 ), retained as (
 select r.* from public.audit_evidence_register r where p_source is null or r.source=p_source
 ), compared as (
 select coalesce(l.src,r.source) as src,coalesce(l.eid,r.event_id) as eid,
 case when l.eid is null then 'source_absent' when r.event_id is null then 'missing' when l.act is distinct from r.action or l.at is distinct from r.event_at then 'mismatch' else 'matched' end as state,
 l.act as la,r.action as ra,l.at as lt,r.event_at as rt,r.captured_at as ct
 from live l full join retained r on r.source=l.src and r.event_id=l.eid
 )
 select c.src,c.eid,c.state,c.la,c.ra,c.lt,c.rt,c.ct from compared c
 where (p_state is null or c.state=p_state) and (p_event is null or c.eid=p_event)
 and (p_after_id is null or (c.src collate "C",c.eid)>(p_after_source collate "C",p_after_id))
 order by c.src collate "C",c.eid limit 26;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='admin_audit_integrity_health' and pg_get_function_identity_arguments(p.oid)='' and md5(pg_get_functiondef(p.oid))='fa6deec0a7932d9b753ad6e406784bf5') then raise exception 'Existing definition changed: admin_audit_integrity_health';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.admin_audit_integrity_health()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 with live as (
 select 'vacancy'::text as source,id as event_id,action,created_at as event_at from public.job_review_events
 union all select 'company_review',id,status,reviewed_at from public.employer_verifications where status in ('approved','rejected') and reviewed_at is not null
 union all select 'company_revocation',id,action,created_at from public.company_verification_events
 union all select 'account_role',id,action,created_at from public.account_role_events
 union all select 'account_access',request_id,action,occurred_at from private.account_access_events
 ), comparison as (
 select l.event_id as live_id,r.event_id as retained_id,l.action as live_action,r.action as retained_action,l.event_at as live_at,r.event_at as retained_at from live l full join public.audit_evidence_register r on r.source=l.source and r.event_id=l.event_id
 )
 select jsonb_build_object('as_of',statement_timestamp(),'live_events',count(live_id),'retained_events',count(retained_id),'missing_evidence',count(*) filter(where live_id is not null and retained_id is null),'retained_without_source',count(*) filter(where live_id is null and retained_id is not null),'metadata_mismatch',count(*) filter(where live_id is not null and retained_id is not null and (live_action is distinct from retained_action or live_at is distinct from retained_at))) into result from comparison;
 return result;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='admin_integrated_audit' and pg_get_function_identity_arguments(p.oid)='p_source text, p_action text, p_actor uuid, p_subject uuid, p_from timestamp with time zone, p_to timestamp with time zone, p_before_time timestamp with time zone, p_before_source text, p_before_id uuid' and md5(pg_get_functiondef(p.oid))='2218bc1ebb9134459270c841bed96898') then raise exception 'Existing definition changed: admin_integrated_audit';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.admin_integrated_audit(p_source text DEFAULT NULL::text, p_action text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid, p_subject uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_time timestamp with time zone DEFAULT NULL::timestamp with time zone, p_before_source text DEFAULT NULL::text, p_before_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(source text, event_id uuid, subject_id uuid, actor_id uuid, action text, detail text, notes text, event_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if (p_source is not null and p_source not in ('vacancy','company_review','company_revocation','account_role','account_access')) or (p_action is not null and p_action not in ('approved','rejected','returned','closed','reopened','expired','revoked','granted','suspended','restored')) or (p_from is not null and not pg_catalog.isfinite(p_from)) or (p_to is not null and not pg_catalog.isfinite(p_to)) or (p_from is not null and p_to is not null and p_from>=p_to) or (num_nonnulls(p_before_time,p_before_source,p_before_id) not in (0,3)) or (p_before_time is not null and (not pg_catalog.isfinite(p_before_time) or p_before_source not in ('vacancy','company_review','company_revocation','account_role','account_access'))) then raise exception 'Invalid audit filters or cursor' using errcode='22023';end if;
 return query
 with events as (
 select 'vacancy'::text as src,e.id as eid,e.job_id as sid,e.reviewer_id as aid,e.action as act,null::text as det,e.notes as memo,e.created_at as at from public.job_review_events e where p_source is null or p_source='vacancy'
 union all
 select 'company_review',e.id,e.company_id,e.reviewed_by,e.status,'Request: '||e.id::text,e.notes,e.reviewed_at from public.employer_verifications e where e.status in ('approved','rejected') and e.reviewed_at is not null and (p_source is null or p_source='company_review')
 union all
 select 'company_revocation',e.id,e.company_id,e.reviewer_id,e.action,'Closed vacancies: '||e.closed_vacancies::text,e.reason,e.created_at from public.company_verification_events e where p_source is null or p_source='company_revocation'
 union all
 select 'account_role',e.id,e.target_user_id,e.actor_id,e.action,e.role,e.reason,e.created_at from public.account_role_events e where p_source is null or p_source='account_role'
 union all select 'account_access',e.request_id,e.target_user_id,e.actor_id,e.action,'Application gate revision: '||e.new_revision::text,null::text,e.occurred_at from private.account_access_events e where p_source is null or p_source='account_access'
 )
 select e.src,e.eid,e.sid,e.aid,e.act,e.det,e.memo,e.at from events e
 where e.at is not null and pg_catalog.isfinite(e.at)
 and (p_action is null or e.act=p_action)
 and (p_actor is null or e.aid=p_actor)
 and (p_subject is null or e.sid=p_subject)
 and (p_from is null or e.at>=p_from) and (p_to is null or e.at<p_to)
 and (p_before_time is null or (e.at,e.src collate "C",e.eid)<(p_before_time,p_before_source collate "C",p_before_id))
 order by e.at desc,e.src collate "C" desc,e.eid desc limit 26;
end $function$;

do $guard$
begin
 if not exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='admin_integrated_audit_export' and pg_get_function_identity_arguments(p.oid)='p_source text, p_action text, p_actor uuid, p_subject uuid, p_from timestamp with time zone, p_to timestamp with time zone' and md5(pg_get_functiondef(p.oid))='a75ca60995a8dae091c46f1c412d2f00') then raise exception 'Existing definition changed: admin_integrated_audit_export';end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.admin_integrated_audit_export(p_source text DEFAULT NULL::text, p_action text DEFAULT NULL::text, p_actor uuid DEFAULT NULL::uuid, p_subject uuid DEFAULT NULL::uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare payload jsonb; n integer; snapshot_at timestamptz:=statement_timestamp();
begin
 if auth.uid() is null or not coalesce((select private.is_admin()),false) then raise exception 'Administrator required' using errcode='42501';end if;
 if (p_source is not null and p_source not in ('vacancy','company_review','company_revocation','account_role','account_access')) or (p_action is not null and p_action not in ('approved','rejected','returned','closed','reopened','expired','revoked','granted','suspended','restored')) or (p_from is not null and not pg_catalog.isfinite(p_from)) or (p_to is not null and not pg_catalog.isfinite(p_to)) or (p_from is not null and p_to is not null and p_from>=p_to) then raise exception 'Invalid audit filters' using errcode='22023';end if;
 with events as (
 select 'vacancy'::text as source,e.id as event_id,e.job_id as subject_id,e.reviewer_id as actor_id,e.action,null::text as detail,e.notes,e.created_at as event_at from public.job_review_events e where p_source is null or p_source='vacancy'
 union all
 select 'company_review',e.id,e.company_id,e.reviewed_by,e.status,'Request: '||e.id::text,e.notes,e.reviewed_at from public.employer_verifications e where e.status in ('approved','rejected') and e.reviewed_at is not null and (p_source is null or p_source='company_review')
 union all
 select 'company_revocation',e.id,e.company_id,e.reviewer_id,e.action,'Closed vacancies: '||e.closed_vacancies::text,e.reason,e.created_at from public.company_verification_events e where p_source is null or p_source='company_revocation'
 union all
 select 'account_role',e.id,e.target_user_id,e.actor_id,e.action,e.role,e.reason,e.created_at from public.account_role_events e where p_source is null or p_source='account_role'
 union all select 'account_access',e.request_id,e.target_user_id,e.actor_id,e.action,'Application gate revision: '||e.new_revision::text,null::text,e.occurred_at from private.account_access_events e where p_source is null or p_source='account_access'
 ), bounded as (
 select e.* from events e where e.event_at is not null and pg_catalog.isfinite(e.event_at)
 and (p_action is null or e.action=p_action) and (p_actor is null or e.actor_id=p_actor) and (p_subject is null or e.subject_id=p_subject)
 and (p_from is null or e.event_at>=p_from) and (p_to is null or e.event_at<p_to)
 order by e.event_at desc,e.source collate "C" desc,e.event_id desc limit 501
 )
 select count(*)::integer,coalesce(jsonb_agg(to_jsonb(b) order by b.event_at desc,b.source collate "C" desc,b.event_id desc),'[]'::jsonb) into n,payload from bounded b;
 if n>500 then return jsonb_build_object('as_of',snapshot_at,'status','record_limit','rows','[]'::jsonb);end if;
 if octet_length(payload::text)>8388608 then return jsonb_build_object('as_of',snapshot_at,'status','size_limit','rows','[]'::jsonb);end if;
 return jsonb_build_object('as_of',snapshot_at,'status','complete','rows',payload);
end $function$;

-- Required: populate isolated fixtures; verify evidence capture, source removal,
-- filters, export limits, role denial, source label and activity totals.
-- Coordinate frontend five-source validators before enabling; never display
-- these events as provider-wide revocation completion.
*/
