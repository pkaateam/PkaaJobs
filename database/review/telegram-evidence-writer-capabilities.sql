-- REVIEW ONLY. Requires both writer routines, issuer and account capabilities.
-- Separate non-login persistence owners; no runtime login, memberships,
-- callable definer wrappers, provider authentication or hosted activation.
create role pkaa_tg_provider_writer_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_confirmation_writer_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,auth,public to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;
grant execute on function auth.uid(),auth.jwt(),private.communication_lock_participant_session(uuid,text)
 to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;
-- Foundation visibility remains a separate real-RLS acceptance requirement.
grant select(user_id,role) on public.user_roles to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;

-- The invoker writers must see the verified actor's own role and session
-- under Foundation RLS. A missing policy silently hides the session, and
-- hides administrator membership; neither is acceptable. No broad policy,
-- provider ownership change, or RLS disablement is permitted.
do $foundation_guard$
declare r text;
begin
 if not exists(select 1 from pg_catalog.pg_class where oid='auth.sessions'::regclass and relrowsecurity)
 or not exists(select 1 from pg_catalog.pg_class where oid='public.user_roles'::regclass and relrowsecurity)
 then raise exception 'Writer Foundation row security prerequisite unavailable' using errcode='42501';end if;
 foreach r in array array['pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner'] loop
  if not has_schema_privilege(r,'auth','USAGE') or not has_schema_privilege(r,'private','USAGE') or not has_schema_privilege(r,'public','USAGE')
  or not has_function_privilege(r,'auth.uid()','EXECUTE') or not has_function_privilege(r,'auth.jwt()','EXECUTE')
  or not has_function_privilege(r,'private.communication_lock_participant_session(uuid,text)','EXECUTE')
  or not has_column_privilege(r,'auth.sessions','id','SELECT') or not has_column_privilege(r,'auth.sessions','user_id','SELECT')
  or not has_column_privilege(r,'auth.sessions','not_after','SELECT')
  or not has_column_privilege(r,'public.user_roles','user_id','SELECT') or not has_column_privilege(r,'public.user_roles','role','SELECT')
  or has_any_column_privilege(r,'auth.sessions','INSERT,UPDATE') or has_any_column_privilege(r,'public.user_roles','INSERT,UPDATE')
  or has_table_privilege(r,'auth.sessions','DELETE,TRUNCATE') or has_table_privilege(r,'public.user_roles','DELETE,TRUNCATE')
  then raise exception 'Writer Foundation scoped capability unavailable' using errcode='42501';end if;
 end loop;
end;
$foundation_guard$;
create policy tg_writer_foundation_roles_read on public.user_roles for select
 to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_writer_foundation_session_read on auth.sessions for select
 to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner
 using(user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');

grant insert(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at)
 on private.telegram_provider_reauth_events to pkaa_tg_provider_writer_owner;
create policy tg_provider_writer_insert on private.telegram_provider_reauth_events for insert to pkaa_tg_provider_writer_owner
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id'
 and consumed_at is null and revoked_at is null
 and recorded_at<=clock_timestamp() and reauthenticated_at<=recorded_at
 and reauthenticated_at>clock_timestamp()-interval '5 minutes');
grant insert(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at)
 on private.telegram_operation_confirmations to pkaa_tg_confirmation_writer_owner;
create policy tg_confirmation_writer_insert on private.telegram_operation_confirmations for insert to pkaa_tg_confirmation_writer_owner
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id'
 and consumed_at is null and revoked_at is null
 and confirmed_at<=clock_timestamp() and expires_at>clock_timestamp()
 and expires_at<=confirmed_at+interval '5 minutes');
grant execute on function private.telegram_record_provider_reauthentication(uuid,uuid,text,text,text,timestamptz)
 to pkaa_tg_provider_writer_owner;
grant execute on function private.telegram_record_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)
 to pkaa_tg_confirmation_writer_owner;
revoke pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner from current_user;
do $guard$
declare r text; other_role text; t text;
begin
 foreach r in array array['pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
  or has_schema_privilege(r,'private','CREATE') then raise exception 'Unsafe writer owner: %',r;end if;
  foreach other_role in array array['pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner','pkaa_tg_proof_issuer_owner','pkaa_telegram_proof_issuer','pkaa_tg_account_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator','anon','authenticated','service_role'] loop
   if r<>other_role and (pg_has_role(r,other_role,'MEMBER') or pg_has_role(other_role,r,'MEMBER')) then raise exception 'Writer membership exposed';end if;
  end loop;
  foreach t in array array['telegram_provider_reauth_events','telegram_operation_confirmations','telegram_reauthentication_proofs'] loop
   if has_any_column_privilege(r,'private.'||t,'SELECT,UPDATE') or has_table_privilege(r,'private.'||t,'DELETE,TRUNCATE') then raise exception 'Writer read or mutation access';end if;
  end loop;
  if has_any_column_privilege(r,'private.telegram_reauthentication_proofs','INSERT')
  or has_function_privilege(r,'private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)','EXECUTE')
  or has_function_privilege(r,'private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','EXECUTE') then raise exception 'Writer proof access';end if;
 end loop;
 if has_any_column_privilege('pkaa_tg_provider_writer_owner','private.telegram_operation_confirmations','INSERT')
 or has_any_column_privilege('pkaa_tg_confirmation_writer_owner','private.telegram_provider_reauth_events','INSERT')
 or has_function_privilege('pkaa_tg_provider_writer_owner','private.telegram_record_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)','EXECUTE')
 or has_function_privilege('pkaa_tg_confirmation_writer_owner','private.telegram_record_provider_reauthentication(uuid,uuid,text,text,text,timestamptz)','EXECUTE') then raise exception 'Writer capability overlap';end if;
end;
$guard$;
-- Stable provider and confirmation provenance, actual Foundation visibility,
-- and restricted acceptance must be verified before any runtime caller exists.
