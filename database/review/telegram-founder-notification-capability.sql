-- REVIEW ONLY: founder notification execution capability.
-- Requires telegram-persistence, telegram-atomic-admission,
-- telegram-notification-reservation and telegram-server-capabilities.
-- No runtime caller grants, transport, scheduler or hosted activation.
-- Founder recipient must be validated by the trusted server configuration.
create role pkaa_tg_founder_notice_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_founder_notice_owner;
-- Row locks require UPDATE privilege. Grant only a queue column and deny
-- actual queue modifications with RLS; the locking behavior must be tested.
grant select(event_id,bot_role,user_id,kind,created_at),update(event_id) on private.telegram_notification_queue to pkaa_tg_founder_notice_owner;
create policy tg_founder_notice_queue_read on private.telegram_notification_queue for select to pkaa_tg_founder_notice_owner
 using(bot_role='founder' and user_id is null);
create policy tg_founder_notice_queue_lock on private.telegram_notification_queue for update to pkaa_tg_founder_notice_owner
 using(bot_role='founder' and user_id is null) with check(false);
grant select(receipt_id,bot_role,event_id,outcome),insert(receipt_id,bot_role,event_id),update(outcome) on private.telegram_delivery_receipts to pkaa_tg_founder_notice_owner;
create policy tg_founder_notice_receipt_read on private.telegram_delivery_receipts for select to pkaa_tg_founder_notice_owner using(bot_role='founder');
create policy tg_founder_notice_receipt_insert on private.telegram_delivery_receipts for insert to pkaa_tg_founder_notice_owner with check(bot_role='founder' and outcome='claimed');
create policy tg_founder_notice_receipt_complete on private.telegram_delivery_receipts for update to pkaa_tg_founder_notice_owner
 using(bot_role='founder' and outcome='claimed') with check(bot_role='founder' and outcome in ('delivered','not_sent','uncertain'));
grant execute on function private.telegram_claim_founder_notification(uuid,bigint),private.telegram_complete_delivery(text,uuid,text) to pkaa_tg_founder_notice_owner;
create function private.telegram_founder_notice_claim(p_event_id uuid,p_configured_chat bigint)
returns jsonb language sql security definer set search_path=''
as $fn$ select private.telegram_claim_founder_notification(p_event_id,p_configured_chat) $fn$;
create function private.telegram_founder_notice_complete(p_receipt_id uuid,p_outcome text)
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_complete_delivery('founder',p_receipt_id,p_outcome) $fn$;
revoke all on function private.telegram_founder_notice_claim(uuid,bigint),private.telegram_founder_notice_complete(uuid,text)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_founder_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_founder_notice_owner;
alter function private.telegram_founder_notice_claim(uuid,bigint) owner to pkaa_tg_founder_notice_owner;
alter function private.telegram_founder_notice_complete(uuid,text) owner to pkaa_tg_founder_notice_owner;
revoke create on schema private from pkaa_tg_founder_notice_owner;
revoke pkaa_tg_founder_notice_owner from current_user;
do $guard$
begin
 if has_schema_privilege('pkaa_tg_founder_notice_owner','private','CREATE') or has_function_privilege('pkaa_tg_founder_notice_owner','private.telegram_claim_user_notification(uuid)','EXECUTE') then raise exception 'Unsafe founder notice capability';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET') then raise exception 'Unexpected installer SET path';end if;
end;
$guard$;
-- Mandatory acceptance: founder-only queue and receipt visibility, row-lock
-- compatibility, denied queue modifications, role-bound terminal transitions,
-- duplicate claims, configured recipient enforcement and source provenance.
-- User notification execution requires separate account-access and consent locks.
