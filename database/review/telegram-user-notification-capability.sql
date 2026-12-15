-- REVIEW ONLY. Requires telegram-persistence, telegram-atomic-admission,
-- telegram-server-capabilities and reviewed private.account_access_state.
-- No live grants, scheduler, transport, managed Auth policy modifications.
-- Separate event-scoped privileged lock helper from the RLS-bound executor.
-- The helper is a deliberate private trust boundary: it accepts only a queued
-- user event, derives the recipient internally, returns a boolean and locks
-- the account using the same ordering as association and suspension.
create role pkaa_tg_user_notice_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_user_notice_owner;
create function private.telegram_lock_notice_recipient(p_event_id uuid)
returns boolean language plpgsql security definer set search_path=''
as $fn$
declare recipient uuid; category text;
begin
 if p_event_id is null then return false;end if;
 select q.user_id,q.kind into recipient,category from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event_id and q.created_at between pg_catalog.clock_timestamp()-interval '24 hours' and pg_catalog.clock_timestamp();
 if recipient is null then return false;end if;
 perform 1 from auth.users u where u.id=recipient and not u.is_anonymous
 and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()) for update;
 if not found then return false;end if;
 if exists(select 1 from private.account_access_state a where a.user_id=recipient and a.suspended) then return false;end if;
 return (select count(*) from public.user_roles r where r.user_id=recipient)=1
 and exists(select 1 from public.user_roles r where r.user_id=recipient and r.role::text=case
  when category in ('recruitment_status','candidate_submission') then 'candidate'
  when category in ('recruitment_submission','vacancy_review','vacancy_expiry') then 'employer'
 end);
end;
$fn$;
revoke all on function private.telegram_lock_notice_recipient(uuid) from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.telegram_lock_notice_recipient(uuid) to pkaa_tg_user_notice_owner;
-- Locks are allowed, mutations are not. No privileges on managed Auth tables.
grant select(event_id,bot_role,user_id,kind,created_at),update(event_id) on private.telegram_notification_queue to pkaa_tg_user_notice_owner;
create policy tg_user_notice_queue_read on private.telegram_notification_queue for select to pkaa_tg_user_notice_owner using(bot_role='user' and user_id is not null);
create policy tg_user_notice_queue_lock on private.telegram_notification_queue for update to pkaa_tg_user_notice_owner using(bot_role='user' and user_id is not null) with check(false);
grant select(user_id,telegram_user_id),update(user_id) on private.telegram_account_links to pkaa_tg_user_notice_owner;
create policy tg_user_notice_link_read on private.telegram_account_links for select to pkaa_tg_user_notice_owner using(true);
create policy tg_user_notice_link_lock on private.telegram_account_links for update to pkaa_tg_user_notice_owner using(true) with check(false);
grant select(user_id,enabled,locale),update(user_id) on private.telegram_notification_preferences to pkaa_tg_user_notice_owner;
create policy tg_user_notice_preferences_read on private.telegram_notification_preferences for select to pkaa_tg_user_notice_owner using(enabled);
create policy tg_user_notice_preferences_lock on private.telegram_notification_preferences for update to pkaa_tg_user_notice_owner using(enabled) with check(false);
grant select(receipt_id,bot_role,event_id,outcome),insert(receipt_id,bot_role,event_id),update(outcome) on private.telegram_delivery_receipts to pkaa_tg_user_notice_owner;
create policy tg_user_notice_receipt_read on private.telegram_delivery_receipts for select to pkaa_tg_user_notice_owner using(bot_role='user');
create policy tg_user_notice_receipt_insert on private.telegram_delivery_receipts for insert to pkaa_tg_user_notice_owner with check(bot_role='user' and outcome='claimed');
create policy tg_user_notice_receipt_complete on private.telegram_delivery_receipts for update to pkaa_tg_user_notice_owner using(bot_role='user' and outcome='claimed') with check(bot_role='user' and outcome in ('delivered','not_sent','uncertain'));
grant execute on function private.telegram_complete_delivery(text,uuid,text) to pkaa_tg_user_notice_owner;
create function private.telegram_user_notice_claim(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare recipient uuid; chat bigint; lang text; category text; reserved uuid;
begin
 select q.user_id into recipient from private.telegram_notification_queue q where q.bot_role='user' and q.event_id=p_event_id;
 if recipient is null or not coalesce(private.telegram_lock_notice_recipient(p_event_id),false) then return jsonb_build_object('status','skipped');end if;
 select l.telegram_user_id,p.locale into chat,lang from private.telegram_account_links l
 join private.telegram_notification_preferences p on p.user_id=l.user_id
 where l.user_id=recipient and p.enabled for update of l,p;
 if not found then return jsonb_build_object('status','skipped');end if;
 select q.kind into category from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event_id and q.user_id=recipient
 and q.created_at between pg_catalog.clock_timestamp()-interval '24 hours' and pg_catalog.clock_timestamp() for update;
 if not found or not coalesce(private.telegram_lock_notice_recipient(p_event_id),false) then return jsonb_build_object('status','skipped');end if;
 insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id)
 values(pg_catalog.gen_random_uuid(),'user',p_event_id)
 on conflict(bot_role,event_id) do nothing returning receipt_id into reserved;
 if reserved is null then return jsonb_build_object('status','skipped');end if;
 return jsonb_build_object('status','claimed','receiptId',reserved,'eventId',p_event_id,'role','user','authorized',true,'chatId',chat,'kind',category,'locale',lang);
end;
$fn$;
create function private.telegram_user_notice_complete(p_receipt_id uuid,p_outcome text)
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_complete_delivery('user',p_receipt_id,p_outcome) $fn$;
revoke all on function private.telegram_user_notice_claim(uuid),private.telegram_user_notice_complete(uuid,text)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_user_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_notice_owner;
alter function private.telegram_user_notice_claim(uuid) owner to pkaa_tg_user_notice_owner;
alter function private.telegram_user_notice_complete(uuid,text) owner to pkaa_tg_user_notice_owner;
revoke create on schema private from pkaa_tg_user_notice_owner;
revoke pkaa_tg_user_notice_owner from current_user;
do $guard$
begin
 if has_schema_privilege('pkaa_tg_user_notice_owner','private','CREATE') or has_function_privilege('pkaa_tg_user_notice_owner','private.telegram_claim_founder_notification(uuid,bigint)','EXECUTE') then raise exception 'Unsafe user notice capability';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') then raise exception 'Unexpected installer SET path';end if;
end;
$guard$;
-- Review gates: privileged helper ownership and event immutability, queue
-- source authorization, restricted lock/RLS behavior, account link visibility
-- minimization, role/suspension race acceptance, post-claim consent recheck.
-- A committed claim is not transport authorization. No external delivery
-- or runtime grants until all independent gates have passed.
