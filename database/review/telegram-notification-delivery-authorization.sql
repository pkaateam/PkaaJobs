-- REVIEW ONLY. Requires both notification capability proposals and consent timing.
-- One-use authorization marker binds the existing claim to a single attempt.
-- No transport, scheduler, runtime caller grants or hosted activation.
-- Source provenance and trusted founder configuration remain release gates.
alter table private.telegram_delivery_receipts add column authorized_at timestamptz;
grant select(consent_since) on private.telegram_notification_preferences to pkaa_tg_user_notice_owner;
grant select(linked_at) on private.telegram_account_links to pkaa_tg_user_notice_owner;
-- Upgrade the closed claim wrapper only in the full lifecycle installation.
-- A denied historical event must not consume a delivery receipt.
grant pkaa_tg_user_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_notice_owner;
set local role pkaa_tg_user_notice_owner;
create or replace function private.telegram_user_notice_claim(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare recipient uuid; chat bigint; lang text; category text; reserved uuid; consent_start timestamptz; link_start timestamptz;
begin
 select q.user_id into recipient from private.telegram_notification_queue q where q.bot_role='user' and q.event_id=p_event_id;
 if recipient is null or not coalesce(private.telegram_lock_notice_recipient(p_event_id),false) then return jsonb_build_object('status','skipped');end if;
 select l.telegram_user_id,p.locale,p.consent_since,l.linked_at into chat,lang,consent_start,link_start
 from private.telegram_account_links l join private.telegram_notification_preferences p on p.user_id=l.user_id
 where l.user_id=recipient and p.enabled for update of l,p;
 if not found then return jsonb_build_object('status','skipped');end if;
 select q.kind into category from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event_id and q.user_id=recipient
 and q.created_at>=consent_start and q.created_at>=link_start
 and q.created_at between pg_catalog.clock_timestamp()-interval '24 hours' and pg_catalog.clock_timestamp() for update;
 if not found or not coalesce(private.telegram_lock_notice_recipient(p_event_id),false) then return jsonb_build_object('status','skipped');end if;
 insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id)
 values(pg_catalog.gen_random_uuid(),'user',p_event_id)
 on conflict(bot_role,event_id) do nothing returning receipt_id into reserved;
 if reserved is null then return jsonb_build_object('status','skipped');end if;
 return jsonb_build_object('status','claimed','receiptId',reserved,'eventId',p_event_id,'role','user','authorized',true,'chatId',chat,'kind',category,'locale',lang);
end;
$fn$;
reset role;
revoke create on schema private from pkaa_tg_user_notice_owner;
revoke pkaa_tg_user_notice_owner from current_user;

grant select(authorized_at),update(authorized_at) on private.telegram_delivery_receipts to pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
-- Separate authorization from terminal completion while retaining role RLS.
-- Column privileges are shared with completion; entry points are ungranted
-- and owner roles cannot log in. Behavioral acceptance must prove one use.
create policy tg_user_notice_authorize on private.telegram_delivery_receipts for update to pkaa_tg_user_notice_owner
 using(bot_role='user' and outcome='claimed' and authorized_at is null)
 with check(bot_role='user' and outcome='claimed' and authorized_at is not null);
create policy tg_founder_notice_authorize on private.telegram_delivery_receipts for update to pkaa_tg_founder_notice_owner
 using(bot_role='founder' and outcome='claimed' and authorized_at is null)
 with check(bot_role='founder' and outcome='claimed' and authorized_at is not null);
create function private.telegram_user_notice_authorize(p_receipt uuid,p_event uuid,p_chat bigint,p_kind text,p_locale text)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare recipient uuid; chat bigint; lang text; category text; admitted uuid; consent_start timestamptz; link_start timestamptz;
 denied jsonb:=jsonb_build_object('status','denied','receiptId',p_receipt,'eventId',p_event,'role','user');
begin
 if p_receipt is null or p_event is null or p_chat is null or p_chat not between 1 and 9007199254740991 or p_kind is null or p_locale is null then return denied;end if;
 select q.user_id into recipient from private.telegram_notification_queue q where q.bot_role='user' and q.event_id=p_event;
 if recipient is null or not coalesce(private.telegram_lock_notice_recipient(p_event),false) then return denied;end if;
 select l.telegram_user_id,p.locale,p.consent_since,l.linked_at into chat,lang,consent_start,link_start from private.telegram_account_links l
 join private.telegram_notification_preferences p on p.user_id=l.user_id
 where l.user_id=recipient and p.enabled for update of l,p;
 if not found or chat is distinct from p_chat or lang is distinct from p_locale then return denied;end if;
 select q.kind into category from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event and q.user_id=recipient
 and q.created_at>=consent_start and q.created_at>=link_start
 and q.created_at between pg_catalog.clock_timestamp()-interval '24 hours' and pg_catalog.clock_timestamp() for update;
 if not found or category is distinct from p_kind or not coalesce(private.telegram_lock_notice_recipient(p_event),false) then return denied;end if;
 update private.telegram_delivery_receipts set authorized_at=pg_catalog.clock_timestamp()
 where receipt_id=p_receipt and event_id=p_event and bot_role='user' and outcome='claimed' and authorized_at is null
 returning receipt_id into admitted;
 -- An already authorized claim is ambiguous, not a confirmed denial:
 -- do not let another worker mark the active attempt not_sent.
 if admitted is null then return jsonb_build_object('status','uncertain','receiptId',p_receipt,'eventId',p_event,'role','user');end if;
 return jsonb_build_object('status','authorized','authorized',true,'receiptId',admitted,'eventId',p_event,'role','user','chatId',chat,'kind',category,'locale',lang);
end;
$fn$;
create function private.telegram_founder_notice_authorize(p_receipt uuid,p_event uuid,p_chat bigint,p_kind text,p_locale text,p_configured_chat bigint)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare category text; admitted uuid;
 denied jsonb:=jsonb_build_object('status','denied','receiptId',p_receipt,'eventId',p_event,'role','founder');
begin
 if p_receipt is null or p_event is null or p_configured_chat is null or p_configured_chat not between 1 and 9007199254740991 or p_chat is distinct from p_configured_chat or p_locale is distinct from 'en' or p_kind is null then return denied;end if;
 select q.kind into category from private.telegram_notification_queue q
 where q.bot_role='founder' and q.event_id=p_event and q.user_id is null
 and q.created_at between pg_catalog.clock_timestamp()-interval '24 hours' and pg_catalog.clock_timestamp() for update;
 if not found or category is distinct from p_kind then return denied;end if;
 update private.telegram_delivery_receipts set authorized_at=pg_catalog.clock_timestamp()
 where receipt_id=p_receipt and event_id=p_event and bot_role='founder' and outcome='claimed' and authorized_at is null
 returning receipt_id into admitted;
 if admitted is null then return jsonb_build_object('status','uncertain','receiptId',p_receipt,'eventId',p_event,'role','founder');end if;
 return jsonb_build_object('status','authorized','authorized',true,'receiptId',admitted,'eventId',p_event,'role','founder','chatId',p_configured_chat,'kind',category,'locale','en');
end;
$fn$;
revoke all on function private.telegram_user_notice_authorize(uuid,uuid,bigint,text,text),private.telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
alter function private.telegram_user_notice_authorize(uuid,uuid,bigint,text,text) owner to pkaa_tg_user_notice_owner;
alter function private.telegram_founder_notice_authorize(uuid,uuid,bigint,text,text,bigint) owner to pkaa_tg_founder_notice_owner;
revoke create on schema private from pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
revoke pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner from current_user;
-- No activation. Before any caller grant: test duplicate authorization,
-- concurrent denial vs authorization and receipt completion, and bind
-- founder configuration independently of request data. A marker alone
-- cannot eliminate the database-commit-to-external-transport race.
