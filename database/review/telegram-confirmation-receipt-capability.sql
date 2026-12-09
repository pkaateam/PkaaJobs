-- REVIEW ONLY. Requires telegram-confirmation-receipts.sql and provider caller.
-- No hosted apply, runtime EXECUTE grant, login or role membership.
create role pkaa_telegram_confirmation_receipt nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_confirmation_receipt_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,auth,public to pkaa_tg_confirmation_receipt_owner;
grant execute on function auth.uid(),auth.jwt(),private.communication_lock_participant_session(uuid,text) to pkaa_tg_confirmation_receipt_owner;
grant select(user_id,role) on public.user_roles to pkaa_tg_confirmation_receipt_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_confirmation_receipt_owner;
create policy tg_receipt_foundation_roles_read on public.user_roles for select to pkaa_tg_confirmation_receipt_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_receipt_foundation_session_read on auth.sessions for select to pkaa_tg_confirmation_receipt_owner
 using(user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,consumed_at,revoked_at,approval_reference)
 on private.telegram_confirmation_challenges to pkaa_tg_confirmation_receipt_owner;
grant select(confirmation_id,user_id,session_id,participant_role,operation,operation_digest)
 on private.telegram_operation_confirmations to pkaa_tg_confirmation_receipt_owner;
create policy tg_receipt_challenge_read on private.telegram_confirmation_challenges for select to pkaa_tg_confirmation_receipt_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_receipt_confirmation_read on private.telegram_operation_confirmations for select to pkaa_tg_confirmation_receipt_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
grant execute on function private.telegram_confirmation_receipt(uuid,text,uuid) to pkaa_tg_confirmation_receipt_owner;
create function private.telegram_read_confirmation_receipt(p_session_id uuid,p_role text,p_challenge_id uuid)
 returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_confirmation_receipt(p_session_id,p_role,p_challenge_id)
$fn$;
revoke all on function private.telegram_read_confirmation_receipt(uuid,text,uuid) from public,anon,authenticated,service_role,
 pkaa_telegram_confirmation_receipt,pkaa_telegram_confirmation_challenge,pkaa_telegram_provider_evidence,pkaa_telegram_account,pkaa_telegram_proof_issuer,
 pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner,pkaa_tg_provider_writer_owner,pkaa_tg_confirmation_writer_owner,
 pkaa_tg_account_owner,pkaa_tg_proof_issuer_owner,pkaa_communication_participant,pkaa_communication_moderator,
 pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_telegram_user_notice,pkaa_telegram_founder_notice;
grant pkaa_tg_confirmation_receipt_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_confirmation_receipt_owner;
alter function private.telegram_read_confirmation_receipt(uuid,text,uuid) owner to pkaa_tg_confirmation_receipt_owner;
revoke create on schema private from pkaa_tg_confirmation_receipt_owner;
revoke pkaa_tg_confirmation_receipt_owner,pkaa_telegram_confirmation_receipt from current_user;
do $guard$
declare r text; t text; other_role text;
begin
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles o on o.oid=p.proowner
 where p.oid=to_regprocedure('private.telegram_read_confirmation_receipt(uuid,text,uuid)') and p.prosecdef
 and o.rolname='pkaa_tg_confirmation_receipt_owner' and p.proconfig @> array['search_path=""'])
 then raise exception 'Unsafe receipt wrapper';end if;
 foreach r in array array['pkaa_telegram_confirmation_receipt','pkaa_tg_confirmation_receipt_owner'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
  then raise exception 'Unsafe receipt role';end if;
  foreach t in array array['private','auth','public'] loop
   if has_schema_privilege(r,t,'CREATE') then raise exception 'Receipt schema creation privilege';end if;
  end loop;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,r,'SET')
  then raise exception 'Receipt installer SET retained';end if;
  foreach other_role in array array['pkaa_telegram_confirmation_receipt','pkaa_tg_confirmation_receipt_owner','pkaa_telegram_confirmation_challenge',
  'pkaa_telegram_provider_evidence','pkaa_telegram_account','pkaa_telegram_proof_issuer','pkaa_tg_challenge_prepare_owner',
  'pkaa_tg_challenge_confirm_owner','pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner','pkaa_tg_account_owner','pkaa_tg_proof_issuer_owner',
  'pkaa_communication_participant','pkaa_communication_moderator','anon','authenticated','service_role',
  'pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice'] loop
   if r<>other_role and (pg_has_role(r,other_role,'MEMBER') or pg_has_role(other_role,r,'MEMBER')) then raise exception 'Receipt role membership exposed';end if;
   if other_role<>'pkaa_tg_confirmation_receipt_owner' and has_function_privilege(other_role,'private.telegram_read_confirmation_receipt(uuid,text,uuid)','EXECUTE')
   then raise exception 'Receipt wrapper prematurely activated';end if;
  end loop;
  foreach t in array array['private.telegram_confirmation_challenges','private.telegram_operation_confirmations','private.telegram_provider_reauth_events','private.telegram_reauthentication_proofs','auth.users','auth.sessions','public.user_roles'] loop
   if has_any_column_privilege(r,t,'INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER') then raise exception 'Receipt mutation privilege';end if;
  end loop;
  foreach t in array array['private.telegram_provider_reauth_events','private.telegram_reauthentication_proofs'] loop
   if has_any_column_privilege(r,t,'SELECT') then raise exception 'Receipt unrelated evidence access';end if;
  end loop;
 end loop;
 if has_any_column_privilege('pkaa_telegram_confirmation_receipt','private.telegram_confirmation_challenges','SELECT')
 or has_any_column_privilege('pkaa_telegram_confirmation_receipt','private.telegram_operation_confirmations','SELECT')
 or has_function_privilege('pkaa_telegram_confirmation_receipt','private.telegram_confirmation_receipt(uuid,text,uuid)','EXECUTE')
 then raise exception 'Receipt caller exposed';end if;
end;
$guard$;
-- Historical reads only. No retry or mutation authority. Verify effective
-- Foundation visibility and real-session RLS before any future runtime grant.
