-- REVIEW ONLY. Requires approval evidence wrappers and lookup.
-- Reserve four independent callers. No login, membership, schema usage,
-- execution grants, hosted migration or runtime activation.
create role pkaa_telegram_approval_record nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_approval_read nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_approval_revoke nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_approval_consume nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
revoke pkaa_telegram_approval_record,pkaa_telegram_approval_read,pkaa_telegram_approval_revoke,pkaa_telegram_approval_consume from current_user;
do $guard$
declare r text; t text; s text;
begin
 foreach r in array array['pkaa_telegram_approval_record','pkaa_telegram_approval_read','pkaa_telegram_approval_revoke','pkaa_telegram_approval_consume'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r
   and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p
   on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
  or has_schema_privilege(r,'private','CREATE,USAGE')
  then raise exception 'Unsafe or activated approval caller';end if;
  -- Verify effective privileges, including any inherited PUBLIC grants.
  foreach t in array array['telegram_approval_evidence','telegram_confirmation_challenges',
   'telegram_confirmation_preparation_attempts','telegram_operation_confirmations',
   'telegram_provider_reauth_events','telegram_reauthentication_proofs','telegram_account_links'] loop
   if has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES')
   or has_table_privilege(r,'private.'||t,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Approval caller direct table access';end if;
  end loop;
  foreach s in array array['telegram_write_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz)',
   'telegram_record_verified_approval(uuid,uuid,uuid,text,text,text,text,text,timestamptz,timestamptz)',
   'telegram_read_verified_approval(uuid,text,text,text,uuid,uuid)',
   'telegram_lookup_verified_approval(uuid,text,text,text,uuid,uuid)',
   'telegram_cancel_verified_approval(uuid,text,uuid,uuid)',
   'telegram_revoke_verified_approval(uuid,text,uuid,uuid)',
   'telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)',
   'telegram_confirm_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)',
   'telegram_consume_account_confirmation(uuid,uuid,text,text,text,uuid,timestamptz)',
   'telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)',
   'telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)',
   'telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)',
   'telegram_consume_reauthentication_proof(uuid,uuid,text,text,text)'] loop
   if has_function_privilege(r,'private.'||s,'EXECUTE')
   then raise exception 'Approval caller execution exposed';end if;
  end loop;
 end loop;
end;
$guard$;
-- Future activation must grant only the corresponding fixed wrapper,
-- with a dedicated constrained login and separately reviewed exact-revision
-- acceptance. Never grant raw invokers, owner membership or direct tables.
