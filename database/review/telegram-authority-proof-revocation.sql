-- REVIEW ONLY. Downstream revocation after an approval was confirmed.
-- Prerequisites: signed approval evidence, authority revocation and proof
-- issuance. No grants, runtime registration or live migration.
-- This marker does not undo confirmation history or committed mutations.
-- Future evidence-bound issuance and consumption MUST lock the same challenge
-- and check this marker in their own transactions. Legacy proof paths remain
-- closed; this file alone is not complete downstream protection.
create table private.telegram_authority_downstream_revocations(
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
alter table private.telegram_authority_downstream_revocations enable row level security;
alter table private.telegram_authority_downstream_revocations force row level security;
revoke all on private.telegram_authority_downstream_revocations from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
create function private.telegram_record_downstream_revocation(
 p_event uuid,p_challenge uuid,p_user uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_issuer text,p_signature text,p_revoked_at timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare ch private.telegram_confirmation_challenges%rowtype; stamp timestamptz; inserted uuid;
begin
 if p_event is null or p_challenge is null or p_user is null or p_session is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_issuer is null or p_issuer !~ '^[A-Za-z0-9._:-]{1,128}$'
 or p_signature is null or p_signature !~ '^[A-Za-z0-9_-]{86}$'
 or p_revoked_at is null or not pg_catalog.isfinite(p_revoked_at)
 or p_revoked_at<>date_trunc('milliseconds',p_revoked_at)
 or nullif(current_setting('request.jwt.claims',true),'') is not null
 or nullif(current_setting('request.jwt.claim.sub',true),'') is not null
 or nullif(current_setting('request.jwt.claim.role',true),'') is not null
 or current_setting('transaction_isolation')<>'read committed'
 then return false;end if;
 -- Do not impersonate a participant or acquire session locks after this.
 -- Future proof issuer/consumer order: participant session -> challenge ->
 -- provider event/confirmation/proof. The authority only locks challenge.
 select * into ch from private.telegram_confirmation_challenges c
 where c.challenge_id=p_challenge and c.user_id=p_user and c.session_id=p_session
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found or ch.consumed_at is null or ch.revoked_at is not null or ch.approval_reference is null then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 if p_revoked_at<ch.issued_at or p_revoked_at>stamp then return false;end if;
 -- Match evidence-bound confirmation rather than a legacy challenge.
 if not exists(select 1 from private.telegram_approval_evidence e
  where e.challenge_id=p_challenge and e.approval_reference=ch.approval_reference
  and e.user_id=p_user and e.session_id=p_session and e.participant_role=p_role
  and e.operation=p_operation and e.operation_digest=p_digest and e.issuer=p_issuer
  and e.consumed_at=ch.consumed_at and e.revoked_at is null)
 then return false;end if;
 -- Earlier cancellation and downstream revocation are mutually exclusive
 -- per challenge. The durable reservation ledger prevents replacement event
 -- IDs in the integrated path; global event deduplication must be verified.
 if exists(select 1 from private.telegram_authority_revocations v where v.event_id=p_event or v.challenge_id=p_challenge)
 then return false;end if;
 insert into private.telegram_authority_downstream_revocations(event_id,challenge_id,issuer,signature,authority_revoked_at,recorded_at)
 values(p_event,p_challenge,p_issuer,p_signature,p_revoked_at,stamp)
 on conflict do nothing returning event_id into inserted;
 return inserted is not null;
end;
$fn$;
revoke all on function private.telegram_record_downstream_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- Retention, signature-verified authority routing, least privilege capability,
-- exact proof provenance, common lock order and real acceptance are mandatory.
