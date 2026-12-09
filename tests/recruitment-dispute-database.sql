-- Run after reviewed SQL in isolated PostgreSQL only.
begin;
do $test$
declare role_name text;
begin
 foreach role_name in array array['anon','authenticated','service_role','pkaa_communication_participant','pkaa_communication_moderator'] loop
 if has_function_privilege(role_name,'private.record_recruitment_dispute(uuid,text,uuid,text,text)','EXECUTE') then raise exception 'Unexpected execute grant'; end if;
 if has_table_privilege(role_name,'private.recruitment_disputes','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'private.recruitment_dispute_quota','SELECT,INSERT,UPDATE,DELETE') or has_table_privilege(role_name,'private.recruitment_dispute_audit','SELECT,INSERT,UPDATE,DELETE') then raise exception 'Unexpected table grant'; end if;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname in ('recruitment_disputes','recruitment_dispute_quota','recruitment_dispute_audit') and c.relrowsecurity)<>3 then raise exception 'RLS missing'; end if;
 begin
 perform private.record_recruitment_dispute(null,'candidate',null,'invalid','synthetic');
 raise exception 'Invalid category accepted';
 exception when invalid_parameter_value then null;
 end;
 begin
 perform private.record_recruitment_dispute(null,'candidate',null,'vacancy_terms','synthetic');
 raise exception 'Missing session accepted';
 exception when insufficient_privilege then null;
 end;
end $test$;
rollback;
