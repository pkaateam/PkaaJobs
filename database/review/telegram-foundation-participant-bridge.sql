-- REVIEW ONLY: alternative to granting a restricted Telegram owner access
-- to the managed Auth schema. Requires communication-session-locks.sql.
-- No runtime grants, managed Auth ACL/RLS changes, provider role membership
-- or changes to existing account acceptance. This is a separate review gate.
-- The existing Foundation lock owner must already have the required rights.
-- Trusted server verified claims are mandatory; this is not JWT validation.
create function private.telegram_foundation_participant(p_session_id uuid,p_role text)
returns uuid language plpgsql security definer set search_path=''
as $fn$
declare actor uuid:=auth.uid();
begin
 if actor is null or p_session_id is null or p_role is null
 or p_role not in ('candidate','employer')
 or (auth.jwt()->>'sub') is distinct from actor::text
 or (auth.jwt()->>'session_id') is distinct from p_session_id::text
 or (auth.jwt()->>'role') is distinct from 'authenticated'
 or (auth.jwt()->>'is_anonymous') is distinct from 'false'
 then return null;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 -- Require an unambiguous actual role, not just a matching membership.
 if (select count(*) from public.user_roles r where r.user_id=actor)<>1
 or not exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text=p_role)
 then return null;end if;
 if not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor
 and (s.not_after is null or s.not_after>pg_catalog.clock_timestamp()))
 then return null;end if;
 return actor;
end;
$fn$;
revoke all on function private.telegram_foundation_participant(uuid,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $bridge_guard$
declare p oid:=to_regprocedure('private.telegram_foundation_participant(uuid,text)'); r text;
begin
 if not exists(select 1 from pg_catalog.pg_proc x where x.oid=p and x.prosecdef
 and x.proconfig @> array['search_path=""'] and x.prorettype='uuid'::regtype)
 then raise exception 'Unexpected Foundation bridge configuration';end if;
 if exists(select 1 from pg_catalog.pg_proc x cross join lateral aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a
 where x.oid=p and a.grantee=0 and a.privilege_type='EXECUTE')
 then raise exception 'Public Foundation bridge exposed';end if;
 -- The bridge may use only the already reviewed Foundation lock trust
 -- boundary. Do not accept a different installer/owner silently.
 if not exists(select 1 from pg_catalog.pg_proc x
 join pg_catalog.pg_proc l on l.oid=to_regprocedure('private.communication_lock_participant_session(uuid,text)')
 where x.oid=p and x.proowner=l.proowner and l.prosecdef
 and l.proconfig @> array['search_path=""'])
 then raise exception 'Unexpected Foundation bridge owner';end if;
 -- Closed ACL must apply to every non-owner role, not just the named
 -- application roles. Reject default privileges and unlisted grantors too.
 if exists(select 1 from pg_catalog.pg_proc x cross join lateral aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a
 where x.oid=p and a.privilege_type='EXECUTE' and a.grantee<>x.proowner)
 then raise exception 'Unexpected non-owner Foundation bridge execution ACL';end if;
 foreach r in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_tg_account_owner'] loop
  if to_regrole(r) is not null then
   if has_function_privilege(r,p,'EXECUTE') then raise exception 'Premature Foundation bridge execution grant';end if;
  end if;
 end loop;
end;
$bridge_guard$;
-- Only identity for the exact current participant is returned. No arbitrary
-- user/session query, role list, session expiry disclosure or Foundation writes.
-- Before integration: verify actual provider owner rights, restricted caller
-- with NO Auth schema/table privileges, invalid/foreign/expired/admin claims,
-- lock contention and revocation, then review every dependent RLS predicate
-- and proof helper. Never treat this proposal as passing the existing gate.
