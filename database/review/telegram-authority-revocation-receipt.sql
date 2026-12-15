-- REVIEW ONLY. Exact-event historical reconciliation after uncertain delivery.
-- Requires telegram-authority-revocation-capability.sql. Never retries a
-- cancellation, reads participant Auth tables, or authorizes account mutation.
create role pkaa_tg_authority_receipt_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_telegram_authority_receipt nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private to pkaa_tg_authority_receipt_owner;
grant select(event_id,challenge_id,issuer,signature,authority_revoked_at,recorded_at)
 on private.telegram_authority_revocations to pkaa_tg_authority_receipt_owner;
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,revoked_at,consumed_at)
 on private.telegram_confirmation_challenges to pkaa_tg_authority_receipt_owner;
create policy tg_authority_receipt_marker_read on private.telegram_authority_revocations
 for select to pkaa_tg_authority_receipt_owner using(true);
create policy tg_authority_receipt_challenge_read on private.telegram_confirmation_challenges
 for select to pkaa_tg_authority_receipt_owner using(revoked_at is not null and consumed_at is null);
create function private.telegram_lookup_authority_revocation(
 p_event uuid,p_challenge uuid,p_user uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_issuer text,p_signature text,p_revoked_at timestamptz
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare recorded boolean:=false;
begin
 if nullif(current_setting('request.jwt.claims',true),'') is not null
 or nullif(current_setting('request.jwt.claim.sub',true),'') is not null
 or nullif(current_setting('request.jwt.claim.role',true),'') is not null
 or p_event is null or p_challenge is null or p_user is null or p_session is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_issuer is null or p_issuer !~ '^[A-Za-z0-9._:-]{1,128}$'
 or p_signature is null or p_signature !~ '^[A-Za-z0-9_-]{86}$'
 or p_revoked_at is null or not pg_catalog.isfinite(p_revoked_at)
 or p_revoked_at<>date_trunc('milliseconds',p_revoked_at)
 then return jsonb_build_object('status','unavailable');end if;
 -- A single MVCC snapshot sees only durable committed rows. No locking
 -- or write; in-flight cancellation may be unconfirmed and must not retry.
 select exists(select 1 from private.telegram_authority_revocations v
 join private.telegram_confirmation_challenges c on c.challenge_id=v.challenge_id
 where v.event_id=p_event and v.challenge_id=p_challenge and v.issuer=p_issuer
 and v.signature=p_signature and v.authority_revoked_at=p_revoked_at
 and c.user_id=p_user and c.session_id=p_session and c.participant_role=p_role
 and c.operation=p_operation and c.operation_digest=p_digest
 and c.revoked_at=v.recorded_at and c.consumed_at is null) into recorded;
 return jsonb_build_object('status',case when recorded then 'revocation-recorded' else 'unconfirmed' end,
 'eventId',p_event,'challengeId',p_challenge,'historicalOnly',true,'retryAuthorized',false,'accountChangeConfirmed',false);
end;
$fn$;
revoke all on function private.telegram_lookup_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function private.telegram_lookup_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 to pkaa_tg_authority_receipt_owner;
create function private.telegram_read_authority_revocation(
 p_event uuid,p_challenge uuid,p_user uuid,p_session uuid,p_role text,p_operation text,p_digest text,
 p_issuer text,p_signature text,p_revoked_at timestamptz
) returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_lookup_authority_revocation(p_event,p_challenge,p_user,p_session,p_role,p_operation,p_digest,p_issuer,p_signature,p_revoked_at)
$fn$;
revoke all on function private.telegram_read_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 from public,anon,authenticated,service_role;
grant pkaa_tg_authority_receipt_owner to current_user with set true,inherit false;
grant create on schema private to pkaa_tg_authority_receipt_owner;
alter function private.telegram_read_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)
 owner to pkaa_tg_authority_receipt_owner;
revoke create on schema private from pkaa_tg_authority_receipt_owner;
revoke pkaa_tg_authority_receipt_owner,pkaa_telegram_authority_receipt from current_user;
do $guard$
declare o text:='pkaa_tg_authority_receipt_owner'; c text:='pkaa_telegram_authority_receipt';
 s text:='private.telegram_read_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 raw text:='private.telegram_lookup_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)';
 r text; t text; f text;
begin
 foreach r in array array[o,c] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication))
  or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles p on p.oid=m.roleid or p.oid=m.member where p.rolname=r)
  or has_schema_privilege(r,'private','CREATE') or has_schema_privilege(r,'auth','USAGE,CREATE') or has_schema_privilege(r,'public','CREATE')
  then raise exception 'Unsafe authority receipt role';end if;
  foreach t in array array['auth.users','auth.sessions','public.user_roles','private.telegram_approval_evidence','private.telegram_operation_confirmations','private.telegram_reauthentication_proofs','private.telegram_account_links','private.telegram_confirmation_preparation_attempts','private.telegram_provider_reauth_events','private.telegram_identity_replays','private.telegram_notification_preferences','private.telegram_notification_queue','private.telegram_delivery_receipts'] loop
   if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
   then raise exception 'Authority receipt unrelated data access';end if;
  end loop;
  foreach t in array array['private.telegram_authority_revocations','private.telegram_confirmation_challenges'] loop
   if has_any_column_privilege(r,t,'INSERT,UPDATE,REFERENCES') or has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER')
   or (r=c and has_any_column_privilege(r,t,'SELECT')) then raise exception 'Authority receipt mutation or caller access';end if;
  end loop;
  foreach f in array array['telegram_record_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)','telegram_apply_authority_revocation(uuid,uuid,uuid,uuid,text,text,text,text,text,timestamptz)','telegram_consume_verified_approval(uuid,uuid,text,text,text,uuid,timestamptz)','telegram_issue_account_proof(uuid,uuid,text,text,text,uuid,uuid)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Authority receipt write execution';end if;
  end loop;
 end loop;
 -- Exact-event recovery relies on both tables retaining forced RLS.
 foreach t in array array['private.telegram_authority_revocations','private.telegram_confirmation_challenges'] loop
  if not exists(select 1 from pg_catalog.pg_class p where p.oid=to_regclass(t) and p.relrowsecurity and p.relforcerowsecurity)
  then raise exception 'Authority receipt requires forced RLS';end if;
 end loop;
 if has_schema_privilege(c,'private','USAGE') or has_function_privilege(c,s,'EXECUTE') or has_function_privilege(c,raw,'EXECUTE')
 then raise exception 'Authority receipt prematurely activated';end if;
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles a on a.oid=p.proowner where p.oid=to_regprocedure(s) and a.rolname=o and p.prosecdef and p.proconfig @> array['search_path=""'])
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl where p.oid in (to_regprocedure(s),to_regprocedure(raw)) and acl.privilege_type='EXECUTE' and acl.grantee<>p.proowner and (p.oid=to_regprocedure(s) or acl.grantee<>(select oid from pg_roles where rolname=o)))
 then raise exception 'Unsafe authority receipt execution ACL';end if;
end;
$guard$;
-- Signature verification remains a server prerequisite. Never return raw
-- evidence or a retry permission. Cascade deletion can erase the historical
-- receipt; missing records are unconfirmed, never proof of non-delivery.
