-- REVIEW ONLY: alternative proof consumer for the restricted Telegram owner.
-- Requires telegram-foundation-participant-bridge.sql and the proof table.
-- No direct managed Auth access, runtime grants, existing function replacement
-- or existing RLS changes. Future restricted acceptance must install and test
-- the separate Foundation identity predicates on the proof table.
create function private.telegram_consume_proof_via_foundation(
 p_proof_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid; accepted boolean; stamp timestamptz;
begin
 if p_proof_id is null or p_session_id is null or p_role is null
 or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 then return false;end if;
 actor:=private.telegram_foundation_participant(p_session_id,p_role);
 if actor is null then return false;end if;
 -- Preserve Foundation-before-proof lock ordering. The restricted owner
 -- must be subject to the exact actor/session proof RLS predicates.
 perform 1 from private.telegram_reauthentication_proofs p
 where p.proof_id=p_proof_id and p.user_id=actor and p.session_id=p_session_id
 for update;
 if not found then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 -- Recheck the same locked participant after waiting on the proof. The
 -- bridge evaluates session expiry after this consumption timestamp.
 if private.telegram_foundation_participant(p_session_id,p_role) is distinct from actor then return false;end if;
 update private.telegram_reauthentication_proofs p set consumed_at=stamp
 where p.proof_id=p_proof_id and p.user_id=actor and p.session_id=p_session_id
 and p.participant_role=p_role and p.operation=p_operation
 and p.operation_digest=p_digest and p.consumed_at is null and p.revoked_at is null
 and p.issued_at<=stamp and p.expires_at>stamp returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
revoke all on function private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $guard$
declare f oid:=to_regprocedure('private.telegram_consume_proof_via_foundation(uuid,uuid,text,text,text)');
begin
 if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and not p.prosecdef
 and p.proconfig @> array['search_path=""'] and p.prorettype='boolean'::regtype)
 then raise exception 'Unexpected Foundation proof consumer configuration';end if;
 if exists(select 1 from pg_catalog.pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
 where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner)
 then raise exception 'Premature Foundation proof consumer grant';end if;
end;
$guard$;
-- No direct caller access, proof issuance, replay reset, arbitrary actor
-- input or mutation outside the exact proof. Account wrappers must still
-- recompute the operation digest and preserve transaction atomicity.
-- Required acceptance: restricted NOBYPASSRLS owner with no Auth usage,
-- valid and foreign proofs, exact digest, expiry during proof lock wait,
-- revoked/consumed denial, concurrency and rollback. Existing direct Auth
-- account capability gate stays in place until an equivalent reviewed
-- end-to-end replacement passes.
