-- PkaaJobs administrator release acceptance: catalog and no-identity denial.
-- Run as database owner in the Foundation SQL editor; no user claims or fixture data.
-- This transaction performs no data or schema changes. It is NOT a populated
-- admin/candidate/employer or live HTTP/browser acceptance test.
begin;
do $$
declare t text; f record; n integer;
begin
 foreach t in array array['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents','employer_verifications'] loop
   if not exists(select 1 from pg_class c join pg_namespace s on s.oid=c.relnamespace where s.nspname='public' and c.relname=t and c.relrowsecurity) then raise exception 'Missing RLS: %',t;end if;
   if has_table_privilege('anon','public.'||t,'SELECT') or has_table_privilege('anon','public.'||t,'INSERT') or has_table_privilege('anon','public.'||t,'UPDATE') or has_table_privilege('anon','public.'||t,'DELETE') then raise exception 'Anonymous table access: %',t;end if;
   if not has_table_privilege('authenticated','public.'||t,'SELECT') or has_table_privilege('authenticated','public.'||t,'UPDATE') or has_table_privilege('authenticated','public.'||t,'DELETE') or (t<>'employer_verifications' and has_table_privilege('authenticated','public.'||t,'INSERT')) then raise exception 'Unexpected authenticated grants: %',t;end if;
 end loop;
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname=any(array['admin_audit_activity_summary','admin_audit_evidence_page','admin_audit_integrity_health','admin_change_ordinary_account_role','admin_control_overview','admin_create_security_incident_once','admin_integrated_audit','admin_integrated_audit_export','admin_manage_security_incident','admin_security_incident_summary','admin_vacancy_health']);
 if n<>11 then raise exception 'Expected 11 RPC signatures; found %',n;end if;
 for f in select p.oid,p.proname,p.prosecdef,p.proconfig from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname like 'admin\_%' escape '\' loop
   if f.prosecdef or has_function_privilege('anon',f.oid,'EXECUTE') or not has_function_privilege('authenticated',f.oid,'EXECUTE') or not coalesce(f.proconfig @> array['search_path=""'],false) then raise exception 'Unsafe administrator RPC: %',f.proname;end if;
 end loop;
end $$;
set local role authenticated;
do $$
declare statement text; n integer:=0;
begin
 if auth.uid() is not null then raise exception 'Run without authenticated user claims';end if;
 foreach statement in array array[
 'select public.admin_audit_activity_summary()',
 'select * from public.admin_audit_evidence_page()',
 'select public.admin_audit_integrity_health()',
 'select public.admin_change_ordinary_account_role(null,null,null,null,null)',
 'select public.admin_control_overview()',
 'select public.admin_create_security_incident_once(null,null,null,null,null)',
 'select * from public.admin_integrated_audit()',
 'select public.admin_integrated_audit_export()',
 'select public.admin_manage_security_incident(null,null,null,null,null,null)',
 'select public.admin_security_incident_summary()',
 'select public.admin_vacancy_health()'
 ] loop
   begin execute statement;raise exception 'Unauthenticated call accepted: %',statement;
   exception when insufficient_privilege then n:=n+1;end;
 end loop;
 if n<>11 then raise exception 'Unexpected denial count %',n;end if;
end $$;
rollback;
