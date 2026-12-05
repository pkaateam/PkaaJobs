-- REVIEW ONLY. Requires telegram-notification-delivery-authorization.sql.
-- Finalize a verified denial only if the exact receipt is still unattempted.
-- A caller must not infer denial from a timeout, malformed response or
-- substituted receipt. No runtime grants, transport or hosted installation.
-- This primitive is for a future trusted authorization transaction, not a
-- generic public cancellation endpoint.
create function private.telegram_user_notice_deny(p_receipt uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare closed uuid;
begin
 if p_receipt is not null and p_event is not null then
  update private.telegram_delivery_receipts
  set outcome='not_sent'
  where receipt_id=p_receipt and event_id=p_event and bot_role='user'
    and outcome='claimed' and authorized_at is null
  returning receipt_id into closed;
 end if;
 return jsonb_build_object('status',case when closed is not null then 'not_sent' else 'uncertain' end,
 'receiptId',p_receipt,'eventId',p_event,'role','user');
end;
$fn$;
create function private.telegram_founder_notice_deny(p_receipt uuid,p_event uuid)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare closed uuid;
begin
 if p_receipt is not null and p_event is not null then
  update private.telegram_delivery_receipts
  set outcome='not_sent'
  where receipt_id=p_receipt and event_id=p_event and bot_role='founder'
    and outcome='claimed' and authorized_at is null
  returning receipt_id into closed;
 end if;
 return jsonb_build_object('status',case when closed is not null then 'not_sent' else 'uncertain' end,
 'receiptId',p_receipt,'eventId',p_event,'role','founder');
end;
$fn$;
revoke all on function private.telegram_user_notice_deny(uuid,uuid),private.telegram_founder_notice_deny(uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
alter function private.telegram_user_notice_deny(uuid,uuid) owner to pkaa_tg_user_notice_owner;
alter function private.telegram_founder_notice_deny(uuid,uuid) owner to pkaa_tg_founder_notice_owner;
revoke create on schema private from pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
revoke pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner from current_user;
do $guard$
begin
 if has_schema_privilege('pkaa_tg_user_notice_owner','private','CREATE') or has_schema_privilege('pkaa_tg_founder_notice_owner','private','CREATE')
 or has_function_privilege('pkaa_tg_user_notice_owner','private.telegram_founder_notice_deny(uuid,uuid)','EXECUTE')
 or has_function_privilege('pkaa_tg_founder_notice_owner','private.telegram_user_notice_deny(uuid,uuid)','EXECUTE')
 then raise exception 'Unsafe denial capability';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and (pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') or pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) then raise exception 'Denial installer SET path retained';end if;
end;
$guard$;
-- A successful conditional update is the only definitive not_sent result.
-- Missing, terminal, foreign or already authorized receipts remain uncertain.
-- Do not wire this primitive to generic dispatcher completion. The existing
-- completion wrappers must separately be constrained to authorized attempts.
-- Required: actual denial provenance, same-transaction authorization/denial
-- integration, RLS acceptance, concurrent authorization/denial tests.
