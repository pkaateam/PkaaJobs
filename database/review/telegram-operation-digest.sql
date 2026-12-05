-- REVIEW ONLY. No grants, proof issuance or account mutation.
-- Matches server/proposals/telegram-operation-digest.mjs v1.
create function private.telegram_operation_digest(
 p_user_id uuid,p_session_id uuid,p_role text,p_operation text,
 p_telegram_id bigint default null,p_replay_key text default null,p_auth_date bigint default null,
 p_enabled boolean default null,p_locale text default null
) returns text language plpgsql immutable security invoker set search_path=''
as $fn$
declare fields text[];
begin
 if p_user_id is null or p_session_id is null or p_role is null or p_role not in ('candidate','employer') or p_operation is null then
  raise exception 'Invalid account operation scope' using errcode='22023';
 end if;
 fields:=array['pkaajobs.telegram.account.v1',p_user_id::text,p_session_id::text,p_role,p_operation];
 case p_operation
 when 'link' then
  if p_telegram_id is null or p_telegram_id not between 1 and 9007199254740991
   or p_replay_key is null or p_replay_key !~ '^[0-9a-f]{64}$'
   or p_auth_date is null or p_auth_date not between 0 and 999999999999
   or p_enabled is not null or p_locale is not null then
   raise exception 'Invalid account association arguments' using errcode='22023';
  end if;
  fields:=fields||array[p_telegram_id::text,p_replay_key,p_auth_date::text];
 when 'unlink' then
  if p_telegram_id is not null or p_replay_key is not null or p_auth_date is not null or p_enabled is not null or p_locale is not null then
   raise exception 'Unexpected unlink arguments' using errcode='22023';
  end if;
 when 'preferences' then
  if p_telegram_id is not null or p_replay_key is not null or p_auth_date is not null
   or p_enabled is null or p_locale is null or p_locale not in ('en','km','zh') then
   raise exception 'Invalid preference arguments' using errcode='22023';
  end if;
  fields:=fields||array[case when p_enabled then 'true' else 'false' end,p_locale];
 else
  raise exception 'Invalid account operation' using errcode='22023';
 end case;
 return pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.array_to_string(fields,pg_catalog.chr(10)),'UTF8')),'hex');
end;
$fn$;
revoke all on function private.telegram_operation_digest(uuid,uuid,text,text,bigint,text,bigint,boolean,text) from public,anon,authenticated,service_role;
-- Future account wrappers must bind p_user_id to auth.uid() and use actual
-- transaction arguments. A digest alone proves neither consent nor identity.
