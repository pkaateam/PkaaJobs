-- REVIEW ONLY. Requires Foundation participant bridge and Telegram persistence.
-- Dedicated replay owner has INSERT only, no direct managed Auth privileges.
-- No runtime grants. Trusted server signature verification and exact consumed
-- operation proof binding remain mandatory in future account wrappers.
create role pkaa_tg_replay_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_replay_owner;
grant execute on function private.telegram_foundation_participant(uuid,text) to pkaa_tg_replay_owner;
grant insert(replay_key,expires_at) on private.telegram_identity_replays to pkaa_tg_replay_owner;
create policy tg_foundation_replay_insert on private.telegram_identity_replays
 for insert to pkaa_tg_replay_owner with check(expires_at>pg_catalog.clock_timestamp() and expires_at<=pg_catalog.clock_timestamp()+interval '331 seconds');
create function private.telegram_reserve_replay_via_foundation(p_session_id uuid,p_role text,p_replay_key text,p_auth_date bigint)
returns boolean language plpgsql security definer set search_path=''
as $fn$
declare actor uuid; epoch_now bigint; changed bigint;
begin
 if p_session_id is null or p_role is null or p_role not in ('candidate','employer')
 or p_replay_key is null or p_replay_key !~ '^[0-9a-f]{64}$'
 or p_auth_date is null or p_auth_date not between 0 and 999999999999 then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
 if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then return false;end if;
 -- No conflict target or RETURNING column: never require replay SELECT.
 -- The global unique key serializes concurrent duplicate reservations.
 -- Roll back the insertion if waiting for uniqueness outlasts freshness.
 begin
  insert into private.telegram_identity_replays(replay_key,expires_at)
  values(p_replay_key,pg_catalog.to_timestamp(p_auth_date+301))
  on conflict do nothing;
  get diagnostics changed=row_count;
  if changed<>1 then return false;end if;
  if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
   raise exception 'Replay session no longer valid' using errcode='PZ081';end if;
  epoch_now:=floor(extract(epoch from pg_catalog.clock_timestamp()))::bigint;
  if p_auth_date<epoch_now-300 or p_auth_date>epoch_now+30 then
   raise exception 'Replay freshness elapsed' using errcode='PZ081';end if;
 exception when sqlstate 'PZ081' then return false;
 end;
 return true;
end;
$fn$;
revoke all on function private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_replay_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_replay_owner;
alter function private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint) owner to pkaa_tg_replay_owner;
revoke create on schema private from pkaa_tg_replay_owner;
revoke pkaa_tg_replay_owner from current_user;
do $guard$
declare r text:='pkaa_tg_replay_owner'; f oid:=to_regprocedure('private.telegram_reserve_replay_via_foundation(uuid,text,text,bigint)');
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not rolcanlogin and not rolinherit and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication)
 or has_schema_privilege(r,'auth','USAGE') or has_schema_privilege(r,'private','CREATE')
 or has_any_column_privilege(r,'private.telegram_identity_replays','SELECT,UPDATE,REFERENCES')
 or has_table_privilege(r,'private.telegram_identity_replays','DELETE,TRUNCATE,TRIGGER')
 or not has_column_privilege(r,'private.telegram_identity_replays','replay_key','INSERT')
 or not has_column_privilege(r,'private.telegram_identity_replays','expires_at','INSERT')
 or has_any_column_privilege(r,'auth.users','SELECT,INSERT,UPDATE,REFERENCES')
 or has_any_column_privilege(r,'auth.sessions','SELECT,INSERT,UPDATE,REFERENCES')
 or has_any_column_privilege(r,'public.user_roles','SELECT,INSERT,UPDATE,REFERENCES')
 or pg_has_role(r,'authenticated','MEMBER') or pg_has_role(r,'service_role','MEMBER')
 then raise exception 'Unsafe Foundation replay capability';end if;
 if not exists(select 1 from pg_catalog.pg_class where oid='private.telegram_identity_replays'::regclass and relrowsecurity and relforcerowsecurity) then raise exception 'Replay forced RLS missing';end if;
 if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and p.prosecdef and p.proowner=to_regrole(r) and p.proconfig @> array['search_path=""']) then raise exception 'Unexpected Foundation replay wrapper configuration';end if;
 if exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner) then raise exception 'Premature replay execution grant';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,r,'SET') then raise exception 'Replay installer SET path retained';end if;
end;
$guard$;
-- No raw replay key visibility, deletion or refresh. No direct account owner
-- grants until proof-bound linking, concurrent uniqueness/freshness, and
-- rollback tests pass. Session denial exceptions propagate fail closed.
