-- REVIEW ONLY. Requires all Telegram evidence writer and challenge capabilities.
-- Reserve a dedicated caller; no login, membership, schema usage, EXECUTE or
-- hosted activation. A real provider-specific verifier remains mandatory.
create role pkaa_telegram_provider_evidence nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
revoke pkaa_telegram_provider_evidence from current_user;
do $guard$
declare r text; t text; s text;
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname='pkaa_telegram_provider_evidence'
 and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
 then raise exception 'Unsafe provider caller';end if;
 if has_schema_privilege('pkaa_telegram_provider_evidence','private','CREATE') then raise exception 'Unexpected provider schema privilege';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper)
 and pg_has_role(current_user,'pkaa_telegram_provider_evidence','SET') then raise exception 'Provider installer SET retained';end if;
 foreach r in array array['anon','authenticated','service_role','pkaa_telegram_account','pkaa_telegram_proof_issuer','pkaa_telegram_confirmation_challenge',
 'pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice',
 'pkaa_tg_provider_writer_owner','pkaa_tg_confirmation_writer_owner','pkaa_tg_challenge_prepare_owner','pkaa_tg_challenge_confirm_owner','pkaa_tg_account_owner','pkaa_tg_proof_issuer_owner',
 'pkaa_communication_participant','pkaa_communication_moderator'] loop
  if pg_has_role(r,'pkaa_telegram_provider_evidence','MEMBER') or pg_has_role('pkaa_telegram_provider_evidence',r,'MEMBER')
  then raise exception 'Provider capability membership exposed';end if;
 end loop;
 foreach t in array array['telegram_provider_reauth_events','telegram_operation_confirmations','telegram_confirmation_challenges','telegram_reauthentication_proofs','telegram_account_links'] loop
  if has_any_column_privilege('pkaa_telegram_provider_evidence','private.'||t,'SELECT,INSERT,UPDATE,REFERENCES')
  or has_table_privilege('pkaa_telegram_provider_evidence','private.'||t,'DELETE,TRUNCATE,TRIGGER') then raise exception 'Direct provider table access';end if;
 end loop;
 foreach s in array array['telegram_write_provider_evidence(uuid,uuid,text,text,text,timestamptz)','telegram_record_provider_reauthentication(uuid,uuid,text,text,text,timestamptz)',
 'telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)','telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)',
 'telegram_prepare_account_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)','telegram_consume_account_confirmation(uuid,uuid,text,text,text,uuid,timestamptz)'] loop
  if has_function_privilege('pkaa_telegram_provider_evidence','private.'||s,'EXECUTE') then raise exception 'Provider caller activated prematurely';end if;
 end loop;
end;
$guard$;
-- No grants. Any future activation must be separately reviewed and authorized.
