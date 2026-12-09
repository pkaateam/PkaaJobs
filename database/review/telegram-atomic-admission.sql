-- REVIEW ONLY: apply after telegram-persistence.sql in disposable PostgreSQL.
-- Internal owner-only routines; no API exposure or capability grants.
-- Trusted server must independently verify webhook identity and provider budget.
create function private.telegram_admit_update(p_role text,p_update_id bigint)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare accepted boolean;
begin
 if p_role is null or p_role not in ('user','founder') or p_update_id is null
 or p_update_id<0 or p_update_id>9007199254740991 then return false; end if;
 insert into private.telegram_webhook_receipts(bot_role,update_id)
 values(p_role,p_update_id) on conflict(bot_role,update_id) do nothing
 returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
-- Fixed conservative review limits, not authorization to incur paid charges.
create function private.telegram_reserve_ai_unit(p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare accepted boolean; cap integer; today date;
begin
 if p_role='user' then cap:=100;
 elsif p_role='founder' then cap:=20;
 else return false; end if;
 today:=(pg_catalog.clock_timestamp() at time zone 'UTC')::date;
 insert into private.telegram_ai_quota as q(bot_role,quota_day,consumed)
 values(p_role,today,1)
 on conflict(bot_role,quota_day) do update set consumed=q.consumed+1
 where q.consumed<cap returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
-- Only a claimed receipt can become terminal. Never reopen uncertain deliveries.
create function private.telegram_complete_delivery(p_role text,p_receipt_id uuid,p_outcome text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare accepted boolean;
begin
 if p_role is null or p_role not in ('user','founder') or p_receipt_id is null
 or p_outcome is null or p_outcome not in ('delivered','not_sent','uncertain') then return false; end if;
 update private.telegram_delivery_receipts set outcome=p_outcome
 where bot_role=p_role and receipt_id=p_receipt_id and outcome='claimed'
 returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
revoke all on function private.telegram_admit_update(text,bigint),
 private.telegram_reserve_ai_unit(text),private.telegram_complete_delivery(text,uuid,text)
 from public,anon,authenticated,service_role;
-- No grants. Forced RLS remains enabled; a reviewed least-privilege execution
-- capability and policy are required before runtime use. Quotas are global per bot.
-- Association, replay consumption, notification claim and retention require
-- additional session/source authorization and concurrency review.
