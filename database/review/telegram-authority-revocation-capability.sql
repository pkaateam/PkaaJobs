-- REVIEW ONLY. Requires telegram-authority-revocation.sql and all existing
-- approval capabilities. No participant impersonation, hosted apply or login.
-- This authority has cancellation-only power, never confirmation or mutation.
create role pkaa_tg_authority_revoke_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_authority_revoke nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_authority_revoke_owner;
-- Cross-participant authority is deliberate: a signed cancellation must work
-- after logout. The internal owner is not a runtime role and has no Auth grants.
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at,approval_reference),
 update(revoked_at) on private.telegram_confirmation_challenges to pkaa_tg_authority_revoke_owner;
create policy tg_authority_challenge_read on private.telegram_confirmation_challenges
 for select to pkaa_tg_authority_revoke_owner using(consumed_at is null);
grant insert(event_id,challenge_id,issuer,signature,authority_revoked_at,recorded_at),
 select(challenge_id,recorded_at) on private.telegram_authority_revocations to pkaa_tg_authority_revoke_owner;
create policy tg_authority_marker_read on private.telegram_authority_revocations
 for select to pkaa_tg_authority_revoke_owner using(true);
create policy tg_authority_marker_insert on private.telegram_authority_revocations
 for insert to pkaa_tg_authority_revoke_owner with check(
  exists(select 1 from private.telegram_confirmation_challenges c
   where c.challenge_id=telegram_authority_revocations.challenge_id and c.consumed_at is null and c.revoked_at is null
   and authority_revoked_at>=c.issued_at)
  and recorded_at<=clock_timestamp() and authority_revoked_at<=recorded_at);
create policy tg_authority_challenge_cancel on private.telegram_confirmation_challenges
 for update to pkaa_tg_authority_revoke_owner
 using(consumed_at is null and revoked_at is null and approval_reference is null)
 with check(consumed_at is null and approval_reference is null and revoked_at is not null
  and exists(select 1 from private.telegram_authority_revocations v
   where v.challenge_id=telegram_confirmation_challenges.challenge_id
   and v.recorded_at=telegram_confirmation_challenges.revoked_at));
grant execute on function private.telegram_record_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 to pkaa_tg_authority_revoke_owner;
create function private.telegram_apply_authority_revocation(
 p_event uuid,p_challenge uuid,p_user uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_issuer text,p_signature text,p_revoked_at timestamptz
) returns boolean language sql security definer set search_path=''
as $fn$
 select case when nullif(current_setting('request.jwt.claims',true),'') is null
  and nullif(current_setting('request.jwt.claim.sub',true),'') is null
  and nullif(current_setting('request.jwt.claim.role',true),'') is null
 then private.telegram_record_authority_revocation(p_event,p_challenge,p_user,p_session,p_role,p_operation,p_digest,p_issuer,p_signature,p_revoked_at)
 else false end
$fn$;
revoke all on function private.telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz) from public,anon,authenticated,service_role;
grant pkaa_tg_authority_revoke_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_authority_revoke_owner;
alter function private.telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz) owner to pkaa_tg_authority_revoke_owner;
revoke create on schema private from pkaa_tg_authority_revoke_owner;
revoke pkaa_tg_authority_revoke_owner,pkaa_telegram_authority_revoke from current_user;
do $guard$
declare o text:='pkaa_tg_authority_revoke_owner'; c text:='pkaa_telegram_authority_revoke';
 s text:='private.telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 raw text:='private.telegram_record_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 r text; t text; f text;
begin
 foreach r in array array[o,c] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
  or has_schema_privilege(r,'private','CREATE')
  or has_schema_privilege(r,'auth','USAGE') or has_schema_privilege(r,'auth','CREATE')
  or has_schema_privilege(r,'public','CREATE') then raise exception 'Unsafe authority role';end if;
  -- Cancellation authority must never inspect or mutate participant identity,
  -- regardless of whether an inherited or PUBLIC grant created that access.
  foreach t in array array['auth.users','auth.sessions','public.user_roles'] loop
   if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Authority direct identity table access';end if;
  end loop;
  foreach t in array array['telegram_approval_evidence','telegram_confirmation_preparation_attempts','telegram_operation_confirmations','telegram_provider_reauth_events','telegram_reauthentication_proofs','telegram_account_links'] loop
   if has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,'private.'||t,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Authority unrelated data access';end if;
  end loop;
  foreach f in array array['telegram_confirm_operation_challenge(uuid,uuid,text,text,text,uuid,timestamptz)','telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)','telegram_write_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)','telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Authority unrelated execution';end if;
  end loop;
 end loop;
 if has_schema_privilege(c,'private','USAGE') or has_function_privilege(c,s,'EXECUTE') or has_function_privilege(c,raw,'EXECUTE')
 or has_any_column_privilege(c,'private.telegram_authority_revocations','SELECT,INSERT,UPDATE,REFERENCES')
 or has_any_column_privilege(c,'private.telegram_confirmation_challenges','SELECT,INSERT,UPDATE,REFERENCES')
 or has_table_privilege(c,'private.telegram_authority_revocations','DELETE,TRUNCATE,TRIGGER')
 or has_table_privilege(c,'private.telegram_confirmation_challenges','DELETE,TRUNCATE,TRIGGER')
 then raise exception 'Authority caller prematurely activated';end if;
 if has_any_column_privilege(o,'private.telegram_authority_revocations','UPDATE,REFERENCES')
 or has_table_privilege(o,'private.telegram_authority_revocations','DELETE,TRUNCATE,TRIGGER')
 or has_any_column_privilege(o,'private.telegram_confirmation_challenges','INSERT,REFERENCES')
 or has_table_privilege(o,'private.telegram_confirmation_challenges','DELETE,TRUNCATE,TRIGGER')
 or has_column_privilege(o,'private.telegram_confirmation_challenges','consumed_at','UPDATE')
 or has_column_privilege(o,'private.telegram_confirmation_challenges','approval_reference','UPDATE')
 or has_column_privilege(o,'private.telegram_authority_revocations','signature','SELECT')
 then raise exception 'Authority privilege overlap';end if;
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner where p.oid=to_regprocedure(s) and a.rolname=o and p.prosecdef and p.proconfig @> array['search_path=""'])
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl where p.oid=to_regprocedure(s) and acl.privilege_type='EXECUTE' and acl.grantee<>p.proowner)
 then raise exception 'Unsafe authority wrapper';end if;
end;
$guard$;
-- A real signature verifier and delivery reconciliation must precede any
-- execution grant. No participant JWT, signing key or public route.
