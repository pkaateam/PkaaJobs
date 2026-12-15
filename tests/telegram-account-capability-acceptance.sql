-- Disposable acceptance only, after telegram-account-capability.sql.
-- No hosted execution. Verify that the proposed owner cannot be assumed by
-- callers and that neither the raw transaction functions nor the entry points
-- are callable by any runtime capability yet.
do $account_guard$
declare r text; t text; f text;
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname='pkaa_tg_account_owner' and not(rolcanlogin or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication or rolinherit)) then raise exception 'Unsafe Telegram account owner';end if;
 if has_schema_privilege('pkaa_tg_account_owner','private','CREATE') then raise exception 'Account owner schema creation exposed';end if;
 if has_schema_privilege('pkaa_tg_account_owner','auth','CREATE') or has_schema_privilege('pkaa_tg_account_owner','public','CREATE') then raise exception 'Account owner managed or public schema creation exposed';end if;
 -- PostgreSQL GRANT can warn and apply no privileges when the installer
 -- lacks grant options, so check effective access before behavioral tests.
 foreach t in array array['private','auth','public'] loop
  if not has_schema_privilege('pkaa_tg_account_owner',t,'USAGE') then raise exception 'Account owner missing required schema usage: %',t;end if;
 end loop;
 foreach f in array array['uid()','jwt()'] loop
  if not has_function_privilege('pkaa_tg_account_owner','auth.'||f,'EXECUTE') then raise exception 'Account owner missing required Auth function: %',f;end if;
 end loop;
 foreach t in array array['id','user_id','not_after'] loop
  if not has_column_privilege('pkaa_tg_account_owner','auth.sessions',t,'SELECT') then raise exception 'Account owner missing required Auth session column: %',t;end if;
 end loop;
 foreach t in array array['user_id','role'] loop
  if not has_column_privilege('pkaa_tg_account_owner','public.user_roles',t,'SELECT') then raise exception 'Account owner missing required Foundation role column: %',t;end if;
 end loop;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,'pkaa_tg_account_owner','SET') then raise exception 'Temporary account installer membership retained';end if;
 foreach r in array array['anon','authenticated','service_role','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator'] loop
  if pg_has_role(r,'pkaa_tg_account_owner','MEMBER') or pg_has_role('pkaa_tg_account_owner',r,'MEMBER') then raise exception 'Account owner membership exposed: %',r;end if;
  foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_notification_preferences','telegram_reauthentication_proofs','telegram_provider_reauth_events','telegram_operation_confirmations'] loop
   if has_table_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'Direct account table capability exposed: % %',r,t;end if;
  end loop;
  foreach f in array array['telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)','telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)','telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)','telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_account_with_proof(uuid,uuid,text)','telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Premature account execution grant: % %',r,f;end if;
  end loop;
 end loop;
 foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_notification_preferences','telegram_reauthentication_proofs','telegram_provider_reauth_events','telegram_operation_confirmations'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Account forced RLS missing: %',t;end if;
 end loop;
 if has_any_column_privilege('pkaa_tg_account_owner','private.telegram_identity_replays','SELECT')
 or has_any_column_privilege('pkaa_tg_account_owner','private.telegram_account_links','UPDATE')
 or has_column_privilege('pkaa_tg_account_owner','private.telegram_reauthentication_proofs','revoked_at','UPDATE')
 or has_column_privilege('pkaa_tg_account_owner','private.telegram_reauthentication_proofs','operation_digest','UPDATE')
 or has_any_column_privilege('pkaa_tg_account_owner','private.telegram_reauthentication_proofs','INSERT')
 or has_any_column_privilege('pkaa_tg_account_owner','private.telegram_provider_reauth_events','INSERT,UPDATE')
 or has_any_column_privilege('pkaa_tg_account_owner','private.telegram_operation_confirmations','INSERT,UPDATE')
 or has_any_column_privilege('pkaa_tg_account_owner','auth.sessions','INSERT,UPDATE')
 or has_any_column_privilege('pkaa_tg_account_owner','public.user_roles','INSERT,UPDATE')
 or has_function_privilege('pkaa_tg_account_owner','private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)','EXECUTE')
 then raise exception 'Account owner exceeds mutation boundary';end if;
end;
$account_guard$;
-- Catalog acceptance is not behavioral acceptance. Real synthetic sessions,
-- role visibility, replay conflict behavior, cascade deletion and proof races
-- must be exercised separately before any runtime EXECUTE grant.
