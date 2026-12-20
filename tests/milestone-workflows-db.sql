\set ON_ERROR_STOP on
insert into auth.users(id) select ('00000000-0000-4000-8000-00000000000'||n)::uuid from generate_series(1,4)n;
insert into auth.sessions(id,user_id) select ('10000000-0000-4000-8000-00000000000'||n)::uuid,('00000000-0000-4000-8000-00000000000'||n)::uuid from generate_series(1,4)n;
insert into public.user_roles(user_id,role) values
 ('00000000-0000-4000-8000-000000000001','candidate'),
 ('00000000-0000-4000-8000-000000000002','employer'),
 ('00000000-0000-4000-8000-000000000003','moderator'),
 ('00000000-0000-4000-8000-000000000004','candidate') on conflict do nothing;
insert into public.companies(id,owner_id,name,verification_status) values
 ('20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','Synthetic','verified');
insert into public.jobs(id,company_id,created_by,title,description,status) values
 ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','Test','Test','approved');
insert into public.applications(id,job_id,company_id,applicant_id,status) values
 ('40000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','hired');
set role authenticated;
do $$
declare
 company uuid := '20000000-0000-4000-8000-000000000001';
 application uuid := '40000000-0000-4000-8000-000000000001';
 item text;
 review text;
begin
 perform set_config('fixture.actor','00000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','10000000-0000-4000-8000-000000000001',true);
 assert not has_table_privilege('authenticated','private.community_items','select');
 assert not has_function_privilege('anon','public.milestone_workflow(text,jsonb)','execute');
 perform public.milestone_workflow('grant_talent',jsonb_build_object('company',company,'skill','SQL'));
 item := public.milestone_workflow('post','{"text":"Synthetic post"}')->>'id';
 review := public.milestone_workflow('review',jsonb_build_object('application',application,'text','Synthetic review','stars',4))->>'id';
 begin
   perform public.milestone_workflow('review',jsonb_build_object('application',application,'text','Duplicate','stars',4));
   raise exception 'Duplicate was accepted';
 exception when unique_violation then null;
 end;
 assert public.milestone_workflow('feed')='[]';
 assert public.milestone_workflow('international')='[]';
 perform set_config('fixture.actor','00000000-0000-4000-8000-000000000002',true);
 begin
   perform public.milestone_workflow('international');
   raise exception 'Mismatched session was accepted';
 exception when insufficient_privilege then null;
 end;
 perform set_config('fixture.session','10000000-0000-4000-8000-000000000002',true);
 assert jsonb_array_length(public.milestone_workflow('search_talent',jsonb_build_object('company',company,'skill','SQL')))=1;
 perform set_config('fixture.actor','00000000-0000-4000-8000-000000000003',true);
 perform set_config('fixture.session','10000000-0000-4000-8000-000000000003',true);
 assert jsonb_array_length(public.milestone_workflow('moderation'))=2;
 perform public.milestone_workflow('localize_job','{"job":"30000000-0000-4000-8000-000000000001","country":"SG","currency":"SGD","monthly_pay":5000,"en":"Test","sponsorship":"unknown"}');
 perform public.milestone_workflow('approve',jsonb_build_object('id',item));
 perform public.milestone_workflow('approve',jsonb_build_object('id',review));
 perform set_config('fixture.actor','00000000-0000-4000-8000-000000000004',true);
 perform set_config('fixture.session','10000000-0000-4000-8000-000000000004',true);
 assert jsonb_array_length(public.milestone_workflow('feed'))=2;
 assert public.milestone_workflow('international')->0->>'currency'='SGD';
 perform public.milestone_workflow('report',jsonb_build_object('id',item));
 assert jsonb_array_length(public.milestone_workflow('feed'))=1;
 perform set_config('fixture.actor','00000000-0000-4000-8000-000000000001',true);
 perform set_config('fixture.session','10000000-0000-4000-8000-000000000001',true);
 perform public.milestone_workflow('revoke_talent',jsonb_build_object('company',company));
 perform public.milestone_workflow('withdraw',jsonb_build_object('id',review));
 assert public.milestone_workflow('feed')='[]';
 perform set_config('fixture.actor','00000000-0000-4000-8000-000000000002',true);
 perform set_config('fixture.session','10000000-0000-4000-8000-000000000002',true);
 assert public.milestone_workflow('search_talent',jsonb_build_object('company',company,'skill','SQL'))='[]';
end $$;
