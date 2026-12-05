-- REVIEW ONLY. Requires telegram-evidence-writer-capabilities.sql.
-- No runtime execution grants, login memberships or hosted deployment.
-- Separate definer owners preserve forced RLS and insert-only access.
create function private.telegram_write_provider_evidence(
 p_event_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,p_reauthenticated_at timestamptz
) returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_record_provider_reauthentication(p_event_id,p_session_id,p_role,p_operation,p_digest,p_reauthenticated_at)
$fn$;
create function private.telegram_write_operation_confirmation(
 p_confirmation_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,p_confirmed_at timestamptz,p_expires_at timestamptz
) returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_record_operation_confirmation(p_confirmation_id,p_session_id,p_role,p_operation,p_digest,p_confirmed_at,p_expires_at)
$fn$;
revoke all on function private.telegram_write_provider_evidence(uuid,uuid,text,text,text,timestamptz),
 private.telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_proof_issuer,
 pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,
 pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_communication_participant,pkaa_communication_moderator,
 pkaa_tg_account_owner,pkaa_tg_proof_issuer_owner,pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;
grant pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;
alter function private.telegram_write_provider_evidence(uuid,uuid,text,text,text,timestamptz)
 owner to pkaa_tg_provider_writer_owner;
alter function private.telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)
 owner to pkaa_tg_confirmation_writer_owner;
revoke create on schema private from pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner;
revoke pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner from current_user;
do $guard$
declare s text; o text; r text;
begin
 for s,o in select * from (values
 ('private.telegram_write_provider_evidence(uuid,uuid,text,text,text,timestamptz)','pkaa_tg_provider_writer_owner'),
 ('private.telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)','pkaa_tg_confirmation_writer_owner')) as v(signature,owner_role)
 loop
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner
   where p.oid=to_regprocedure(s) and p.prosecdef and a.rolname=o and p.proconfig @> array['search_path=""']
   and not(a.rolcanlogin or a.rolsuper or a.rolbypassrls or a.rolinherit or a.rolcreaterole or a.rolcreatedb or a.rolreplication))
  then raise exception 'Unsafe writer wrapper ownership: %',s;end if;
  if has_schema_privilege(o,'private','CREATE') then raise exception 'Writer retained schema CREATE';end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper)
   and pg_has_role(current_user,o,'SET') then raise exception 'Writer retained installer SET';end if;
  foreach r in array array['anon','authenticated','service_role','pkaa_telegram_account','pkaa_telegram_proof_issuer',
  'pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai',
  'pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator',
  'pkaa_tg_account_owner','pkaa_tg_proof_issuer_owner','pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner'] loop
   if r<>o and (has_function_privilege(r,s,'EXECUTE') or pg_has_role(r,o,'MEMBER') or pg_has_role(o,r,'MEMBER'))
    then raise exception 'Unexpected writer wrapper access: %',r;end if;
  end loop;
 end loop;
end;
$guard$;
-- Provider provenance and actual explicit confirmation must be established by
-- independent trusted adapters. These wrappers do not establish either.
-- No runtime grants before exact-revision restricted and real-session tests.
