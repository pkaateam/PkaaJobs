-- Run only against the disposable Foundation fixture, after the review DDL.
begin;
do $$
declare t text; r text; p text;
begin
 foreach t in array array['business_service_prices','business_service_requests','business_financial_review_events','business_service_cancellations','business_subscription_review_events','business_entitlement_review_events'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relrowsecurity) then raise exception 'RLS missing: %',t; end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,'private.'||t,p) then raise exception 'Unexpected % permission for % on %',p,r,t; end if;
   end loop;
  end loop;
  if exists(select 1 from pg_policies where schemaname='private' and tablename=t) then raise exception 'Unexpected client policy: %',t; end if;
 end loop;
 if exists(select 1 from private.business_service_prices) or exists(select 1 from private.business_service_requests) or exists(select 1 from private.business_financial_review_events) then raise exception 'Review tables must start empty'; end if;
 if not exists(select 1 from pg_indexes where schemaname='private' and indexname='business_financial_review_ack_once' and indexdef like 'CREATE UNIQUE INDEX%') then raise exception 'Acknowledgement uniqueness missing'; end if;
 raise notice 'PASS private business schema, RLS, zero client grants, no seed prices, unique acknowledgement index';
end $$;

-- Populated synthetic acceptance; all rows are rolled back below.
do $populated_business$
declare
 admin_id uuid := '91000000-0000-4000-8000-000000000001';
 employer_id uuid := '91000000-0000-4000-8000-000000000002';
 company_id_fixture uuid := '91000000-0000-4000-8000-000000000003';
 payment_id_fixture uuid := '91000000-0000-4000-8000-000000000004';
 request_id_fixture uuid := '91000000-0000-4000-8000-000000000005';
 snapshot_hash text := repeat('a',64);
 evidence_hash text := repeat('b',64);
begin
 insert into auth.users(id,raw_user_meta_data) values (admin_id,'{"full_name":"Synthetic review actor"}'),(employer_id,'{"full_name":"Synthetic employer"}');
 insert into public.companies(id,owner_id,name) values (company_id_fixture,employer_id,'Synthetic business fixture');
 insert into public.sponsor_payments(id,company_id,payer_id,amount,currency,status) values(payment_id_fixture,company_id_fixture,employer_id,5.00,'USD','pending');
 insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values('featured-single','fixture-v1','USD',5.00,admin_id);
 insert into private.business_service_requests(company_id,requested_by,plan_id,price_revision) values(company_id_fixture,employer_id,'featured-single','fixture-v1'),(company_id_fixture,employer_id,'free-employer',null);
 begin
  insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values('featured-single','invalid','USD',0,admin_id);
  raise exception 'Zero paid price accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values('featured-single','invalid','USD',1.001,admin_id);
  raise exception 'Excess precision accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_service_requests(company_id,requested_by,plan_id,price_revision) values(company_id_fixture,employer_id,'featured-single','unknown');
  raise exception 'Unknown price revision accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into private.business_service_requests(company_id,requested_by,plan_id,price_revision) values(company_id_fixture,employer_id,'featured-single',null);
  raise exception 'Missing paid price revision accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_service_requests(company_id,requested_by,plan_id,price_revision,status) values(company_id_fixture,employer_id,'featured-single','fixture-v1','active');
  raise exception 'Service activation accepted';
 exception when check_violation then null; end;
 insert into private.business_financial_review_events(request_id,payment_id,actor_id,decision,reason,disposition,snapshot_fingerprint,evidence_digest)
 values(request_id_fixture,payment_id_fixture,admin_id,'investigate','Synthetic discrepancy review','missing_statement',snapshot_hash,evidence_hash);
 begin
  insert into private.business_financial_review_events(request_id,payment_id,actor_id,decision,reason,disposition,snapshot_fingerprint,evidence_digest)
  values(gen_random_uuid(),payment_id_fixture,admin_id,'acknowledged','Synthetic discrepancy review','missing_statement',snapshot_hash,evidence_hash);
  raise exception 'Unresolved discrepancy acknowledged';
 exception when check_violation then null; end;
 -- Synthetic matched disposition only checks the audit constraint, not settlement.
 insert into private.business_financial_review_events(request_id,payment_id,actor_id,decision,reason,disposition,snapshot_fingerprint,evidence_digest)
 values(gen_random_uuid(),payment_id_fixture,admin_id,'acknowledged','Synthetic matched review','recorded_paid_match',snapshot_hash,evidence_hash);
 begin
  insert into private.business_financial_review_events(request_id,payment_id,actor_id,decision,reason,disposition,snapshot_fingerprint,evidence_digest)
  values(gen_random_uuid(),payment_id_fixture,admin_id,'acknowledged','Synthetic repeated review','recorded_paid_match',snapshot_hash,evidence_hash);
  raise exception 'Duplicate acknowledgement accepted';
 exception when unique_violation then null; end;
 if (select status from public.sponsor_payments where id=payment_id_fixture) is distinct from 'pending' then raise exception 'Review mutated payment status'; end if;
 if (select count(*) from private.business_service_requests where company_id=company_id_fixture and status='quote_review')<>2 then raise exception 'Service review rows mismatch'; end if;
 raise notice 'PASS populated synthetic business review constraints, price revisions, no activation, duplicate acknowledgement rejection and unchanged payment status';
end $populated_business$;

-- Exact keyset ordering and price joins on the actual PostgreSQL fixture.
do $directory_pages$
declare
 actor uuid := '92000000-0000-4000-8000-000000000001';
 employer uuid := '92000000-0000-4000-8000-000000000002';
 company uuid := '92000000-0000-4000-8000-000000000003';
 payment uuid := '92000000-0000-4000-8000-000000000004';
 a uuid := '92000000-0000-4000-8000-000000000005';
 b uuid := '92000000-0000-4000-8000-000000000006';
 c uuid := '92000000-0000-4000-8000-000000000007';
 ts timestamptz := '2026-12-03 12:00:00.000001+00';
 result_ids uuid[];
 first_amount text;
begin
 insert into auth.users(id,raw_user_meta_data) values(actor,'{}'),(employer,'{}');
 insert into public.companies(id,owner_id,name) values(company,employer,'Synthetic directory fixture');
 insert into public.sponsor_payments(id,company_id,payer_id,amount,currency,status) values(payment,company,employer,12.50,'USD','pending');
 insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values('featured-weekly','paging-v1','USD',12.50,actor);
 insert into private.business_service_requests(id,company_id,requested_by,plan_id,price_revision,created_at)
 values(a,company,employer,'free-employer',null,ts),(b,company,employer,'featured-weekly','paging-v1',ts),(c,company,employer,'featured-weekly','paging-v1',ts+interval '1 microsecond');
 select array_agg(q.id order by q.created_at desc,q.id desc) into result_ids from (
  select r.id,r.created_at from private.business_service_requests r
  where r.company_id=company and r.status='quote_review' order by r.created_at desc,r.id desc limit 2
 ) q;
 if result_ids is distinct from array[c,b] then raise exception 'Service directory first page mismatch'; end if;
 select array_agg(q.id order by q.created_at desc,q.id desc) into result_ids from (
  select r.id,r.created_at from private.business_service_requests r
  where r.company_id=company and r.status='quote_review' and (r.created_at,r.id)<(ts,b)
  order by r.created_at desc,r.id desc limit 2
 ) q;
 if result_ids is distinct from array[a] then raise exception 'Service directory tied cursor mismatch'; end if;
 select p.amount::text into first_amount from private.business_service_requests r
 left join private.business_service_prices p on p.plan_id=r.plan_id and p.revision=r.price_revision where r.id=b;
 if first_amount is distinct from '12.50' then raise exception 'Exact recorded price not retained'; end if;
 if exists(select 1 from private.business_service_requests r left join private.business_service_prices p on p.plan_id=r.plan_id and p.revision=r.price_revision where r.id=a and (p.amount is not null or p.currency is not null)) then raise exception 'Free request has a price'; end if;
 insert into private.business_financial_review_events(request_id,payment_id,actor_id,decision,reason,disposition,snapshot_fingerprint,evidence_digest,created_at)
 select v.id,payment,actor,'investigate','Synthetic paging review','missing_statement',repeat('c',64),repeat('d',64),v.created_at
 from (values(a,ts),(b,ts),(c,ts+interval '1 microsecond')) v(id,created_at);
 select array_agg(q.request_id order by q.created_at desc,q.request_id desc) into result_ids from (
  select e.request_id,e.created_at from private.business_financial_review_events e where e.payment_id=payment and e.decision='investigate'
  order by e.created_at desc,e.request_id desc limit 2
 ) q;
 if result_ids is distinct from array[c,b] then raise exception 'Financial history first page mismatch'; end if;
 select array_agg(q.request_id order by q.created_at desc,q.request_id desc) into result_ids from (
  select e.request_id,e.created_at from private.business_financial_review_events e
  where e.payment_id=payment and e.decision='investigate' and (e.created_at,e.request_id)<(ts,b)
  order by e.created_at desc,e.request_id desc limit 2
 ) q;
 if result_ids is distinct from array[a] then raise exception 'Financial history tied cursor mismatch'; end if;
 if (select status from public.sponsor_payments where id=payment) is distinct from 'pending' then raise exception 'Review changed payment status'; end if;
 raise notice 'PASS real PostgreSQL service and audit cursor ordering, microsecond precision, exact quote join and unchanged payment';
end $directory_pages$;

-- Verify durable cancellation audit and unchanged payment on disposable data.
do $cancel_fixture$
declare
 actor uuid := '93000000-0000-4000-8000-000000000001';
 company uuid := '93000000-0000-4000-8000-000000000002';
 request_id_fixture uuid := '93000000-0000-4000-8000-000000000003';
 event_id_fixture uuid := '93000000-0000-4000-8000-000000000004';
 payment uuid := '93000000-0000-4000-8000-000000000005';
begin
 insert into auth.users(id,raw_user_meta_data) values(actor,'{}');
 insert into public.companies(id,owner_id,name) values(company,actor,'Synthetic cancellation fixture');
 insert into public.sponsor_payments(id,company_id,payer_id,amount,currency,status) values(payment,company,actor,12.50,'USD','pending');
 insert into private.business_service_requests(id,company_id,requested_by,plan_id) values(request_id_fixture,company,actor,'free-employer');
 update private.business_service_requests set status='cancelled' where id=request_id_fixture and status='quote_review';
 insert into private.business_service_cancellations(request_id,event_id,actor_id,reason) values(request_id_fixture,event_id_fixture,actor,'Synthetic cancellation reason');
 begin
  insert into private.business_service_cancellations(request_id,event_id,actor_id,reason) values(request_id_fixture,gen_random_uuid(),actor,'Synthetic duplicate cancellation');
  raise exception 'Duplicate cancellation audit accepted';
 exception when unique_violation then null; end;
 if (select status from private.business_service_requests where id=request_id_fixture) is distinct from 'cancelled' then raise exception 'Cancellation status missing'; end if;
 if (select status from public.sponsor_payments where id=payment) is distinct from 'pending' then raise exception 'Cancellation mutated payment'; end if;
 if (select count(*) from private.business_service_cancellations where request_id=request_id_fixture and event_id=event_id_fixture)<>1 then raise exception 'Audit event missing'; end if;
 raise notice 'PASS private cancellation audit, unique event per request, and unchanged payment';
end $cancel_fixture$;
-- Private subscription review: exact quote binding and linear event history.
do $subscription_review_fixture$
declare
 actor uuid := '94000000-0000-4000-8000-000000000001';
 company uuid := '94000000-0000-4000-8000-000000000002';
 other_company uuid := '94000000-0000-4000-8000-000000000003';
 quote_id uuid := '94000000-0000-4000-8000-000000000004';
 event_id_fixture uuid := '94000000-0000-4000-8000-000000000005';
 next_id uuid := '94000000-0000-4000-8000-000000000006';
begin
 if exists(select 1 from private.business_subscription_review_events) then raise exception 'Review must start empty'; end if;
 insert into auth.users(id,raw_user_meta_data) values(actor,'{}');
 insert into public.companies(id,owner_id,name) values(company,actor,'Synthetic subscription fixture'),(other_company,actor,'Second synthetic company');
 insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values('featured-weekly','subscription-v1','USD',12.50,actor);
 insert into private.business_service_requests(id,company_id,requested_by,plan_id,price_revision) values(quote_id,company,actor,'featured-weekly','subscription-v1');
 insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,decision,reason)
 values(event_id_fixture,quote_id,company,'featured-weekly','subscription-v1',actor,'eligible_for_review','Synthetic review decision');
 begin
  insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,previous_event_id,decision,reason)
  values(gen_random_uuid(),quote_id,other_company,'featured-weekly','subscription-v1',actor,event_id_fixture,'defer','Synthetic review decision');
  raise exception 'Foreign company accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,previous_event_id,decision,reason)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','subscription-v1',actor,event_id_fixture,'active','Synthetic review decision');
  raise exception 'Activation decision accepted';
 exception when check_violation then null; end;
 insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,previous_event_id,decision,reason)
 values(next_id,quote_id,company,'featured-weekly','subscription-v1',actor,event_id_fixture,'defer','Synthetic review decision');
 begin
  insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,previous_event_id,decision,reason)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','subscription-v1',actor,event_id_fixture,'reject','Synthetic review decision');
  raise exception 'Forked review history accepted';
 exception when unique_violation then null; end;
 if (select status from private.business_service_requests where id=quote_id) is distinct from 'quote_review' then raise exception 'Review changed quote status'; end if;
 if (select count(*) from private.business_subscription_review_events where request_id=quote_id)<>2 then raise exception 'Review event count mismatch'; end if;
 raise notice 'PASS private subscription review exact quote binding, linear audit history and no activation';
end $subscription_review_fixture$;

-- Entitlement evidence must refer to the exact quote and prior review chain.
do $entitlement_review_fixture$
declare
 actor uuid := '95000000-0000-4000-8000-000000000001';
 company uuid := '95000000-0000-4000-8000-000000000002';
 quote_id uuid := '95000000-0000-4000-8000-000000000003';
 pub_id uuid := '95000000-0000-4000-8000-000000000004';
 sub_id uuid := '95000000-0000-4000-8000-000000000005';
 target_id_fixture uuid := '95000000-0000-4000-8000-000000000006';
 audit_id uuid := '95000000-0000-4000-8000-000000000007';
begin
 if exists(select 1 from private.business_entitlement_review_events) then raise exception 'Entitlement review must start empty'; end if;
 insert into auth.users(id,raw_user_meta_data) values(actor,'{}');
 insert into public.companies(id,owner_id,name) values(company,actor,'Synthetic entitlement fixture');
 insert into private.business_service_prices(plan_id,revision,currency,amount,approved_by) values('featured-weekly','entitlement-v1','USD',12.50,actor),('featured-weekly','entitlement-v2','USD',15.00,actor);
 insert into private.business_service_requests(id,company_id,requested_by,plan_id,price_revision) values(quote_id,company,actor,'featured-weekly','entitlement-v1');
 insert into private.business_price_publication_events(event_id,plan_id,revision,actor_id,decision)
 values(pub_id,'featured-weekly','entitlement-v1',actor,'publish');
 insert into private.business_subscription_review_events(event_id,request_id,company_id,plan_id,price_revision,actor_id,decision,reason)
 values(sub_id,quote_id,company,'featured-weekly','entitlement-v1',actor,'eligible_for_review','Synthetic subscription review');
 insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,publication_event_id,subscription_review_event_id,actor_id,decision,reason,evidence_fingerprint)
 values(audit_id,quote_id,company,'featured-weekly','entitlement-v1','job',target_id_fixture,pub_id,sub_id,actor,'eligible_for_further_review','Synthetic entitlement review',repeat('a',64));
 begin
  insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,publication_event_id,actor_id,decision,reason,evidence_fingerprint)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','entitlement-v1','job',gen_random_uuid(),pub_id,actor,'eligible_for_further_review','Synthetic missing evidence',repeat('a',64));
  raise exception 'Missing subscription evidence accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,actor_id,decision,reason,evidence_fingerprint)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','entitlement-v1','advertisement',gen_random_uuid(),actor,'defer','Synthetic invalid target',repeat('a',64));
  raise exception 'Invalid target type accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,actor_id,decision,reason,evidence_fingerprint)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','entitlement-v2','job',gen_random_uuid(),actor,'defer','Synthetic invalid price',repeat('a',64));
  raise exception 'Different quote revision accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,actor_id,decision,reason,evidence_fingerprint)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','entitlement-v1','job',target_id_fixture,actor,'active','Synthetic activation attempt',repeat('a',64));
  raise exception 'Activation decision accepted';
 exception when check_violation then null; end;
 insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,previous_event_id,actor_id,decision,reason,evidence_fingerprint)
 values(gen_random_uuid(),quote_id,company,'featured-weekly','entitlement-v1','job',target_id_fixture,audit_id,actor,'defer','Synthetic subsequent review',repeat('b',64));
 begin
  insert into private.business_entitlement_review_events(event_id,request_id,company_id,plan_id,price_revision,target_kind,target_id,previous_event_id,actor_id,decision,reason,evidence_fingerprint)
  values(gen_random_uuid(),quote_id,company,'featured-weekly','entitlement-v1','job',target_id_fixture,audit_id,actor,'reject','Synthetic fork attempt',repeat('c',64));
  raise exception 'Forked entitlement review history accepted';
 exception when unique_violation then null; end;
 if (select status from private.business_service_requests where id=quote_id) is distinct from 'quote_review' then raise exception 'Review mutated quote status'; end if;
 if (select count(*) from private.business_entitlement_review_events where request_id=quote_id)<>2 then raise exception 'Entitlement review count mismatch'; end if;
 raise notice 'PASS private entitlement evidence binding, decision restrictions, linear history and no activation';
end $entitlement_review_fixture$;

-- Durable review deduplication, not notification delivery.
do $expiration_notice_fixture$
declare
 c uuid := '96000000-0000-4000-8000-000000000001';
 t uuid := '96000000-0000-4000-8000-000000000002';
 o uuid := '96000000-0000-4000-8000-000000000003';
 o2 uuid := '96000000-0000-4000-8000-000000000004';
 expiry timestamptz := '2026-12-12 02:00:00+00';
 before_expiry timestamptz := '2026-12-05 02:00:00+00';
begin
 if exists(select 1 from private.business_expiration_notice_reviews) then raise exception 'Notice review must start empty'; end if;
 if not (select relrowsecurity from pg_catalog.pg_class where oid='private.business_expiration_notice_reviews'::regclass) then raise exception 'RLS missing'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) as r(role_name) where has_table_privilege(r.role_name,'private.business_expiration_notice_reviews','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'Unexpected notice review privilege'; end if;
 insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code,created_at)
 values(repeat('a',64),'founder',c,null,'job',t,expiry,'target_expiring',before_expiry),
 (repeat('b',64),'employer',c,o,'job',t,expiry,'target_expiring',before_expiry);
 begin
  insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,target_kind,target_id,target_expires_at,notice_code,created_at)
  values(repeat('c',64),'founder',c,'job',t,expiry,'target_expiring',before_expiry);
  raise exception 'Duplicate founder scope accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code,created_at)
  values(repeat('d',64),'employer',c,o,'job',t,expiry,'target_expiring',before_expiry);
  raise exception 'Duplicate employer scope accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code,created_at)
  values(repeat('e',64),'employer',c,null,'job',t,expiry,'target_expiring',before_expiry);
  raise exception 'Missing owner binding accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,target_kind,target_id,target_expires_at,notice_code,created_at)
  values(repeat('e',64),'founder',c,'job',t,expiry,'target_expired',before_expiry);
  raise exception 'Premature expired notice accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,target_kind,target_id,target_expires_at,notice_code,created_at)
  values(repeat('e',64),'founder',c,'job',t,expiry,'target_expiring',expiry);
  raise exception 'Late upcoming expiry notice accepted';
 exception when check_violation then null; end;
 insert into private.business_expiration_notice_reviews(notice_key,audience,company_id,owner_id,target_kind,target_id,target_expires_at,notice_code,created_at)
 values(repeat('e',64),'employer',c,o2,'job',t,expiry,'target_expiring',before_expiry),
 (repeat('f',64),'founder',c,null,'job',t,expiry,'target_expired',expiry),
 (repeat('1',64),'founder',c,null,'job',t,expiry+interval '1 day','target_expiring',before_expiry);
 if (select count(*) from private.business_expiration_notice_reviews)<>5 then raise exception 'Unexpected review record count'; end if;
 raise notice 'PASS private expiry review deduplication, audience binding, time boundaries and closed access';
end $expiration_notice_fixture$;

-- Source-bound immutable staging, not a Telegram transport queue.
do $expiration_staging_fixture$
declare
 actor uuid := '96000000-0000-4000-8000-000000000003';
begin
 if exists(select 1 from private.business_expiration_notice_staging) then raise exception 'Staging must start empty'; end if;
 if not (select relrowsecurity from pg_catalog.pg_class where oid='private.business_expiration_notice_staging'::regclass) then raise exception 'RLS missing'; end if;
 if exists(select 1 from unnest(array['anon','authenticated','service_role']) as r(role_name) where has_table_privilege(r.role_name,'private.business_expiration_notice_staging','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) then raise exception 'Unexpected staging privilege'; end if;
 insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by)
 values(repeat('a',64),'founder','en','expiry-v1',actor),(repeat('b',64),'employer','km','expiry-v1',actor);
 if (select bot_role from private.business_expiration_notice_staging where notice_key=repeat('a',64))<>'founder' or (select bot_role from private.business_expiration_notice_staging where notice_key=repeat('b',64))<>'user' then raise exception 'Incorrect generated bot role'; end if;
 begin
  insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by) values(repeat('a',64),'founder','zh','expiry-v1',actor);
  raise exception 'Duplicate staging accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by) values(repeat('e',64),'founder','en','expiry-v1',actor);
  raise exception 'Cross-audience staging accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by) values(repeat('0',64),'founder','en','expiry-v1',actor);
  raise exception 'Unknown source accepted';
 exception when foreign_key_violation then null; end;
 begin
  insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by) values(repeat('e',64),'employer','invalid','expiry-v1',actor);
  raise exception 'Invalid locale accepted';
 exception when check_violation then null; end;
 begin
  insert into private.business_expiration_notice_staging(notice_key,audience,locale,template_version,staged_by) values(repeat('e',64),'employer','en','arbitrary',actor);
  raise exception 'Invalid template accepted';
 exception when check_violation then null; end;
 if (select count(*) from private.business_expiration_notice_staging)<>2 then raise exception 'Unexpected staging record count'; end if;
 raise notice 'PASS private notification staging source binding, unique admission, locale and role restrictions';
end $expiration_staging_fixture$;

rollback;
