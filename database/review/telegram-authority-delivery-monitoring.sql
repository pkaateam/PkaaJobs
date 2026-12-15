-- REVIEW ONLY. Closed, read-only operational summary. No runtime grants.
-- Apply only after the reservation and revocation review schemas in a disposable fixture.
-- A matching marker is NOT verified signed receipt evidence or account-change confirmation.
create function private.telegram_authority_delivery_summary(p_from timestamptz,p_to timestamptz)
 returns jsonb language plpgsql stable security invoker set search_path=''
as $fn$
declare total bigint; matching bigint; conflicting bigint; unresolved bigint;
begin
 if p_from is null or p_to is null or not pg_catalog.isfinite(p_from) or not pg_catalog.isfinite(p_to)
 or p_from>=p_to or p_to-p_from>interval '24 hours' or p_to>statement_timestamp()
 or nullif(current_setting('request.jwt.claims',true),'') is not null
 or nullif(current_setting('request.jwt.claim.sub',true),'') is not null
 or nullif(current_setting('request.jwt.claim.role',true),'') is not null
 then return jsonb_build_object('status','unavailable');end if;
 -- Current committed state for reservations created in a bounded window;
 -- not a historical as-of snapshot. Marker deletions may change later counts.
 select count(*),
 count(*) filter(where e.event_id is not null and e.challenge_id=r.challenge_id),
 count(*) filter(where (e.event_id is not null and e.challenge_id<>r.challenge_id)
                    or (c.event_id is not null and c.event_id<>r.event_id)),
 count(*) filter(where e.event_id is null and c.event_id is null)
 into total,matching,conflicting,unresolved
 from private.telegram_authority_delivery_reservations r
 left join private.telegram_authority_revocations e on e.event_id=r.event_id
 left join private.telegram_authority_revocations c on c.challenge_id=r.challenge_id
 where r.reserved_at>=p_from and r.reserved_at<p_to;
 if total<>matching+conflicting+unresolved then
  return jsonb_build_object('status','unavailable');
 end if;
 return jsonb_build_object('status','observed','reservationCount',total,
 'matchingMarkerCount',matching,'conflictingMarkerCount',conflicting,
 'unresolvedCount',unresolved,'historicalReceiptVerified',false,
 'retryAuthorized',false,'accountChangeConfirmed',false);
end;
$fn$;
revoke all on function private.telegram_authority_delivery_summary(timestamptz,timestamptz)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $guard$
declare f oid:=to_regprocedure('private.telegram_authority_delivery_summary(timestamptz,timestamptz)');
begin
 if not exists(select 1 from pg_catalog.pg_proc p where p.oid=f and not p.prosecdef and p.provolatile='s' and p.proconfig @> array['search_path=""'])
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner)
 then raise exception 'Unsafe authority monitoring execution boundary';end if;
end;
$guard$;
-- No event IDs, challenge IDs, digests, signatures, user data or mutation.
-- A separate dedicated monitoring capability, founder authorization, rate
-- limits, query-plan acceptance and privacy/retention approval are required
-- before any runtime use. Never use these counts to dispatch or retry.
