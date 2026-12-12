-- UX-R38-A. Included inside the guarded, rolled-back Foundation CI fixture.
-- Reuse its two candidates, verified company, two approved jobs and expired job.
do $draft_guard$
begin
 if current_database()<>'pkaa_foundation_fixture' or current_user<>'postgres'
    or to_regclass('public.pk_jobs') is not null then
   raise exception 'Expected isolated Foundation catalogue';
 end if;
 if exists(select from public.pk_drafts) then raise exception 'Draft fixture not empty';end if;
 if not exists(
   select from pg_constraint where conrelid='public.pk_drafts'::regclass
   and contype='f' and confrelid='public.jobs'::regclass and convalidated and confdeltype='c'
   and conkey=array[(select attnum from pg_attribute where attrelid='public.pk_drafts'::regclass and attname='job_id')]
   and confkey=array[(select attnum from pg_attribute where attrelid='public.jobs'::regclass and attname='id')]
 ) then raise exception 'Expected draft job_id to reference Foundation jobs.id';end if;
 if exists(select from unnest(array['SELECT','INSERT','UPDATE','DELETE']) as p(priv)
   where not has_table_privilege('authenticated','public.pk_drafts',priv)
      or has_table_privilege('anon','public.pk_drafts',priv)) then
   raise exception 'Draft privileges differ from the Foundation contract';
 end if;
end $draft_guard$;

savepoint draft_contract;
set local role authenticated;
do $draft_test$
declare
 candidate constant uuid:='10000000-0000-4000-8000-000000000002';
 peer constant uuid:='10000000-0000-4000-8000-000000000004';
 first_job constant uuid:='81000000-0000-4000-8000-000000000001';
 second_job constant uuid:='81000000-0000-4000-8000-000000000002';
 expired_job constant uuid:='81000000-0000-4000-8000-000000000003';
begin
 if not row_security_active('public.pk_drafts'::regclass) then raise exception 'Draft RLS inactive';end if;
 perform set_config('fixture.actor',candidate::text,true);
 insert into public.pk_drafts(owner_id,job_id,cv,message) values
   (candidate,first_job,'Synthetic CV','Initial message'),
   (candidate,second_job,'Separate CV','Separate message');
 insert into public.pk_drafts(owner_id,job_id,cv,message)
   values(candidate,first_job,'Updated CV','សាកល្បង 测试')
   on conflict(owner_id,job_id) do update set cv=excluded.cv,message=excluded.message;
 if (select count(*) from public.pk_drafts)<>2 or not exists(
   select from public.pk_drafts where owner_id=candidate and job_id=first_job
   and cv='Updated CV' and message='សាកល្បង 测试'
 ) then raise exception 'Draft upsert or readback mismatch';end if;
 begin
   insert into public.pk_drafts(owner_id,job_id,cv,message) values(candidate,expired_job,'CV','Expired');
   raise exception 'Expired vacancy accepted';
 exception when insufficient_privilege then null;
 end;
 perform set_config('fixture.actor',peer::text,true);
 insert into public.pk_drafts(owner_id,job_id,cv,message) values(peer,first_job,'Peer CV','Peer message');
 if (select count(*) from public.pk_drafts)<>1 or not exists(
   select from public.pk_drafts where owner_id=peer and job_id=first_job
 ) then raise exception 'Peer draft isolation mismatch';end if;
 update public.pk_drafts set message='Unexpected' where owner_id=candidate;
 if found then raise exception 'Peer modified another draft';end if;
 delete from public.pk_drafts where owner_id=candidate;
 if found then raise exception 'Peer removed another draft';end if;
 perform set_config('fixture.actor',candidate::text,true);
 delete from public.pk_drafts where owner_id=candidate and job_id=first_job;
 if not found then raise exception 'Owner deletion failed';end if;
 if exists(select from public.pk_drafts where owner_id=candidate and job_id=first_job)
   or not exists(select from public.pk_drafts where owner_id=candidate and job_id=second_job
                 and cv='Separate CV' and message='Separate message') then
   raise exception 'Incorrect draft deletion scope';
 end if;
end $draft_test$;
reset role;
do $draft_verify$
begin
 if (select count(*) from public.pk_drafts)<>2 or not exists(
    select from public.pk_drafts where owner_id='10000000-0000-4000-8000-000000000004'
    and job_id='81000000-0000-4000-8000-000000000001' and message='Peer message'
 ) then raise exception 'Physical draft rows mismatch after owner deletion';end if;
end $draft_verify$;
rollback to savepoint draft_contract;
release savepoint draft_contract;
do $draft_cleanup$
begin
 if exists(select from public.pk_drafts) then raise exception 'Residual draft fixture rows';end if;
end $draft_cleanup$;
select 'PASS UX-R38-A Foundation jobs FK, draft grants, RLS, upsert, multilingual readback, expiry, owner and vacancy isolation, deletion and zero residual drafts' as result;
