-- REVIEW ONLY. Requires telegram-approval-evidence-capabilities.sql.
-- Scoped server-only read. No live access, approval issuance or mutation.
-- A returned signature is not proof until independently verified.
grant select(challenge_id,user_id,session_id,participant_role,operation,operation_digest,issued_at,expires_at,consumed_at,revoked_at)
 on private.telegram_confirmation_challenges to pkaa_tg_approval_read_owner;
create policy tg_approval_lookup_challenge_read on private.telegram_confirmation_challenges
 for select to pkaa_tg_approval_read_owner
 using(user_id=auth.uid() and session_id::text=auth.jwt()->>'session_id'
 and auth.jwt()->>'role'='authenticated' and auth.jwt()->>'is_anonymous'='false');
create function private.telegram_lookup_verified_approval(
 p_session uuid,p_role text,p_operation text,p_digest text,p_challenge uuid,p_reference uuid
) returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare actor uuid:=auth.uid(); ev private.telegram_approval_evidence%rowtype; stamp timestamptz;
begin
 if actor is null or p_session is null or p_challenge is null
 or p_role is null or p_role not in ('candidate','employer')
 or p_operation is null or p_operation not in ('link','unlink','preferences')
 or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 then return null;end if;
 -- Same participant session lock as recording, cancellation and consumption.
 perform private.communication_lock_participant_session(p_session,p_role);
 if exists(select 1 from public.user_roles r where r.user_id=actor and r.role::text='admin')
 then return null;end if;
 stamp:=pg_catalog.clock_timestamp();
 select e.* into ev from private.telegram_approval_evidence e
 join private.telegram_confirmation_challenges c on c.challenge_id=e.challenge_id
 and c.user_id=e.user_id and c.session_id=e.session_id
 and c.participant_role=e.participant_role and c.operation=e.operation and c.operation_digest=e.operation_digest
 join auth.sessions s on s.id=e.session_id and s.user_id=e.user_id
 where e.user_id=actor and e.session_id=p_session and e.participant_role=p_role
 and e.operation=p_operation and e.operation_digest=p_digest and e.challenge_id=p_challenge
 and (p_reference is null or e.approval_reference=p_reference)
 and e.consumed_at is null and e.revoked_at is null and c.consumed_at is null and c.revoked_at is null
 and e.approved_at>=c.issued_at and e.approved_at<=stamp and e.recorded_at<=stamp
 and e.expires_at>stamp and c.expires_at>=e.expires_at and (s.not_after is null or s.not_after>=e.expires_at);
 if not found or ev.expires_at<=pg_catalog.clock_timestamp() then return null;end if;
 -- Preserve signed integer milliseconds exactly. Fixed domain/source match
 -- the signature resolver; never shorten or extend a signed field.
 return jsonb_build_object('evidence',jsonb_build_object(
 'issuer',ev.issuer,'audience','pkaajobs.telegram.explicit-approval.v1',
 'userId',ev.user_id,'sessionId',ev.session_id,'role',ev.participant_role,
 'operation',ev.operation,'operationDigest',ev.operation_digest,'challengeId',ev.challenge_id,
 'approvalReference',ev.approval_reference,'source','explicit-operation-confirmation',
 'approvedAt',floor(extract(epoch from ev.approved_at)*1000)::bigint,
 'expiresAt',floor(extract(epoch from ev.expires_at)*1000)::bigint),'signature',ev.signature);
end;
$fn$;
revoke all on function private.telegram_lookup_verified_approval(uuid,text,text,text,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
grant execute on function private.telegram_lookup_verified_approval(uuid,text,text,text,uuid,uuid)
 to pkaa_tg_approval_read_owner;
-- No direct update or insert privileges for the read owner.
-- A null reference resolves only the unique exact challenge; a non-null
-- reference must match the same row. No general listing or fallback.
create function private.telegram_read_verified_approval(
 p_session uuid,p_role text,p_operation text,p_digest text,p_challenge uuid,p_reference uuid
) returns jsonb language sql security definer set search_path=''
as $fn$
 select private.telegram_lookup_verified_approval(p_session,p_role,p_operation,p_digest,p_challenge,p_reference)
$fn$;
revoke all on function private.telegram_read_verified_approval(uuid,text,text,text,uuid,uuid)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator,
 pkaa_tg_approval_record_owner,pkaa_tg_approval_revoke_owner,pkaa_tg_approval_consume_owner;
grant pkaa_tg_approval_read_owner to current_user with set true, inherit false;
grant create on schema private to pkaa_tg_approval_read_owner;
alter function private.telegram_read_verified_approval(uuid,text,text,text,uuid,uuid) owner to pkaa_tg_approval_read_owner;
revoke create on schema private from pkaa_tg_approval_read_owner;
revoke pkaa_tg_approval_read_owner from current_user;
do $guard$
declare s text:='private.telegram_read_verified_approval(uuid,text,text,text,uuid,uuid)'; o text:='pkaa_tg_approval_read_owner';
begin
 if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles r on r.oid=p.proowner
  where p.oid=to_regprocedure(s) and r.rolname=o and p.prosecdef and p.proconfig @> array['search_path=""']
  and not(r.rolcanlogin or r.rolinherit or r.rolsuper or r.rolbypassrls or r.rolcreatedb or r.rolcreaterole or r.rolreplication))
 or has_schema_privilege(o,'private','CREATE')
 or exists(select 1 from pg_catalog.pg_auth_members m join pg_catalog.pg_roles r on r.oid=m.roleid or r.oid=m.member where r.rolname=o)
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) acl
  where p.oid=to_regprocedure(s) and acl.privilege_type='EXECUTE' and acl.grantee<>p.proowner)
 then raise exception 'Unsafe approval lookup wrapper';end if;
 if has_any_column_privilege(o,'private.telegram_approval_evidence','INSERT,UPDATE,REFERENCES')
 or has_any_column_privilege(o,'private.telegram_confirmation_challenges','INSERT,UPDATE,REFERENCES')
 or has_table_privilege(o,'private.telegram_approval_evidence','DELETE,TRUNCATE,TRIGGER')
 or has_table_privilege(o,'private.telegram_confirmation_challenges','DELETE,TRUNCATE,TRIGGER')
 then raise exception 'Approval lookup mutation privilege';end if;
end;
$guard$;
-- No runtime grant. Lookup is an observation, not atomic authorization.
-- Reverify the signature and independently consume via the evidence-bound
-- transaction; do not expose the signed envelope to a browser.
