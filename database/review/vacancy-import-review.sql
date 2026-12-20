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
-- The adapter must still serialize deduplication and recheck source permission.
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

-- Import records are append-only. The existing batch FK and unique row
-- indices, together with the bound below, make a full batch immutable.
create function private.guard_vacancy_import_record() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
 batch private.vacancy_import_batches%rowtype;
 original text;
begin
 if tg_op <> 'INSERT' then
  raise exception 'Import history is append-only' using errcode='23514';
 end if;
 if tg_table_name = 'vacancy_import_review_rows' then
  select * into strict batch from private.vacancy_import_batches where batch_id=new.batch_id;
  if new.row_index >= batch.expected_rows or
     (batch.feed_source_id is not null and new.outcome <> 'rejected'
      and new.source_id is distinct from batch.feed_source_id) then
   raise exception 'Import row outside declared batch' using errcode='23514';
  end if;
 else
  select outcome into strict original from private.vacancy_import_review_rows
   where batch_id=new.batch_id and row_index=new.row_index;
  if not (
   (new.decision='retain-for-draft' and original='pending-review') or
   (new.decision='reject' and original in ('pending-review','conflict-review','possible-duplicate-review')) or
   (new.decision='confirm-duplicate' and original in ('duplicate','conflict-review','possible-duplicate-review'))
  ) then
   raise exception 'Decision incompatible with import outcome' using errcode='23514';
  end if;
 end if;
 return new;
end $$;
revoke all on function private.guard_vacancy_import_record() from public,anon,authenticated,service_role;
create trigger preserve_import_batch before update or delete on private.vacancy_import_batches
 for each row execute function private.guard_vacancy_import_record();
create trigger validate_import_row before insert or update or delete on private.vacancy_import_review_rows
 for each row execute function private.guard_vacancy_import_record();
create trigger validate_import_decision before insert or update or delete on private.vacancy_import_review_events
 for each row execute function private.guard_vacancy_import_record();

-- The adapter writes the header first and all rows in the same transaction.
create function private.check_vacancy_import_count() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
 if (select count(*) from private.vacancy_import_review_rows where batch_id=new.batch_id) <> new.expected_rows then
  raise exception 'Incomplete import batch' using errcode='23514';
 end if;
 return null;
end $$;
revoke all on function private.check_vacancy_import_count() from public,anon,authenticated,service_role;
create constraint trigger complete_import_batch after insert on private.vacancy_import_batches
 deferrable initially deferred for each row execute function private.check_vacancy_import_count();

commit;
