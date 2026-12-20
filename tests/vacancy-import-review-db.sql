-- Disposable synthetic fixture only.
begin;
do $$
declare
 t text; r text; p text;
 a uuid:='94000000-0000-4000-8000-000000000001';
 b uuid:='94000000-0000-4000-8000-000000000002';
 e uuid:='94000000-0000-4000-8000-000000000003';
begin
 foreach t in array array['vacancy_import_sources','vacancy_import_batches','vacancy_import_review_rows','vacancy_import_review_events','vacancy_import_source_events','vacancy_import_feed_configs'] loop
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relrowsecurity) then raise exception 'RLS missing: %',t; end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   foreach p in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
    if has_table_privilege(r,'private.'||t,p) then raise exception 'Unexpected privilege % % %',r,t,p; end if;
   end loop;
  end loop;
 end loop;
 insert into auth.users(id,raw_user_meta_data) values(a,'{"full_name":"Synthetic import reviewer"}');
 insert into private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by) values('fixture','https://jobs.example','synthetic-only','2026-12-31',a);
 if (select import_allowed from private.vacancy_import_sources where source_id='fixture') is distinct from false then raise exception 'Source enabled by default'; end if;
 insert into private.vacancy_import_batches(batch_id,actor_id,review_date,expected_rows) values(b,a,'2026-12-03',2);
 insert into private.vacancy_import_review_rows(batch_id,row_index,source_id,external_id,content_digest,source_url_digest,title,company,location,closing_date,outcome,reason)
 values(b,0,'fixture','1',repeat('a',64),repeat('b',64),'工程师','Synthetic company','Phnom Penh','2026-12-10','pending-review','new');
 insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason) values(b,1,'rejected','expired');
 begin
  insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason) values(b,0,'rejected','expired');
  raise exception 'Duplicate row accepted';
 exception when unique_violation then null; end;
 begin
  insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason,title) values(b,1,'rejected','expired','untrusted payload');
  raise exception 'Rejected data retained';
 exception when check_violation then null; end;
 set constraints private.complete_import_batch immediate;
 set constraints private.complete_import_batch deferred;
 begin
  insert into private.vacancy_import_batches(batch_id,actor_id,review_date,expected_rows)
   values(e,a,'2026-12-03',2);
  insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason) values(e,1,'rejected','expired');
  set constraints private.complete_import_batch immediate;
  raise exception 'Incomplete batch accepted';
 exception when check_violation then null; end;
 if exists(select from private.vacancy_import_batches where batch_id=e) then raise exception 'Partial batch survived rollback'; end if;
 begin
  insert into private.vacancy_import_review_rows(batch_id,row_index,outcome,reason) values(b,2,'rejected','expired');
  raise exception 'Extra row accepted';
 exception when check_violation then null; end;
 begin
  insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision)
   values(e,b,1,a,'retain-for-draft');
  raise exception 'Rejected row retained';
 exception when check_violation then null; end;
 begin
  insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision)
   values(e,b,0,a,'confirm-duplicate');
  raise exception 'Pending row confirmed as duplicate';
 exception when check_violation then null; end;
 insert into private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by)
 values('second','https://second.example','fixture','2026-12-31',a);
 insert into private.vacancy_import_batches(batch_id,actor_id,review_date,expected_rows,feed_source_id)
 values(e,a,'2026-12-03',2,'fixture');
 begin
  insert into private.vacancy_import_review_rows
   select e,0,'second',external_id,source_url_digest,content_digest,title,company,location,closing_date,outcome,reason
   from private.vacancy_import_review_rows where batch_id=b and row_index=0;
  raise exception 'Mismatched feed accepted';
 exception when check_violation then null; end;
 insert into private.vacancy_import_review_rows
  select e,row_index,source_id,external_id,source_url_digest,content_digest,title,company,location,closing_date,outcome,reason
  from private.vacancy_import_review_rows where batch_id=b;
 set constraints private.complete_import_batch immediate;
 begin
  update private.vacancy_import_batches set expected_rows=3 where batch_id=e;
  raise exception 'Batch size changed';
 exception when check_violation then null; end;
 begin
  delete from private.vacancy_import_review_rows where batch_id=e;
  raise exception 'Batch rows removed';
 exception when check_violation then null; end;
 begin
  insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values(e,b,0,a,'publish');
  raise exception 'Publication accepted';
 exception when check_violation then null; end;
 insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values(e,b,0,a,'retain-for-draft');
 begin
  insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values('94000000-0000-4000-8000-000000000004',b,0,a,'reject');
  raise exception 'Second decision accepted';
 exception when unique_violation then null; end;
 begin
  update private.vacancy_import_review_events set decision='reject' where event_id=e;
  raise exception 'Decision overwritten';
 exception when check_violation then null; end;
 raise notice 'PASS private import review schema: no direct grants, disabled sources, bounded review records, no publication';
end $$;
rollback;
