-- REVIEW ONLY. Requires telegram-proof-issuer-capability.sql and all prerequisites.
-- This boundary is installed WITHOUT a runtime caller grant or login membership.
-- The non-login, non-bypass-RLS owner executes only the restricted issuance routine.
-- Foundation role/session visibility and trusted evidence provenance must pass
-- independent acceptance before a separate reviewed grant can be considered.
create function private.telegram_issue_account_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_event_id uuid,p_confirmation_id uuid
) returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_issue_reauthentication_proof(
  p_proof_id,p_session_id,p_role,p_operation,p_digest,p_event_id,p_confirmation_id)
$fn$;
revoke all on function private.telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_telegram_proof_issuer,pkaa_telegram_account,
 pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,
 pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_communication_participant,
 pkaa_communication_moderator,pkaa_tg_account_owner;
-- PostgreSQL 16+ ownership transfer requires temporary installer SET and
-- owner CREATE. Revoke both before checking the resulting privilege boundary.
grant pkaa_tg_proof_issuer_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_proof_issuer_owner;
alter function private.telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)
 owner to pkaa_tg_proof_issuer_owner;
revoke create on schema private from pkaa_tg_proof_issuer_owner;
revoke pkaa_tg_proof_issuer_owner from current_user;
do $guard$
declare r text; signature text:='private.telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)';
begin
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles o on o.oid=p.proowner
  where p.oid=to_regprocedure(signature) and p.prosecdef and o.rolname='pkaa_tg_proof_issuer_owner'
  and p.proconfig @> array['search_path=""']
  and not(o.rolcanlogin or o.rolsuper or o.rolbypassrls or o.rolinherit or o.rolcreaterole or o.rolcreatedb or o.rolreplication))
 then raise exception 'Unsafe proof issuer wrapper ownership';end if;
 if has_schema_privilege('pkaa_tg_proof_issuer_owner','private','CREATE') then
  raise exception 'Issuer temporary CREATE retained';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper)
 and pg_has_role(current_user,'pkaa_tg_proof_issuer_owner','SET') then
  raise exception 'Issuer temporary installer SET retained';end if;
 foreach r in array array['anon','authenticated','service_role','pkaa_telegram_proof_issuer','pkaa_telegram_account',
 'pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai',
 'pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant',
 'pkaa_communication_moderator','pkaa_tg_account_owner'] loop
  if has_function_privilege(r,signature,'EXECUTE') then raise exception 'Issuer wrapper activated prematurely: %',r;end if;
  if pg_has_role(r,'pkaa_tg_proof_issuer_owner','MEMBER') or pg_has_role('pkaa_tg_proof_issuer_owner',r,'MEMBER')
  then raise exception 'Unexpected issuer owner membership: %',r;end if;
 end loop;
end;
$guard$;
-- Do not grant EXECUTE or switch the server adapter to this entry point until
-- exact-revision restricted acceptance and provider provenance are complete.
