-- REVIEW ONLY. Requires notification authorization, denial and completion.
-- Compose authorization and a narrowly proven denial in one transaction.
-- Never convert a generic denial (including substituted request fields) into
-- a terminal cancellation. Only independently observed expiry is finalized
-- here; consent/source/configuration denial provenance is a separate gate.
-- No runtime caller grants or live transport.
create function private.telegram_user_notice_decide(p_receipt uuid,p_event uuid,p_chat bigint,p_kind text,p_locale text)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare decision jsonb; expired boolean;
 unknown_result jsonb:=jsonb_build_object('status','uncertain','receiptId',p_receipt,'eventId',p_event,'role','user');
begin
 if p_receipt is null or p_event is null or p_chat is null or p_chat not between 1 and 9007199254740991 or p_locale is null or p_locale not in ('en','km','zh') or p_kind is null then return unknown_result;end if;
 decision:=private.telegram_user_notice_authorize(p_receipt,p_event,p_chat,p_kind,p_locale);
 if decision->>'status'='authorized' then return decision;end if;
 if decision->>'status' is distinct from 'denied' then return unknown_result;end if;
 -- Expiration is independent of the caller's asserted recipient or consent.
 -- Lock the queue before the receipt; do not acquire an actor lock afterward.
 select true into expired from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event and q.user_id is not null
 and q.kind=p_kind and q.created_at<pg_catalog.clock_timestamp()-interval '24 hours' for update;
 if expired is distinct from true then return unknown_result;end if;
 return private.telegram_user_notice_deny(p_receipt,p_event);
end;
$fn$;
create function private.telegram_founder_notice_decide(p_receipt uuid,p_event uuid,p_chat bigint,p_kind text,p_locale text,p_configured_chat bigint)
returns jsonb language plpgsql security definer set search_path=''
as $fn$
declare decision jsonb; expired boolean;
 unknown_result jsonb:=jsonb_build_object('status','uncertain','receiptId',p_receipt,'eventId',p_event,'role','founder');
begin
 if p_receipt is null or p_event is null or p_configured_chat is null or p_configured_chat not between 1 and 9007199254740991 or p_chat is distinct from p_configured_chat or p_locale is distinct from 'en' or p_kind is null then return unknown_result;end if;
 decision:=private.telegram_founder_notice_authorize(p_receipt,p_event,p_chat,p_kind,p_locale,p_configured_chat);
 if decision->>'status'='authorized' then return decision;end if;
 if decision->>'status' is distinct from 'denied' then return unknown_result;end if;
 select true into expired from private.telegram_notification_queue q
 where q.bot_role='founder' and q.event_id=p_event and q.user_id is null
 and q.kind=p_kind and q.created_at<pg_catalog.clock_timestamp()-interval '24 hours' for update;
 if expired is distinct from true then return unknown_result;end if;
 return private.telegram_founder_notice_deny(p_receipt,p_event);
end;
$fn$;
revoke all on function private.telegram_user_notice_decide(uuid,uuid,bigint,text,text),private.telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
grant pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
alter function private.telegram_user_notice_decide(uuid,uuid,bigint,text,text) owner to pkaa_tg_user_notice_owner;
alter function private.telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint) owner to pkaa_tg_founder_notice_owner;
revoke create on schema private from pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
revoke pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner from current_user;
do $guard$
begin
 if has_schema_privilege('pkaa_tg_user_notice_owner','private','CREATE') or has_schema_privilege('pkaa_tg_founder_notice_owner','private','CREATE')
 or has_function_privilege('pkaa_tg_user_notice_owner','private.telegram_founder_notice_decide(uuid,uuid,bigint,text,text,bigint)','EXECUTE')
 or has_function_privilege('pkaa_tg_founder_notice_owner','private.telegram_user_notice_decide(uuid,uuid,bigint,text,text)','EXECUTE') then raise exception 'Unsafe notification decision capability';end if;
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and (pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') or pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) then raise exception 'Notification decision installer SET path retained';end if;
end;
$guard$;
-- Only a successful conditional denial mutation may return not_sent.
-- No separate generic completion call on denial. The server must confirm
-- commit acknowledgment before accepting any result. Founder configuration
-- remains an injected trusted value, not yet independently database-bound.
-- Required: expiry and substitution tests, concurrency tests, source checks,
-- consent interval integration and external transmission protocol review.
