-- REVIEW ONLY. Depends on telegram-authority-delivery-monitoring.sql.
-- Dedicated aggregate reader, no runtime activation or founder authentication.
create role pkaa_tg_authority_monitor_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_authority_monitor nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_authority_monitor_owner;
grant select(event_id,challenge_id,reserved_at) on private.telegram_authority_delivery_reservations to pkaa_tg_authority_monitor_owner;
grant select(event_id,challenge_id) on private.telegram_authority_revocations to pkaa_tg_authority_monitor_owner;
create policy tg_authority_monitor_reservations on private.telegram_authority_delivery_reservations
 for select to pkaa_tg_authority_monitor_owner using(true);
create policy tg_authority_monitor_markers on private.telegram_authority_revocations
 for select to pkaa_tg_authority_monitor_owner using(true);
grant execute on function private.telegram_authority_delivery_summary(timestamptz,timestamptz) to pkaa_tg_authority_monitor_owner;
create function private.telegram_read_authority_delivery_summary(p_from timestamptz,p_to timestamptz)
 returns jsonb language sql stable security definer set search_path=''
as $fn$
 select private.telegram_authority_delivery_summary(p_from,p_to)
$fn$;
revoke all on function private.telegram_read_authority_delivery_summary(timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant pkaa_tg_authority_monitor_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_authority_monitor_owner;
alter function private.telegram_read_authority_delivery_summary(timestamptz,timestamptz) owner to pkaa_tg_authority_monitor_owner;
revoke create on schema private from pkaa_tg_authority_monitor_owner;
revoke pkaa_tg_authority_monitor_owner,pkaa_telegram_authority_monitor from current_user;
do $guard$
declare o text:='pkaa_tg_authority_monitor_owner'; c text:='pkaa_telegram_authority_monitor';
 s text:='private.telegram_read_authority_delivery_summary(timestamptz,timestamptz)';
 raw text:='private.telegram_authority_delivery_summary(timestamptz,timestamptz)';
 r text; t text; f text;
begin
 foreach r in array array[o,c] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
  or has_schema_privilege(r,'private','CREATE') or has_schema_privilege(r,'auth','USAGE,CREATE') or has_schema_privilege(r,'public','CREATE')
  then raise exception 'Unsafe authority monitoring role';end if;
  foreach t in array array['auth.users','auth.sessions','public.user_roles','private.telegram_confirmation_challenges','private.telegram_approval_evidence','private.telegram_operation_confirmations','private.telegram_reauthentication_proofs','private.telegram_account_links'] loop
   if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Authority monitor unrelated data access';end if;
  end loop;
  foreach t in array array['private.telegram_authority_delivery_reservations','private.telegram_authority_revocations'] loop
   if has_any_column_privilege(r,t,'INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
   or (r=c and has_any_column_privilege(r,t,'SELECT'))
   then raise exception 'Authority monitor mutation or direct caller access';end if;
   if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass(t) and relrowsecurity and relforcerowsecurity)
   then raise exception 'Authority monitoring requires forced RLS';end if;
  end loop;
  foreach f in array array['telegram_admit_authority_delivery(uuid,uuid,text)','telegram_reserve_authority_delivery(uuid,uuid,text)','telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)','telegram_read_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)','telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)','telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Authority monitor unrelated execution';end if;
  end loop;
 end loop;
 if has_column_privilege(o,'private.telegram_authority_delivery_reservations','delivery_digest','SELECT')
 or has_column_privilege(o,'private.telegram_authority_revocations','signature','SELECT')
 or has_column_privilege(o,'private.telegram_authority_revocations','issuer','SELECT')
 or has_column_privilege(o,'private.telegram_authority_revocations','authority_revoked_at','SELECT')
 or has_column_privilege(o,'private.telegram_authority_revocations','recorded_at','SELECT')
 then raise exception 'Authority monitor private evidence access';end if;
 if has_schema_privilege(c,'private','USAGE') or has_function_privilege(c,s,'EXECUTE') or has_function_privilege(c,raw,'EXECUTE')
 then raise exception 'Authority monitor prematurely activated';end if;
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner where p.oid=to_regprocedure(s) and a.rolname=o and p.prosecdef and p.provolatile='s' and p.proconfig @> array['search_path=""'])
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl where p.oid in(to_regprocedure(s),to_regprocedure(raw)) and acl.privilege_type='EXECUTE' and acl.grantee<>p.proowner and (p.oid=to_regprocedure(s) or acl.grantee<>(select oid from pg_roles where rolname=o)))
 then raise exception 'Unsafe authority monitor execution ACL';end if;
end;
$guard$;
-- No grants to caller. Only a separately authorized founder-facing adapter
-- may later invoke the aggregate wrapper. No raw identifiers leave it.
