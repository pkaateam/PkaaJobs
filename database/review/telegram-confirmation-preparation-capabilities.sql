-- REVIEW ONLY. Requires telegram-confirmation-preparation-attempts.sql,
-- telegram-confirmation-challenge-wrappers.sql and telegram-confirmation-receipt-capability.sql.
-- Extend the existing isolated prepare and receipt owners, never runtime callers.
grant insert(attempt_id,challenge_id) on private.telegram_confirmation_preparation_attempts to pkaa_tg_challenge_prepare_owner;
grant select(attempt_id,challenge_id) on private.telegram_confirmation_preparation_attempts to pkaa_tg_confirmation_receipt_owner;
-- The preparation owner has only challenge_id SELECT and existing actor/session
-- scoped SELECT RLS on challenges. The subquery must pass that same RLS.
create policy tg_attempt_prepare_insert on private.telegram_confirmation_preparation_attempts
 for insert to pkaa_tg_challenge_prepare_owner
 with check(auth.uid() is not null and auth.jwt()->>'role'='authenticated'
 and auth.jwt()->>'is_anonymous'='false'
 and exists(select 1 from private.telegram_confirmation_challenges ch
 where ch.challenge_id=telegram_confirmation_preparation_attempts.challenge_id));
create policy tg_attempt_receipt_read on private.telegram_confirmation_preparation_attempts
 for select to pkaa_tg_confirmation_receipt_owner
 using(auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false'
 and exists(select 1 from private.telegram_confirmation_challenges ch
 where ch.challenge_id=telegram_confirmation_preparation_attempts.challenge_id
 and ch.user_id=auth.uid() and ch.session_id::text=auth.jwt()->>'session_id'));
grant execute on function private.telegram_create_preparation_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz) to pkaa_tg_challenge_prepare_owner;
grant execute on function private.telegram_preparation_attempt_receipt(uuid,text,uuid) to pkaa_tg_confirmation_receipt_owner;
create function private.telegram_prepare_account_attempt(p_attempt_id uuid,p_challenge_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,p_issued_at timestamptz,p_expires_at timestamptz)
 returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_create_preparation_attempt(p_attempt_id,p_challenge_id,p_session_id,p_role,p_operation,p_digest,p_issued_at,p_expires_at)
$fn$;
create function private.telegram_read_preparation_attempt(p_session_id uuid,p_role text,p_attempt_id uuid)
 returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_preparation_attempt_receipt(p_session_id,p_role,p_attempt_id)
$fn$;
revoke all on function private.telegram_prepare_account_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz),
 private.telegram_read_preparation_attempt(uuid,text,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,
 pkaa_telegram_confirmation_challenge,pkaa_telegram_confirmation_receipt,pkaa_telegram_provider_evidence,pkaa_telegram_account,pkaa_telegram_proof_issuer,
 pkaa_tg_challenge_prepare_owner,pkaa_tg_challenge_confirm_owner,pkaa_tg_confirmation_receipt_owner,pkaa_tg_provider_writer_owner,
 pkaa_tg_confirmation_writer_owner,pkaa_tg_account_owner,pkaa_tg_proof_issuer_owner,
 pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_telegram_user_notice,pkaa_telegram_founder_notice;
grant pkaa_tg_challenge_prepare_owner,pkaa_tg_confirmation_receipt_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_challenge_prepare_owner,pkaa_tg_confirmation_receipt_owner;
alter function private.telegram_prepare_account_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz) owner to pkaa_tg_challenge_prepare_owner;
alter function private.telegram_read_preparation_attempt(uuid,text,uuid) owner to pkaa_tg_confirmation_receipt_owner;
revoke create on schema private from pkaa_tg_challenge_prepare_owner,pkaa_tg_confirmation_receipt_owner;
revoke pkaa_tg_challenge_prepare_owner,pkaa_tg_confirmation_receipt_owner from current_user;
do $guard$
declare r text; s text; o text; raw text; tbl text:='private.telegram_confirmation_preparation_attempts';
begin
 if not exists(select 1 from pg_catalog.pg_class where oid=tbl::regclass and relrowsecurity and relforcerowsecurity) then raise exception 'Attempt forced RLS unavailable';end if;
 for s,o,raw in select * from (values
 ('private.telegram_prepare_account_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz)','pkaa_tg_challenge_prepare_owner','private.telegram_create_preparation_attempt(uuid,uuid,uuid,text,text,text,timestamptz,timestamptz)'),
 ('private.telegram_read_preparation_attempt(uuid,text,uuid)','pkaa_tg_confirmation_receipt_owner','private.telegram_preparation_attempt_receipt(uuid,text,uuid)')) as v(signature,owner_role,raw_signature)
 loop
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner
   where p.oid=to_regprocedure(s) and p.prosecdef and a.rolname=o and p.proconfig @> array['search_path=""']
   and not(a.rolcanlogin or a.rolinherit or a.rolsuper or a.rolbypassrls or a.rolcreatedb or a.rolcreaterole or a.rolreplication))
  then raise exception 'Unsafe attempt wrapper';end if;
  if has_schema_privilege(o,'private','CREATE') or has_schema_privilege(o,'auth','CREATE') or has_schema_privilege(o,'public','CREATE')
  then raise exception 'Unexpected attempt schema creation privilege';end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,o,'SET')
  then raise exception 'Attempt installer SET retained';end if;
  foreach r in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator',
  'pkaa_telegram_confirmation_challenge','pkaa_telegram_confirmation_receipt','pkaa_telegram_provider_evidence','pkaa_telegram_account','pkaa_telegram_proof_issuer',
  'pkaa_tg_challenge_prepare_owner','pkaa_tg_challenge_confirm_owner','pkaa_tg_confirmation_receipt_owner','pkaa_tg_provider_writer_owner',
  'pkaa_tg_confirmation_writer_owner','pkaa_tg_account_owner','pkaa_tg_proof_issuer_owner',
  'pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice'] loop
   if r<>o and (has_function_privilege(r,s,'EXECUTE') or has_function_privilege(r,raw,'EXECUTE') or pg_has_role(r,o,'MEMBER') or pg_has_role(o,r,'MEMBER'))
   then raise exception 'Attempt wrapper access exposed';end if;
   if has_any_column_privilege(r,tbl,'UPDATE,REFERENCES') or has_table_privilege(r,tbl,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Attempt mutation privilege exposed';end if;
   if r<>'pkaa_tg_challenge_prepare_owner' and has_any_column_privilege(r,tbl,'INSERT') then raise exception 'Unexpected attempt insertion';end if;
   if r<>'pkaa_tg_confirmation_receipt_owner' and has_any_column_privilege(r,tbl,'SELECT') then raise exception 'Unexpected attempt read';end if;
  end loop;
 end loop;
end;
$guard$;
-- No caller execution grants. No recovery release or retry authorization.
