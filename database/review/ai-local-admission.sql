-- AI-R02-B review proposal only. Never apply to hosted production.
-- Dedicated NOLOGIN executor must be provisioned separately by an approved owner.
begin;
create schema pkaa_ai_review;
revoke all on schema pkaa_ai_review from public;
create table pkaa_ai_review.daily_budget(
 singleton boolean primary key default true check(singleton),
 utc_day date not null,
 used smallint not null check(used between 0 and 30)
);
alter table pkaa_ai_review.daily_budget enable row level security;
alter table pkaa_ai_review.daily_budget force row level security;
create policy budget_owner_only on pkaa_ai_review.daily_budget to current_user using(true) with check(true);
revoke all on pkaa_ai_review.daily_budget from public, pkaa_ai_admission;
insert into pkaa_ai_review.daily_budget(singleton,utc_day,used)
 values(true,(clock_timestamp() at time zone 'UTC')::date,0);
-- Single durable row, fixed aggregate budget, no identity or history.
-- Lock first, then sample DB clock. Never reset backward or refund.
create function pkaa_ai_review.reserve_local_guidance()
 returns boolean language plpgsql volatile security definer
 set search_path = pg_catalog
 as $$
 declare prior_day date; prior_used smallint; today date;
 begin
  select utc_day,used into prior_day,prior_used
   from pkaa_ai_review.daily_budget where singleton for update;
  if not found then return false; end if;
  today := (clock_timestamp() at time zone 'UTC')::date;
  if today < prior_day then return false; end if;
  if today = prior_day and prior_used >= 30 then return false; end if;
  update pkaa_ai_review.daily_budget
    set utc_day=today,used=case when today=prior_day then prior_used+1 else 1 end
    where singleton;
  return found;
 end;
 $$;
revoke all on function pkaa_ai_review.reserve_local_guidance() from public;
grant usage on schema pkaa_ai_review to pkaa_ai_admission;
grant execute on function pkaa_ai_review.reserve_local_guidance() to pkaa_ai_admission;
commit;
