-- Account suspension coverage inventory: read-only release gate, not suspension enforcement.
-- Fail on surface drift; review each newly exposed table or function before updating.
begin read only;
do $$
declare actual text[]; expected text[];
begin
 expected:=array['public.account_role_events','public.advertisements','public.application_documents','public.application_status_history','public.applications','public.audit_evidence_register','public.candidate_career_preferences','public.companies','public.company_verification_events','public.devices','public.employer_verifications','public.enquiries','public.job_duplicates','public.job_imports','public.job_review_events','public.jobs','public.notification_preferences','public.notifications','public.pk_drafts','public.profiles','public.saved_jobs','public.security_incident_events','public.security_incidents','public.sponsor_payments','public.user_roles','storage.objects'];
 select array_agg(n.nspname||'.'||c.relname order by n.nspname,c.relname) into actual
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where (n.nspname='public' or (n.nspname='storage' and c.relname='objects'))
 and c.relkind in ('r','p','v','m') and has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE');
 if actual is distinct from expected then raise exception 'Suspension relation coverage changed: %',actual;end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname||'.'||c.relname=any(expected) and not c.relrowsecurity) then raise exception 'Expected RLS missing';end if;
 expected:=array['admin_audit_activity_summary','admin_audit_evidence_page','admin_audit_integrity_health','admin_change_ordinary_account_role','admin_control_overview','admin_create_security_incident_once','admin_integrated_audit','admin_integrated_audit_export','admin_manage_security_incident','admin_security_incident_summary','admin_vacancy_health','audit_my_unlinked_application_cvs','guard_review_fields','my_candidate_dashboard','my_employer_dashboard','my_employer_recruitment_activity','my_employer_recruitment_conversion','my_recent_career_matches','renew_expired_vacancy','resubmit_closed_vacancy','review_employer_verification','review_pending_vacancy','revoke_company_verification','set_application_company','set_my_saved_job','submit_application_with_cv','submit_application_with_cv_verified'];
 select array_agg(p.proname::text order by p.proname,pg_get_function_identity_arguments(p.oid)) into actual
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and has_function_privilege('authenticated',p.oid,'EXECUTE')
 and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e');
 if actual is distinct from expected then raise exception 'Suspension function coverage changed: %',actual;end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any(expected) and p.prosecdef) then raise exception 'Review privileged function bypass';end if;
 -- Private SECURITY DEFINER functions require separate review because they bypass RLS.
 expected:=array['change_ordinary_account_role','create_security_incident_once','has_own_application_for_job','is_admin','manage_security_incident','owns_company','renew_expired_vacancy_atomic','resubmit_closed_vacancy_atomic','review_employer_verification_atomic','review_pending_vacancy_atomic','revoke_company_verification_atomic'];
 select array_agg(p.proname::text order by p.proname,pg_get_function_identity_arguments(p.oid)) into actual
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='private' and p.prosecdef and has_function_privilege('authenticated',p.oid,'EXECUTE');
 if actual is distinct from expected then raise exception 'Private definer suspension coverage changed: %',actual;end if;
end $$;
select 'PASS: suspension coverage inventory only; enforcement unimplemented' as result;
rollback;
