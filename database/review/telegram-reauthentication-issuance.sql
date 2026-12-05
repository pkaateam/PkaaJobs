-- REVIEW ONLY. Requires telegram-reauthentication-proofs.sql and
-- communication-session-locks.sql. No live evidence writer, grants or policies.
-- Trusted provider verification and explicit confirmation must be performed
-- before inserting records. Neither JWT refresh nor a client boolean qualifies.
create table private.telegram_provider_reauth_events (
 event_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 participant_role text not null check(participant_role in ('candidate','employer')),
 operation text not null check(operation in ('link','unlink','preferences')),
 operation_digest text not null check(operation_digest ~ '^[0-9a-f]{64}$'),
 reauthenticated_at timestamptz not null,
 recorded_at timestamptz not null default clock_timestamp(),
 consumed_at timestamptz,
 revoked_at timestamptz,
 check(reauthenticated_at<=recorded_at and recorded_at<reauthenticated_at+interval '5 minutes'),
 check(consumed_at is null or (consumed_at>=recorded_at and consumed_at<reauthenticated_at+interval '5 minutes')),
 check(revoked_at is null or revoked_at>=recorded_at),
 check(consumed_at is null or revoked_at is null)
);
create table private.telegram_operation_confirmations (
 confirmation_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 participant_role text not null check(participant_role in ('candidate','employer')),
 operation text not null check(operation in ('link','unlink','preferences')),
 operation_digest text not null check(operation_digest ~ '^[0-9a-f]{64}$'),
 confirmed_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 consumed_at timestamptz,
 revoked_at timestamptz,
 check(confirmed_at<expires_at and expires_at<=confirmed_at+interval '5 minutes'),
 check(consumed_at is null or (consumed_at>=confirmed_at and consumed_at<expires_at)),
 check(revoked_at is null or revoked_at>=confirmed_at),
 check(consumed_at is null or revoked_at is null)
);
alter table private.telegram_provider_reauth_events enable row level security;
alter table private.telegram_provider_reauth_events force row level security;
alter table private.telegram_operation_confirmations enable row level security;
alter table private.telegram_operation_confirmations force row level security;
revoke all on private.telegram_provider_reauth_events,private.telegram_operation_confirmations from public,anon,authenticated,service_role;

create function private.telegram_issue_reauthentication_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_event_id uuid,p_confirmation_id uuid
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); ev private.telegram_provider_reauth_events%rowtype;
 cf private.telegram_operation_confirmations%rowtype;
 stamp timestamptz; expiry timestamptz;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_event_id is null
 or p_confirmation_id is null or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then return jsonb_build_object('status','denied');end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return jsonb_build_object('status','denied');end if;
 -- Global order: actor/session, provider event, then confirmation.
 select * into ev from private.telegram_provider_reauth_events e
 where e.event_id=p_event_id and e.user_id=actor and e.session_id=p_session_id
 and e.participant_role=p_role and e.operation=p_operation and e.operation_digest=p_digest for update;
 if not found then return jsonb_build_object('status','denied');end if;
 select * into cf from private.telegram_operation_confirmations c
 where c.confirmation_id=p_confirmation_id and c.user_id=actor and c.session_id=p_session_id
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found then return jsonb_build_object('status','denied');end if;
 stamp:=pg_catalog.clock_timestamp();
 expiry:=least(ev.reauthenticated_at+interval '5 minutes',cf.expires_at);
 if ev.consumed_at is not null or ev.revoked_at is not null or cf.consumed_at is not null or cf.revoked_at is not null
 or ev.recorded_at>stamp or ev.reauthenticated_at>stamp or cf.confirmed_at>stamp or expiry<=stamp
 or not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor and (s.not_after is null or s.not_after>stamp))
 then return jsonb_build_object('status','denied');end if;
 -- All three writes succeed together or roll back on any SQL error.
 insert into private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 values(p_proof_id,actor,p_session_id,p_role,p_operation,p_digest,ev.reauthenticated_at,stamp,expiry);
 update private.telegram_provider_reauth_events set consumed_at=stamp where event_id=p_event_id;
 update private.telegram_operation_confirmations set consumed_at=stamp where confirmation_id=p_confirmation_id;
 return jsonb_build_object('status','issued','proofId',p_proof_id,'expiresAt',floor(extract(epoch from expiry)*1000)::bigint);
end;
$fn$;
revoke all on function private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid) from public,anon,authenticated,service_role;
-- Issuer must return database expiry rather than its optimistic local timestamp.
-- Provider event IDs must correspond to a genuinely unique verified provider
-- reauthentication, not a fresh UUID per request. Confirmation writer must bind
-- actual approved arguments. No writer or execution grants in this proposal.
-- Separate restricted roles, provenance, revocation, retention, concurrent
-- acceptance and server-side adapter integration remain release gates.
