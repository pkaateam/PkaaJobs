-- REVIEW ONLY: dedicated owner for proof-bound account execution.
-- Requires telegram-server-capabilities.sql, communication-session-locks.sql,
-- telegram-proof-bound-account.sql and all its prerequisites.
-- No caller EXECUTE grants or runtime membership until restricted acceptance.
create role pkaa_tg_account_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,public to pkaa_tg_account_owner;
-- Managed Auth may be owned by a separate provider role. Grant only the
-- originally reviewed USAGE capability, using that existing owner solely
-- when the installer already has an authorized SET ROLE path. Do not
-- create memberships, alter provider ownership or grant to runtime callers.
do $auth_schema_grant$
declare installer name:=current_user; schema_owner name;
begin
 if not has_schema_privilege('pkaa_tg_account_owner','auth','USAGE') then
  if has_schema_privilege(installer,'auth','USAGE WITH GRANT OPTION') then
   grant usage on schema auth to pkaa_tg_account_owner;
  else
   select r.rolname into schema_owner
   from pg_catalog.pg_namespace n join pg_catalog.pg_roles r on r.oid=n.nspowner
   where n.nspname='auth';
   if schema_owner is null or not pg_has_role(session_user,schema_owner,'SET') then
    raise exception 'Foundation account owner missing authorized Auth schema grantor' using errcode='42501';
   end if;
   execute format('set local role %I',schema_owner);
   grant usage on schema auth to pkaa_tg_account_owner;
   execute format('set local role %I',installer);
  end if;
 end if;
 if current_user<>installer or not has_schema_privilege('pkaa_tg_account_owner','auth','USAGE') then
  raise exception 'Foundation account owner missing Auth schema usage' using errcode='42501';
 end if;
end $auth_schema_grant$;
grant execute on function auth.uid(),auth.jwt() to pkaa_tg_account_owner;
grant execute on function private.communication_lock_participant_session(uuid,text) to pkaa_tg_account_owner;
-- Read-only Foundation columns required by existing invoker checks.
-- Existing Foundation RLS must permit these actor-scoped reads; otherwise
-- execution fails closed. Do not grant broad access or alter protected policies.
grant select(user_id,role) on public.user_roles to pkaa_tg_account_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_account_owner;

-- PostgreSQL may emit a warning instead of an error for a GRANT that
-- the installer is not authorized to perform. Require the effective
-- capability before installing any dependent account policy or wrapper.
-- Managed Auth privileges require the authorized provider-side grantor;
-- never compensate with broader grants, role inheritance or disabled RLS.
do $foundation_capability_guard$
declare owner_name text:='pkaa_tg_account_owner';
begin
 if not has_schema_privilege(owner_name,'auth','USAGE') then
  raise exception 'Foundation account owner missing Auth schema usage' using errcode='42501';
 end if;
 if not has_schema_privilege(owner_name,'public','USAGE') or not has_schema_privilege(owner_name,'private','USAGE') then
  raise exception 'Foundation account owner missing application schema usage' using errcode='42501';
 end if;
 if not has_function_privilege(owner_name,'auth.uid()','EXECUTE') or not has_function_privilege(owner_name,'auth.jwt()','EXECUTE') then
  raise exception 'Foundation account owner missing Auth claim function execute' using errcode='42501';
 end if;
 if not has_column_privilege(owner_name,'auth.sessions','id','SELECT')
 or not has_column_privilege(owner_name,'auth.sessions','user_id','SELECT')
 or not has_column_privilege(owner_name,'auth.sessions','not_after','SELECT') then
  raise exception 'Foundation account owner missing scoped session column access' using errcode='42501';
 end if;
 if not has_column_privilege(owner_name,'public.user_roles','user_id','SELECT')
 or not has_column_privilege(owner_name,'public.user_roles','role','SELECT') then
  raise exception 'Foundation account owner missing scoped role column access' using errcode='42501';
 end if;
 if not has_function_privilege(owner_name,'private.communication_lock_participant_session(uuid,text)','EXECUTE') then
  raise exception 'Foundation account owner missing participant lock execute' using errcode='42501';
 end if;
 if has_any_column_privilege(owner_name,'auth.sessions','INSERT,UPDATE')
 or has_any_column_privilege(owner_name,'public.user_roles','INSERT,UPDATE')
 or has_table_privilege(owner_name,'auth.sessions','DELETE,TRUNCATE')
 or has_table_privilege(owner_name,'public.user_roles','DELETE,TRUNCATE') then
  raise exception 'Unexpected Foundation account owner write privilege' using errcode='42501';
 end if;
 if not exists(select 1 from pg_catalog.pg_class where oid='auth.sessions'::regclass and relrowsecurity)
 or not exists(select 1 from pg_catalog.pg_class where oid='public.user_roles'::regclass and relrowsecurity) then
  raise exception 'Foundation row security prerequisite unavailable' using errcode='42501';
 end if;
end $foundation_capability_guard$;

-- The Foundation role SELECT policy applies only to authenticated. A narrow
-- additional policy exposes the actor's own role rows to this owner, including
-- admin membership. No membership in authenticated and no Foundation writes.
create policy tg_account_foundation_roles_read on public.user_roles for select to pkaa_tg_account_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
-- Managed Auth sessions must already have RLS enabled, as verified above.
-- Session visibility is limited to the exact actor and verified session.
-- Never alter provider RLS settings to make the proposal pass.
create policy tg_account_foundation_session_read on auth.sessions for select to pkaa_tg_account_owner
 using(user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant select(proof_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at),
 update(consumed_at) on private.telegram_reauthentication_proofs to pkaa_tg_account_owner;
create policy tg_account_proof_read on private.telegram_reauthentication_proofs for select to pkaa_tg_account_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id');
create policy tg_account_proof_consume on private.telegram_reauthentication_proofs for update to pkaa_tg_account_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is null and revoked_at is null)
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is not null and revoked_at is null);
grant select(user_id),insert(user_id,telegram_user_id),delete on private.telegram_account_links to pkaa_tg_account_owner;
create policy tg_account_link_read on private.telegram_account_links for select to pkaa_tg_account_owner using(user_id=auth.uid());
create policy tg_account_link_insert on private.telegram_account_links for insert to pkaa_tg_account_owner with check(user_id=auth.uid());
create policy tg_account_link_delete on private.telegram_account_links for delete to pkaa_tg_account_owner using(user_id=auth.uid());
grant insert(replay_key,expires_at) on private.telegram_identity_replays to pkaa_tg_account_owner;
-- Replay insertion does not grant visibility into other accounts' replay keys.
create policy tg_account_replay_insert on private.telegram_identity_replays for insert to pkaa_tg_account_owner
 with check(auth.uid() is not null and expires_at>clock_timestamp());
grant select(user_id,enabled,locale),insert(user_id,enabled,locale),update(enabled,locale) on private.telegram_notification_preferences to pkaa_tg_account_owner;
create policy tg_account_preferences_read on private.telegram_notification_preferences for select to pkaa_tg_account_owner using(user_id=auth.uid());
create policy tg_account_preferences_insert on private.telegram_notification_preferences for insert to pkaa_tg_account_owner with check(user_id=auth.uid() and enabled=false and locale='en');
create policy tg_account_preferences_update on private.telegram_notification_preferences for update to pkaa_tg_account_owner using(user_id=auth.uid()) with check(user_id=auth.uid());
grant execute on function private.telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text),
 private.telegram_consume_reauthentication_proof(uuid,uuid,text,text,text),
 private.telegram_link_account(uuid,text,bigint,text,bigint),
 private.telegram_unlink_account(uuid,text),
 private.telegram_set_notification_preferences(uuid,text,boolean,text) to pkaa_tg_account_owner;
-- Keep entry points invoker-only at this stage. Do not install callable
-- SECURITY DEFINER wrappers until Foundation visibility and restricted tests pass.
revoke all on function private.telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint),
 private.telegram_unlink_account_with_proof(uuid,uuid,text),
 private.telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)
 from pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_telegram_user_notice,pkaa_telegram_founder_notice;
-- Role creation can establish installer ADMIN membership. Remove it.
revoke pkaa_tg_account_owner from current_user;
-- Review gate: Foundation RLS visibility (especially admin membership),
-- replay ON CONFLICT privileges, FK cascades and locking must be verified.
-- No proof issuance or evidence writing privileges are granted.
