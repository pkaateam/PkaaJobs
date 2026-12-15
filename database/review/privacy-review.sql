-- REVIEW ONLY: private privacy request queue. Not a production migration.
-- No direct browser grants or account deletion functions.
-- Trusted server adapter and approved retention policy required before activation.
begin;
create table private.privacy_review_requests (
 owner_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,
 request_type text not null check (request_type in ('account-erasure-review','data-access-review','data-correction-review')),
 state text not null default 'pending_review' check (state in ('pending_review','under_review','closed_without_action')),
 created_at timestamptz not null default now(),
 primary key (owner_id,request_id)
);
create index privacy_review_queue_idx on private.privacy_review_requests(state,created_at,owner_id,request_id);
create table private.privacy_review_events (
 event_id uuid primary key,
 owner_id uuid not null,
 request_id uuid not null,
 reviewer_id uuid not null references auth.users(id) on delete restrict,
 prior_state text not null,
 next_state text not null,
 reason_code text not null check (reason_code in ('review_started','withdrawn','not_eligible','duplicate_request')),
 created_at timestamptz not null default now(),
 foreign key (owner_id,request_id) references private.privacy_review_requests(owner_id,request_id) on delete restrict,
 check (
 (prior_state='pending_review' and next_state='under_review' and reason_code='review_started')
 or (prior_state in ('pending_review','under_review') and next_state='closed_without_action' and reason_code in ('withdrawn','not_eligible','duplicate_request'))
 ),
 unique(owner_id,request_id,next_state)
);
create index privacy_review_events_request_idx on private.privacy_review_events(owner_id,request_id,created_at,event_id);
alter table private.privacy_review_requests enable row level security;
alter table private.privacy_review_events enable row level security;
revoke all on private.privacy_review_requests,private.privacy_review_events from public,anon,authenticated,service_role;
-- No free-text personal data, session tokens, automated deletion or retention jobs.
-- Future review transactions must atomically change state and append a corresponding event.

-- Provisional isolated-test quota: three NEW requests per owner per UTC hour.
-- One rolling bucket per owner, no request body, token or network identifier.
create table private.privacy_intake_quota (
 owner_id uuid primary key references auth.users(id) on delete restrict,
 window_start timestamptz not null,
 request_count integer not null check (request_count between 1 and 3)
);
alter table private.privacy_intake_quota enable row level security;
revoke all on private.privacy_intake_quota from public,anon,authenticated,service_role;
create function private.consume_privacy_intake_quota(p_owner uuid)
returns boolean language plpgsql security invoker set search_path='' as $quota$
declare
 bucket timestamptz:=pg_catalog.date_trunc('hour',pg_catalog.clock_timestamp(),'UTC');
 accepted boolean;
begin
 if p_owner is null or auth.uid() is distinct from p_owner then
  raise exception 'Owner authorization required' using errcode='42501';
 end if;
 insert into private.privacy_intake_quota as existing(owner_id,window_start,request_count)
 values(p_owner,bucket,1)
 on conflict(owner_id) do update set
 window_start=excluded.window_start,
 request_count=case when existing.window_start<excluded.window_start then 1 else existing.request_count+1 end
 where existing.window_start<excluded.window_start
 or (existing.window_start=excluded.window_start and existing.request_count<3)
 returning true into accepted;
 return coalesce(accepted,false);
end $quota$;
revoke all on function private.consume_privacy_intake_quota(uuid) from public,anon,authenticated,service_role;
-- No public wrapper; dedicated trusted server grants remain subject to review.

-- Provisional review-only read quotas, independent per owner and operation.
-- Status: 30/hour. Selected profile export: 5/hour. No request IDs or credentials stored.
create table private.privacy_read_quota (
 owner_id uuid not null references auth.users(id) on delete restrict,
 operation text not null check(operation in ('privacy-status','profile-export')),
 window_start timestamptz not null,
 request_count integer not null,
 primary key(owner_id,operation),
 check(request_count between 1 and case when operation='privacy-status' then 30 else 5 end)
);
alter table private.privacy_read_quota enable row level security;
revoke all on private.privacy_read_quota from public,anon,authenticated,service_role;
create function private.consume_privacy_read_quota(p_owner uuid,p_operation text)
returns boolean language plpgsql security invoker set search_path='' as $quota$
declare
 bucket timestamptz:=pg_catalog.date_trunc('hour',pg_catalog.clock_timestamp(),'UTC');
 cap integer;
 accepted boolean;
begin
 if p_owner is null or auth.uid() is distinct from p_owner then
  raise exception 'Owner authorization required' using errcode='42501';
 end if;
 cap:=case p_operation when 'privacy-status' then 30 when 'profile-export' then 5 else null end;
 if cap is null then raise exception 'Invalid operation' using errcode='22023';end if;
 insert into private.privacy_read_quota as existing(owner_id,operation,window_start,request_count)
 values(p_owner,p_operation,bucket,1)
 on conflict(owner_id,operation) do update set
 window_start=excluded.window_start,
 request_count=case when existing.window_start<excluded.window_start then 1 else existing.request_count+1 end
 where existing.window_start<excluded.window_start or (existing.window_start=excluded.window_start and existing.request_count<cap)
 returning true into accepted;
 return coalesce(accepted,false);
end $quota$;
revoke all on function private.consume_privacy_read_quota(uuid,text) from public,anon,authenticated,service_role;

-- Read-only retention inventory. Counts are NOT eligibility or deletion decisions.
-- A previous-hour quota is inactive for current admission, but not approved for deletion.
-- No policy duration is inferred for requests, events, identity or audit evidence.
create function private.privacy_retention_inventory()
returns jsonb language sql stable security invoker set search_path='' as $inventory$
 select pg_catalog.jsonb_build_object(
  'scope','privacy-review-metadata-only',
  'retentionApproved',false,
  'deletionEnabled',false,
  'pendingRequests',(select count(*) from private.privacy_review_requests where state='pending_review'),
  'underReviewRequests',(select count(*) from private.privacy_review_requests where state='under_review'),
  'closedRequests',(select count(*) from private.privacy_review_requests where state='closed_without_action'),
  'reviewEvents',(select count(*) from private.privacy_review_events),
  'previousIntakeBuckets',(select count(*) from private.privacy_intake_quota where window_start<pg_catalog.date_trunc('hour',pg_catalog.statement_timestamp(),'UTC')),
  'previousReadBuckets',(select count(*) from private.privacy_read_quota where window_start<pg_catalog.date_trunc('hour',pg_catalog.statement_timestamp(),'UTC'))
 )
$inventory$;
revoke all on function private.privacy_retention_inventory() from public,anon,authenticated,service_role;
-- No API wrapper, scheduler, cleanup command, identifiers or caller-supplied retention cutoff.
commit;
