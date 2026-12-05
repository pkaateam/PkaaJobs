-- REVIEW ONLY. Requires telegram-confirmation-challenges.sql and
-- telegram-evidence-writer-wrappers.sql. No hosted apply or runtime grants.
-- Keep preparation, approval consumption, and confirmation persistence separate.
create role pkaa_telegram_confirmation_challenge nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_challenge_prepare_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_challenge_confirm_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,auth,public to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
grant execute on function auth.uid(),auth.jwt(),private.communication_lock_participant_session(uuid,text)
 to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
grant select(user_id,role) on public.user_roles to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner;
create policy tg_challenge_foundation_roles_read on public.user_roles for select to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_challenge_foundation_session_read on auth.sessions for select to pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner
 using(user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant insert(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at),
 select(challenge_id) on private.telegram_confirmation_challenges to pkaa_tg_challenge_prepare_owner;
create policy tg_challenge_prepare_insert on private.telegram_confirmation_challenges for insert to pkaa_tg_challenge_prepare_owner
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated'
 and auth.jwt()->>'is_anonymous'='false' and consumed_at is null and revoked_at is null and approval_reference is null
 and issued_at<=clock_timestamp() and expires_at>clock_timestamp());
-- SELECT is needed only for INSERT RETURNING challenge_id.
create policy tg_challenge_prepare_return on private.telegram_confirmation_challenges for select to pkaa_tg_challenge_prepare_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at,approval_reference),
 update(consumed_at,approval_reference) on private.telegram_confirmation_challenges to pkaa_tg_challenge_confirm_owner;
create policy tg_challenge_confirm_read on private.telegram_confirmation_challenges for select to pkaa_tg_challenge_confirm_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_challenge_confirm_consume on private.telegram_confirmation_challenges for update to pkaa_tg_challenge_confirm_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false'
 and consumed_at is null and revoked_at is null and approval_reference is null)
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false'
 and consumed_at is not null and revoked_at is null and approval_reference is not null);
-- Route only the existing internal confirmation write through its isolated
-- definer. The new confirmation owner receives no direct evidence table access.
-- Replace the single internal call, preserving all other checks and atomicity.
-- The confirmation routine is altered separately in the same review sequence.
grant execute on function private.telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)
 to pkaa_tg_challenge_confirm_owner;
grant execute on function private.telegram_create_confirmation_challenge(uuid,uuid,text,text,text,timestamptz,timestamptz)
 to pkaa_tg_challenge_prepare_owner;
grant execute on function private.telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)
 to pkaa_tg_challenge_confirm_owner;
revoke pkaa_telegram_confirmation_challenge,pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner from current_user;
do $guard$
declare r text; other_role text; t text;
begin
 foreach r in array array['pkaa_telegram_confirmation_challenge','pkaa_tg_challenge_prepare_owner','pkaa_tg_challenge_confirm_owner'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or has_schema_privilege(r,'private','CREATE') then raise exception 'Unsafe challenge capability';end if;
  foreach other_role in array array['pkaa_telegram_confirmation_challenge','pkaa_tg_challenge_prepare_owner','pkaa_tg_challenge_confirm_owner',
  'pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner','pkaa_tg_proof_issuer_owner','pkaa_telegram_proof_issuer',
  'pkaa_tg_account_owner','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai',
  'pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator','anon','authenticated','service_role'] loop
   if r<>other_role and (pg_has_role(r,other_role,'MEMBER') or pg_has_role(other_role,r,'MEMBER')) then raise exception 'Challenge role membership exposed';end if;
  end loop;
  foreach t in array array['telegram_provider_reauth_events','telegram_operation_confirmations','telegram_reauthentication_proofs'] loop
   if has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,'private.'||t,'DELETE,TRUNCATE,TRIGGER') then raise exception 'Challenge direct evidence access';end if;
  end loop;
 end loop;
 if has_any_column_privilege('pkaa_tg_challenge_prepare_owner','private.telegram_confirmation_challenges','UPDATE')
 or has_any_column_privilege('pkaa_tg_challenge_confirm_owner','private.telegram_confirmation_challenges','INSERT')
 or has_any_column_privilege('pkaa_telegram_confirmation_challenge','private.telegram_confirmation_challenges','SELECT,INSERT,UPDATE')
 or has_function_privilege('pkaa_telegram_confirmation_challenge','private.telegram_create_confirmation_challenge(uuid,uuid,text,text,text,timestamptz,timestamptz)','EXECUTE')
 or has_function_privilege('pkaa_telegram_confirmation_challenge','private.telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)','EXECUTE')
 then raise exception 'Challenge capability overlap or premature activation';end if;
end;
$guard$;
-- Independent trusted approval verification, real Foundation visibility and
-- restricted execution acceptance remain mandatory. No runtime caller grant.
