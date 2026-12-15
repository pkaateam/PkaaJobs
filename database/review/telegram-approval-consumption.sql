-- REVIEW ONLY. Requires telegram-approval-evidence.sql and the isolated
-- operation confirmation writer wrapper. No caller grants or live migration.
-- The evidence ledger is populated only by a trusted signature verifier.
create function private.telegram_confirm_verified_approval(
 p_challenge uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_reference uuid,p_approved_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); ch private.telegram_confirmation_challenges%rowtype;
 ev private.telegram_approval_evidence%rowtype; stamp timestamptz; expiry timestamptz;
begin
 if actor is null or p_challenge is null or p_session is null or p_reference is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_approved_at is null or not pg_catalog.isfinite(p_approved_at)
 then return jsonb_build_object('status','denied');end if;
 -- Use the identical lock order as recording and revocation.
 perform private.communication_lock_participant_session(p_session,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin')
 then return jsonb_build_object('status','denied');end if;
 select * into ch from private.telegram_confirmation_challenges c
 where c.challenge_id=p_challenge and c.user_id=actor and c.session_id=p_session
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found or ch.consumed_at is not null or ch.revoked_at is not null
 then return jsonb_build_object('status','denied');end if;
 select * into ev from private.telegram_approval_evidence e
 where e.approval_reference=p_reference and e.challenge_id=p_challenge
 and e.user_id=actor and e.session_id=p_session and e.participant_role=p_role
 and e.operation=p_operation and e.operation_digest=p_digest and e.approved_at=p_approved_at for update;
 if not found or ev.consumed_at is not null or ev.revoked_at is not null
 then return jsonb_build_object('status','denied');end if;
 stamp:=pg_catalog.clock_timestamp();
 select least(ch.expires_at,ev.expires_at,ev.approved_at+interval '5 minutes',s.not_after)
 into expiry from auth.sessions s where s.id=p_session and s.user_id=actor;
 if not found or expiry<=stamp or ev.approved_at<ch.issued_at or ev.approved_at>stamp
 or ev.recorded_at>stamp then return jsonb_build_object('status','denied');end if;
 -- Evidence, challenge and confirmation either all commit or all roll back.
 -- Never use the legacy confirmation path that omits signed evidence expiry.
 begin
  update private.telegram_approval_evidence set consumed_at=stamp
  where approval_reference=p_reference and consumed_at is null and revoked_at is null;
  if not found then raise exception 'Evidence unavailable' using errcode='PZ083';end if;
  update private.telegram_confirmation_challenges set consumed_at=stamp,approval_reference=p_reference
  where challenge_id=p_challenge and consumed_at is null and revoked_at is null;
  if not found then raise exception 'Challenge unavailable' using errcode='PZ083';end if;
  if not private.telegram_write_operation_confirmation(p_challenge,p_session,p_role,p_operation,p_digest,ev.approved_at,expiry)
  then raise exception 'Confirmation unavailable' using errcode='PZ083';end if;
  stamp:=pg_catalog.clock_timestamp();
  if stamp>=expiry or stamp<ev.recorded_at
  or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=actor
   and (s.not_after is null or s.not_after>=expiry))
  then raise exception 'Evidence freshness elapsed' using errcode='PZ083';end if;
 exception when unique_violation or sqlstate 'PZ083' then
  return jsonb_build_object('status','denied');
 end;
 return jsonb_build_object('status','confirmed','challengeId',p_challenge,'confirmationId',p_challenge,
 'expiresAt',floor(extract(epoch from expiry)*1000)::bigint);
end;
$fn$;
revoke all on function private.telegram_confirm_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- Dedicated restricted capability and closed wrapper required. The old
-- confirmation wrapper must never be used for evidence-bound activation.
-- The authority revocation feed and signature-verified ingestion remain
-- separate mandatory gates. No account mutation or proof issuance here.
