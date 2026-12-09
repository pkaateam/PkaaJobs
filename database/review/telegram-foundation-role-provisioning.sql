-- REVIEW ONLY: separate authorized provisioning closure for split owners.
-- Not a migration, not a runtime function, not a hosted operation.
-- Requires an already authorized PostgreSQL 16+ provisioning administrator.
-- Execute within the reviewed installation transaction after all temporary
-- ownership grants are removed and before the existing composition guard.
-- An unavailable authority must block installation; do not elevate installer.
-- This proposal deliberately does not discover or switch to provider roles.
do $provision$
declare
 account_owner oid:=to_regrole('pkaa_tg_account_owner');
 replay_owner oid:=to_regrole('pkaa_tg_replay_owner');
 target record;
begin
 if current_setting('server_version_num')::integer<160000 then
  raise exception 'Foundation provisioning requires PostgreSQL 16+';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) then
  raise exception 'Foundation provisioning authority unavailable' using errcode='42501';end if;
 if account_owner is null or replay_owner is null then
  raise exception 'Foundation provisioning owners unavailable';end if;
 if (select count(*) from pg_catalog.pg_roles where oid in (account_owner,replay_owner)
 and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))<>2 then
  raise exception 'Foundation provisioning owner attributes unsafe';end if;
 -- Never alter unexpected memberships or dependent grants. The only
 -- removable edge is a superuser-granted bootstrap ADMIN-only membership
 -- to an installer. Require a single common installer, not an owner.
 if exists(select 1 from pg_catalog.pg_auth_members m
 where m.member in (account_owner,replay_owner)) then
  raise exception 'Foundation provisioning unexpected owner membership';end if;
 if exists(select 1 from pg_catalog.pg_auth_members m
 where m.roleid in (account_owner,replay_owner)
 and (not m.admin_option or m.set_option or m.inherit_option
 or not exists(select 1 from pg_catalog.pg_roles g where g.oid=m.grantor and g.rolsuper)
 or not exists(select 1 from pg_catalog.pg_roles i where i.oid=m.member and i.rolcreaterole and not i.rolsuper))) then
  raise exception 'Foundation provisioning unexpected grant edge';end if;
 if (select count(distinct member) from pg_catalog.pg_auth_members where roleid in (account_owner,replay_owner))>1 then
  raise exception 'Foundation provisioning ambiguous installer';end if;
 -- Use supported REVOKE, never catalog mutation. RESTRICT refuses any
 -- dependent grants. No membership is created by this closure operation.
 for target in select r.rolname as owner_name,i.rolname as installer_name,g.rolname as grantor_name
 from pg_catalog.pg_auth_members m
 join pg_catalog.pg_roles r on r.oid=m.roleid
 join pg_catalog.pg_roles i on i.oid=m.member
 join pg_catalog.pg_roles g on g.oid=m.grantor
 where m.roleid in (account_owner,replay_owner)
 loop
  execute format('REVOKE %I FROM %I GRANTED BY %I RESTRICT',target.owner_name,target.installer_name,target.grantor_name);
 end loop;
 if exists(select 1 from pg_catalog.pg_auth_members m
 where m.roleid in (account_owner,replay_owner) or m.member in (account_owner,replay_owner)) then
  raise exception 'Foundation provisioning zero membership verification failed';end if;
end;
$provision$;
-- Mandatory independent acceptance: missing authority; unexpected SET,
-- INHERIT or ADMIN edge; multiple installers; dependent grant rejection;
-- exact authorized bootstrap removal and rollback. The existing full
-- composition guard is still mandatory, including all table/function ACLs.
-- No claim that a managed provider exposes this authority. Do not install
-- or invoke in production without separately reviewed provider approval.
