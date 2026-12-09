-- REVIEW ONLY. Apply after telegram-server-capabilities.sql in disposable CI.
-- No login roles, runtime memberships, public RPC or hosted activation.
-- Separate non-login function owners; forced RLS remains effective.
-- Caller cannot select the bot role or access underlying tables.

create role pkaa_tg_user_admission_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_user_quota_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_user_admission_owner,pkaa_tg_user_quota_owner,pkaa_telegram_user_bot,pkaa_telegram_user_ai;
grant insert(bot_role,update_id),select(bot_role,update_id) on private.telegram_webhook_receipts to pkaa_tg_user_admission_owner;
create policy tg_user_receipt_insert on private.telegram_webhook_receipts for insert to pkaa_tg_user_admission_owner with check(bot_role='user');
create policy tg_user_receipt_select on private.telegram_webhook_receipts for select to pkaa_tg_user_admission_owner using(bot_role='user');
grant insert(bot_role,quota_day,consumed),select(bot_role,quota_day,consumed),update(consumed) on private.telegram_ai_quota to pkaa_tg_user_quota_owner;
create policy tg_user_quota_select on private.telegram_ai_quota for select to pkaa_tg_user_quota_owner using(bot_role='user');
create policy tg_user_quota_insert on private.telegram_ai_quota for insert to pkaa_tg_user_quota_owner with check(bot_role='user' and consumed=1 and quota_day=(clock_timestamp() at time zone 'UTC')::date);
create policy tg_user_quota_update on private.telegram_ai_quota for update to pkaa_tg_user_quota_owner using(bot_role='user' and quota_day=(clock_timestamp() at time zone 'UTC')::date) with check(bot_role='user' and consumed between 1 and 100 and quota_day=(clock_timestamp() at time zone 'UTC')::date);
grant execute on function private.telegram_admit_update(text,bigint) to pkaa_tg_user_admission_owner;
grant execute on function private.telegram_reserve_ai_unit(text) to pkaa_tg_user_quota_owner;
create function private.telegram_user_admit_update(p_update_id bigint)
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_admit_update('user',p_update_id) $fn$;
create function private.telegram_user_reserve_ai()
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_reserve_ai_unit('user') $fn$;
revoke all on function private.telegram_user_admit_update(bigint),private.telegram_user_reserve_ai() from public,anon,authenticated,service_role;
grant execute on function private.telegram_user_admit_update(bigint) to pkaa_telegram_user_bot;
grant execute on function private.telegram_user_reserve_ai() to pkaa_telegram_user_ai;
-- Temporary installer-only SET and CREATE permissions for ownership transfer.
-- PostgreSQL 16+ role creation does not imply SET ROLE for a non-superuser.
grant pkaa_tg_user_admission_owner,pkaa_tg_user_quota_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_user_admission_owner,pkaa_tg_user_quota_owner;
alter function private.telegram_user_admit_update(bigint) owner to pkaa_tg_user_admission_owner;
alter function private.telegram_user_reserve_ai() owner to pkaa_tg_user_quota_owner;
revoke create on schema private from pkaa_tg_user_admission_owner,pkaa_tg_user_quota_owner;
revoke pkaa_tg_user_admission_owner,pkaa_tg_user_quota_owner from current_user;
-- Fail closed if any effective installer SET path survives membership removal.
do $installer_guard$
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and (pg_has_role(current_user,'pkaa_tg_user_admission_owner','SET') or pg_has_role(current_user,'pkaa_tg_user_quota_owner','SET')) then
  raise exception 'Unexpected remaining installer SET path for user owners';
 end if;
end;
$installer_guard$;

create role pkaa_tg_founder_admission_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_founder_quota_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_founder_admission_owner,pkaa_tg_founder_quota_owner,pkaa_telegram_founder_bot,pkaa_telegram_founder_ai;
grant insert(bot_role,update_id),select(bot_role,update_id) on private.telegram_webhook_receipts to pkaa_tg_founder_admission_owner;
create policy tg_founder_receipt_insert on private.telegram_webhook_receipts for insert to pkaa_tg_founder_admission_owner with check(bot_role='founder');
create policy tg_founder_receipt_select on private.telegram_webhook_receipts for select to pkaa_tg_founder_admission_owner using(bot_role='founder');
grant insert(bot_role,quota_day,consumed),select(bot_role,quota_day,consumed),update(consumed) on private.telegram_ai_quota to pkaa_tg_founder_quota_owner;
create policy tg_founder_quota_select on private.telegram_ai_quota for select to pkaa_tg_founder_quota_owner using(bot_role='founder');
create policy tg_founder_quota_insert on private.telegram_ai_quota for insert to pkaa_tg_founder_quota_owner with check(bot_role='founder' and consumed=1 and quota_day=(clock_timestamp() at time zone 'UTC')::date);
create policy tg_founder_quota_update on private.telegram_ai_quota for update to pkaa_tg_founder_quota_owner using(bot_role='founder' and quota_day=(clock_timestamp() at time zone 'UTC')::date) with check(bot_role='founder' and consumed between 1 and 20 and quota_day=(clock_timestamp() at time zone 'UTC')::date);
grant execute on function private.telegram_admit_update(text,bigint) to pkaa_tg_founder_admission_owner;
grant execute on function private.telegram_reserve_ai_unit(text) to pkaa_tg_founder_quota_owner;
create function private.telegram_founder_admit_update(p_update_id bigint)
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_admit_update('founder',p_update_id) $fn$;
create function private.telegram_founder_reserve_ai()
returns boolean language sql security definer set search_path=''
as $fn$ select private.telegram_reserve_ai_unit('founder') $fn$;
revoke all on function private.telegram_founder_admit_update(bigint),private.telegram_founder_reserve_ai() from public,anon,authenticated,service_role;
grant execute on function private.telegram_founder_admit_update(bigint) to pkaa_telegram_founder_bot;
grant execute on function private.telegram_founder_reserve_ai() to pkaa_telegram_founder_ai;
-- Temporary installer-only SET and CREATE permissions for ownership transfer.
-- PostgreSQL 16+ role creation does not imply SET ROLE for a non-superuser.
grant pkaa_tg_founder_admission_owner,pkaa_tg_founder_quota_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_founder_admission_owner,pkaa_tg_founder_quota_owner;
alter function private.telegram_founder_admit_update(bigint) owner to pkaa_tg_founder_admission_owner;
alter function private.telegram_founder_reserve_ai() owner to pkaa_tg_founder_quota_owner;
revoke create on schema private from pkaa_tg_founder_admission_owner,pkaa_tg_founder_quota_owner;
revoke pkaa_tg_founder_admission_owner,pkaa_tg_founder_quota_owner from current_user;
-- Fail closed if any effective installer SET path survives membership removal.
do $installer_guard$
begin
 if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and (pg_has_role(current_user,'pkaa_tg_founder_admission_owner','SET') or pg_has_role(current_user,'pkaa_tg_founder_quota_owner','SET')) then
  raise exception 'Unexpected remaining installer SET path for founder owners';
 end if;
end;
$installer_guard$;

-- No caller memberships are installed. Trusted server must authenticate webhook
-- and founder identity before database admission; quota reservation is not spending authorization.
-- Account association, notification workers and transport stay closed.
-- Verify owner isolation, grants, RLS and concurrent quotas before any activation.
