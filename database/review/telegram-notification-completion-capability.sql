-- REVIEW ONLY. Install after telegram-server-capabilities.sql in disposable CI.
-- No caller grants, login roles, memberships, scheduler, claim or live delivery.
-- Separate completion owners can transition only their own bot's claimed receipts.

create role pkaa_tg_user_completion_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_user_completion_owner;
grant select(bot_role,receipt_id,outcome),update(outcome) on private.telegram_delivery_receipts to pkaa_tg_user_completion_owner;
create policy tg_user_completion_read on private.telegram_delivery_receipts for select to pkaa_tg_user_completion_owner
 using(bot_role='user');
create policy tg_user_completion_update on private.telegram_delivery_receipts for update to pkaa_tg_user_completion_owner
 using(bot_role='user' and outcome='claimed')
 with check(bot_role='user' and outcome in ('delivered','not_sent','uncertain'));
grant execute on function private.telegram_complete_delivery(text,uuid,text) to pkaa_tg_user_completion_owner;
create function private.telegram_user_complete_delivery(p_receipt_id uuid,p_outcome text)
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_complete_delivery('user',p_receipt_id,p_outcome) $fn$;
revoke all on function private.telegram_user_complete_delivery(uuid,text) from public,anon,authenticated,service_role,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_account,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_user_completion_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_completion_owner;
alter function private.telegram_user_complete_delivery(uuid,text) owner to pkaa_tg_user_completion_owner;
revoke create on schema private from pkaa_tg_user_completion_owner;
revoke pkaa_tg_user_completion_owner from current_user;


create role pkaa_tg_founder_completion_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_founder_completion_owner;
grant select(bot_role,receipt_id,outcome),update(outcome) on private.telegram_delivery_receipts to pkaa_tg_founder_completion_owner;
create policy tg_founder_completion_read on private.telegram_delivery_receipts for select to pkaa_tg_founder_completion_owner
 using(bot_role='founder');
create policy tg_founder_completion_update on private.telegram_delivery_receipts for update to pkaa_tg_founder_completion_owner
 using(bot_role='founder' and outcome='claimed')
 with check(bot_role='founder' and outcome in ('delivered','not_sent','uncertain'));
grant execute on function private.telegram_complete_delivery(text,uuid,text) to pkaa_tg_founder_completion_owner;
create function private.telegram_founder_complete_delivery(p_receipt_id uuid,p_outcome text)
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_complete_delivery('founder',p_receipt_id,p_outcome) $fn$;
revoke all on function private.telegram_founder_complete_delivery(uuid,text) from public,anon,authenticated,service_role,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_account,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_founder_completion_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_founder_completion_owner;
alter function private.telegram_founder_complete_delivery(uuid,text) owner to pkaa_tg_founder_completion_owner;
revoke create on schema private from pkaa_tg_founder_completion_owner;
revoke pkaa_tg_founder_completion_owner from current_user;

do $guard$
declare r text; b text; f text;
begin
 foreach r in array array['pkaa_tg_user_completion_owner','pkaa_tg_founder_completion_owner'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls)) then raise exception 'Unsafe completion owner';end if;
  if has_schema_privilege(r,'private','CREATE') then raise exception 'Completion owner retains CREATE';end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,r,'SET') then raise exception 'Installer completion SET path retained';end if;
  foreach b in array array['pkaa_tg_user_completion_owner','pkaa_tg_founder_completion_owner','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_account','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator'] loop
   if r<>b and (pg_has_role(r,b,'MEMBER') or pg_has_role(b,r,'MEMBER')) then raise exception 'Unexpected completion owner membership';end if;
  end loop;
  if has_any_column_privilege(r,'private.telegram_delivery_receipts','INSERT,REFERENCES') or has_table_privilege(r,'private.telegram_delivery_receipts','DELETE,TRUNCATE,TRIGGER') or has_column_privilege(r,'private.telegram_delivery_receipts','bot_role','UPDATE') or has_column_privilege(r,'private.telegram_delivery_receipts','receipt_id','UPDATE') or has_column_privilege(r,'private.telegram_delivery_receipts','event_id','UPDATE') then raise exception 'Completion owner exceeds receipt transition scope';end if;
  foreach f in array array['telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Completion owner can claim notifications';end if;
  end loop;
 end loop;
end;
$guard$;
-- A terminal receipt is not evidence of provider delivery by itself. Trusted
-- transport outcome validation and source-event authorization remain separate
-- release gates. No runtime wrapper grant is authorized by this proposal.
