-- REVIEW ONLY. Requires telegram-reauthentication-issuance.sql and session locks.
-- No runtime grant, public RPC, UI, or hosted migration.
-- A trusted confirmation adapter must independently verify explicit approval
-- of the exact operation and arguments. A browser boolean is not evidence.
-- The database receives the canonical digest, never raw credentials.
create function private.telegram_record_operation_confirmation(
 p_confirmation_id uuid,p_session_id uuid,p_role text,p_operation text,p_digest text,
 p_confirmed_at timestamptz,p_expires_at timestamptz
) returns boolean language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); stamp timestamptz; recorded boolean;
begin
 if actor is null or p_confirmation_id is null or p_session_id is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or p_confirmed_at is null or p_expires_at is null
 or not pg_catalog.isfinite(p_confirmed_at) or not pg_catalog.isfinite(p_expires_at)
 then return false;end if;
 perform private.communication_lock_participant_session(p_session_id,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin') then return false;end if;
 stamp:=pg_catalog.clock_timestamp();
 if p_confirmed_at>stamp or p_confirmed_at<=stamp-interval '5 minutes'
 or p_expires_at<=stamp or p_expires_at>p_confirmed_at+interval '5 minutes'
 or not exists(select 1 from auth.sessions s where s.id=p_session_id and s.user_id=actor and (s.not_after is null or s.not_after>stamp))
 then return false;end if;
 -- A confirmation identifier must be stable across delivery retries.
 -- Never replace an existing confirmation, extend its expiry, or resurrect
 -- a consumed/revoked confirmation by resubmitting the same identifier.
 insert into private.telegram_operation_confirmations(
 confirmation_id,user_id,session_id,participant_role,operation,operation_digest,confirmed_at,expires_at)
 values(p_confirmation_id,actor,p_session_id,p_role,p_operation,p_digest,p_confirmed_at,p_expires_at)
 on conflict do nothing returning true into recorded;
 return coalesce(recorded,false);
end;
$fn$;
revoke all on function private.telegram_record_operation_confirmation(uuid,uuid,text,text,text,timestamptz,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- No execution grants. Independent confirmation challenge provenance,
-- stable IDs, dedicated writer capability, revocation and retention acceptance
-- remain mandatory. This routine alone does not prove user consent.
