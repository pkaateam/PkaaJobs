-- REVIEW ONLY. Read-only historical confirmation receipt. No grants or runtime route.
-- Requires telegram-confirmation-challenges.sql and live participant session locks.
-- Absence, expiry, or an unconsumed challenge never authorizes retry.
create function private.telegram_confirmation_receipt(
 p_session_id uuid,p_role text,p_challenge_id uuid
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); observed boolean;
begin
 if actor is null or p_session_id is null or p_challenge_id is null
 or p_role is null or p_role not in ('candidate','employer')
 then return jsonb_build_object('status','unavailable');end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin')
 or not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor
 and (s.not_after is null or s.not_after>clock_timestamp()))
 then return jsonb_build_object('status','unavailable');end if;
 select exists(
  select 1 from private.telegram_confirmation_challenges ch
  join private.telegram_operation_confirmations cf on cf.confirmation_id=ch.challenge_id
  and cf.user_id=ch.user_id and cf.session_id=ch.session_id
  and cf.participant_role=ch.participant_role and cf.operation=ch.operation
  and cf.operation_digest=ch.operation_digest
  where ch.challenge_id=p_challenge_id and ch.user_id=actor
  and ch.session_id=p_session_id and ch.participant_role=p_role
  and ch.consumed_at is not null and ch.approval_reference is not null
  and ch.revoked_at is null
 ) into observed;
 -- Historical evidence only, including expired or subsequently consumed proofs.
 -- No sensitive arguments, event IDs, approval reference, or proof are returned.
 return jsonb_build_object('status',case when observed then 'confirmation-recorded' else 'unconfirmed' end,
 'challengeId',p_challenge_id,'historicalOnly',true,'retryAuthorized',false,'accountChangeConfirmed',false);
end;
$fn$;
revoke all on function private.telegram_confirmation_receipt(uuid,text,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,
 pkaa_telegram_account,pkaa_telegram_proof_issuer,pkaa_telegram_confirmation_challenge,
 pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner,pkaa_tg_provider_writer_owner,
 pkaa_tg_confirmation_writer_owner,pkaa_tg_account_owner,pkaa_tg_proof_issuer_owner;
-- Bound to the original live session. Preparation uncertainty has no
-- server-bound challenge ID and remains blocked until an attempt ledger exists.
-- Dedicated read-only capability and trusted transport are separate gates.
