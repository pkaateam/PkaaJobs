-- REVIEW ONLY. Claim isolation predicates, not authentication or live
-- authorization. Only trusted verified JWT context may reach these routines.
-- No managed Auth ACL changes, runtime grants or existing policy changes.
create function private.telegram_foundation_claim_identity()
returns table(actor_id uuid,session_id uuid)
language plpgsql stable security definer set search_path=''
as $fn$
declare actor uuid; claims jsonb; sid text;
begin
 begin
  actor:=auth.uid(); claims:=auth.jwt();
 exception when invalid_text_representation then return;
 end;
 sid:=claims->>'session_id';
 if actor is null or (claims->>'sub') is distinct from actor::text
 or (claims->>'role') is distinct from 'authenticated'
 or (claims->>'is_anonymous') is distinct from 'false'
 or sid is null or sid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 then return;end if;
 return query select actor,sid::uuid;
end;
$fn$;
create function private.telegram_foundation_owns_actor(p_actor uuid)
returns boolean language sql stable security definer set search_path=''
as $fn$
 select exists(select 1 from private.telegram_foundation_claim_identity() c where c.actor_id=p_actor)
$fn$;
create function private.telegram_foundation_owns_session(p_actor uuid,p_session uuid)
returns boolean language sql stable security definer set search_path=''
as $fn$
 select exists(select 1 from private.telegram_foundation_claim_identity() c where c.actor_id=p_actor and c.session_id=p_session)
$fn$;
revoke all on function private.telegram_foundation_claim_identity(),private.telegram_foundation_owns_actor(uuid),private.telegram_foundation_owns_session(uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $guard$
declare f text; p oid; r text;
begin
 foreach f in array array['telegram_foundation_claim_identity()','telegram_foundation_owns_actor(uuid)','telegram_foundation_owns_session(uuid,uuid)'] loop
  p:=to_regprocedure('private.'||f);
  if not exists(select 1 from pg_catalog.pg_proc x where x.oid=p and x.prosecdef and x.provolatile='s' and x.proconfig @> array['search_path=""']) then raise exception 'Unexpected Foundation identity configuration';end if;
  if exists(select 1 from pg_catalog.pg_proc x cross join lateral aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a where x.oid=p and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'Public Foundation identity exposed';end if;
  -- Reject grants to unlisted roles as well as known application callers.
  if exists(select 1 from pg_catalog.pg_proc x cross join lateral aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a where x.oid=p and a.grantee<>x.proowner and a.privilege_type='EXECUTE') then raise exception 'Unexpected non-owner Foundation identity execution ACL';end if;
  foreach r in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator','pkaa_telegram_account','pkaa_tg_account_owner','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'] loop
   if to_regrole(r) is not null then
    if has_function_privilege(r,p,'EXECUTE') then raise exception 'Premature Foundation identity grant';end if;
   end if;
  end loop;
 end loop;
end;
$guard$;
-- Future policies: actor-only rows use owns_actor(user_id); proof rows
-- use owns_session(user_id,session_id). These predicates do not check
-- current session expiry, role, suspension or administrator exclusion.
-- Every mutation must separately invoke the locked participant bridge,
-- including revalidation after potentially blocking locks.
-- No raw identity grant to the restricted RLS owner is required.
-- Acceptance: malformed/missing claims, actor/session substitution,
-- anonymous/elevated claims, effective ACLs and live session revocation.
