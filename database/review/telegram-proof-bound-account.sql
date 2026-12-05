-- REVIEW ONLY. Requires telegram-account-transactions.sql,
-- telegram-reauthentication-proofs.sql and telegram-operation-digest.sql.
-- No grants or activation. Verified JWT context and signed Telegram identity
-- must come from trusted server adapters. Do not expose the legacy primitives.
-- A valid proof is consumed even if a subsequent business conflict returns false.
-- Unexpected SQL errors roll back the mutation and proof consumption together.
create function private.telegram_link_account_with_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); digest text;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'link',p_telegram_id,p_replay_key,p_auth_date);
 if not coalesce(private.telegram_consume_reauthentication_proof(p_proof_id,p_session_id,p_role,'link',digest),false) then return false;end if;
 return coalesce(private.telegram_link_account(p_session_id,p_role,p_telegram_id,p_replay_key,p_auth_date),false);
end;
$fn$;
create function private.telegram_unlink_account_with_proof(p_proof_id uuid,p_session_id uuid,p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); digest text;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'unlink');
 if not coalesce(private.telegram_consume_reauthentication_proof(p_proof_id,p_session_id,p_role,'unlink',digest),false) then return false;end if;
 return coalesce(private.telegram_unlink_account(p_session_id,p_role),false);
end;
$fn$;
create function private.telegram_set_preferences_with_proof(p_proof_id uuid,p_session_id uuid,p_role text,p_enabled boolean,p_locale text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); digest text;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'preferences',null,null,null,p_enabled,p_locale);
 if not coalesce(private.telegram_consume_reauthentication_proof(p_proof_id,p_session_id,p_role,'preferences',digest),false) then return false;end if;
 return coalesce(private.telegram_set_notification_preferences(p_session_id,p_role,p_enabled,p_locale),false);
end;
$fn$;
revoke all on function private.telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_account_with_proof(uuid,uuid,text),
 private.telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role;
-- Future restricted execution owner must have only scoped capabilities,
-- and callers must never have access to raw proof consumption or legacy writes.
-- Real session, forced RLS, concurrent consumption/revocation and rollback
-- acceptance are mandatory before granting any execution permission.
