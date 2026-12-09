-- REVIEW ONLY. No issuer, runtime grant, public RPC or hosted activation.
-- Trusted provider reauthentication and explicit operation confirmation must
-- precede issuance. Never derive a proof from a refreshed JWT timestamp.
create table private.telegram_reauthentication_proofs (
 proof_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 participant_role text not null check(participant_role in ('candidate','employer')),
 operation text not null check(operation in ('link','unlink','preferences')),
 -- Digest of canonical confirmed operation including identity or preferences.
 operation_digest text not null check(operation_digest ~ '^[0-9a-f]{64}$'),
 reauthenticated_at timestamptz not null,
 issued_at timestamptz not null default statement_timestamp(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 revoked_at timestamptz,
 check(reauthenticated_at<=issued_at and issued_at<expires_at and expires_at<=reauthenticated_at+interval '5 minutes'),
 check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at)),
 check(revoked_at is null or revoked_at>=issued_at),
 -- Terminal proof states are mutually exclusive, including direct internal writes.
 constraint telegram_proof_single_terminal_state check(consumed_at is null or revoked_at is null)
);
alter table private.telegram_reauthentication_proofs enable row level security;
alter table private.telegram_reauthentication_proofs force row level security;
revoke all on private.telegram_reauthentication_proofs from public,anon,authenticated,service_role;
create function private.telegram_consume_reauthentication_proof(p_proof_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); accepted boolean; stamp timestamptz;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences') or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return false;end if;
 -- Additional expiry check even if the shared session lock does not enforce it.
 if not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor and (s.not_after is null or s.not_after>clock_timestamp())) then return false;end if;
 perform 1 from private.telegram_reauthentication_proofs p where p.proof_id=p_proof_id and p.user_id=actor and p.session_id=p_session_id for update;
 if not found then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 -- Waiting on the proof row may outlast the locked session's expiry. Check
 -- the same clock instant used for consumption, after acquiring the row lock.
 if not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor and (s.not_after is null or s.not_after>stamp)) then return false;end if;
 update private.telegram_reauthentication_proofs p set consumed_at=stamp
 where p.proof_id=p_proof_id and p.user_id=actor and p.session_id=p_session_id and p.participant_role=p_role
 and p.operation=p_operation and p.operation_digest=p_digest and p.consumed_at is null and p.revoked_at is null
 and p.issued_at<=stamp and p.expires_at>stamp returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
revoke all on function private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text) from public,anon,authenticated,service_role;
-- No policies, issuer or grants yet. Future trusted wrapper must recompute
-- canonical operation digest and consume the proof in the mutation transaction.
-- No credentials, raw Telegram data or authentication tokens stored.
-- Revocation, issuance provenance, retention and role tests remain mandatory.
