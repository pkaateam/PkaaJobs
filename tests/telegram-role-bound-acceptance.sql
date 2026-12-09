-- Disposable SQL acceptance only. Requires role-bound admission proposal.
-- Run as local postgres inside transaction; all objects and grants roll back.
do $guard$
declare r text; f text; t text;
begin
 -- Verify the actual catalog flags, not merely denial by missing grants.
 foreach t in array array['telegram_webhook_receipts','telegram_ai_quota','telegram_account_links','telegram_notification_queue','telegram_delivery_receipts','telegram_notification_preferences','telegram_identity_replays'] loop
  if not exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relname=t and c.relrowsecurity and c.relforcerowsecurity) then raise exception 'Forced RLS missing: %',t; end if;
 end loop;
 foreach r in array array['pkaa_tg_user_admission_owner','pkaa_tg_user_quota_owner','pkaa_tg_founder_admission_owner','pkaa_tg_founder_quota_owner'] loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)) then raise exception 'Unsafe wrapper owner: %',r; end if;
  if pg_catalog.has_schema_privilege(r,'private','CREATE') then raise exception 'Temporary owner CREATE privilege retained: %',r; end if;
 end loop;
 foreach r in array array['anon','authenticated','service_role','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_account','pkaa_telegram_user_notice','pkaa_telegram_founder_notice'] loop
  foreach t in array array['telegram_webhook_receipts','telegram_ai_quota','telegram_account_links','telegram_notification_queue','telegram_delivery_receipts','telegram_notification_preferences','telegram_identity_replays'] loop
   if has_table_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'Unexpected caller table access: % %',r,t; end if;
  end loop;
  foreach f in array array['telegram_admit_update(text,bigint)','telegram_reserve_ai_unit(text)','telegram_complete_delivery(text,uuid,text)'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') then raise exception 'Generic execution exposed';end if;
  end loop;
  foreach f in array array['telegram_user_admit_update(bigint)','telegram_founder_admit_update(bigint)','telegram_user_reserve_ai()','telegram_founder_reserve_ai()'] loop
   if has_function_privilege(r,'private.'||f,'EXECUTE') is distinct from ((r='pkaa_telegram_user_bot' and f='telegram_user_admit_update(bigint)') or (r='pkaa_telegram_founder_bot' and f='telegram_founder_admit_update(bigint)') or (r='pkaa_telegram_user_ai' and f='telegram_user_reserve_ai()') or (r='pkaa_telegram_founder_ai' and f='telegram_founder_reserve_ai()')) then raise exception 'Wrapper privilege mismatch: % %',r,f;end if;
  end loop;
 end loop;
end;
$guard$;

-- Confirm ownership and privilege boundaries BEFORE temporary fixture SET grants.
do $ownership_guard$
declare item record; r text; t text;
 owners text[]:=array['pkaa_tg_user_admission_owner','pkaa_tg_user_quota_owner','pkaa_tg_founder_admission_owner','pkaa_tg_founder_quota_owner'];
 callers text[]:=array['pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_account','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','anon','authenticated','service_role'];
begin
 for item in select * from (values
 ('telegram_user_admit_update(bigint)','pkaa_tg_user_admission_owner'),
 ('telegram_founder_admit_update(bigint)','pkaa_tg_founder_admission_owner'),
 ('telegram_user_reserve_ai()','pkaa_tg_user_quota_owner'),
 ('telegram_founder_reserve_ai()','pkaa_tg_founder_quota_owner')) as v(signature,owner_name)
 loop
  if not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_roles o on o.oid=p.proowner where p.oid=to_regprocedure('private.'||item.signature) and p.prosecdef and o.rolname=item.owner_name and p.proconfig @> array['search_path=""']) then
   raise exception 'Unexpected Telegram wrapper owner or configuration: %',item.signature;
  end if;
 end loop;
 foreach r in array owners loop
  if not exists(select 1 from pg_catalog.pg_roles where rolname=r and not(rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)) then raise exception 'Unsafe owner attributes: %',r;end if;
  if has_schema_privilege(r,'private','CREATE') then raise exception 'Owner CREATE not revoked: %',r;end if;
  if pg_has_role(current_user,r,'SET') and not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) then raise exception 'Installer SET not revoked: %',r;end if;
  foreach t in array callers loop
   if pg_has_role(t,r,'MEMBER') or pg_has_role(r,t,'MEMBER') then raise exception 'Unexpected caller-owner membership: % %',t,r;end if;
  end loop;
  foreach t in array owners loop
   if r<>t and pg_has_role(r,t,'MEMBER') then raise exception 'Unexpected owner membership: % %',r,t;end if;
  end loop;
 end loop;
 foreach t in array array['telegram_webhook_receipts','telegram_ai_quota'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Forced RLS missing: %',t;end if;
 end loop;
end;
$ownership_guard$;

-- Disposable test driver only: explicitly permit SET without inherited privileges.
grant pkaa_telegram_user_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_bot,pkaa_telegram_founder_ai,pkaa_tg_user_admission_owner,pkaa_tg_founder_admission_owner to current_user with set true, inherit false;
set local role pkaa_telegram_user_bot;
do $test$
begin
 if private.telegram_user_admit_update(700) is distinct from true then raise exception 'Valid admission rejected';end if;
 if private.telegram_user_admit_update(700) is distinct from false then raise exception 'Duplicate admitted';end if;
 begin perform private.telegram_founder_admit_update(701);raise exception 'Cross bot admitted';exception when insufficient_privilege then null;end;
 begin perform 1 from private.telegram_webhook_receipts;raise exception 'Direct read admitted';exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
set local role pkaa_telegram_user_ai;
do $test$
begin
 for i in 1..100 loop
  if private.telegram_user_reserve_ai() is distinct from true then raise exception 'Early quota rejection';end if;
 end loop;
 if private.telegram_user_reserve_ai() is distinct from false then raise exception 'Quota exceeded';end if;
 begin perform private.telegram_founder_reserve_ai();raise exception 'Cross quota admitted';exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
set local role pkaa_tg_user_admission_owner;
do $test$
begin
 if exists(select 1 from private.telegram_webhook_receipts where bot_role='founder') then raise exception 'Cross role visibility';end if;
 begin perform private.telegram_admit_update('founder',702);raise exception 'RLS insert admitted';exception when insufficient_privilege then null;end;
end;
$test$;
reset role;

set local role pkaa_telegram_founder_bot;
do $test$
begin
 if private.telegram_founder_admit_update(700) is distinct from true then raise exception 'Valid admission rejected';end if;
 if private.telegram_founder_admit_update(700) is distinct from false then raise exception 'Duplicate admitted';end if;
 begin perform private.telegram_user_admit_update(701);raise exception 'Cross bot admitted';exception when insufficient_privilege then null;end;
 begin perform 1 from private.telegram_webhook_receipts;raise exception 'Direct read admitted';exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
set local role pkaa_telegram_founder_ai;
do $test$
begin
 for i in 1..20 loop
  if private.telegram_founder_reserve_ai() is distinct from true then raise exception 'Early quota rejection';end if;
 end loop;
 if private.telegram_founder_reserve_ai() is distinct from false then raise exception 'Quota exceeded';end if;
 begin perform private.telegram_user_reserve_ai();raise exception 'Cross quota admitted';exception when insufficient_privilege then null;end;
end;
$test$;
reset role;
set local role pkaa_tg_founder_admission_owner;
do $test$
begin
 if exists(select 1 from private.telegram_webhook_receipts where bot_role='user') then raise exception 'Cross role visibility';end if;
 begin perform private.telegram_admit_update('user',702);raise exception 'RLS insert admitted';exception when insufficient_privilege then null;end;
end;
$test$;
reset role;

do $test$
begin
 if (select count(*) from private.telegram_webhook_receipts where update_id=700)<>2 then raise exception 'Receipt separation failed';end if;
 if (select count(*) from private.telegram_ai_quota where (bot_role='user' and consumed=100) or (bot_role='founder' and consumed=20))<>2 then raise exception 'Quota separation failed';end if;
end;
$test$;

-- Confirm wrapper ownership, owner restrictions and forced-RLS remain intact
-- after installing the narrow EXECUTE grants. No cross-role membership.
do $owners$
declare f text; o text; r text; t text; actual_owner text; is_definer boolean;
begin
 for f,o in select * from (values
  ('telegram_user_admit_update(bigint)','pkaa_tg_user_admission_owner'),
  ('telegram_user_reserve_ai()','pkaa_tg_user_quota_owner'),
  ('telegram_founder_admit_update(bigint)','pkaa_tg_founder_admission_owner'),
  ('telegram_founder_reserve_ai()','pkaa_tg_founder_quota_owner')
 ) as pairs(fn,owner_role) loop
  select pg_get_userbyid(p.proowner),p.prosecdef into actual_owner,is_definer
   from pg_proc p where p.oid=to_regprocedure('private.'||f);
  if actual_owner is distinct from o or is_definer is distinct from true then raise exception 'Wrapper ownership mismatch: %',f;end if;
  if not exists(select 1 from pg_roles where rolname=o and not (rolcanlogin or rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication or rolinherit)) then raise exception 'Unsafe wrapper owner: %',o;end if;
  if has_schema_privilege(o,'private','CREATE') then raise exception 'Temporary schema CREATE retained: %',o;end if;
  foreach r in array array['anon','authenticated','service_role','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_account','pkaa_telegram_user_notice','pkaa_telegram_founder_notice'] loop
   if pg_has_role(r,o,'MEMBER') or pg_has_role(o,r,'MEMBER') then raise exception 'Unexpected wrapper owner membership: % / %',r,o;end if;
  end loop;
 end loop;
 foreach t in array array['telegram_webhook_receipts','telegram_ai_quota'] loop
  if not exists(select 1 from pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Forced RLS missing: %',t;end if;
 end loop;
end;
$owners$;

-- Restore installer-only role boundary before the outer fixture rollback.
revoke set option for pkaa_telegram_user_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_bot,pkaa_telegram_founder_ai,pkaa_tg_user_admission_owner,pkaa_tg_founder_admission_owner from current_user;
