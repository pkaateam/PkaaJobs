-- REVIEW ONLY. No scheduler, grants, hosted execution or automatic deletion.
-- Requires telegram-persistence.sql. Provisional policy pending privacy review.
create function private.telegram_retention_preview()
returns jsonb language sql security invoker set search_path=''
as $fn$
 select jsonb_build_object(
 'expiredReplays',(select count(*) from private.telegram_identity_replays where expires_at<statement_timestamp()-interval '24 hours'),
 'expiredQuotaDays',(select count(*) from private.telegram_ai_quota where quota_day<(statement_timestamp() at time zone 'UTC')::date-30),
 'terminalNotificationCandidates',(select count(*) from private.telegram_notification_queue q join private.telegram_delivery_receipts r using(bot_role,event_id) where q.created_at<statement_timestamp()-interval '30 days' and r.created_at<statement_timestamp()-interval '30 days' and r.outcome in ('delivered','not_sent')),
 'unresolvedDeliveries',(select count(*) from private.telegram_delivery_receipts where outcome in ('claimed','uncertain')))
$fn$;
-- Bounded cleanup only for expired replay keys and old quota history.
-- No caller-controlled cutoff; no deletion of current quota or valid replay keys.
create function private.telegram_cleanup_expired(p_limit integer)
returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare replay_count integer; quota_count integer;
begin
 if p_limit is null or p_limit not between 1 and 500 then raise exception 'Invalid cleanup batch' using errcode='22023';end if;
 with candidates as (
 select replay_key from private.telegram_identity_replays
 where expires_at<statement_timestamp()-interval '24 hours'
 order by expires_at,replay_key limit p_limit for update skip locked
 )
 delete from private.telegram_identity_replays r using candidates c where r.replay_key=c.replay_key;
 get diagnostics replay_count=row_count;
 with candidates as (
 select bot_role,quota_day from private.telegram_ai_quota
 where quota_day<(statement_timestamp() at time zone 'UTC')::date-30
 order by quota_day,bot_role limit p_limit for update skip locked
 )
 delete from private.telegram_ai_quota q using candidates c where q.bot_role=c.bot_role and q.quota_day=c.quota_day;
 get diagnostics quota_count=row_count;
 return jsonb_build_object('expiredReplaysDeleted',replay_count,'expiredQuotaDaysDeleted',quota_count);
end;
$fn$;
revoke all on function private.telegram_retention_preview(),private.telegram_cleanup_expired(integer)
 from public,anon,authenticated,service_role,pkaa_telegram_user_bot,pkaa_telegram_founder_bot,pkaa_telegram_account,pkaa_telegram_user_notice,pkaa_telegram_founder_notice,pkaa_telegram_user_ai,pkaa_telegram_founder_ai;
-- Notification deletion deliberately deferred: queue cascade removes deduplication
-- receipts, so source replay and tombstone policy must be settled first.
-- Webhook receipts deliberately retained until provider replay horizon is verified.
-- No account identifiers or message contents returned by preview/cleanup.
