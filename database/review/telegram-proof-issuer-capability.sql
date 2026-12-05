-- REVIEW ONLY: separate proof issuer caller and internal execution owner.
-- Requires Telegram issuance/proof schema, account capability and communication
-- session locks. No callable runtime wrapper, login, membership or hosted apply.
create role pkaa_telegram_proof_issuer nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
create role pkaa_tg_proof_issuer_owner nologin noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant usage on schema private,auth,public to pkaa_tg_proof_issuer_owner;
grant execute on function auth.uid(),auth.jwt(),private.communication_lock_participant_session(uuid,text) to pkaa_tg_proof_issuer_owner;
-- Foundation visibility must independently be verified against actual RLS:
-- in particular, never treat a hidden administrator membership as absent.
grant select(user_id,role) on public.user_roles to pkaa_tg_proof_issuer_owner;
grant select(id,user_id,not_after) on auth.sessions to pkaa_tg_proof_issuer_owner;

-- Mirror the reviewed account owner visibility boundary without granting
-- membership in authenticated or changing managed Auth RLS configuration.
create policy tg_issuer_foundation_roles_read on public.user_roles for select to pkaa_tg_proof_issuer_owner
 using(user_id=auth.uid() and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create policy tg_issuer_foundation_session_read on auth.sessions for select to pkaa_tg_proof_issuer_owner
 using(user_id=auth.uid() and id::text=auth.jwt()->>'session_id' and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');

-- Evidence is read and consumed, never created, revoked, replaced or deleted
-- by this role. The current issuance routine reads complete evidence rows.
grant select(event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at,consumed_at,revoked_at),
 update(consumed_at) on private.telegram_provider_reauth_events to pkaa_tg_proof_issuer_owner;
grant select(confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at,consumed_at,revoked_at),
 update(consumed_at) on private.telegram_operation_confirmations to pkaa_tg_proof_issuer_owner;
create policy tg_issuer_event_read on private.telegram_provider_reauth_events for select to pkaa_tg_proof_issuer_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id');
create policy tg_issuer_event_consume on private.telegram_provider_reauth_events for update to pkaa_tg_proof_issuer_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is null and revoked_at is null)
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is not null and revoked_at is null);
create policy tg_issuer_confirmation_read on private.telegram_operation_confirmations for select to pkaa_tg_proof_issuer_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id');
create policy tg_issuer_confirmation_consume on private.telegram_operation_confirmations for update to pkaa_tg_proof_issuer_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is null and revoked_at is null)
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is not null and revoked_at is null);
grant insert(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
 on private.telegram_reauthentication_proofs to pkaa_tg_proof_issuer_owner;
create policy tg_issuer_proof_insert on private.telegram_reauthentication_proofs for insert to pkaa_tg_proof_issuer_owner
 with check(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id' and consumed_at is null and revoked_at is null);
grant execute on function private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid) to pkaa_tg_proof_issuer_owner;
-- No EXECUTE grant to the caller. Do not expose the internal owner through a pool.
revoke pkaa_telegram_proof_issuer,pkaa_tg_proof_issuer_owner from current_user;
do $guard$
declare r text; t text;
begin
 foreach r in array array['pkaa_telegram_proof_issuer','pkaa_tg_proof_issuer_owner'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication)) then raise exception 'Unsafe proof issuer role';end if;
  if has_schema_privilege(r,'private','CREATE') then raise exception 'Unexpected issuer schema creation privilege';end if;
  foreach t in array array['pkaa_telegram_account','pkaa_tg_account_owner','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_communication_participant','pkaa_communication_moderator','anon','authenticated','service_role'] loop
   if pg_has_role(r,t,'MEMBER') or pg_has_role(t,r,'MEMBER') then raise exception 'Unexpected issuer membership';end if;
  end loop;
 end loop;
 if pg_has_role('pkaa_telegram_proof_issuer','pkaa_tg_proof_issuer_owner','MEMBER') or pg_has_role('pkaa_tg_proof_issuer_owner','pkaa_telegram_proof_issuer','MEMBER') then raise exception 'Issuer owner exposed';end if;
 if has_function_privilege('pkaa_telegram_proof_issuer','private.telegram_issue_reauthentication_proof(uuid,uuid,text,text,text,uuid,uuid)','EXECUTE') then raise exception 'Issuer caller activated prematurely';end if;
end;
$guard$;
-- Restricted owner acceptance, real Foundation visibility, evidence provenance,
-- explicit confirmation writer and separate callable wrapper review are mandatory.
