-- REVIEW ONLY. Requires telegram-confirmation-challenges.sql.
-- The durable attempt binds a browser-generated opaque reference to exactly
-- one server-generated challenge. No grants or runtime activation.
-- No raw credentials, Telegram initData, approval references or bot secrets.
create table private.telegram_confirmation_preparation_attempts(
 attempt_id uuid primary key,
 challenge_id uuid not null unique references private.telegram_confirmation_challenges(challenge_id) on delete cascade,
 recorded_at timestamptz not null default clock_timestamp(),
 check(pg_catalog.isfinite(recorded_at))
);
alter table private.telegram_confirmation_preparation_attempts enable row level security;
alter table private.telegram_confirmation_preparation_attempts force row level security;
revoke all on private.telegram_confirmation_preparation_attempts from public,anon,authenticated,service_role,
 pkaa_communication_participant,pkaa_communication_moderator;
create function private.telegram_create_preparation_attempt(
 p_attempt_id uuid,p_challenge_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_issued_at timestamptz,p_expires_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare r jsonb;
begin
 if p_attempt_id is null or p_challenge_id is null or p_attempt_id=p_challenge_id then
  return jsonb_build_object('status','denied');end if;
 -- The existing challenge routine independently locks and verifies the actor,
 -- role, live session, operation digest and lifetime. No alternate admission.
 begin
  r:=private.telegram_create_confirmation_challenge(p_challenge_id,p_session_id,p_role,p_operation,p_digest,p_issued_at,p_expires_at);
  if r->>'status' is distinct from 'created' then return jsonb_build_object('status','denied');end if;
  if r->>'challengeId' is distinct from p_challenge_id::text then raise exception 'Invalid preparation result' using errcode='PZ022';end if;
  insert into private.telegram_confirmation_preparation_attempts(attempt_id,challenge_id)
  values(p_attempt_id,p_challenge_id);
 exception when unique_violation or sqlstate 'PZ022' then
  -- Roll back the newly created challenge as well as its attempted binding.
  -- Never substitute the older challenge or treat a duplicate as success.
  return jsonb_build_object('status','denied');
 end;
 return r||jsonb_build_object('attemptId',p_attempt_id);
end;
$fn$;
create function private.telegram_preparation_attempt_receipt(p_session_id uuid,p_role text,p_attempt_id uuid)
 returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); observed boolean;
begin
 if actor is null or p_session_id is null or p_attempt_id is null
 or p_role is null or p_role not in ('candidate','employer')
 then return jsonb_build_object('status','unavailable');end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin')
 or not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor
 and (s.not_after is null or s.not_after>clock_timestamp()))
 then return jsonb_build_object('status','unavailable');end if;
 select exists(
  select 1 from private.telegram_confirmation_preparation_attempts a
  join private.telegram_confirmation_challenges ch on ch.challenge_id=a.challenge_id
  where a.attempt_id=p_attempt_id and ch.user_id=actor
  and ch.session_id=p_session_id and ch.participant_role=p_role
 ) into observed;
 -- Historical only: deliberately omit the challenge ID, digest and expiry.
 -- A missing record cannot prove the absence of an in-flight transaction.
 return jsonb_build_object('status',case when observed then 'preparation-recorded' else 'unconfirmed' end,
 'attemptId',p_attempt_id,'historicalOnly',true,'retryAuthorized',false,'accountChangeConfirmed',false);
end;
$fn$;
revoke all on function private.telegram_create_preparation_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz),
 private.telegram_preparation_attempt_receipt(uuid,text,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- Separate scoped insert/read capabilities and fixed wrappers are required.
-- The old preparation wrapper is not a substitute for attempt-bound creation.
-- No retention, retry authorization, browser recovery release or live routes.
