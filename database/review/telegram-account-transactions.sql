-- REVIEW ONLY. Requires telegram-persistence.sql and communication-session-locks.sql.
-- No grants, hosted migration, or session issuance. Trusted server must validate
-- Telegram signature, recent reauthentication and explicit confirmation before calling.
-- SECURITY INVOKER: only a reviewed internal executor may have table access.
create function private.telegram_link_account(p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); accepted boolean; epoch_now bigint;
begin
 if actor is null or p_role is null or p_role not in ('candidate','employer')
 or p_telegram_id is null or p_telegram_id not between 1 and 9007199254740991
 or p_replay_key is null or p_replay_key !~ '^[0-9a-f]{64}$'
 or p_auth_date is null or p_auth_date not between 0 and 999999999999 then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 -- Existing user lock serializes account mutation. Explicitly exclude admin membership.
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return false;end if;
 epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then return false;end if;
 insert into private.telegram_identity_replays(replay_key,expires_at)
 values(p_replay_key,pg_catalog.to_timestamp(p_auth_date+301))
 -- The replay key is the sole unique constraint. Targetless DO NOTHING
 -- preserves duplicate rejection without requiring replay-key SELECT access.
 on conflict do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 -- Consume even on association conflict. No overwrite or transfer.
 accepted:=false;
 insert into private.telegram_account_links(user_id,telegram_user_id)
 values(actor,p_telegram_id) on conflict do nothing returning true into accepted;
 if not coalesce(accepted,false) then return false;end if;
 insert into private.telegram_notification_preferences(user_id,enabled,locale)
 values(actor,false,'en');
 return true;
end;
$fn$;
create function private.telegram_unlink_account(p_session_id uuid,p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); accepted boolean;
begin
 if actor is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 delete from private.telegram_account_links where user_id=actor returning true into accepted;
 -- Preferences and queued records cascade; replay keys remain independent.
 return coalesce(accepted,false);
end;
$fn$;
create function private.telegram_set_notification_preferences(p_session_id uuid,p_role text,p_enabled boolean,p_locale text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); accepted boolean;
begin
 if actor is null or p_role is null or p_role not in ('candidate','employer')
 or p_enabled is null or p_locale is null or p_locale not in ('en','km','zh') then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return false;end if;
 update private.telegram_notification_preferences set enabled=p_enabled,locale=p_locale
 where user_id=actor returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
revoke all on function private.telegram_link_account(uuid,text,bigint,text,bigint),
 private.telegram_unlink_account(uuid,text),private.telegram_set_notification_preferences(uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- Outstanding: trusted execution capability, durable reauthentication evidence,
-- isolated concurrency tests, notification dispatch/revocation race handling,
-- retention and privacy review. A delivery already transmitted cannot be recalled.
