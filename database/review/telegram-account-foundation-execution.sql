-- REVIEW ONLY. Alternative to the legacy direct-Auth execution capability.
-- Requires telegram-account-foundation-rls, participant bridge, proof consumer,
-- operation digest, dedicated replay owner and the split proof-bound link/
-- preferences proposals. Do not install the competing direct-replay variant.
-- No runtime caller grants, managed Auth changes or hosted deployment.
do $preflight$
begin
 if to_regrole('pkaa_tg_account_owner') is null or to_regrole('pkaa_tg_replay_owner') is null
 or to_regprocedure('private.telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint)') is not null
 or to_regprocedure('private.telegram_link_via_foundation_with_proof(uuid,uuid,text,bigint,text,bigint)') is not null
 or to_regrole('pkaa_tg_foundation_account_owner') is not null
 or to_regprocedure('private.telegram_execute_foundation_account_link(uuid,uuid,text,bigint,text,bigint)') is not null
 or to_regprocedure('private.telegram_execute_foundation_account_unlink(uuid,uuid,text)') is not null
 or to_regprocedure('private.telegram_execute_foundation_account_preferences(uuid,uuid,text,boolean,text)') is not null
 then raise exception 'Incompatible Foundation execution prerequisites';end if;
end;
$preflight$;
-- Only this internal owner receives invoker helper execution. No direct
-- replay table grants. Use the actual replay wrapper owner to grant EXECUTE.
grant execute on function private.telegram_foundation_participant(uuid,text),
 private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text),
 private.telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text),
 private.telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_via_foundation_proof(uuid,uuid,text),
 private.telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)
 to pkaa_tg_account_owner;
grant pkaa_tg_replay_owner to current_user with set true,inherit false;
set local role pkaa_tg_replay_owner;
grant execute on function private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint) to pkaa_tg_account_owner;
reset role;
revoke pkaa_tg_replay_owner from current_user;
create function private.telegram_execute_foundation_link(p_proof uuid,p_session uuid,p_role text,p_telegram bigint,p_replay text,p_auth_date bigint)
returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_link_via_foundation_proof(p_proof,p_session,p_role,p_telegram,p_replay,p_auth_date)
$fn$;
create function private.telegram_execute_foundation_unlink(p_proof uuid,p_session uuid,p_role text)
returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_unlink_via_foundation_proof(p_proof,p_session,p_role)
$fn$;
create function private.telegram_execute_foundation_preferences(p_proof uuid,p_session uuid,p_role text,p_enabled boolean,p_locale text)
returns boolean language sql security definer set search_path=''
as $fn$
 select private.telegram_preferences_via_foundation_proof(p_proof,p_session,p_role,p_enabled,p_locale)
$fn$;
revoke all on function private.telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint),
 private.telegram_execute_foundation_unlink(uuid,uuid,text),private.telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_account_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_account_owner;
alter function private.telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint) owner to pkaa_tg_account_owner;
alter function private.telegram_execute_foundation_unlink(uuid,uuid,text) owner to pkaa_tg_account_owner;
alter function private.telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text) owner to pkaa_tg_account_owner;
revoke create on schema private from pkaa_tg_account_owner;
revoke pkaa_tg_account_owner from current_user;
do $guard$
declare r text:='pkaa_tg_account_owner'; sig text; f oid; t text;
begin
 foreach sig in array array['telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_foundation_unlink(uuid,uuid,text)','telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)'] loop
  f:=to_regprocedure('private.'||sig);
  if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and p.prosecdef and p.proowner=to_regrole(r) and p.prorettype='boolean'::regtype and p.proconfig @> array['search_path=""'])
  or exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner)
  then raise exception 'Unsafe Foundation execution wrapper';end if;
 end loop;
 foreach sig in array array['telegram_foundation_participant(uuid,text)','telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text)','telegram_link_via_foundation_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)','telegram_reserve_replay_via_foundation(uuid,text,text,bigint)'] loop
  if not has_function_privilege(r,'private.'||sig,'EXECUTE') then raise exception 'Foundation execution helper grant ineffective';end if;
 end loop;
 -- Revalidate both owners at the final composition boundary, rather than
 -- relying on the earlier individual installation guards.
 if (select count(*) from pg_catalog.pg_roles where rolname in (r,'pkaa_tg_replay_owner') and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))<>2
 then raise exception 'Unsafe composed Foundation owner attributes';end if;
 if pg_has_role('pkaa_tg_replay_owner',r,'MEMBER') then raise exception 'Replay owner inherits account capability';end if;
 -- PostgreSQL 16+ automatically grants ADMIN on a role created by a
 -- non-superuser CREATEROLE installer. Revoking the installer's temporary
 -- SET grant does not necessarily remove that bootstrap-granted membership.
 -- Diagnose this boundary separately, without accepting ADMIN-only grants:
 -- ADMIN can recreate SET/INHERIT access. A provider-authorized provisioning
 -- path must remove it; never mutate pg_auth_members or grant superuser.
 if exists(select 1 from pg_catalog.pg_auth_members m
  join pg_catalog.pg_roles grantor on grantor.oid=m.grantor
  where m.roleid in (to_regrole(r),to_regrole('pkaa_tg_replay_owner'))
  and m.member=to_regrole(current_user) and m.admin_option
  and not m.set_option and not m.inherit_option and grantor.rolsuper)
 then raise exception 'Composed Foundation bootstrap admin membership retained';end if;
 -- Keep zero membership mandatory, but distinguish actionable residual
 -- capabilities without exposing role names, identities or raw catalog rows.
 if exists(select 1 from pg_catalog.pg_auth_members m where (m.roleid in (to_regrole(r),to_regrole('pkaa_tg_replay_owner')) or m.member in (to_regrole(r),to_regrole('pkaa_tg_replay_owner'))) and m.set_option)
 then raise exception 'Composed Foundation owner SET membership retained';end if;
 if exists(select 1 from pg_catalog.pg_auth_members m where (m.roleid in (to_regrole(r),to_regrole('pkaa_tg_replay_owner')) or m.member in (to_regrole(r),to_regrole('pkaa_tg_replay_owner'))) and m.inherit_option)
 then raise exception 'Composed Foundation owner INHERIT membership retained';end if;
 if exists(select 1 from pg_catalog.pg_auth_members m where (m.roleid in (to_regrole(r),to_regrole('pkaa_tg_replay_owner')) or m.member in (to_regrole(r),to_regrole('pkaa_tg_replay_owner'))) and m.admin_option)
 then raise exception 'Composed Foundation owner ADMIN membership retained';end if;
 if exists(select 1 from pg_catalog.pg_auth_members m where m.roleid in (to_regrole(r),to_regrole('pkaa_tg_replay_owner')) or m.member in (to_regrole(r),to_regrole('pkaa_tg_replay_owner'))) then raise exception 'Composed Foundation owner membership retained';end if;
 if has_function_privilege('pkaa_tg_replay_owner','private.telegram_execute_foundation_link(uuid,uuid,text,bigint,text,bigint)','EXECUTE') or has_function_privilege('pkaa_tg_replay_owner','private.telegram_execute_foundation_unlink(uuid,uuid,text)','EXECUTE') or has_function_privilege('pkaa_tg_replay_owner','private.telegram_execute_foundation_preferences(uuid,uuid,text,boolean,text)','EXECUTE') or has_function_privilege('pkaa_tg_replay_owner','private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)','EXECUTE') then raise exception 'Replay owner account execution bypass';end if;
 if not has_column_privilege('pkaa_tg_replay_owner','private.telegram_identity_replays','replay_key','INSERT') or not has_column_privilege('pkaa_tg_replay_owner','private.telegram_identity_replays','expires_at','INSERT') or has_any_column_privilege('pkaa_tg_replay_owner','private.telegram_identity_replays','SELECT,UPDATE,REFERENCES') or has_table_privilege('pkaa_tg_replay_owner','private.telegram_identity_replays','DELETE,TRUNCATE,TRIGGER') then raise exception 'Composed replay insert-only boundary failed';end if;
 foreach t in array array['auth.users','auth.sessions','public.user_roles'] loop
  if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES')
  or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
  or has_any_column_privilege('pkaa_tg_replay_owner',t,'SELECT,INSERT,UPDATE,REFERENCES')
  or has_table_privilege('pkaa_tg_replay_owner',t,'DELETE,TRUNCATE,TRIGGER')
  then raise exception 'Composed Foundation owner has direct identity table capability';end if;
 end loop;
 if has_schema_privilege('pkaa_tg_replay_owner','auth','USAGE') or has_schema_privilege('pkaa_tg_replay_owner','private','CREATE')
 then raise exception 'Replay owner exceeds schema capability';end if;
 if has_schema_privilege(r,'auth','USAGE') or has_schema_privilege(r,'private','CREATE')
 or has_any_column_privilege(r,'private.telegram_identity_replays','SELECT,INSERT,UPDATE,REFERENCES')
 or has_table_privilege(r,'private.telegram_identity_replays','DELETE,TRUNCATE,TRIGGER')
 or pg_has_role(r,'pkaa_tg_replay_owner','MEMBER')
 or has_function_privilege(r,'private.telegram_foundation_claim_identity()','EXECUTE')
 then raise exception 'Foundation execution owner exceeds capability';end if;
 foreach t in array array['telegram_reauthentication_proofs','telegram_account_links','telegram_notification_preferences','telegram_identity_replays'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Foundation execution requires forced RLS';end if;
 end loop;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and
 (pg_has_role(current_user,r,'SET') or pg_has_role(current_user,'pkaa_tg_replay_owner','SET')) then raise exception 'Foundation execution installer SET path retained';end if;
end;
$guard$;
-- Test only with a disposable caller granted the three closed wrappers
-- by the actual account owner. Never grant that caller the owner role,
-- helper functions, direct replay/proof access or managed Auth privileges.
-- Full lifecycle, concurrency, expiry and rollback tests remain mandatory.
-- Keep existing release acceptance unchanged until equivalent review passes.
