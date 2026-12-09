-- REVIEW ONLY. Requires telegram-confirmation-challenges.sql.
-- The evidence writer must independently verify the pinned authority signature
-- before calling this invoker. SQL storage alone does not authenticate evidence.
-- No caller grants, hosted migration, authority provisioning or activation.
create table private.telegram_approval_evidence(
 approval_reference uuid primary key,
 challenge_id uuid not null unique references private.telegram_confirmation_challenges(challenge_id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 participant_role text not null check(participant_role in ('candidate','employer')),
 operation text not null check(operation in ('link','unlink','preferences')),
 operation_digest text not null check(operation_digest ~ '^[0-9a-f]{64}$'),
 issuer text not null check(issuer ~ '^[A-Za-z0-9._:-]{1,128}$'),
 signature text not null check(signature ~ '^[A-Za-z0-9_-]{86}$'),
 approved_at timestamptz not null,
 expires_at timestamptz not null,
 recorded_at timestamptz not null,
 consumed_at timestamptz,
 revoked_at timestamptz,
 check(pg_catalog.isfinite(approved_at) and pg_catalog.isfinite(expires_at) and pg_catalog.isfinite(recorded_at)),
 check(approved_at<=recorded_at and recorded_at<expires_at and expires_at<=approved_at+interval '5 minutes'),
 check(consumed_at is null or (pg_catalog.isfinite(consumed_at) and consumed_at>=recorded_at and consumed_at<expires_at)),
 check(revoked_at is null or (pg_catalog.isfinite(revoked_at) and revoked_at>=recorded_at)),
 check(consumed_at is null or revoked_at is null),
 check(approved_at=date_trunc('milliseconds',approved_at) and expires_at=date_trunc('milliseconds',expires_at))
);
alter table private.telegram_approval_evidence enable row level security;
alter table private.telegram_approval_evidence force row level security;
revoke all on private.telegram_approval_evidence from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;

create function private.telegram_record_verified_approval(
 p_reference uuid,p_challenge uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_issuer text,p_signature text,p_approved_at timestamptz,p_expires_at timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); ch private.telegram_confirmation_challenges%rowtype; stamp timestamptz; stored uuid;
begin
 if actor is null or p_reference is null or p_challenge is null or p_session is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_issuer is null or p_issuer !~ '^[A-Za-z0-9._:-]{1,128}$'
 or p_signature is null or p_signature !~ '^[A-Za-z0-9_-]{86}$'
 or p_approved_at is null or p_expires_at is null
 or not pg_catalog.isfinite(p_approved_at) or not pg_catalog.isfinite(p_expires_at)
 or p_approved_at<>date_trunc('milliseconds',p_approved_at) or p_expires_at<>date_trunc('milliseconds',p_expires_at)
 then return false;end if;
 perform private.communication_lock_participant_session(p_session,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return false;end if;
 -- Lock ordering: live participant session, exact challenge, evidence row.
 select * into ch from private.telegram_confirmation_challenges c
 where c.challenge_id=p_challenge and c.user_id=actor and c.session_id=p_session
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 if ch.consumed_at is not null or ch.revoked_at is not null or ch.expires_at<=stamp
 or p_approved_at<ch.issued_at or p_approved_at>stamp or p_expires_at<=stamp
 or p_expires_at>ch.expires_at or p_expires_at>p_approved_at+interval '5 minutes'
 or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=actor
 and (s.not_after is null or s.not_after>=p_expires_at))
 then return false;end if;
 -- A conflicting reference can block on another transaction. Never retain
 -- a newly inserted approval if the signed expiry elapsed during that wait.
 begin
  insert into private.telegram_approval_evidence(approval_reference,challenge_id,user_id,session_id,participant_role,operation,operation_digest,issuer,signature,approved_at,expires_at,recorded_at)
  values(p_reference,p_challenge,actor,p_session,p_role,p_operation,p_digest,p_issuer,p_signature,p_approved_at,p_expires_at,stamp)
  on conflict do nothing returning approval_reference into stored;
  if stored is null then return false;end if;
  stamp:=pg_catalog.clock_timestamp();
  if p_expires_at<=stamp or ch.expires_at<=stamp
  or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=actor
   and (s.not_after is null or s.not_after>=p_expires_at))
  then raise exception 'Approval freshness elapsed' using errcode='PZ082';end if;
 exception when sqlstate 'PZ082' then return false;
 end;
 return true;
end;
$fn$;

-- Participant-scoped cancellation of existing evidence; cannot reopen or
-- replace it. Expired evidence may be revoked but never consumed.
create function private.telegram_revoke_verified_approval(p_session uuid,p_role text,p_challenge uuid,p_reference uuid)
 returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); stamp timestamptz;
begin
 if actor is null or p_session is null or p_challenge is null or p_reference is null
 or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 perform private.communication_lock_participant_session(p_session,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin')
 or not exists(select 1 from auth.sessions s where s.id=p_session and s.user_id=actor and (s.not_after is null or s.not_after>clock_timestamp()))
 then return false;end if;
 perform 1 from private.telegram_confirmation_challenges c where c.challenge_id=p_challenge
 and c.user_id=actor and c.session_id=p_session and c.participant_role=p_role for update;
 if not found then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 update private.telegram_approval_evidence set revoked_at=stamp
 where approval_reference=p_reference and challenge_id=p_challenge and user_id=actor
 and session_id=p_session and participant_role=p_role and consumed_at is null and revoked_at is null
 and recorded_at<=stamp;
 return found;
end;
$fn$;

revoke all on function private.telegram_record_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz),
 private.telegram_revoke_verified_approval(uuid,text,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- One reference and one evidence record per challenge; no replacement,
-- expiry extension, deletion or runtime grants. Atomic evidence consumption
-- must use this same lock order and the signed expiry before activation.
-- The existing confirmation function is NOT yet bound to this ledger.
