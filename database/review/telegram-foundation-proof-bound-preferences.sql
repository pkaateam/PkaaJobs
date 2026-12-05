-- REVIEW ONLY. Requires Foundation participant bridge, proof consumer,
-- operation digest, application-table RLS and account persistence.
-- No runtime grants, existing routine replacements or hosted installation.
-- These invoker functions retain the restricted account owner's forced RLS.
-- Raw helper execution must never be exposed to a runtime caller.
create function private.telegram_unlink_via_foundation_proof(p_proof_id uuid,p_session_id uuid,p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; digest text; removed boolean;
begin
 if p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'unlink');
 if not coalesce(private.telegram_consume_proof_via_foundation(p_proof_id,p_session_id,p_role,'unlink',digest),false) then return false;end if;
 -- No caller-supplied actor, cross-account deletion or raw replay access.
 -- The Foundation actor lock serializes the reviewed account operations.
 -- A proof has already been consumed. Expiry is transactional failure,
 -- not a business denial that may commit the consumed proof.
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation unlink authorization elapsed before delete' using errcode='42501';
 end if;
 delete from private.telegram_account_links where user_id=actor returning true into removed;
 -- Foreign-key cascade can wait on a concurrent queue or receipt lock.
 -- Revalidate after the entire deletion, including its cascades. Do not
 -- report a business denial after a mutation has already succeeded:
 -- the exception forces rollback of both the deletion and proof.
 if coalesce(removed,false) and private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation unlink authorization elapsed' using errcode='42501';
 end if;
 -- Existing FK cascades remove scoped preferences and queued receipts.
 -- A missing association spends the valid proof; unexpected SQL errors
 -- must roll back the entire caller transaction.
 return coalesce(removed,false);
end;
$fn$;
create function private.telegram_preferences_via_foundation_proof(p_proof_id uuid,p_session_id uuid,p_role text,p_enabled boolean,p_locale text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; digest text; changed boolean;
begin
 if p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer')
 or p_enabled is null or p_locale is null or p_locale not in ('en','km','zh') then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 digest:=private.telegram_operation_digest(actor,p_session_id,p_role,'preferences',null,null,null,p_enabled,p_locale);
 if not coalesce(private.telegram_consume_proof_via_foundation(p_proof_id,p_session_id,p_role,'preferences',digest),false) then return false;end if;
 -- Acquire preference row lock before the final live session recheck.
 -- No timestamp, locale fallback, or caller-supplied recipient identity.
 perform 1 from private.telegram_notification_preferences where user_id=actor for update;
 if not found then return false;end if;
 -- A proof has already been consumed. Expiry is transactional failure,
 -- not a business denial that may commit the consumed proof.
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation preference authorization elapsed before update' using errcode='42501';
 end if;
 update private.telegram_notification_preferences set enabled=p_enabled,locale=p_locale
 where user_id=actor returning true into changed;
 -- A trigger or constraint may block after the pre-update check.
 -- Session expiry after the update must undo the mutation and consumed proof.
 if coalesce(changed,false) and private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then
  raise exception 'Foundation preference authorization elapsed' using errcode='42501';
 end if;
 return coalesce(changed,false);
end;
$fn$;
revoke all on function private.telegram_unlink_via_foundation_proof(uuid,uuid,text),
 private.telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $guard$
declare signature text; f oid;
begin
 foreach signature in array array['telegram_unlink_via_foundation_proof(uuid,uuid,text)','telegram_preferences_via_foundation_proof(uuid,uuid,text,boolean,text)'] loop
  f:=to_regprocedure('private.'||signature);
  if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and not p.prosecdef and p.prorettype='boolean'::regtype and p.proconfig @> array['search_path=""'])
  then raise exception 'Unexpected Foundation account mutation configuration';end if;
  if exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner)
  then raise exception 'Premature Foundation account mutation grant';end if;
 end loop;
end;
$guard$;
-- Release gates: actual restricted owner and closed wrapper acceptance,
-- exact proof/digest, cross-account and replay denial, consent-timing DDL,
-- rollback/cascade integrity, expiry while blocked on preference or cascade
-- locks, and lock ordering versus notification authorization.
-- Link and replay insertion remain separate requirements. Do not replace
-- the existing account capability gate or grant any runtime execution yet.
