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
rollback;
