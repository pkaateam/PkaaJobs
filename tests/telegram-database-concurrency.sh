#!/usr/bin/env bash
# Disposable CI database only. Never accepts a database URL or credentials.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${PK_TELEGRAM_CONCURRENCY:-}" == disposable-only ]]
unset DOCKER_HOST DOCKER_CONTEXT SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD
container="$(docker ps --filter network=pkaa-runtime --filter name=supabase_db_ --format '{{.ID}}')"
[[ "$container" =~ ^[a-f0-9]{12}$ ]]
sql(){ docker exec -i "$container" psql -X -qAt -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"; }
[[ "$(sql -c "select current_database()='postgres' and current_user='postgres' and to_regclass('public.profiles') is not null and to_regclass('private.telegram_account_links') is null")" == t ]]
tmp="$(mktemp -d)"
installed=0
cleanup(){
  code=$?
  trap - EXIT
  if [[ "$installed" == 1 ]]; then
    sql -c "begin; drop function private.telegram_claim_user_notification(uuid),private.telegram_claim_founder_notification(uuid,bigint),private.telegram_admit_update(text,bigint),private.telegram_reserve_ai_unit(text),private.telegram_complete_delivery(text,uuid,text); drop table private.telegram_delivery_receipts,private.telegram_notification_queue,private.telegram_notification_preferences,private.telegram_account_links,private.telegram_identity_replays,private.telegram_webhook_receipts,private.telegram_ai_quota; drop role pkaa_communication_participant,pkaa_communication_moderator; commit;" >/dev/null || code=1
  fi
  rm -rf "$tmp"
  exit "$code"
}
trap cleanup EXIT
{ printf 'BEGIN;\n'; printf '%s\n' 'CREATE ROLE pkaa_communication_participant NOLOGIN; CREATE ROLE pkaa_communication_moderator NOLOGIN;'; cat database/review/telegram-persistence.sql database/review/telegram-atomic-admission.sql database/review/telegram-notification-reservation.sql; printf '\nCOMMIT;\n'; } | sql >/dev/null
installed=1
race(){
  local label="$1" query="$2" expected="$3" p
  sql -c "set statement_timeout='20s'; select $query;" >"$tmp/$label.1" & p=$!
  sql -c "set statement_timeout='20s'; select $query;" >"$tmp/$label.2" & local q=$!
  local failed=0
  wait "$p" || failed=1
  wait "$q" || failed=1
  [[ "$failed" == 0 ]]
  [[ "$(cat "$tmp/$label.1" "$tmp/$label.2" | sort | tr -d '\n')" == "$expected" ]]
}
race user "private.telegram_admit_update('user',101)" ft
race founder "private.telegram_admit_update('founder',101)" ft
sql -c "insert into private.telegram_ai_quota values ('user',(clock_timestamp() at time zone 'UTC')::date,99),('founder',(clock_timestamp() at time zone 'UTC')::date,19);" >/dev/null
race userquota "private.telegram_reserve_ai_unit('user')" ft
race founderquota "private.telegram_reserve_ai_unit('founder')" ft
[[ "$(sql -c "select count(*) from private.telegram_ai_quota where quota_day=(clock_timestamp() at time zone 'UTC')::date and ((bot_role='user' and consumed=100) or (bot_role='founder' and consumed=20))")" == 2 ]]
sql -c "insert into private.telegram_notification_queue(event_id,bot_role,kind) values('00000000-0000-4000-8000-000000000101','founder','ci_result'); insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id) values('00000000-0000-4000-8000-000000000102','founder','00000000-0000-4000-8000-000000000101');" >/dev/null
race terminal "private.telegram_complete_delivery('founder','00000000-0000-4000-8000-000000000102','uncertain')" ft
[[ "$(sql -c "select outcome from private.telegram_delivery_receipts")" == uncertain ]]
# Synthetic founder-only events; no real recipients or transport.
sql -c "insert into private.telegram_notification_queue(event_id,bot_role,kind,created_at) values ('00000000-0000-4000-8000-000000000103','founder','daily_report',statement_timestamp()),('00000000-0000-4000-8000-000000000104','founder','ci_result',statement_timestamp()-interval '25 hours');" >/dev/null
[[ "$(sql -c "select private.telegram_claim_founder_notification('00000000-0000-4000-8000-000000000103',0)->>'status'")" == skipped ]]
[[ "$(sql -c "select private.telegram_claim_user_notification('00000000-0000-4000-8000-000000000103')->>'status'")" == skipped ]]
[[ "$(sql -c "select private.telegram_claim_founder_notification('00000000-0000-4000-8000-000000000104',42)->>'status'")" == skipped ]]
race founderclaim "(private.telegram_claim_founder_notification('00000000-0000-4000-8000-000000000103',42)->>'status')='claimed'" ft
[[ "$(sql -c "select count(*) from private.telegram_delivery_receipts where event_id='00000000-0000-4000-8000-000000000103' and bot_role='founder' and outcome='claimed'")" == 1 ]]
[[ "$(sql -c "select count(*) from private.telegram_delivery_receipts where event_id='00000000-0000-4000-8000-000000000104'")" == 0 ]]
echo 'PASS six competing connection pairs including founder reservation; real account-session, user claim and consent races remain outside scope.'
