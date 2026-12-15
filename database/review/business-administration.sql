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
-- Explicit publication decisions, not a public checkout or activation system.
-- The event chain is append-only through the trusted server adapter.
create table private.business_price_publication_events (
 event_id uuid primary key,
 plan_id text not null check (plan_id in ('featured-single','featured-weekly','sponsorship-monthly')),
 revision text not null,
 previous_event_id uuid,
 actor_id uuid not null references auth.users(id) on delete restrict,
 decision text not null check (decision in ('publish','withdraw')),
 created_at timestamptz not null default now(),
 foreign key(plan_id,revision) references private.business_service_prices(plan_id,revision) on delete restrict,
 unique(plan_id,event_id),
 foreign key(plan_id,previous_event_id) references private.business_price_publication_events(plan_id,event_id) on delete restrict,
 check(previous_event_id is distinct from event_id),
 check(decision='publish' or previous_event_id is not null)
);
create unique index business_price_publication_root_idx on private.business_price_publication_events(plan_id) where previous_event_id is null;
create unique index business_price_publication_chain_idx on private.business_price_publication_events(plan_id,previous_event_id) where previous_event_id is not null;
create table private.business_price_publication_heads (
 plan_id text primary key,
 event_id uuid not null,
 foreign key(plan_id,event_id) references private.business_price_publication_events(plan_id,event_id) on delete restrict
);
create index business_price_publication_page_idx on private.business_price_publication_events(plan_id,created_at desc,event_id desc);
alter table private.business_price_publication_events enable row level security;
alter table private.business_price_publication_heads enable row level security;
revoke all on private.business_price_publication_events,private.business_price_publication_heads from public,anon,authenticated,service_role;
-- Subscription readiness review, not an active subscription or a billing ledger.
-- Bind the event to the exact company, recurring plan and immutable quote price.
alter table private.business_service_requests add constraint business_service_requests_review_identity unique(id,company_id,plan_id,price_revision);
create table private.business_subscription_review_events (
 event_id uuid primary key,
 request_id uuid not null,
 company_id uuid not null,
 plan_id text not null check (plan_id in ('featured-weekly','sponsorship-monthly')),
 price_revision text not null,
 actor_id uuid not null references auth.users(id) on delete restrict,
 previous_event_id uuid,
 decision text not null check (decision in ('eligible_for_review','defer','reject')),
 reason text not null check (char_length(btrim(reason)) between 10 and 500 and reason !~ '[[:cntrl:]]'),
 created_at timestamptz not null default now(),
 foreign key(request_id,company_id,plan_id,price_revision) references private.business_service_requests(id,company_id,plan_id,price_revision) on delete restrict,
 unique(request_id,event_id),
 foreign key(request_id,previous_event_id) references private.business_subscription_review_events(request_id,event_id) on delete restrict,
 check(previous_event_id is distinct from event_id)
);
create unique index business_subscription_review_root_idx on private.business_subscription_review_events(request_id) where previous_event_id is null;
create unique index business_subscription_review_chain_idx on private.business_subscription_review_events(request_id,previous_event_id) where previous_event_id is not null;
create index business_subscription_review_page_idx on private.business_subscription_review_events(request_id,created_at desc,event_id desc);
alter table private.business_subscription_review_events enable row level security;
revoke all on private.business_subscription_review_events from public,anon,authenticated,service_role;
-- Entitlement readiness audit only. No grant, payment or promotion state.
-- Target identifiers are historical evidence; trusted adapter must verify current
-- company ownership and target eligibility in the same transaction as insertion.
-- Do not add deletion restrictions or new privileges to public jobs/advertisements.
alter table private.business_price_publication_events add constraint business_price_publication_review_identity unique(plan_id,revision,event_id);
create table private.business_entitlement_review_events (
 event_id uuid primary key,
 request_id uuid not null,
 company_id uuid not null,
 plan_id text not null check (plan_id in ('featured-single','featured-weekly','sponsorship-monthly')),
 price_revision text not null,
 target_kind text not null check (target_kind in ('job','advertisement')),
 target_id uuid not null,
 publication_event_id uuid,
 subscription_review_event_id uuid,
 previous_event_id uuid,
 actor_id uuid not null references auth.users(id) on delete restrict,
 decision text not null check (decision in ('eligible_for_further_review','defer','reject')),
 reason text not null check (char_length(btrim(reason)) between 10 and 500 and reason !~ '[[:cntrl:]]'),
 evidence_fingerprint text not null check (evidence_fingerprint ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 foreign key(request_id,company_id,plan_id,price_revision) references private.business_service_requests(id,company_id,plan_id,price_revision) on delete restrict,
 foreign key(plan_id,price_revision,publication_event_id) references private.business_price_publication_events(plan_id,revision,event_id) on delete restrict,
 foreign key(request_id,subscription_review_event_id) references private.business_subscription_review_events(request_id,event_id) on delete restrict,
 unique(request_id,target_kind,target_id,event_id),
 foreign key(request_id,target_kind,target_id,previous_event_id) references private.business_entitlement_review_events(request_id,target_kind,target_id,event_id) on delete restrict,
 check(previous_event_id is distinct from event_id),
 check((plan_id in ('featured-single','featured-weekly') and target_kind='job') or (plan_id='sponsorship-monthly' and target_kind='advertisement')),
 check(plan_id<>'featured-single' or subscription_review_event_id is null),
 check(decision<>'eligible_for_further_review' or (publication_event_id is not null and (plan_id='featured-single' or subscription_review_event_id is not null)))
);
create unique index business_entitlement_review_root_idx on private.business_entitlement_review_events(request_id,target_kind,target_id) where previous_event_id is null;
create unique index business_entitlement_review_chain_idx on private.business_entitlement_review_events(request_id,target_kind,target_id,previous_event_id) where previous_event_id is not null;
create index business_entitlement_review_page_idx on private.business_entitlement_review_events(request_id,target_kind,target_id,created_at desc,event_id desc);
alter table private.business_entitlement_review_events enable row level security;
revoke all on private.business_entitlement_review_events from public,anon,authenticated,service_role;
-- Durable review deduplication only, not a delivery queue or receipt.
-- Historical target/owner IDs are intentionally not live foreign keys. The
-- trusted adapter must recheck current ownership, quote and target in its
-- transaction, derive the key itself and never accept a client-provided key.
-- Retention and a restricted writer are separate release prerequisites.
create table private.business_expiration_notice_reviews (
 notice_key text primary key check (notice_key ~ '^[a-f0-9]{64}$'),
 audience text not null check (audience in ('founder','employer')),
 company_id uuid not null,
 owner_id uuid,
 target_kind text not null check (target_kind in ('job','advertisement')),
 target_id uuid not null,
 target_expires_at timestamptz not null check (isfinite(target_expires_at) and target_expires_at=date_trunc('milliseconds',target_expires_at)),
 notice_code text not null check (notice_code in ('target_expiring','target_expired')),
 created_at timestamptz not null default clock_timestamp(),
 check ((audience='founder' and owner_id is null) or (audience='employer' and owner_id is not null)),
 check (isfinite(created_at)),
 check ((notice_code='target_expiring' and created_at<target_expires_at) or (notice_code='target_expired' and created_at>=target_expires_at))
);
-- The semantic uniqueness constraints also reject duplicate scope even if a
-- buggy trusted caller supplies a different digest. No owner ID for founder.
create unique index business_expiration_founder_once on private.business_expiration_notice_reviews(company_id,target_kind,target_id,target_expires_at,notice_code) where audience='founder';
create unique index business_expiration_employer_once on private.business_expiration_notice_reviews(company_id,owner_id,target_kind,target_id,target_expires_at,notice_code) where audience='employer';
create index business_expiration_notice_review_page_idx on private.business_expiration_notice_reviews(created_at desc,notice_key);
alter table private.business_expiration_notice_reviews enable row level security;
revoke all on private.business_expiration_notice_reviews from public,anon,authenticated,service_role;
-- Review staging, intentionally isolated from telegram_notification_queue.
-- One immutable admission per source notice. No chat, message, delivery
-- state or send authority is persisted. Consent must be checked again
-- before any future queue promotion; this table is never a transport source.
alter table private.business_expiration_notice_reviews
 add constraint business_expiration_notice_audience_identity unique(notice_key,audience);
create table private.business_expiration_notice_staging (
 notice_key text primary key,
 audience text not null check (audience in ('founder','employer')),
 bot_role text generated always as (case when audience='founder' then 'founder' else 'user' end) stored,
 locale text not null check (locale in ('en','km','zh')),
 template_version text not null check (template_version='expiry-v1'),
 staged_by uuid not null,
 staged_at timestamptz not null default clock_timestamp() check (isfinite(staged_at)),
 foreign key(notice_key,audience) references private.business_expiration_notice_reviews(notice_key,audience) on delete restrict
);
create index business_expiration_notice_staging_page_idx on private.business_expiration_notice_staging(staged_at desc,notice_key);
alter table private.business_expiration_notice_staging enable row level security;
revoke all on private.business_expiration_notice_staging from public,anon,authenticated,service_role;
-- No default prices, subscription activation, or changes to sponsor_payments.
commit;
