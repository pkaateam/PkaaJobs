-- REVIEW ONLY: dedicated owner for proof-bound account execution.
-- Requires telegram-server-capabilities.sql, communication-session-locks.sql,
-- telegram-proof-bound-account.sql and all its prerequisites.
-- No caller EXECUTE grants or runtime membership until restricted acceptance.
create role pkaa_tg_account_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,auth,public to pkaa_tg_account_owner;
grant execute on function auth.uid(),auth.jwt() to pkaa_tg_account_owner;
grant execute on function private.communication_lock_participant_session(uuid,text) to pkaa_tg_account_owner;
-- Read-only Foundation columns required by existing invoker checks.
-- Existing Foundation RLS must permit these actor-scoped reads; otherwise
-- execution fails closed. Do not grant broad access or alter protected policies.
grant select(user_id,role) on public.user_roles to pkaa_tg_account_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_account_owner;
-- The Foundation role SELECT policy applies only to authenticated. A narrow
-- additional policy exposes the actor's own role rows to this owner, including
-- admin membership. No membership in authenticated and no Foundation writes.
create policy tg_account_foundation_roles_read on public.user_roles for select to pkaa_tg_account_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
-- Managed Auth may enable RLS. Keep any newly permitted session visibility
-- limited to the exact actor and verified session claim. If RLS is disabled,
-- the owner still has SELECT privileges only on the three required columns;
-- the application functions explicitly filter both IDs. Review this managed
-- table configuration before activation; do not alter provider RLS settings.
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
