-- REVIEW ONLY. Requires the Foundation bridge, proof consumer, operation
-- digest, account RLS and dedicated replay reservation capability.
-- No hosted installation, runtime grants or legacy function replacements.
-- Trusted server must independently validate the Telegram signature and
-- provider reauthentication; this routine checks the exact durable proof.
create function private.telegram_link_via_foundation_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; digest text; changed bigint; epoch_now bigint;
begin
 if p_proof_id is null or p_session_id is null or p_role is null
 or p_role not in ('candidate','employer')
 or p_telegram_id is null or p_telegram_id not between 1 and 9007199254740991
 or p_replay_key is null or p_replay_key !~ '^[0-9a-f]{64}$'
 or p_auth_date is null or p_auth_date not between 0 and 999999999999 then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'link',p_telegram_id,p_replay_key,p_auth_date);
 if not coalesce(private.telegram_consume_proof_via_foundation(p_proof_id,p_session_id,p_role,'link',digest),false) then return false;end if;
 -- Reserve the global replay key only after the exact proof is consumed.
 -- No replay table reads or writes by this invoker.
 if not coalesce(private.telegram_reserve_replay_via_foundation(p_session_id,p_role,p_replay_key,p_auth_date),false) then
  if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
   raise exception 'Association authorization elapsed during replay reservation' using errcode='42501';end if;
  return false;
 end if;
 -- Valid proof and replay reservation are spent on a business conflict.
 -- Never overwrite or transfer an existing Telegram identity.
 begin
  insert into private.telegram_account_links(user_id,telegram_user_id)
  values(actor,p_telegram_id) on conflict do nothing;
  get diagnostics changed=row_count;
  -- Check the live session even when a competing insert won. An expired
  -- session is a transactional authorization failure, not a business
  -- conflict: the consumed proof and replay reservation must roll back.
  if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
   raise exception 'Association session no longer valid' using errcode='42501';end if;
  if changed<>1 then return false;end if;
  -- A uniqueness wait must not allow a stale signature or expired session
  -- to establish a new association. Signature freshness failure retains
  -- the spent proof/replay; session expiry rolls back the entire operation.
  epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
  if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then
   raise exception 'Association freshness elapsed' using errcode='PZ082';end if;
  insert into private.telegram_notification_preferences(user_id,enabled,locale)
  values(actor,false,'en');
  -- A newly linked account never inherits consent from a previous link.
  -- The preference insert can itself block on a constraint or trigger.
  -- Revalidate after initialization, not merely after link insertion.
  if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
   raise exception 'Association initialization expired' using errcode='42501';end if;
  epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
  if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then
   raise exception 'Association initialization freshness elapsed' using errcode='PZ082';end if;
 exception when sqlstate 'PZ082' then return false;
 end;
 return true;
end;
$fn$;
revoke all on function private.telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $guard$
declare f oid:=to_regprocedure('private.telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)');
begin
 if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and not p.prosecdef and p.prorettype='boolean'::regtype and p.proconfig @> array['search_path=""']) then
  raise exception 'Unexpected Foundation link configuration';end if;
 if exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner) then
  raise exception 'Premature Foundation link execution grant';end if;
end;
$guard$;
-- Independent gates: exact digest/identity/replay binding, association and
-- proof rollback on unexpected SQL failure, concurrent duplicate/conflict,
-- session expiry during uniqueness waits, consent default and FK cascade.
-- Review link timestamp semantics and historical queue admission before live
-- use. No direct replay grants to the account owner and no runtime callers.
-- Keep the original account acceptance gate until reviewed replacement passes.
