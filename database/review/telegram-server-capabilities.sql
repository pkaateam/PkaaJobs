-- REVIEW ONLY. Run after all four Telegram review SQL files in disposable CI.
-- No LOGIN, memberships, grants, ownership changes, public RPC or hosted activation.
-- Do not grant invoker functions without their reviewed underlying RLS policies.
-- Check the complete dependency inventory before creating any roles. An
-- omitted account/notification fragment must fail as a prerequisite error,
-- rather than as an ambiguous privilege lookup on a nonexistent routine.
do $telegram_capability_prerequisites$
declare t text; f text;
begin
 foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota'] loop
  if pg_catalog.to_regclass('private.'||t) is null then
   raise exception 'Missing Telegram capability table prerequisite: %',t using errcode='55000';
  end if;
 end loop;
 foreach f in array array['telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_complete_delivery(text,uuid,text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)'] loop
  if pg_catalog.to_regprocedure('private.'||f) is null then
   raise exception 'Missing Telegram capability routine prerequisite: %',f using errcode='55000';
  end if;
 end loop;
end;
$telegram_capability_prerequisites$;
create role pkaa_telegram_user_bot nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_founder_bot nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_account nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_user_notice nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_founder_notice nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_user_ai nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_founder_ai nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
do $guard$
declare
 roles text[]:=array['pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_account','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_ai','pkaa_telegram_founder_ai'];
 tables text[]:=array['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota'];
 routines text[]:=array['telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_complete_delivery(text,uuid,text)','telegram_link_account(uuid,text,bigint,text,bigint)','telegram_unlink_account(uuid,text)','telegram_set_notification_preferences(uuid,text,boolean,text)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)'];
 r text; b text; t text; f text;
begin
 foreach r in array roles loop
  if exists(select 1 from pg_catalog.pg_roles where rolname=r and (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)) then
   raise exception 'Unsafe Telegram capability role: %',r;
  end if;
  foreach b in array roles||array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator'] loop
   if r<>b and (pg_catalog.pg_has_role(r,b,'MEMBER') or pg_catalog.pg_has_role(b,r,'MEMBER')) then
    raise exception 'Unexpected Telegram role membership: % / %',r,b;
   end if;
  end loop;
  foreach t in array tables loop
   if pg_catalog.has_table_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or pg_catalog.has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') then
    raise exception 'Unexpected direct Telegram table privilege: % / %',r,t;
   end if;
  end loop;
  foreach f in array routines loop
   if pg_catalog.has_function_privilege(r,'private.'||f,'EXECUTE') then
    raise exception 'Unexpected Telegram execution privilege: % / %',r,f;
   end if;
  end loop;
  if pg_catalog.has_any_column_privilege(r,'auth.users','UPDATE') or pg_catalog.has_any_column_privilege(r,'public.user_roles','UPDATE') then
   raise exception 'Unexpected Foundation mutation privilege';
  end if;
 end loop;
end;
$guard$;
-- Next: role-bound wrappers, narrow policies, trusted session context and source
-- authorization. A generic routine accepting a bot role from the caller MUST NOT
-- be granted to either bot. These reserved capability roles are deliberately unusable.
