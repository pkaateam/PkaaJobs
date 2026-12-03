-- REVIEW ONLY: Build 058–062. Not an applied Foundation migration.
-- Private schema; no browser-facing grants, policies, or activation functions.
-- Do not deploy until trusted transaction adapter and hosted acceptance are reviewed.
begin;
create table private.business_service_prices (
 plan_id text not null check (plan_id in ('featured-single','featured-weekly','sponsorship-monthly')),
 revision text not null check (revision ~ '^[a-zA-Z0-9._-]{1,64}$'),
 currency text not null check (currency in ('USD','KHR')),
 amount numeric not null check (amount > 0 and amount < 1000000000000 and scale(amount) <= 2),
 approved_by uuid not null references auth.users(id) on delete restrict,
 approved_at timestamptz not null default now(),
 primary key(plan_id,revision)
);
create table private.business_service_requests (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete restrict,
 requested_by uuid not null references auth.users(id) on delete restrict,
 plan_id text not null check (plan_id in ('free-employer','featured-single','featured-weekly','sponsorship-monthly')),
 price_revision text,
 status text not null default 'quote_review' check (status in ('quote_review','cancelled')),
 created_at timestamptz not null default now(),
 foreign key(plan_id,price_revision) references private.business_service_prices(plan_id,revision) on delete restrict,
 check ((plan_id='free-employer' and price_revision is null) or (plan_id<>'free-employer' and price_revision is not null))
);
create index business_service_requests_company_idx on private.business_service_requests(company_id);
create table private.business_financial_review_events (
 request_id uuid primary key,
 payment_id uuid not null references public.sponsor_payments(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 decision text not null check (decision in ('acknowledged','investigate','request_evidence')),
 reason text not null check (char_length(btrim(reason)) between 10 and 1000 and reason !~ '[[:cntrl:]]'),
 disposition text not null check (disposition in ('duplicate_reference','missing_statement','amount_or_currency_mismatch','refund_review','failure_review','settlement_pending','recorded_paid_match','settled_pending_review')),
 snapshot_fingerprint text not null check (snapshot_fingerprint ~ '^[a-f0-9]{64}$'),
 evidence_digest text not null check (evidence_digest ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 check (decision <> 'acknowledged' or disposition='recorded_paid_match')
);
create index business_financial_review_payment_idx on private.business_financial_review_events(payment_id,created_at);
create unique index business_financial_review_ack_once on private.business_financial_review_events(payment_id,snapshot_fingerprint,evidence_digest) where decision='acknowledged';
-- Stable descending keyset order, including same-timestamp records.
create index business_service_requests_page_idx on private.business_service_requests(created_at desc,id desc);
create index business_service_requests_company_page_idx on private.business_service_requests(company_id,created_at desc,id desc);
create index business_financial_review_page_idx on private.business_financial_review_events(created_at desc,request_id desc);
create index business_service_prices_page_idx on private.business_service_prices(plan_id,approved_at desc,revision collate "C" desc);
alter table private.business_service_prices enable row level security;
alter table private.business_service_requests enable row level security;
alter table private.business_financial_review_events enable row level security;
revoke all on private.business_service_prices,private.business_service_requests,private.business_financial_review_events from public,anon,authenticated,service_role;
-- Cancellation is a review-only state transition, with one durable audit event.
create table private.business_service_cancellations (
 request_id uuid primary key references private.business_service_requests(id) on delete restrict,
 event_id uuid not null unique,
 actor_id uuid not null references auth.users(id) on delete restrict,
 reason text not null check (char_length(btrim(reason)) between 10 and 500 and reason !~ '[[:cntrl:]]'),
 created_at timestamptz not null default now()
);
create index business_service_cancellations_page_idx on private.business_service_cancellations(created_at desc,event_id desc);
alter table private.business_service_cancellations enable row level security;
revoke all on private.business_service_cancellations from public,anon,authenticated,service_role;
-- No default prices, subscription activation, or changes to sponsor_payments.
commit;
