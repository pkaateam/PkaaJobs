-- REVIEW ONLY. Requires telegram-confirmation-challenge-capabilities.sql.
-- No runtime grants, login membership or hosted deployment.
-- Separate definer owners isolate preparation from approval consumption.
create function private.telegram_prepare_account_confirmation(
 p_challenge_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_issued_at timestamptz,p_expires_at timestamptz
) returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_create_confirmation_challenge(p_challenge_id,p_session_id,p_role,p_operation,p_digest,p_issued_at,p_expires_at)
$fn$;
create function private.telegram_consume_account_confirmation(
 p_challenge_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_approval_reference uuid,p_approved_at timestamptz
) returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_confirm_operation_challenge(p_challenge_id,p_session_id,p_role,p_operation,p_digest,p_approval_reference,p_approved_at)
$fn$;
revoke all on function private.telegram_prepare_account_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz),
 private.telegram_consume_account_confirmation(uuid,uuid,text,text,text,uuid,timestamptz)
 from public,anon,authenticated,service_role,pkaa_telegram_confirmation_challenge,pkaa_telegram_account,pkaa_telegram_proof_issuer,
 pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,
 pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_communication_participant,pkaa_communication_moderator,
 pkaa_tg_account_owner,pkaa_tg_proof_issuer_owner,pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner,
 pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
grant pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
alter function private.telegram_prepare_account_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)
 owner to pkaa_tg_challenge_prepare_owner;
alter function private.telegram_consume_account_confirmation(uuid,uuid,text,text,text,uuid,timestamptz)
 owner to pkaa_tg_challenge_confirm_owner;
revoke create on schema private from pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
revoke pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner from current_user;
do $guard$
declare s text; o text; r text;
begin
 for s,o in select * from (values
 ('private.telegram_prepare_account_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)','pkaa_tg_challenge_prepare_owner'),
 ('private.telegram_consume_account_confirmation(uuid,uuid,text,text,text,uuid,timestamptz)','pkaa_tg_challenge_confirm_owner')) as v(signature,owner_role)
 loop
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner
   where p.oid=to_regprocedure(s) and p.prosecdef and a.rolname=o and p.proconfig @> array['search_path=""']
   and not(a.rolcanlogin or a.rolsuper or a.rolbypassrls or a.rolinherit or a.rolcreaterole or a.rolcreatedb or a.rolreplication))
  then raise exception 'Unsafe challenge wrapper ownership: %',s;end if;
  if has_schema_privilege(o,'private','CREATE') then raise exception 'Challenge owner retained schema CREATE';end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper)
   and pg_has_role(current_user,o,'SET') then raise exception 'Challenge owner retained installer SET';end if;
  foreach r in array array['anon','authenticated','service_role','pkaa_telegram_confirmation_challenge','pkaa_telegram_account','pkaa_telegram_proof_issuer',
  'pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai',
  'pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator',
  'pkaa_tg_account_owner','pkaa_tg_proof_issuer_owner','pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner',
  'pkaa_tg_challenge_prepare_owner','pkaa_tg_challenge_confirm_owner'] loop
   if r<>o and (has_function_privilege(r,s,'EXECUTE') or pg_has_role(r,o,'MEMBER') or pg_has_role(o,r,'MEMBER'))
    then raise exception 'Unexpected challenge wrapper access: %',r;end if;
  end loop;
 end loop;
end;
$guard$;
-- Explicit approval provenance and trusted session binding must be independently
-- verified before any runtime caller can be granted access.
