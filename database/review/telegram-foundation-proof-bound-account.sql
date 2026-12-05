-- REVIEW ONLY. Alternative proof-bound operations, with no direct Auth access.
-- Requires telegram-persistence, telegram-operation-digest, Foundation participant
-- bridge and Foundation proof consumption. No grants, migrations or live activation.
-- Preserve existing proof/replay consumption on business conflicts; SQL errors
-- roll back the complete transaction. Trusted server must verify Telegram identity,
-- JWT and explicit confirmation; never expose these invoker functions to callers.
create function private.telegram_link_via_foundation_with_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; digest text; epoch_now bigint; accepted boolean;
begin
 if p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'link',p_telegram_id,p_replay_key,p_auth_date);
 if not coalesce(private.telegram_consume_proof_via_foundation(p_proof_id,p_session_id,p_role,'link',digest),false) then return false;end if;
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then return false;end if;
 epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then return false;end if;
 insert into private.telegram_identity_replays(replay_key,expires_at)
 values(p_replay_key,pg_catalog.to_timestamp(p_auth_date+301))
 on conflict(replay_key) do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 -- Replay conflict may wait on another transaction; recheck live scope.
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then return false;end if;
 epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then return false;end if;
 accepted:=false;
 insert into private.telegram_account_links(user_id,telegram_user_id)
 values(actor,p_telegram_id) on conflict do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 -- A uniqueness wait must not create an association after expiry. An
 -- exception rolls back all changes, including the newly consumed proof.
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation association scope expired' using errcode='42501';end if;
 epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then
  raise exception 'Foundation association evidence expired' using errcode='42501';end if;
 insert into private.telegram_notification_preferences(user_id,enabled,locale) values(actor,false,'en');
 return true;
end;
$fn$;
create function private.telegram_unlink_via_foundation_with_proof(p_proof_id uuid,p_session_id uuid,p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; digest text; accepted boolean;
begin
 if p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'unlink');
 if not coalesce(private.telegram_consume_proof_via_foundation(p_proof_id,p_session_id,p_role,'unlink',digest),false) then return false;end if;
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then return false;end if;
 delete from private.telegram_account_links where user_id=actor returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation unlink scope expired' using errcode='42501';end if;
 return true;
end;
$fn$;
create function private.telegram_preferences_via_foundation_with_proof(
 p_proof_id uuid,p_session_id uuid,p_role text,p_enabled boolean,p_locale text
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; digest text; accepted boolean;
begin
 if p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'preferences',null,null,null,p_enabled,p_locale);
 if not coalesce(private.telegram_consume_proof_via_foundation(p_proof_id,p_session_id,p_role,'preferences',digest),false) then return false;end if;
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then return false;end if;
 update private.telegram_notification_preferences set enabled=p_enabled,locale=p_locale where user_id=actor returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation preference scope expired' using errcode='42501';end if;
 return true;
end;
$fn$;
revoke all on function private.telegram_link_via_foundation_with_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_via_foundation_with_proof(uuid,uuid,text),
 private.telegram_preferences_via_foundation_with_proof(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $closed$
declare sig text; f oid;
begin
 foreach sig in array array['telegram_link_via_foundation_with_proof(uuid,uuid,text,bigint,text,bigint)',
 'telegram_unlink_via_foundation_with_proof(uuid,uuid,text)','telegram_preferences_via_foundation_with_proof(uuid,uuid,text,boolean,text)'] loop
  f:=to_regprocedure('private.'||sig);
  if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and not p.prosecdef and p.proconfig @> array['search_path=""'] and p.prorettype='boolean'::regtype)
  or exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=f and a.grantee<>p.proowner and a.privilege_type='EXECUTE')
  then raise exception 'Unexpected Foundation proof-bound operation capability';end if;
 end loop;
end;
$closed$;
-- Separate scoped RLS owner and closed entry point wrappers still required.
-- Test exact operation digests, association collision, replay, consent defaults,
-- cross-account isolation, cascade, concurrent expiry and rollback with the
-- actual restricted owner. Do not replace existing acceptance until equivalent
-- end-to-end verification succeeds. No runtime membership or grant.
