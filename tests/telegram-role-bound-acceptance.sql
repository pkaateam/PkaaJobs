-- Disposable SQL acceptance only. Requires role-bound admission proposal.
-- Run as local postgres inside transaction; all objects and grants roll back.
do $guard$
declare r text; f text; t text;
begin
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

-- Restore installer-only role boundary before the outer fixture rollback.
revoke set option for pkaa_telegram_user_bot,pkaa_telegram_user_ai,pkaa_telegram_founder_bot,pkaa_telegram_founder_ai,pkaa_tg_user_admission_owner,pkaa_tg_founder_admission_owner from current_user;
