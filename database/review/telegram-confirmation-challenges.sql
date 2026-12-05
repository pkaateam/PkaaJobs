-- REVIEW ONLY. Requires Telegram operation confirmation writer wrapper and session locks.
-- No grants, runtime roles, endpoints or hosted migration. Only a trusted
-- approval verifier may supply the stable approval reference and approved time.
create table private.telegram_confirmation_challenges (
 challenge_id uuid primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 session_id uuid not null references auth.sessions(id) on delete cascade,
 participant_role text not null check(participant_role in ('candidate','employer')),
 operation text not null check(operation in ('link','unlink','preferences')),
 operation_digest text not null check(operation_digest ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz not null,
 expires_at timestamptz not null,
 consumed_at timestamptz,
 revoked_at timestamptz,
 approval_reference uuid unique,
 check(pg_catalog.isfinite(issued_at) and pg_catalog.isfinite(expires_at)),
 check(issued_at<expires_at and expires_at<=issued_at+interval '5 minutes'),
 check(consumed_at is null or (consumed_at>=issued_at and consumed_at<expires_at)),
 check(revoked_at is null or revoked_at>=issued_at),
 check(consumed_at is null or revoked_at is null),
 check((consumed_at is null)=(approval_reference is null))
);
alter table private.telegram_confirmation_challenges enable row level security;
alter table private.telegram_confirmation_challenges force row level security;
revoke all on private.telegram_confirmation_challenges from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
create function private.telegram_create_confirmation_challenge(
 p_challenge_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_issued_at timestamptz,p_expires_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); stamp timestamptz; expiry timestamptz; stored uuid;
begin
 if actor is null or p_challenge_id is null or p_session_id is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_issued_at is null or p_expires_at is null
 or not pg_catalog.isfinite(p_issued_at) or not pg_catalog.isfinite(p_expires_at)
 then return jsonb_build_object('status','denied');end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return jsonb_build_object('status','denied');end if;
 stamp:=pg_catalog.clock_timestamp();
 select least(p_expires_at,s.not_after) into expiry from auth.sessions s
 where s.id=p_session_id and s.user_id=actor;
 if not found or p_issued_at>stamp or p_issued_at<=stamp-interval '5 minutes'
 or p_expires_at>p_issued_at+interval '5 minutes' or expiry<=stamp
 then return jsonb_build_object('status','denied');end if;
 insert into private.telegram_confirmation_challenges(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at)
 values(p_challenge_id,actor,p_session_id,p_role,p_operation,p_digest,p_issued_at,expiry)
 on conflict do nothing returning challenge_id into stored;
 if stored is null then return jsonb_build_object('status','denied');end if;
 return jsonb_build_object('status','created','challengeId',stored,'expiresAt',floor(extract(epoch from expiry)*1000)::bigint);
end;
$fn$;
create function private.telegram_confirm_operation_challenge(
 p_challenge_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_approval_reference uuid,p_approved_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); ch private.telegram_confirmation_challenges%rowtype;
 stamp timestamptz; expiry timestamptz;
begin
 if actor is null or p_challenge_id is null or p_session_id is null or p_approval_reference is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_approved_at is null or not pg_catalog.isfinite(p_approved_at)
 then return jsonb_build_object('status','denied');end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return jsonb_build_object('status','denied');end if;
 select * into ch from private.telegram_confirmation_challenges c
 where c.challenge_id=p_challenge_id and c.user_id=actor and c.session_id=p_session_id
 and c.participant_role=p_role and c.operation=p_operation and c.operation_digest=p_digest for update;
 if not found then return jsonb_build_object('status','denied');end if;
 stamp:=pg_catalog.clock_timestamp();
 select least(ch.expires_at,p_approved_at+interval '5 minutes',s.not_after) into expiry
 from auth.sessions s where s.id=p_session_id and s.user_id=actor;
 if not found or ch.consumed_at is not null or ch.revoked_at is not null
 or p_approved_at<ch.issued_at or p_approved_at>stamp or expiry<=stamp
 then return jsonb_build_object('status','denied');end if;
 -- The global unique approval reference prevents reuse across challenges.
 -- Any confirmation write failure rolls back the challenge update as well.
 begin
  update private.telegram_confirmation_challenges set consumed_at=stamp,approval_reference=p_approval_reference
  where challenge_id=p_challenge_id and consumed_at is null and revoked_at is null;
  if not found then raise exception 'Challenge unavailable' using errcode='PZ021';end if;
  if not private.telegram_write_operation_confirmation(p_challenge_id,p_session_id,p_role,p_operation,p_digest,p_approved_at,expiry)
  then raise exception 'Confirmation unavailable' using errcode='PZ021';end if;
 exception when unique_violation or sqlstate 'PZ021' then
  return jsonb_build_object('status','denied');
 end;
 return jsonb_build_object('status','confirmed','challengeId',p_challenge_id,'confirmationId',p_challenge_id,'expiresAt',floor(extract(epoch from expiry)*1000)::bigint);
end;
$fn$;
revoke all on function private.telegram_create_confirmation_challenge(uuid,uuid,text,text,text,timestamptz,timestamptz),
 private.telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- No deletion/retention routine until stable approval replay lifetime and
-- session deletion behavior have been reviewed. No actual approval verifier.
