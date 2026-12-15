-- REVIEW ONLY. Apply in an isolated disposable database transaction.
-- No public RPC, policies granting access, login roles, scheduler or hosted activation.
-- Future narrowly scoped transactional capabilities must recheck verified sessions,
-- consent, link ownership and source event authorization. Tables alone grant no access.
create table private.telegram_account_links (
 user_id uuid primary key references auth.users(id) on delete cascade,
 telegram_user_id bigint not null unique check(telegram_user_id between 1 and 9007199254740991),
 linked_at timestamptz not null default statement_timestamp()
);
create table private.telegram_identity_replays (
 replay_key text primary key check(replay_key ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
create table private.telegram_webhook_receipts (
 bot_role text not null check(bot_role in ('user','founder')),
 update_id bigint not null check(update_id between 0 and 9007199254740991),
 admitted_at timestamptz not null default statement_timestamp(),
 primary key(bot_role,update_id)
);
create table private.telegram_notification_preferences (
 user_id uuid primary key references private.telegram_account_links(user_id) on delete cascade,
 enabled boolean not null default false,
 locale text not null default 'en' check(locale in ('en','km','zh'))
);
-- Queue references trusted source event IDs, not free-form messages or recipient IDs.
-- User events are owner-scoped; founder events have no public user association.
create table private.telegram_notification_queue (
 event_id uuid not null,
 bot_role text not null check(bot_role in ('user','founder')),
 user_id uuid references private.telegram_account_links(user_id) on delete cascade,
 kind text not null,
 created_at timestamptz not null default statement_timestamp(),
 primary key(bot_role,event_id),
 check((bot_role='user' and user_id is not null and kind in ('recruitment_submission','candidate_submission','recruitment_status','vacancy_review','vacancy_expiry'))
 or (bot_role='founder' and user_id is null and kind in ('ci_result','security_alert','infrastructure_alert','daily_report')))
);
-- Receipts deliberately do not retain Telegram chat IDs or message contents.
-- Future transaction must reserve before delivery; uncertain outcomes cannot be retried automatically.
create table private.telegram_delivery_receipts (
 receipt_id uuid primary key,
 bot_role text not null,
 event_id uuid not null,
 outcome text not null default 'claimed' check(outcome in ('claimed','delivered','not_sent','uncertain')),
 created_at timestamptz not null default statement_timestamp(),
 unique(bot_role,event_id),
 foreign key(bot_role,event_id) references private.telegram_notification_queue(bot_role,event_id) on delete cascade
);
-- UTC daily quota buckets; actual limits and reservations require separate review.
create table private.telegram_ai_quota (
 bot_role text not null check(bot_role in ('user','founder')),
 quota_day date not null,
 consumed integer not null check(consumed between 0 and 100000),
 primary key(bot_role,quota_day)
);
do $telegram_guard$
declare t text; r text; p text;
begin
 foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota'] loop
  execute format('alter table private.%I enable row level security',t);
  execute format('alter table private.%I force row level security',t);
  execute format('revoke all on table private.%I from public,anon,authenticated,service_role',t);
  foreach r in array array['anon','authenticated','service_role'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,format('private.%I',t),p) then raise exception 'Unsafe Telegram table privilege'; end if;
   end loop;
  end loop;
 end loop;
end $telegram_guard$;
-- Outstanding: atomic association/revocation and replay consumption, source-event
-- authorization, atomic receipt transitions, bounded retention, quota reservation,
-- privacy erasure inventory and capability grants after isolated review.
