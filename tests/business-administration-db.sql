-- Run only against the disposable Foundation fixture, after the review DDL.
begin;
do $$
declare t text; r text; p text;
begin
 foreach t in array array['business_service_prices','business_service_requests','business_financial_review_events'] loop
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

rollback;
