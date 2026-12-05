-- REVIEW ONLY. Requires Telegram digest, proof and account transaction routines.
-- No public RPC, issuer, grant, policy, hosted migration or runtime activation.
-- Trusted server must verify provider authentication and Telegram signatures.
-- A valid proof is spent on a business denial (including association conflict);
-- an exception aborts the enclosing transaction and rolls back proof consumption.
-- All three wrappers derive the actor from the trusted session, never from input.
create function private.telegram_link_account_with_proof(p_proof_id uuid,p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); digest text;
begin
 if actor is null or p_proof_id is null then return false;end if;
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
 if actor is null or p_proof_id is null then return false;end if;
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
 if actor is null or p_proof_id is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'preferences',null,null,null,p_enabled,p_locale);
 if not coalesce(private.telegram_consume_reauthentication_proof(p_proof_id,p_session_id,p_role,'preferences',digest),false) then return false;end if;
 return coalesce(private.telegram_set_notification_preferences(p_session_id,p_role,p_enabled,p_locale),false);
end;
$fn$;
revoke all on function private.telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_account_with_proof(uuid,uuid,text),
 private.telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- No exception swallowing: a database mutation error must roll back the proof.
-- Existing raw mutation and proof-consumption routines must remain inaccessible
-- to callers. The future restricted executor and issuance provenance require
-- independent review, rollback tests, and exact-revision CI before activation.
