-- REVIEW ONLY. Requires telegram-reauthentication-proofs.sql.
-- No grants, policies, hosted deployment, proof issuer or scheduler.
-- Revocation uses the same actor/session lock order as consumption.
create function private.telegram_revoke_reauthentication_proof(p_proof_id uuid,p_session_id uuid,p_role text)
returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); accepted boolean;
begin
 if actor is null or p_proof_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 update private.telegram_reauthentication_proofs p
 set revoked_at=pg_catalog.clock_timestamp()
 where p.proof_id=p_proof_id and p.user_id=actor and p.session_id=p_session_id
 and p.participant_role=p_role and p.consumed_at is null and p.revoked_at is null
 returning true into accepted;
 return coalesce(accepted,false);
end;
$fn$;
-- Retain terminal proofs for at least 30 days after expiry. Proof IDs must
-- never be reissued; issuance provenance/deduplication is a separate gate.
create function private.telegram_cleanup_reauthentication_proofs(p_limit integer)
returns integer language plpgsql security invoker set search_path=''
as $fn$
declare removed integer;
begin
 if p_limit is null or p_limit not between 1 and 500 then raise exception 'Invalid proof cleanup limit' using errcode='22023';end if;
 with candidates as (
 select proof_id from private.telegram_reauthentication_proofs
 where expires_at<pg_catalog.clock_timestamp()-interval '30 days'
 order by expires_at,proof_id limit p_limit for update skip locked
 )
 delete from private.telegram_reauthentication_proofs p using candidates c where p.proof_id=c.proof_id;
 get diagnostics removed=row_count;
 return removed;
end;
$fn$;
revoke all on function private.telegram_revoke_reauthentication_proof(uuid,uuid,text),
 private.telegram_cleanup_reauthentication_proofs(integer) from public,anon,authenticated,service_role;
-- Cleanup must remain disabled until issuer deduplication, retention/privacy
-- review and restricted runtime acceptance pass. No external delivery occurs.
