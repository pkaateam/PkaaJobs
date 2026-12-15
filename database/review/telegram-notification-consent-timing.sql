-- REVIEW ONLY. Apply after Telegram persistence in an isolated disposable fixture.
-- No hosted migration, automatic backfill, runtime grant or live notification.
-- Until source-admission and claim routines enforce this timestamp, live delivery remains closed.
-- Do not silently infer historic consent. Previously enabled rows are not accepted
-- by this review: obtain a fresh explicit opt-in in a separately approved migration.
do $guard$
begin
 if exists(select 1 from private.telegram_notification_preferences where enabled) then
  raise exception 'Existing enabled preferences require reviewed consent migration';
 end if;
end;
$guard$;
alter table private.telegram_notification_preferences add column consent_since timestamptz;
alter table private.telegram_notification_preferences add constraint telegram_consent_interval_check
 check((enabled and consent_since is not null) or (not enabled and consent_since is null));
-- Database-managed uninterrupted opt-in interval. A caller-supplied timestamp
-- never becomes the source of consent, and locale changes do not renew consent.
create function private.telegram_stamp_notification_consent()
returns trigger language plpgsql security invoker set search_path=''
as $fn$
begin
 if not new.enabled then new.consent_since:=null;
 elsif tg_op='INSERT' then new.consent_since:=pg_catalog.clock_timestamp();
 elsif not old.enabled then new.consent_since:=pg_catalog.clock_timestamp();
 else new.consent_since:=old.consent_since;
 end if;
 return new;
end;
$fn$;
revoke all on function private.telegram_stamp_notification_consent() from public,anon,authenticated,service_role;
create trigger telegram_notification_consent_stamp
before insert or update on private.telegram_notification_preferences
for each row execute function private.telegram_stamp_notification_consent();
-- Mandatory integration: under the existing recipient/link/preferences locks,
-- require enabled AND consent_since <= source event creation time in every
-- recruitment admission AND claim/recheck. Re-enabling must not resurrect
-- previously queued events. Add disposable positive/negative timing fixtures,
-- locale-only edits, timestamp injection, revoke/re-enable races and cleanup.
-- No user-editable timestamps, provider transport, or new runtime permissions.
