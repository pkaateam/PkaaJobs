-- REVIEW ONLY. Requires confirmation challenges and approval evidence.
-- Independent authority challenge cancellation, including before ingestion.
-- Caller must verify the signature of a distinct cancellation event.
-- No runtime grants, hosted migration, authority provisioning or undo of
-- committed confirmations. The participant session need not remain live.
create table private.telegram_authority_revocations(
 event_id uuid primary key,
 challenge_id uuid not null unique references private.telegram_confirmation_challenges(challenge_id) on delete cascade,
 issuer text not null check(issuer ~ '^[A-Za-z0-9._:-]{1,128}$'),
 signature text not null check(signature ~ '^[A-Za-z0-9_-]{86}$'),
 authority_revoked_at timestamptz not null,
 recorded_at timestamptz not null,
 check(pg_catalog.isfinite(authority_revoked_at) and pg_catalog.isfinite(recorded_at)),
 check(authority_revoked_at<=recorded_at),
 check(authority_revoked_at=date_trunc('milliseconds',authority_revoked_at))
);
alter table private.telegram_authority_revocations enable row level security;
alter table private.telegram_authority_revocations force row level security;
revoke all on private.telegram_authority_revocations from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
create function private.telegram_record_authority_revocation(
 p_event uuid,p_challenge uuid,p_user uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_issuer text,p_signature text,p_revoked_at timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare ch private.telegram_confirmation_challenges%rowtype; stamp timestamptz;
begin
 if p_event is null or p_challenge is null or p_user is null or p_session is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_issuer is null or p_issuer !~ '^[A-Za-z0-9._:-]{1,128}$'
 or p_signature is null or p_signature !~ '^[A-Za-z0-9_-]{86}$'
 or p_revoked_at is null or not pg_catalog.isfinite(p_revoked_at)
 or p_revoked_at<>date_trunc('milliseconds',p_revoked_at)
 then return false;end if;
 -- The separately verified authority is NOT a participant impersonation.
 -- Acquire only the challenge lock, never the session lock after it.
 -- Record, lookup and consume already check challenge.revoked_at.
 select * into ch from private.telegram_confirmation_challenges c
 where c.challenge_id=p_challenge and c.user_id=p_user and c.session_id=p_session
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found or ch.consumed_at is not null or ch.revoked_at is not null then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 if p_revoked_at<ch.issued_at or p_revoked_at>stamp then return false;end if;
 begin
  insert into private.telegram_authority_revocations(event_id,challenge_id,issuer,signature,authority_revoked_at,recorded_at)
  values(p_event,p_challenge,p_issuer,p_signature,p_revoked_at,stamp);
  update private.telegram_confirmation_challenges set revoked_at=stamp
  where challenge_id=p_challenge and consumed_at is null and revoked_at is null;
  if not found then raise exception 'Cancellation unavailable' using errcode='PZ084';end if;
 exception when unique_violation or sqlstate 'PZ084' then return false;
 end;
 return true;
end;
$fn$;
revoke all on function private.telegram_record_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- The challenge is the terminal cancellation marker; even delayed evidence
-- ingestion cannot reopen it. An already committed confirmation cannot be
-- undone by this routine. Downstream proof/mutation revocation and authority
-- event delivery reconciliation are separate acceptance requirements.
-- Dedicated isolated authority capability and signature verification required.
