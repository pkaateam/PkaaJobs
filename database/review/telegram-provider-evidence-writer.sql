-- REVIEW ONLY. Requires telegram-reauthentication-issuance.sql and session locks.
-- No writer role, runtime grant, public endpoint or hosted migration.
-- Only a future independently verified provider adapter may supply event IDs.
-- A provider event ID must be stable for the actual authentication event,
-- across retries and across operations. Never mint a new ID from token refresh.
create function private.telegram_record_provider_reauthentication(
 p_event_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,p_reauthenticated_at timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); stamp timestamptz; recorded boolean;
begin
 if actor is null or p_event_id is null or p_session_id is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_reauthenticated_at is null or not pg_catalog.isfinite(p_reauthenticated_at) then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 if p_reauthenticated_at>stamp or p_reauthenticated_at<=stamp-interval '5 minutes'
 or not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor and (s.not_after is null or s.not_after>stamp))
 then return false;end if;
 -- A duplicate (even an identical retry) cannot be treated as fresh evidence.
 -- No overwrite or resetting consumed/revoked state.
 insert into private.telegram_provider_reauth_events(
 event_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,recorded_at)
 values(p_event_id,actor,p_session_id,p_role,p_operation,p_digest,p_reauthenticated_at,stamp)
 on conflict do nothing returning true into recorded;
 return coalesce(recorded,false);
end;
$fn$;
revoke all on function private.telegram_record_provider_reauthentication(uuid,uuid,text,text,text,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- This is only the persistence boundary: it does NOT authenticate a provider,
-- establish provenance, record confirmation, or issue a proof. No role receives
-- execution privileges here. The writer must remain separate from the issuer
-- and account executor. Stable provider event identity and retention must be
-- verified before any grant; deleting evidence must not allow event ID reuse.
