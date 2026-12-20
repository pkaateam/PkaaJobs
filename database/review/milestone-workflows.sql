begin;
create table private.talent_grants (
 candidate uuid references auth.users on delete cascade,
 company uuid references public.companies on delete cascade,
 alias uuid not null default gen_random_uuid() unique,
 skill text not null check(length(skill) between 1 and 80),
 expires_at timestamptz not null,
 primary key(candidate,company)
);
create table private.community_items (
 id uuid primary key default gen_random_uuid(),
 author uuid not null references auth.users on delete cascade,
 application uuid unique references public.applications on delete cascade,
 company uuid references public.companies on delete cascade,
 stars int check(stars between 1 and 5),
 body text not null check(length(body) between 1 and 1000),
 reporter uuid references auth.users on delete set null,
 state text not null default 'pending' check(state in ('pending','published','reported','rejected','withdrawn')),
 created_at timestamptz not null default now()
);
create table private.community_events (
 id uuid primary key default gen_random_uuid(),
 item uuid not null references private.community_items on delete cascade,
 actor uuid references auth.users on delete set null,
 action text not null,
 created_at timestamptz default now()
);
create table private.international_listings (
 job uuid primary key references public.jobs on delete cascade,
 country text not null check(country in ('KH','TH','SG')),
 currency text not null,
 monthly_pay int not null check(monthly_pay>0),
 titles jsonb not null check(jsonb_typeof(titles)='object' and coalesce(length(btrim(titles->>'en')),0)>0),
 sponsorship text not null check(sponsorship in ('offered','unavailable','unknown')),
 check((country,currency) in (('KH','KHR'),('TH','THB'),('SG','SGD')))
);
alter table private.talent_grants enable row level security;
alter table private.community_items enable row level security;
alter table private.community_events enable row level security;
alter table private.international_listings enable row level security;
revoke all on private.talent_grants,private.community_items,private.community_events,private.international_listings from public,anon,authenticated;

create function public.milestone_workflow(p_action text,p_input jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 has_candidate boolean;
 moderator boolean;
 company_id uuid;
 item_id uuid;
 review_company uuid;
 clean_text text;
 rating int;
begin
 if actor is null or not exists (
   select 1 from auth.sessions s join auth.users u on u.id=s.user_id
   where s.user_id=actor and s.id::text=auth.jwt()->>'session_id'
   and not u.is_anonymous and (s.not_after is null or s.not_after>now())
 ) then raise exception 'Access denied' using errcode='42501'; end if;
 if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text)>8000
 then raise exception 'Invalid input'; end if;
 has_candidate := exists(select 1 from public.user_roles where user_id=actor and role='candidate');
 moderator := exists(select 1 from public.user_roles where user_id=actor and role='moderator');
 case p_action
 when 'grant_talent', 'revoke_talent', 'search_talent' then
   company_id := (p_input->>'company')::uuid;
   clean_text := lower(btrim(p_input->>'skill'));
   if p_action='search_talent' then
     if not exists(select 1 from public.companies c join public.user_roles r on r.user_id=c.owner_id
       where c.id=company_id and c.owner_id=actor and c.verification_status='verified' and r.role='employer')
       then raise exception 'Access denied' using errcode='42501'; end if;
     return coalesce((select jsonb_agg(t) from (select alias,skill from private.talent_grants g
       where g.company=company_id and g.skill=clean_text and g.expires_at>now()
       and exists(select 1 from public.user_roles r where r.user_id=g.candidate and r.role='candidate')
       order by alias limit 20) t),'[]');
   end if;
   if p_action='revoke_talent' then
     delete from private.talent_grants where company=company_id and talent_grants.candidate=actor;
   elsif has_candidate and length(clean_text) between 1 and 80 and exists(
     select 1 from public.companies where id=company_id and verification_status='verified') then
     insert into private.talent_grants values(actor,company_id,gen_random_uuid(),clean_text,now()+interval '30 days')
     on conflict on constraint talent_grants_pkey do update set skill=excluded.skill,expires_at=excluded.expires_at;
   else raise exception 'Invalid consent request'; end if;
 when 'post','review' then
   if not has_candidate then raise exception 'Access denied' using errcode='42501'; end if;
   clean_text := btrim(p_input->>'text');
   if p_action='review' then
     item_id := (p_input->>'application')::uuid;
     rating := (p_input->>'stars')::int;
     select a.company_id into review_company from public.applications a where a.id=item_id and a.applicant_id=actor and a.status='hired' for share;
     if review_company is null or rating is null or rating not between 1 and 5 then raise exception 'Ineligible review'; end if;
   end if;
   insert into private.community_items(author,application,company,stars,body)
   values(actor,item_id,review_company,rating,clean_text) returning id into item_id;
   insert into private.community_events(item,actor,action) values(item_id,actor,p_action);
   return jsonb_build_object('id',item_id);
 when 'withdraw','report','approve','reject' then
   item_id := (p_input->>'id')::uuid;
   update private.community_items i set
     state=case p_action when 'withdraw' then 'withdrawn' when 'report' then 'reported' when 'approve' then 'published' else 'rejected' end,
     reporter=case when p_action='report' then actor else reporter end
   where i.id=item_id and (
     (p_action='withdraw' and i.author=actor and state<>'withdrawn') or
     (p_action='report' and has_candidate and i.author<>actor and state='published') or
     (p_action in ('approve','reject') and moderator and i.author<>actor and i.reporter is distinct from actor and state in ('pending','reported'))
   );
   if not found then raise exception 'Unavailable' using errcode='42501'; end if;
   insert into private.community_events(item,actor,action) values(item_id,actor,p_action);
 when 'feed','moderation','my_posts' then
   if (p_action='moderation' and not moderator) or (p_action<>'moderation' and not has_candidate)
   then raise exception 'Access denied' using errcode='42501'; end if;
   return coalesce((select jsonb_agg(t order by t.created_at desc,t.id) from (
      select id,body,company,stars,state,created_at from private.community_items i
      where (p_action='feed' and i.state='published')
       or (p_action='my_posts' and i.author=actor)
       or (p_action='moderation' and i.author<>actor and i.reporter is distinct from actor and i.state in ('pending','reported'))
      order by created_at desc,id limit 50) t),'[]');
 when 'localize_job' then
   if not moderator then raise exception 'Access denied' using errcode='42501'; end if;
   item_id := (p_input->>'job')::uuid;
   if not exists(select 1 from public.jobs where id=item_id and status='approved') then
     raise exception 'Approved vacancy required';
   end if;
   insert into private.international_listings(job,country,currency,monthly_pay,titles,sponsorship)
   values(item_id,p_input->>'country',p_input->>'currency',(p_input->>'monthly_pay')::int,
     jsonb_strip_nulls(jsonb_build_object('en',nullif(btrim(p_input->>'en'),''),
       'km',nullif(btrim(p_input->>'km'),''),'zh-Hans',nullif(btrim(p_input->>'zh-Hans'),''))),
     p_input->>'sponsorship')
   on conflict(job) do update set country=excluded.country,currency=excluded.currency,
     monthly_pay=excluded.monthly_pay,titles=excluded.titles,sponsorship=excluded.sponsorship;
 when 'international' then
   return coalesce((select jsonb_agg(t) from (
      select l.* from private.international_listings l join public.jobs j on j.id=l.job
      where j.status='approved' and (j.expires_at is null or j.expires_at>now())
      order by l.job limit 50) t),'[]');
 else raise exception 'Unknown action';
 end case;
 return jsonb_build_object('ok',true);
end;
$$;
revoke all on function public.milestone_workflow(text,jsonb) from public,anon;
grant execute on function public.milestone_workflow(text,jsonb) to authenticated;
commit;
