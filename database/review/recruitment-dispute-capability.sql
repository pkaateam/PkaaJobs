-- REVIEW ONLY. No login provisioning or production activation.
create role pkaa_dispute_intake nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_dispute_intake;
grant execute on function private.record_recruitment_dispute(uuid,text,uuid,text,text) to pkaa_dispute_intake;
grant execute on function private.communication_lock_participant_session(uuid,text) to pkaa_dispute_intake;
do $guard$ begin
 if has_table_privilege('pkaa_dispute_intake','private.recruitment_disputes','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('pkaa_dispute_intake','private.recruitment_dispute_quota','SELECT,INSERT,UPDATE,DELETE')
 or has_table_privilege('pkaa_dispute_intake','private.recruitment_dispute_audit','SELECT,INSERT,UPDATE,DELETE')
 then raise exception 'Unsafe dispute capability'; end if;
end $guard$;
