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
commit;
