-- REVIEW ONLY. Durable delivery admission for independently verified
-- authority cancellation envelopes. No runtime grants or live migration.
-- No FK/cascade to challenges: a deleted challenge cannot release admission.
-- Retention/deletion must be separately governed before production.
create table private.telegram_authority_delivery_reservations(
 event_id uuid primary key,
 challenge_id uuid not null unique,
 delivery_digest text not null check(delivery_digest ~ '^[0-9a-f]{64}$'),
 reserved_at timestamptz not null default clock_timestamp() check(pg_catalog.isfinite(reserved_at))
);
alter table private.telegram_authority_delivery_reservations enable row level security;
alter table private.telegram_authority_delivery_reservations force row level security;
revoke all on private.telegram_authority_delivery_reservations from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
create function private.telegram_reserve_authority_delivery(p_event uuid,p_challenge uuid,p_digest text)
 returns jsonb language plpgsql volatile security invoker set search_path=''
as $fn$
declare inserted uuid; prior private.telegram_authority_delivery_reservations%rowtype; outcome text;
begin
 if p_event is null or p_challenge is null or p_digest is null or p_digest !~ '^[0-9a-f]{64}$'
 or nullif(current_setting('request.jwt.claims',true),'') is not null
 or nullif(current_setting('request.jwt.claim.sub',true),'') is not null
 or nullif(current_setting('request.jwt.claim.role',true),'') is not null
 then return jsonb_build_object('status','unavailable');end if;
 -- Require read committed so the separate SELECT after conflict sees a
 -- competing committed reservation. Never update or replace an existing row.
 if current_setting('transaction_isolation')<>'read committed'
 then return jsonb_build_object('status','unavailable');end if;
 insert into private.telegram_authority_delivery_reservations(event_id,challenge_id,delivery_digest)
 values(p_event,p_challenge,p_digest) on conflict do nothing returning event_id into inserted;
 if inserted is not null then outcome:='reserved';
 else
  select * into prior from private.telegram_authority_delivery_reservations where event_id=p_event;
  if not found or prior.challenge_id<>p_challenge or prior.delivery_digest<>p_digest
  then return jsonb_build_object('status','conflict');end if;
  outcome:='existing';
 end if;
 return jsonb_build_object('status',outcome,'eventId',p_event,'challengeId',p_challenge,'deliveryDigest',p_digest);
end;
$fn$;
revoke all on function private.telegram_reserve_authority_delivery(uuid,uuid,text)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
do $guard$
declare t oid:=to_regclass('private.telegram_authority_delivery_reservations');
 f oid:=to_regprocedure('private.telegram_reserve_authority_delivery(uuid,uuid,text)');
begin
 if not exists(select 1 from pg_catalog.pg_class where oid=t and relrowsecurity and relforcerowsecurity)
 or exists(select 1 from pg_catalog.pg_policy where polrelid=t)
 then raise exception 'Authority reservation must remain closed under forced RLS';end if;
 if not exists(select 1 from pg_catalog.pg_proc where oid=f and not prosecdef and provolatile='v' and prorettype='jsonb'::regtype and proconfig @> array['search_path=""'])
 or exists(select 1 from pg_catalog.pg_proc p cross join lateral pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) a where p.oid=f and a.privilege_type='EXECUTE' and a.grantee<>p.proowner)
 then raise exception 'Unsafe authority reservation execution boundary';end if;
 if exists(select 1 from pg_catalog.pg_class c cross join lateral pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) a where c.oid=t and a.grantee<>c.relowner)
 or exists(select 1 from pg_catalog.pg_attribute c cross join lateral pg_catalog.aclexplode(c.attacl) a where c.attrelid=t and c.attnum>0 and not c.attisdropped)
 then raise exception 'Premature authority reservation table capability';end if;
end;
$guard$;
-- A reserved result authorizes one dispatch only after acknowledged durable
-- commit. A lost commit response or existing result never authorizes a write.
-- One reservation per challenge also denies replacement event identifiers.
-- No release, expiry, automatic retry, reset, or participant claims.
-- Separate restricted caller and signed envelope verification remain required.
