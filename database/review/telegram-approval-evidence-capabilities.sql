-- REVIEW ONLY. Requires approval ledger, atomic consumption and isolated
-- confirmation writer. No callable runtime wrappers, hosted apply or login.
-- Role-specific Foundation visibility must be verified in disposable CI.
create role pkaa_tg_approval_record_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_approval_read_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_approval_revoke_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_approval_consume_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,auth,public to pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
grant execute on function auth.uid(),auth.jwt(),private.communication_lock_participant_session(uuid,text) to pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
grant select(user_id,role) on public.user_roles to pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
create policy tg_approval_foundation_roles_read on public.user_roles for select to pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_approval_foundation_session_read on auth.sessions for select to pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner
 using(user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');

-- Recording and revocation require a row lock but cannot change challenge
-- contents. PostgreSQL locking SELECT requires an UPDATE privilege; a
-- restrictive WITH CHECK false policy prohibits actual updates.
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at,approval_reference),
 update(challenge_id) on private.telegram_confirmation_challenges to pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner;
create policy tg_approval_challenge_lock_read on private.telegram_confirmation_challenges for select to pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_approval_challenge_lock_only on private.telegram_confirmation_challenges for update to pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false') with check(false);
create policy tg_approval_challenge_no_write on private.telegram_confirmation_challenges as restrictive for update to pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner
 using(true) with check(false);
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at,approval_reference),
 update(consumed_at,approval_reference) on private.telegram_confirmation_challenges to pkaa_tg_approval_consume_owner;
create policy tg_approval_consume_challenge_read on private.telegram_confirmation_challenges for select to pkaa_tg_approval_consume_owner using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_approval_consume_challenge_update on private.telegram_confirmation_challenges for update to pkaa_tg_approval_consume_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is null and revoked_at is null and approval_reference is null)
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is not null and revoked_at is null and approval_reference is not null);

grant insert(approval_reference,challenge_id,user_id,session_id,participant_role,operation,operation_digest,issuer,signature,approved_at,expires_at,recorded_at),
 select(approval_reference) on private.telegram_approval_evidence to pkaa_tg_approval_record_owner;
create policy tg_approval_record_insert on private.telegram_approval_evidence for insert to pkaa_tg_approval_record_owner
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is null and revoked_at is null and expires_at>clock_timestamp());
create policy tg_approval_record_return on private.telegram_approval_evidence for select to pkaa_tg_approval_record_owner using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant select(approval_reference,challenge_id,user_id,session_id,participant_role,operation,operation_digest,issuer,signature,approved_at,expires_at,recorded_at,consumed_at,revoked_at)
 on private.telegram_approval_evidence to pkaa_tg_approval_read_owner,pkaa_tg_approval_consume_owner;
create policy tg_approval_signed_read on private.telegram_approval_evidence for select to pkaa_tg_approval_read_owner,pkaa_tg_approval_consume_owner using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant select(approval_reference,challenge_id,user_id,session_id,participant_role,recorded_at,consumed_at,revoked_at),update(revoked_at)
 on private.telegram_approval_evidence to pkaa_tg_approval_revoke_owner;
create policy tg_approval_revoke_read on private.telegram_approval_evidence for select to pkaa_tg_approval_revoke_owner using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_approval_revoke_once on private.telegram_approval_evidence for update to pkaa_tg_approval_revoke_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is null and revoked_at is null)
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is null and revoked_at is not null);
grant update(consumed_at) on private.telegram_approval_evidence to pkaa_tg_approval_consume_owner;
create policy tg_approval_consume_once on private.telegram_approval_evidence for update to pkaa_tg_approval_consume_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is null and revoked_at is null and expires_at>clock_timestamp())
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false' and consumed_at is not null and revoked_at is null and consumed_at<expires_at);

grant execute on function private.telegram_record_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz) to pkaa_tg_approval_record_owner;
grant execute on function private.telegram_revoke_verified_approval(uuid,text,uuid,uuid) to pkaa_tg_approval_revoke_owner;
grant execute on function private.telegram_confirm_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz),
 private.telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz) to pkaa_tg_approval_consume_owner;
-- No read RPC yet. No direct confirmation, proof, or account mutation grants.
revoke pkaa_tg_approval_record_owner,pkaa_tg_approval_read_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner from current_user;
do $guard$
declare r text; t text; f text; roles text[]:=array['pkaa_tg_approval_record_owner','pkaa_tg_approval_read_owner','pkaa_tg_approval_revoke_owner','pkaa_tg_approval_consume_owner'];
begin
 foreach r in array roles loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or has_schema_privilege(r,'private','CREATE') or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
  then raise exception 'Unsafe approval capability or role membership';end if;
  foreach t in array array['telegram_provider_reauth_events','telegram_operation_confirmations','telegram_reauthentication_proofs'] loop
   if has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,'private.'||t,'DELETE,TRUNCATE,TRIGGER') then raise exception 'Approval direct proof or confirmation access';end if;
  end loop;
  if has_table_privilege(r,'private.telegram_approval_evidence','DELETE,TRUNCATE,TRIGGER') or has_any_column_privilege(r,'private.telegram_approval_evidence','REFERENCES')
  or has_function_privilege(r,'private.telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)','EXECUTE')
  then raise exception 'Approval deletion or legacy confirmation exposed';end if;
 end loop;
 if has_any_column_privilege('pkaa_tg_approval_read_owner','private.telegram_approval_evidence','INSERT,UPDATE')
 or has_any_column_privilege('pkaa_tg_approval_record_owner','private.telegram_approval_evidence','UPDATE')
 or has_any_column_privilege('pkaa_tg_approval_revoke_owner','private.telegram_approval_evidence','INSERT')
 or has_any_column_privilege('pkaa_tg_approval_consume_owner','private.telegram_approval_evidence','INSERT')
 or has_column_privilege('pkaa_tg_approval_revoke_owner','private.telegram_approval_evidence','signature','SELECT')
 or has_column_privilege('pkaa_tg_approval_revoke_owner','private.telegram_approval_evidence','consumed_at','UPDATE')
 or has_column_privilege('pkaa_tg_approval_consume_owner','private.telegram_approval_evidence','revoked_at','UPDATE')
 then raise exception 'Approval evidence privilege overlap';end if;
end;
$guard$;
-- Separate wrappers, signature verification and restricted execution
-- acceptance remain mandatory; no user-facing role or grant is installed.
