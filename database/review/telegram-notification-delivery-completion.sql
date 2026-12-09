-- REVIEW ONLY. Requires telegram-notification-delivery-authorization.sql
-- and telegram-notification-denial.sql. No caller grants or live delivery.
-- Replaces the review wrappers, retaining their owners and closed ACLs.
-- A transport completion is admissible only after single-use authorization.
-- Denials before authorization use the separate conditional denial primitive.
-- Replace only as the existing owners, with temporary non-inheriting SET
-- paths and schema CREATE; revoke those installation capabilities afterward.
grant pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
set local role pkaa_tg_user_notice_owner;
create or replace function private.telegram_user_notice_complete(p_receipt_id uuid,p_outcome text)
returns boolean language plpgsql security definer set search_path=''
as $fn$
declare completed uuid;
begin
 if p_receipt_id is null or p_outcome is null or p_outcome not in ('delivered','not_sent','uncertain') then return false;end if;
 update private.telegram_delivery_receipts set outcome=p_outcome
 where receipt_id=p_receipt_id and bot_role='user' and outcome='claimed' and authorized_at is not null
 returning receipt_id into completed;
 return completed is not null;
end;
$fn$;
revoke all on function private.telegram_user_notice_complete(uuid,text)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
reset role;
set local role pkaa_tg_founder_notice_owner;
create or replace function private.telegram_founder_notice_complete(p_receipt_id uuid,p_outcome text)
returns boolean language plpgsql security definer set search_path=''
as $fn$
declare completed uuid;
begin
 if p_receipt_id is null or p_outcome is null or p_outcome not in ('delivered','not_sent','uncertain') then return false;end if;
 update private.telegram_delivery_receipts set outcome=p_outcome
 where receipt_id=p_receipt_id and bot_role='founder' and outcome='claimed' and authorized_at is not null
 returning receipt_id into completed;
 return completed is not null;
end;
$fn$;
revoke all on function private.telegram_founder_notice_complete(uuid,text)
 from public,anon,authenticated,service_role,pkaa_telegram_account,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai,pkaa_communication_participant,pkaa_communication_moderator;
reset role;
revoke create on schema private from pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;
revoke pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner from current_user;
-- Remove the generic completion bypass from both restricted owners.
revoke execute on function private.telegram_complete_delivery(text,uuid,text)
 from pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner;

-- Receipt outcomes delivered and uncertain cannot exist without an attempt.
-- not_sent is also valid for atomic denial before authorization.
alter table private.telegram_delivery_receipts add constraint tg_receipt_attempt_required
 check(outcome not in ('delivered','uncertain') or authorized_at is not null);
do $guard$
declare b text; owner_name text; f oid;
begin
 foreach b in array array['user','founder'] loop
  owner_name:='pkaa_tg_'||b||'_notice_owner';
  f:=to_regprocedure('private.telegram_'||b||'_notice_complete(uuid,text)');
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles r on r.oid=p.proowner where p.oid=f and r.rolname=owner_name and p.prosecdef and p.proconfig @> array['search_path=""']) then raise exception 'Unexpected completion owner or configuration';end if;
  if has_schema_privilege(owner_name,'private','CREATE') then raise exception 'Completion owner schema CREATE retained';end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,owner_name,'SET') then raise exception 'Completion installer SET path retained';end if;
  if has_function_privilege(owner_name,'private.telegram_complete_delivery(text,uuid,text)','EXECUTE') then raise exception 'Generic completion bypass retained';end if;
 end loop;
end;
$guard$;
-- Review gates: authorization/denial provenance, restricted behavior and
-- race tests, trusted completion caller and external transmission safety.
-- Existing pre-authorization fixture tests must remain separately scoped;
-- new lifecycle tests must explicitly authorize before completion.
