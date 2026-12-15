-- REVIEW ONLY. Requires telegram-foundation-account-capability.sql.
-- The dedicated non-login owner executes only proof-bound operations.
-- No runtime caller grants, managed Auth changes or legacy replacement.
create function private.telegram_execute_foundation_account_link(
 p_proof_id uuid,p_session_id uuid,p_role text,p_telegram_id bigint,p_replay_key text,p_auth_date bigint
) returns boolean language sql security definer set search_path=''
as $fn$
 select coalesce(private.telegram_link_via_foundation_with_proof(p_proof_id,p_session_id,p_role,p_telegram_id,p_replay_key,p_auth_date),false)
$fn$;
create function private.telegram_execute_foundation_account_unlink(
 p_proof_id uuid,p_session_id uuid,p_role text
) returns boolean language sql security definer set search_path=''
as $fn$
 select coalesce(private.telegram_unlink_via_foundation_with_proof(p_proof_id,p_session_id,p_role),false)
$fn$;
create function private.telegram_execute_foundation_account_preferences(
 p_proof_id uuid,p_session_id uuid,p_role text,p_enabled boolean,p_locale text
) returns boolean language sql security definer set search_path=''
as $fn$
 select coalesce(private.telegram_preferences_via_foundation_with_proof(p_proof_id,p_session_id,p_role,p_enabled,p_locale),false)
$fn$;
revoke all on function private.telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint),
 private.telegram_execute_foundation_account_unlink(uuid,uuid,text),
 private.telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;

-- Transfer ownership without giving the owner lasting schema creation or
-- granting the installer a persistent path to assume the execution role.
grant pkaa_tg_foundation_account_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_foundation_account_owner;
alter function private.telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint) owner to pkaa_tg_foundation_account_owner;
alter function private.telegram_execute_foundation_account_unlink(uuid,uuid,text) owner to pkaa_tg_foundation_account_owner;
alter function private.telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text) owner to pkaa_tg_foundation_account_owner;
revoke create on schema private from pkaa_tg_foundation_account_owner;
revoke pkaa_tg_foundation_account_owner from current_user;

do $guard$
declare r text:='pkaa_tg_foundation_account_owner'; sig text; f oid; caller text;
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not rolcanlogin and not rolinherit and not rolsuper and not rolcreaterole and not rolcreatedb and not rolreplication and not rolbypassrls)
 or not has_schema_privilege(r,'private','USAGE')
 or has_schema_privilege(r,'private','CREATE') or has_schema_privilege(r,'auth','USAGE')
 then raise exception 'Foundation account execution owner boundary failed';end if;
 if exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
 then raise exception 'Foundation account execution membership retained';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper)
 and pg_has_role(current_user,r,'SET') then raise exception 'Foundation account installer SET path retained';end if;
 foreach sig in array array[
 'telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)',
 'telegram_execute_foundation_account_unlink(uuid,uuid,text)',
 'telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)'] loop
  f:=to_regprocedure('private.'||sig);
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles o on o.oid=p.proowner
   where p.oid=f and o.rolname=r and p.prosecdef and p.provolatile='v'
   and p.proconfig @> array['search_path=""'] and p.prorettype='boolean'::regtype)
  then raise exception 'Foundation account wrapper configuration mismatch';end if;
  if exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
   where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner)
  then raise exception 'Premature Foundation account wrapper grant';end if;
  foreach caller in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator',
   'pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot',
   'pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'] loop
   if to_regrole(caller) is not null then
    if has_function_privilege(caller,f,'EXECUTE') then raise exception 'Unexpected effective Foundation account wrapper execution';end if;
   end if;
  end loop;
 end loop;
end;
$guard$;
-- No production role grants. Restricted synthetic caller acceptance must
-- temporarily grant only these three wrappers as their actual owner,
-- validate proof binding, replay, consent, actor isolation and rollback,
-- revoke every fixture privilege, then roll back all review objects.
-- The existing account authorization gate remains unchanged.
