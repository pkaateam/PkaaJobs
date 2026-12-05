-- REVIEW ONLY. Disposable fixture schema; no hosted migration or publication.
begin;
create table private.vacancy_import_sources (
 source_id text primary key check (char_length(source_id) between 1 and 100),
 origin text not null check (origin ~ '^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?$'),
 permission_reference text not null check (char_length(permission_reference) between 1 and 200),
 permission_through date not null,
 import_allowed boolean not null default false,
 recorded_by uuid not null references auth.users(id) on delete restrict,
 recorded_at timestamptz not null default now()
);
create table private.vacancy_import_batches (
 batch_id uuid primary key,
 actor_id uuid not null references auth.users(id) on delete restrict,
 review_date date not null,
 expected_rows integer not null check(expected_rows between 1 and 200),
 feed_source_id text references private.vacancy_import_sources(source_id) on delete restrict,
 created_at timestamptz not null default now()
);
create table private.vacancy_import_review_rows (
 batch_id uuid not null references private.vacancy_import_batches(batch_id) on delete restrict,
 row_index integer not null check(row_index between 0 and 199),
 source_id text references private.vacancy_import_sources(source_id) on delete restrict,
 external_id text check(char_length(external_id) between 1 and 200),
 -- Source URL and raw imported payload deliberately omitted; only bounded
 -- public vacancy fields and a caller-computed content digest retained.
 source_url_digest text check(source_url_digest ~ '^[0-9a-f]{64}$'),
 content_digest text check(content_digest ~ '^[0-9a-f]{64}$'),
 title text check(char_length(title) between 1 and 200),
 company text check(char_length(company) between 1 and 200),
 location text check(char_length(location) between 1 and 200),
 closing_date date,
 outcome text not null check(outcome in ('pending-review','duplicate','conflict-review','possible-duplicate-review','rejected')),
 reason text not null,
 primary key(batch_id,row_index),
 check(
 (outcome='rejected' and reason in ('invalid-row','source-not-authorized','invalid-source-url','missing-or-invalid-fields','invalid-closing-date','expired')
 and source_id is null and external_id is null and content_digest is null and source_url_digest is null and title is null and company is null and location is null and closing_date is null)
 or
 (source_id is not null and external_id is not null and content_digest is not null and source_url_digest is not null and title is not null and company is not null and location is not null and closing_date is not null and
 ((outcome='pending-review' and reason='new') or (outcome='duplicate' and reason='exact-source-replay') or (outcome='conflict-review' and reason='source-identity-conflict') or (outcome='possible-duplicate-review' and reason in ('shared-source-url','similar-vacancy'))))
 )
);
create index vacancy_import_review_identity_idx on private.vacancy_import_review_rows(source_id,external_id,content_digest);
-- A review decision never publishes a vacancy or changes the original outcome.
create table private.vacancy_import_review_events (
 event_id uuid primary key,
 batch_id uuid not null,
 row_index integer not null,
 reviewer_id uuid not null references auth.users(id) on delete restrict,
 decision text not null check(decision in ('retain-for-draft','reject','confirm-duplicate')),
 created_at timestamptz not null default now(),
 foreign key(batch_id,row_index) references private.vacancy_import_review_rows(batch_id,row_index) on delete restrict,
 unique(batch_id,row_index)
);
alter table private.vacancy_import_sources enable row level security;
alter table private.vacancy_import_batches enable row level security;
alter table private.vacancy_import_review_rows enable row level security;
alter table private.vacancy_import_review_events enable row level security;
revoke all on private.vacancy_import_sources,private.vacancy_import_batches,private.vacancy_import_review_rows,private.vacancy_import_review_events from public,anon,authenticated,service_role;
-- No public wrapper, grants, source retrieval, or public.jobs write.
-- Future verified transaction adapter must serialize dedupe checks, bind
-- row count to batch, recheck source permission and enforce decision eligibility.
create table private.vacancy_import_source_events (
 event_id uuid primary key,
 source_id text not null references private.vacancy_import_sources(source_id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null,
 prior_allowed boolean,
 next_allowed boolean not null,
 created_at timestamptz not null default now(),
 check ((action='register' and prior_allowed is null and next_allowed=false)
 or (action='enable' and prior_allowed is not null and prior_allowed=false and next_allowed=true)
 or (action='disable' and prior_allowed is not null and prior_allowed=true and next_allowed=false))
);
alter table private.vacancy_import_source_events enable row level security;
revoke all on private.vacancy_import_source_events from public,anon,authenticated,service_role;

-- Feed configuration is private and disabled by default. No client grants.
create table private.vacancy_import_feed_configs (
 source_id text primary key references private.vacancy_import_sources(source_id) on delete restrict,
 feed_url text not null check(char_length(feed_url) between 1 and 2048),
 retrieval_allowed boolean not null default false,
 recorded_at timestamptz not null default now()
);
alter table private.vacancy_import_feed_configs enable row level security;
revoke all on private.vacancy_import_feed_configs from public,anon,authenticated,service_role;


-- Private feed configuration audit; no direct client access.
create table private.vacancy_import_feed_events (
 event_id uuid primary key,
 source_id text not null references private.vacancy_import_feed_configs(source_id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null,
 prior_allowed boolean,
 next_allowed boolean not null,
 created_at timestamptz not null default now(),
 check ((action='register' and prior_allowed is null and next_allowed=false)
 or (action='enable' and prior_allowed is not null and prior_allowed=false and next_allowed=true)
 or (action='disable' and prior_allowed is not null and prior_allowed=true and next_allowed=false))
);
alter table private.vacancy_import_feed_events enable row level security;
revoke all on private.vacancy_import_feed_events from public,anon,authenticated,service_role;


-- Durable reservation before outbound retrieval. Never expire a lock automatically.
create table private.vacancy_sync_attempts (
 batch_id uuid primary key,
 source_id text not null references private.vacancy_import_feed_configs(source_id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 state text not null default 'reserved' check(state in ('reserved','uncertain','recorded','empty')),
 started_at timestamptz not null default now(),
 finished_at timestamptz,
 check ((state in ('reserved','uncertain') and finished_at is null) or (state in ('recorded','empty') and finished_at is not null))
);
create unique index vacancy_sync_one_unresolved_source on private.vacancy_sync_attempts(source_id) where state in ('reserved','uncertain');
alter table private.vacancy_sync_attempts enable row level security;
revoke all on private.vacancy_sync_attempts from public,anon,authenticated,service_role;


-- Private renewal evidence trail. Renewal never enables a source or feed.
create table private.vacancy_source_renewal_events (
 event_id uuid primary key,
 source_id text not null references private.vacancy_import_sources(source_id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 prior_reference text not null check(prior_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$'),
 next_reference text not null check(next_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$'),
 prior_through date not null,
 next_through date not null,
 created_at timestamptz not null default now(),
 check(next_through>prior_through and next_reference<>prior_reference)
);
alter table private.vacancy_source_renewal_events enable row level security;
revoke all on private.vacancy_source_renewal_events from public,anon,authenticated,service_role;


-- Desired daily configuration only. No scheduler, job, grant or execution lease.
create table private.vacancy_sync_schedules (
 source_id text primary key references private.vacancy_import_feed_configs(source_id) on delete restrict,
 revision uuid not null unique,
 enabled boolean not null default false,
 utc_minute integer not null check(utc_minute between 0 and 1439),
 updated_at timestamptz not null default now()
);
create table private.vacancy_sync_schedule_events (
 event_id uuid primary key,
 source_id text not null references private.vacancy_sync_schedules(source_id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 prior_revision uuid,
 prior_enabled boolean,
 prior_utc_minute integer check(prior_utc_minute between 0 and 1439),
 next_enabled boolean not null,
 next_utc_minute integer not null check(next_utc_minute between 0 and 1439),
 created_at timestamptz not null default now(),
 check ((prior_revision is null and prior_enabled is null and prior_utc_minute is null and not next_enabled)
 or (prior_revision is not null and prior_revision<>event_id and prior_enabled is not null and prior_utc_minute is not null and (prior_enabled<>next_enabled or prior_utc_minute<>next_utc_minute)))
);
alter table private.vacancy_sync_schedules enable row level security;
alter table private.vacancy_sync_schedule_events enable row level security;
revoke all on private.vacancy_sync_schedules,private.vacancy_sync_schedule_events from public,anon,authenticated,service_role;

-- Review-only durable daily slots. A terminal attempt does not free its UTC day.
-- Exact source and start timestamp are bound to the existing journal; the
-- schedule revision points to its historical change, not the mutable current row.
alter table private.vacancy_sync_attempts add constraint vacancy_sync_attempt_slot_identity unique(batch_id,source_id,started_at);
alter table private.vacancy_sync_schedule_events add constraint vacancy_schedule_event_source_identity unique(event_id,source_id);
create table private.vacancy_sync_daily_slots (
 source_id text not null,
 slot_date date not null,
 batch_id uuid not null unique,
 schedule_revision uuid not null,
 attempt_started_at timestamptz not null,
 primary key(source_id,slot_date),
 foreign key(batch_id,source_id,attempt_started_at) references private.vacancy_sync_attempts(batch_id,source_id,started_at) on delete restrict,
 foreign key(schedule_revision,source_id) references private.vacancy_sync_schedule_events(event_id,source_id) on delete restrict,
 check(slot_date=(attempt_started_at at time zone 'UTC')::date)
);
alter table private.vacancy_sync_daily_slots enable row level security;
revoke all on private.vacancy_sync_daily_slots from public,anon,authenticated,service_role;
-- Durable global dispatch admission; interrupted invocations are never expired.
create table private.vacancy_scheduler_invocations (
 invocation_id uuid primary key,
 actor_id uuid not null references auth.users(id) on delete restrict,
 started_at timestamptz not null,
 finished_at timestamptz,
 state text not null default 'running' check(state in ('running','unconfirmed','completed','stopped')),
 max_sources integer not null check(max_sources between 1 and 5),
 recorded_count integer,
 empty_count integer,
 unconfirmed_count integer,
 check ((state='running' and finished_at is null) or (state<>'running' and finished_at is not null and finished_at>=started_at)),
 check ((recorded_count is null and empty_count is null and unconfirmed_count is null and state in ('running','unconfirmed'))
 or (recorded_count is not null and empty_count is not null and unconfirmed_count is not null and state<>'running'
 and recorded_count>=0 and empty_count>=0 and unconfirmed_count between 0 and 1
 and recorded_count+empty_count+unconfirmed_count<=max_sources
 and ((state='unconfirmed' and unconfirmed_count=1) or (state in ('completed','stopped') and unconfirmed_count=0))))
);
create unique index vacancy_scheduler_one_unresolved_invocation on private.vacancy_scheduler_invocations ((1)) where state in ('running','unconfirmed');
alter table private.vacancy_scheduler_invocations enable row level security;
revoke all on private.vacancy_scheduler_invocations from public,anon,authenticated,service_role;
-- Exact dispatch intent is persisted before calling the synchronization adapter.
-- A planned item is evidence of possible execution, never proof of completion.
create table private.vacancy_scheduler_dispatch_items (
 invocation_id uuid not null references private.vacancy_scheduler_invocations(invocation_id) on delete restrict,
 ordinal integer not null check(ordinal between 0 and 4),
 batch_id uuid not null unique,
 source_id text not null,
 schedule_revision uuid not null,
 slot_date date not null,
 planned_at timestamptz not null,
 primary key(invocation_id,ordinal),
 unique(invocation_id,source_id),
 foreign key(schedule_revision,source_id) references private.vacancy_sync_schedule_events(event_id,source_id) on delete restrict,
 check(slot_date=(planned_at at time zone 'UTC')::date)
);
alter table private.vacancy_scheduler_dispatch_items enable row level security;
revoke all on private.vacancy_scheduler_dispatch_items from public,anon,authenticated,service_role;
-- Historical binding to an independently supervised single-use worker.
-- No credential material, mutable heartbeat, expiration or replacement.
alter table private.vacancy_scheduler_invocations add constraint vacancy_scheduler_invocation_start_identity unique(invocation_id,started_at);
create table private.vacancy_scheduler_worker_bindings (
 invocation_id uuid primary key,
 started_at timestamptz not null,
 worker_run_id uuid not null unique,
 supervisor_id uuid not null,
 bound_at timestamptz not null,
 foreign key(invocation_id,started_at) references private.vacancy_scheduler_invocations(invocation_id,started_at) on delete restrict,
 check(bound_at>=started_at)
);
alter table private.vacancy_scheduler_worker_bindings enable row level security;
revoke all on private.vacancy_scheduler_worker_bindings from public,anon,authenticated,service_role;
-- Explicit reconciliation REVIEW evidence, not a release authorization.
-- Only one successful review per invocation and no reuse of supervisor evidence.
create table private.vacancy_scheduler_reconciliation_reviews (
 review_id uuid primary key,
 invocation_id uuid not null unique,
 started_at timestamptz not null,
 reviewer_id uuid not null references auth.users(id) on delete restrict,
 evidence_id uuid not null unique,
 terminated_at timestamptz not null,
 observed_at timestamptz not null,
 reviewed_at timestamptz not null,
 evidence_digest text not null check(evidence_digest ~ '^[0-9a-f]{64}$'),
 recorded_count integer not null check(recorded_count between 0 and 5),
 empty_count integer not null check(empty_count between 0 and 5),
 foreign key(invocation_id,started_at) references private.vacancy_scheduler_invocations(invocation_id,started_at) on delete restrict,
 check(recorded_count+empty_count between 1 and 5),
 check(terminated_at>=started_at and observed_at>=terminated_at and reviewed_at>=observed_at and reviewed_at<=observed_at+interval '60 seconds')
);
alter table private.vacancy_scheduler_reconciliation_reviews enable row level security;
revoke all on private.vacancy_scheduler_reconciliation_reviews from public,anon,authenticated,service_role;
-- No scheduler principal, public API, cleanup, expiry or execution grants.
commit;
