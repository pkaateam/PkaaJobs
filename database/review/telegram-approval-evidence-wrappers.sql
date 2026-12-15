-- REVIEW ONLY. Requires telegram-approval-evidence-capabilities.sql.
-- Fixed internal definer entry points, separate NOLOGIN NOBYPASSRLS owners.
-- No runtime caller grants, login or hosted apply.
create function private.telegram_write_verified_approval(p_reference uuid,p_challenge uuid,p_session uuid,p_role text,p_operation text,p_digest text,p_issuer text,p_signature text,p_approved_at timestamptz,p_expires_at timestamptz)
 returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_record_verified_approval(p_reference,p_challenge,p_session,p_role,p_operation,p_digest,p_issuer,p_signature,p_approved_at,p_expires_at)
$fn$;
create function private.telegram_cancel_verified_approval(p_session uuid,p_role text,p_challenge uuid,p_reference uuid)
 returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_revoke_verified_approval(p_session,p_role,p_challenge,p_reference)
$fn$;
create function private.telegram_consume_verified_approval(p_challenge uuid,p_session uuid,p_role text,p_operation text,p_digest text,p_reference uuid,p_approved_at timestamptz)
 returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_confirm_verified_approval(p_challenge,p_session,p_role,p_operation,p_digest,p_reference,p_approved_at)
$fn$;
revoke all on function private.telegram_write_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz),
 private.telegram_cancel_verified_approval(uuid,text,uuid,uuid),
 private.telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,pkaa_telegram_account,pkaa_telegram_proof_issuer,pkaa_telegram_confirmation_challenge,pkaa_telegram_confirmation_receipt,pkaa_telegram_provider_evidence,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_tg_account_owner,pkaa_tg_proof_issuer_owner,pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner,pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner,pkaa_tg_confirmation_receipt_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
grant pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
alter function private.telegram_write_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz) owner to pkaa_tg_approval_record_owner;
alter function private.telegram_cancel_verified_approval(uuid,text,uuid,uuid) owner to pkaa_tg_approval_revoke_owner;
alter function private.telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz) owner to pkaa_tg_approval_consume_owner;
revoke create on schema private from pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
revoke pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner from current_user;
do $guard$
declare s text; o text; r text;
begin
 for s,o in select * from (values
 ('private.telegram_write_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz)','pkaa_tg_approval_record_owner'),
 ('private.telegram_cancel_verified_approval(uuid,text,uuid,uuid)','pkaa_tg_approval_revoke_owner'),
 ('private.telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)','pkaa_tg_approval_consume_owner')) as v(signature,owner_role)
 loop
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner
   where p.oid=to_regprocedure(s) and p.prosecdef and a.rolname=o and p.proconfig @> array['search_path=""']
   and not(a.rolcanlogin or a.rolinherit or a.rolsuper or a.rolbypassrls or a.rolcreatedb or a.rolcreaterole or a.rolreplication))
  then raise exception 'Unsafe approval wrapper ownership';end if;
  if has_schema_privilege(o,'private','CREATE') or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles a on a.oid=m.roleid or a.oid=m.member where a.rolname=o)
  then raise exception 'Approval wrapper owner retained privilege';end if;
  if exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
   where p.oid=to_regprocedure(s) and acl.privilege_type='EXECUTE' and acl.grantee<>p.proowner)
  then raise exception 'Approval wrapper unexpected execute ACL';end if;
  foreach r in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator','pkaa_telegram_account','pkaa_telegram_proof_issuer','pkaa_telegram_confirmation_challenge','pkaa_telegram_confirmation_receipt','pkaa_telegram_provider_evidence','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_tg_account_owner','pkaa_tg_proof_issuer_owner','pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner','pkaa_tg_challenge_prepare_owner','pkaa_tg_challenge_confirm_owner','pkaa_tg_confirmation_receipt_owner','pkaa_tg_approval_read_owner','pkaa_tg_approval_record_owner','pkaa_tg_approval_revoke_owner','pkaa_tg_approval_consume_owner']
  loop
   if r<>o and has_function_privilege(r,s,'EXECUTE') then raise exception 'Approval wrapper cross-capability execution';end if;
  end loop;
 end loop;
end;
$guard$;
-- Recording requires independent signature verification. Consumption checks
-- live revocation and signed expiry atomically, never via the legacy wrapper.
-- Separate caller capabilities and trusted ingestion remain mandatory gates.
