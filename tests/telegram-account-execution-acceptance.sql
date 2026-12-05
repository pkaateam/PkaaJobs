-- Disposable review acceptance, after telegram-account-execution.sql.
-- No activation. Validate the new private wrappers independently of behavioral tests.
do $execution_guard$
declare r text; f text; p oid; t text;
 wrappers text[]:=array['telegram_execute_account_link(uuid,uuid,text,bigint,text,bigint)','telegram_execute_account_unlink(uuid,uuid,text)','telegram_execute_account_preferences(uuid,uuid,text,boolean,text)'];
 callers text[]:=array['anon','authenticated','service_role','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator'];
 helpers text[]:=array['telegram_account_execution_allowed(uuid,text)','telegram_link_account_with_proof(uuid,uuid,text,bigint,text,bigint)','telegram_unlink_account_with_proof(uuid,uuid,text)','telegram_set_preferences_with_proof(uuid,uuid,text,boolean,text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)','telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)'];
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname='pkaa_tg_account_owner' and not (rolcanlogin or rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)) then raise exception 'Unsafe account wrapper owner';end if;
 if has_schema_privilege('pkaa_tg_account_owner','private','CREATE') then raise exception 'Account wrapper owner retains CREATE';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,'pkaa_tg_account_owner','SET') then raise exception 'Installer account SET path retained';end if;
 foreach f in array wrappers loop
  p:=to_regprocedure('private.'||f);
  if p is null or not exists(select 1 from pg_catalog.pg_proc x join pg_catalog.pg_roles o on o.oid=x.proowner where x.oid=p and o.rolname='pkaa_tg_account_owner' and x.prosecdef and x.proconfig @> array['search_path=""'] and x.prorettype='boolean'::regtype) then raise exception 'Account wrapper configuration mismatch: %',f;end if;
  if exists(select 1 from pg_catalog.pg_proc x cross join lateral aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a where x.oid=p and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'PUBLIC wrapper execution exposed';end if;
 end loop;
 foreach f in array helpers loop
  p:=to_regprocedure('private.'||f);
  if p is null or not exists(select 1 from pg_catalog.pg_proc x where x.oid=p and not x.prosecdef and x.proconfig @> array['search_path=""']) then raise exception 'Account helper configuration mismatch: %',f;end if;
  if not has_function_privilege('pkaa_tg_account_owner',p,'EXECUTE') then raise exception 'Account owner missing required helper: %',f;end if;
 end loop;
 foreach r in array callers loop
  if pg_has_role(r,'pkaa_tg_account_owner','MEMBER') or pg_has_role('pkaa_tg_account_owner',r,'MEMBER') then raise exception 'Account owner membership exposed: %',r;end if;
  foreach f in array wrappers||helpers loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Premature account routine execution: % %',r,f;end if;
  end loop;
  foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_notification_preferences','telegram_reauthentication_proofs','telegram_provider_reauth_events','telegram_operation_confirmations'] loop
   if has_table_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'Account data access exposed: % %',r,t;end if;
  end loop;
 end loop;
 foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_notification_preferences','telegram_reauthentication_proofs','telegram_provider_reauth_events','telegram_operation_confirmations'] loop
  if not exists(select 1 from pg_catalog.pg_class x where x.oid=to_regclass('private.'||t) and x.relrowsecurity and x.relforcerowsecurity and x.relowner<>(select oid from pg_catalog.pg_roles where rolname='pkaa_tg_account_owner')) then raise exception 'Forced RLS or ownership mismatch: %',t;end if;
 end loop;
 if has_function_privilege('pkaa_tg_account_owner','private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)','EXECUTE') or has_any_column_privilege('pkaa_tg_account_owner','public.user_roles','INSERT,UPDATE') or has_any_column_privilege('pkaa_tg_account_owner','auth.sessions','INSERT,UPDATE') or has_any_column_privilege('pkaa_tg_account_owner','private.telegram_reauthentication_proofs','INSERT') then raise exception 'Account execution exceeds authorized mutation scope';end if;
end;
$execution_guard$;
-- Behavioral tests must additionally execute the wrappers with verified
-- synthetic sessions through a temporary test-only caller, confirm atomic
-- state changes and rollback, then remove all fixture privileges.
