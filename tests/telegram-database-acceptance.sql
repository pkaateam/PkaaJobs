-- Run only in an isolated PostgreSQL transaction after Telegram review SQL.
-- No hosted connection, real account fixtures or external delivery.
do $test$
declare t text; r text; i integer; result jsonb;
 event uuid:='00000000-0000-4000-8000-000000000001';
 receipt uuid:='00000000-0000-4000-8000-000000000002';
begin
 foreach t in array array['telegram_account_links','telegram_identity_replays','telegram_webhook_receipts','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts','telegram_ai_quota'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Missing forced RLS: %',t;end if;
  foreach r in array array['anon','authenticated','service_role'] loop
   if has_table_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'Unexpected table privilege';end if;
  end loop;
 end loop;
 if private.telegram_admit_update('user',1) is distinct from true or private.telegram_admit_update('user',1) is distinct from false or private.telegram_admit_update('founder',1) is distinct from true or private.telegram_admit_update('invalid',1) is distinct from false then raise exception 'Webhook admission mismatch';end if;
 for i in 1..100 loop
  if private.telegram_reserve_ai_unit('user') is distinct from true then raise exception 'Early quota rejection';end if;
 end loop;
 if private.telegram_reserve_ai_unit('user') is distinct from false then raise exception 'User quota overflow';end if;
 for i in 1..20 loop
  if private.telegram_reserve_ai_unit('founder') is distinct from true then raise exception 'Early founder quota rejection';end if;
 end loop;
 if private.telegram_reserve_ai_unit('founder') is distinct from false then raise exception 'Founder quota overflow';end if;
 insert into private.telegram_notification_queue(event_id,bot_role,kind) values(event,'founder','ci_result');
 insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id) values(receipt,'founder',event);
 if private.telegram_complete_delivery('user',receipt,'delivered') is distinct from false then raise exception 'Cross-role completion';end if;
 if private.telegram_complete_delivery('founder',receipt,'uncertain') is distinct from true then raise exception 'Receipt completion failed';end if;
 if private.telegram_complete_delivery('founder',receipt,'delivered') is distinct from false then raise exception 'Terminal receipt reopened';end if;
 insert into private.telegram_identity_replays values(repeat('a',64),statement_timestamp()-interval '25 hours'),(repeat('b',64),statement_timestamp()+interval '5 minutes');
 insert into private.telegram_ai_quota values('user',(statement_timestamp() at time zone 'UTC')::date-31,1);
 result:=private.telegram_cleanup_expired(1);
 if result is distinct from '{"expiredReplaysDeleted":1,"expiredQuotaDaysDeleted":1}'::jsonb then raise exception 'Cleanup result mismatch';end if;
 if not exists(select 1 from private.telegram_identity_replays where replay_key=repeat('b',64)) or not exists(select 1 from private.telegram_delivery_receipts where receipt_id=receipt and outcome='uncertain') then raise exception 'Protected record removed';end if;
end;
$test$;
-- No account/session or concurrent transaction acceptance claimed by this suite.
