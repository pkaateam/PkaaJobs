-- REVIEW ONLY. Requires provider evidence, operation confirmations, consumed
-- signed approval evidence and downstream authority revocation ledger.
-- No runtime grants, legacy fallback or live migration.
create table private.telegram_evidence_bound_proof_provenance(
 proof_id uuid primary key references private.telegram_reauthentication_proofs(proof_id) on delete cascade,
 challenge_id uuid not null unique references private.telegram_confirmation_challenges(challenge_id) on delete cascade,
 approval_reference uuid not null unique references private.telegram_approval_evidence(approval_reference) on delete cascade,
 provider_event_id uuid not null unique references private.telegram_provider_reauth_events(event_id) on delete cascade,
 recorded_at timestamptz not null check(pg_catalog.isfinite(recorded_at))
);
alter table private.telegram_evidence_bound_proof_provenance enable row level security;
alter table private.telegram_evidence_bound_proof_provenance force row level security;
revoke all on private.telegram_evidence_bound_proof_provenance from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
create function private.telegram_issue_evidence_bound_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,p_event_id uuid,p_confirmation_id uuid
) returns jsonb language plpgsql volatile security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); ch private.telegram_confirmation_challenges%rowtype;
 ev private.telegram_provider_reauth_events%rowtype; cf private.telegram_operation_confirmations%rowtype;
 ae private.telegram_approval_evidence%rowtype; stamp timestamptz; expiry timestamptz; session_expiry timestamptz;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_event_id is null or p_confirmation_id is null
 or p_role is null or p_role not in ('candidate','employer') or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or current_setting('transaction_isolation')<>'read committed'
 then return jsonb_build_object('status','denied');end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin')
 then return jsonb_build_object('status','denied');end if;
 -- Shared order: participant session, challenge, provider evidence,
 -- confirmation. Authority revocation locks the same challenge first.
 select * into ch from private.telegram_confirmation_challenges c
 where c.challenge_id=p_confirmation_id and c.user_id=actor and c.session_id=p_session_id
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found or ch.consumed_at is null or ch.revoked_at is not null or ch.approval_reference is null
 then return jsonb_build_object('status','denied');end if;
 -- Separate statement after the lock sees a committed downstream revocation.
 if exists(select 1 from private.telegram_authority_downstream_revocations v where v.challenge_id=ch.challenge_id)
 or exists(select 1 from private.telegram_authority_revocations v where v.challenge_id=ch.challenge_id)
 then return jsonb_build_object('status','denied');end if;
 select * into ae from private.telegram_approval_evidence a
 where a.approval_reference=ch.approval_reference and a.challenge_id=ch.challenge_id
 and a.user_id=actor and a.session_id=p_session_id and a.participant_role=p_role
 and a.operation=p_operation and a.operation_digest=p_digest and a.consumed_at=ch.consumed_at and a.revoked_at is null;
 if not found then return jsonb_build_object('status','denied');end if;
 select * into ev from private.telegram_provider_reauth_events e
 where e.event_id=p_event_id and e.user_id=actor and e.session_id=p_session_id
 and e.participant_role=p_role and e.operation=p_operation and e.operation_digest=p_digest for update;
 if not found then return jsonb_build_object('status','denied');end if;
 select * into cf from private.telegram_operation_confirmations c
 where c.confirmation_id=p_confirmation_id and c.user_id=actor and c.session_id=p_session_id
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found then return jsonb_build_object('status','denied');end if;
 stamp:=pg_catalog.clock_timestamp();
 select s.not_after into session_expiry from auth.sessions s where s.id=p_session_id and s.user_id=actor;
 if not found then return jsonb_build_object('status','denied');end if;
 expiry:=least(ev.reauthenticated_at+interval '5 minutes',cf.expires_at,ch.expires_at,ae.expires_at,session_expiry);
 if ev.consumed_at is not null or ev.revoked_at is not null or cf.consumed_at is not null or cf.revoked_at is not null
 or ev.recorded_at>stamp or ev.reauthenticated_at>stamp or cf.confirmed_at<>ae.approved_at
 or cf.confirmed_at>stamp or ch.consumed_at>stamp or ae.recorded_at>stamp or expiry<=stamp
 then return jsonb_build_object('status','denied');end if;
 begin
  insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
  values(p_proof_id,actor,p_session_id,p_role,p_operation,p_digest,ev.reauthenticated_at,stamp,expiry);
  insert into private.telegram_evidence_bound_proof_provenance(proof_id,challenge_id,approval_reference,provider_event_id,recorded_at)
  values(p_proof_id,ch.challenge_id,ae.approval_reference,p_event_id,stamp);
  update private.telegram_provider_reauth_events set consumed_at=stamp where event_id=p_event_id and consumed_at is null and revoked_at is null;
  if not found then raise exception 'Provider evidence unavailable' using errcode='PZ085';end if;
  update private.telegram_operation_confirmations set consumed_at=stamp where confirmation_id=p_confirmation_id and consumed_at is null and revoked_at is null;
  if not found then raise exception 'Confirmation unavailable' using errcode='PZ085';end if;
  if pg_catalog.clock_timestamp()>=expiry then raise exception 'Proof freshness elapsed' using errcode='PZ085';end if;
 exception when unique_violation or sqlstate 'PZ085' then return jsonb_build_object('status','denied');
 end;
 return jsonb_build_object('status','issued','proofId',p_proof_id,'expiresAt',floor(extract(epoch from expiry)*1000)::bigint);
end;
$fn$;
revoke all on function private.telegram_issue_evidence_bound_proof(uuid,uuid,text,text,text,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- Cascaded removal of provenance must deny consumption; do not block account
-- erasure with restrictive foreign keys. Proof history is not a retry permit.
-- Future consumption must require the provenance row and hold the challenge
-- lock through mutation. Legacy consumption and issuance remain closed.
-- Restrictive capability provisioning, retention of provenance and evidence,
-- provider reauthentication authenticity and isolated acceptance required.
