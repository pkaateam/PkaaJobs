-- REVIEW ONLY. Requires telegram-account-capability.sql.
-- Install only in disposable acceptance. No runtime caller grants.
-- These entry points execute as a dedicated non-login, NOBYPASSRLS owner;
-- all underlying forced RLS remains effective.
grant execute on function private.telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_account_with_proof(uuid,uuid,text),
 private.telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text) to pkaa_tg_account_owner;
create function private.telegram_account_execution_allowed(p_session_id uuid,p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid();
begin
 if actor is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 if not coalesce(private.communication_lock_participant_session(p_session_id,p_role),false) then return false;end if;
 -- Require exactly one actual Foundation role; an empty or ambiguous
 -- role result is not authorization. Check the requested role explicitly.
 if (select count(*) from public.user_roles r where r.user_id=actor)<>1
 or not exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text=p_role)
 then return false;end if;
 return exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp()));
end;
$fn$;
revoke all on function private.telegram_account_execution_allowed(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.telegram_account_execution_allowed(uuid,text) to pkaa_tg_account_owner;
create function private.telegram_execute_account_link(p_proof_id uuid,p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint)
returns boolean language plpgsql security definer set search_path=''
as $fn$
begin
 if not coalesce(private.telegram_account_execution_allowed(p_session_id,p_role),false) then return false;end if;
 return coalesce(private.telegram_link_account_with_proof(p_proof_id,p_session_id,p_role,p_telegram_id,p_replay_key,p_auth_date),false);
end;
$fn$;
create function private.telegram_execute_account_unlink(p_proof_id uuid,p_session_id uuid,p_role text)
returns boolean language plpgsql security definer set search_path=''
as $fn$
begin
 if not coalesce(private.telegram_account_execution_allowed(p_session_id,p_role),false) then return false;end if;
 return coalesce(private.telegram_unlink_account_with_proof(p_proof_id,p_session_id,p_role),false);
end;
$fn$;
create function private.telegram_execute_account_preferences(p_proof_id uuid,p_session_id uuid,p_role text,p_enabled boolean,p_locale text)
returns boolean language plpgsql security definer set search_path=''
as $fn$
begin
 if not coalesce(private.telegram_account_execution_allowed(p_session_id,p_role),false) then return false;end if;
 return coalesce(private.telegram_set_preferences_with_proof(p_proof_id,p_session_id,p_role,p_enabled,p_locale),false);
end;
$fn$;
revoke all on function private.telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint),
 private.telegram_execute_account_unlink(uuid,uuid,text),private.telegram_execute_account_preferences(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_account_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_account_owner;
alter function private.telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint) owner to pkaa_tg_account_owner;
alter function private.telegram_execute_account_unlink(uuid,uuid,text) owner to pkaa_tg_account_owner;
alter function private.telegram_execute_account_preferences(uuid,uuid,text,boolean,text) owner to pkaa_tg_account_owner;
revoke create on schema private from pkaa_tg_account_owner;
revoke pkaa_tg_account_owner from current_user;
do $guard$
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,'pkaa_tg_account_owner','SET') then raise exception 'Unexpected account installer SET path';end if;
 if has_schema_privilege('pkaa_tg_account_owner','private','CREATE') then raise exception 'Account owner retains schema CREATE';end if;
end;
$guard$;
-- No grants to runtime callers. Managed Auth RLS, replay conflict privileges,
-- exact role visibility, concurrent role changes and restricted execution
-- must pass disposable acceptance before considering activation.
