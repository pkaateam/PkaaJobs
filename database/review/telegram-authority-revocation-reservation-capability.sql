-- REVIEW ONLY. Depends on telegram-authority-revocation-reservation.sql.
-- Dedicated non-login owner and closed caller; no runtime activation.
create role pkaa_tg_authority_reserve_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_authority_reserve nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_authority_reserve_owner;
grant insert(event_id,challenge_id,delivery_digest),select(event_id,challenge_id,delivery_digest,reserved_at)
 on private.telegram_authority_delivery_reservations to pkaa_tg_authority_reserve_owner;
create policy tg_authority_reserve_insert on private.telegram_authority_delivery_reservations
 for insert to pkaa_tg_authority_reserve_owner with check(true);
create policy tg_authority_reserve_read on private.telegram_authority_delivery_reservations
 for select to pkaa_tg_authority_reserve_owner using(true);
grant execute on function private.telegram_reserve_authority_delivery(uuid,uuid,text) to pkaa_tg_authority_reserve_owner;
create function private.telegram_admit_authority_delivery(p_event uuid,p_challenge uuid,p_digest text)
 returns jsonb language sql volatile security definer set search_path=''
as $fn$
 select private.telegram_reserve_authority_delivery(p_event,p_challenge,p_digest)
$fn$;
revoke all on function private.telegram_admit_authority_delivery(uuid,uuid,text) from public,anon,authenticated,service_role;
grant pkaa_tg_authority_reserve_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_authority_reserve_owner;
alter function private.telegram_admit_authority_delivery(uuid,uuid,text) owner to pkaa_tg_authority_reserve_owner;
revoke create on schema private from pkaa_tg_authority_reserve_owner;
revoke pkaa_tg_authority_reserve_owner,pkaa_telegram_authority_reserve from current_user;
do $guard$
declare o text:='pkaa_tg_authority_reserve_owner'; c text:='pkaa_telegram_authority_reserve';
 s text:='private.telegram_admit_authority_delivery(uuid,uuid,text)';
 raw text:='private.telegram_reserve_authority_delivery(uuid,uuid,text)';
 ledger text:='private.telegram_authority_delivery_reservations';
 r text; t text; f text;
begin
 foreach r in array array[o,c] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
  or has_schema_privilege(r,'private','CREATE') or has_schema_privilege(r,'auth','USAGE,CREATE') or has_schema_privilege(r,'public','CREATE')
  then raise exception 'Unsafe authority reservation role';end if;
  foreach t in array array['auth.users','auth.sessions','public.user_roles','private.telegram_authority_revocations','private.telegram_confirmation_challenges','private.telegram_approval_evidence','private.telegram_operation_confirmations','private.telegram_reauthentication_proofs','private.telegram_account_links'] loop
   if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Authority reservation unrelated data access';end if;
  end loop;
  if has_any_column_privilege(r,ledger,'UPDATE,REFERENCES') or has_table_privilege(r,ledger,'DELETE,TRUNCATE,TRIGGER')
  or (r=c and has_any_column_privilege(r,ledger,'SELECT,INSERT'))
  then raise exception 'Authority reservation reset or direct caller access';end if;
  foreach f in array array['telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)','telegram_read_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)','telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)','telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Authority reservation unrelated execution';end if;
  end loop;
 end loop;
 if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass(ledger) and relrowsecurity and relforcerowsecurity)
 or has_schema_privilege(c,'private','USAGE') or has_function_privilege(c,s,'EXECUTE') or has_function_privilege(c,raw,'EXECUTE')
 then raise exception 'Authority reservation prematurely activated';end if;
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner where p.oid=to_regprocedure(s) and a.rolname=o and p.prosecdef and p.provolatile='v' and p.proconfig @> array['search_path=""'])
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl where p.oid in(to_regprocedure(s),to_regprocedure(raw)) and acl.privilege_type='EXECUTE' and acl.grantee<>p.proowner and (p.oid=to_regprocedure(s) or acl.grantee<>(select oid from pg_catalog.pg_roles where rolname=o)))
 then raise exception 'Unsafe authority reservation execution ACL';end if;
 foreach r in array array['pkaa_tg_authority_revoke_owner','pkaa_tg_authority_receipt_owner','pkaa_telegram_authority_revoke','pkaa_telegram_authority_receipt'] loop
  if has_any_column_privilege(r,ledger,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,ledger,'DELETE,TRUNCATE,TRIGGER')
  or has_function_privilege(r,s,'EXECUTE') or has_function_privilege(r,raw,'EXECUTE')
  then raise exception 'Authority reservation capability overlap';end if;
 end loop;
end;
$guard$;
-- No grants to the caller. The internal owner is trusted only to reserve a
-- validated event, never to cancel, read approval evidence, release or reset.
-- Acknowledged durable commit, signed envelope verification and separately
-- approved provisioning remain mandatory.
