-- SQL-only Foundation fixture. The separate provider runtime covers live session locks.
do $$ begin
 if current_database()<>'pkaa_foundation_fixture' or current_user<>'postgres'
 then raise exception 'Expected disposable Foundation fixture';end if;
end $$;
create function private.candidate_alert_lock_active_session() returns boolean
language sql stable as $$select auth.uid()='10000000-0000-4000-8000-000000000002'::uuid$$;
revoke all on function private.candidate_alert_lock_active_session() from public,anon,authenticated,service_role;
select set_config('fixture.actor','10000000-0000-4000-8000-000000000002',true);
do $$ begin
 if private.review_admit_candidate_alert() is distinct from true then raise exception 'First debit rejected';end if;
end $$;

-- Simulate a delayed insert whose timestamp predates the winning insert.
-- Keep the stored window and the database clock real. No timing sleeps.
create function pg_temp.earlier_quota_stamp() returns trigger language plpgsql as $$
begin
 new.window_start:=new.window_start-interval '1 day';
 return new;
end $$;
create trigger earlier_quota_stamp before insert on private.candidate_alert_review_rate_limits
 for each row execute function pg_temp.earlier_quota_stamp();

do $quota_order$
declare
 candidate constant uuid:=auth.uid();
 winner timestamptz;
begin
 select window_start into strict winner from private.candidate_alert_review_rate_limits
 where user_id=candidate and request_count=1;
 if private.review_admit_candidate_alert() is distinct from true then
  raise exception 'Out-of-order quota debit rejected';
 end if;
 if not exists(select from private.candidate_alert_review_rate_limits
  where user_id=candidate and window_start=winner and request_count=2)
 then raise exception 'Existing window must retain both debits';end if;
 update private.candidate_alert_review_rate_limits set request_count=9 where user_id=candidate;
 if private.review_admit_candidate_alert() is distinct from true then raise exception 'Final slot unavailable';end if;
 if private.review_admit_candidate_alert() is distinct from false then raise exception 'Counter exceeded';end if;
 if not exists(select from private.candidate_alert_review_rate_limits
  where user_id=candidate and window_start=winner and request_count=10)
 then raise exception 'Exhausted window changed';end if;
 winner:=clock_timestamp()+interval '1 day';
 update private.candidate_alert_review_rate_limits set window_start=winner,request_count=1 where user_id=candidate;
 if private.review_admit_candidate_alert() is distinct from false then raise exception 'Future window admitted';end if;
 if not exists(select from private.candidate_alert_review_rate_limits
  where user_id=candidate and window_start=winner and request_count=1)
 then raise exception 'Future window mutated';end if;
end $quota_order$;
