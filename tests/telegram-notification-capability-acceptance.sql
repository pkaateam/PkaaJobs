-- Disposable catalog acceptance only, after both notification capabilities.
-- No grants or live execution. Behavioral and concurrency tests are independent.
do $notice_guard$
declare b text; o text; opposite text; r text; f text; t text; p oid;
 callers text[]:=array['anon','authenticated','service_role','pkaa_telegram_account','pkaa_telegram_user_bot','pkaa_telegram_founder_bot','pkaa_telegram_user_ai','pkaa_telegram_founder_ai','pkaa_telegram_user_notice','pkaa_telegram_founder_notice','pkaa_communication_participant','pkaa_communication_moderator'];
 routines text[]:=array['telegram_user_notice_claim(uuid)','telegram_user_notice_complete(uuid,text)','telegram_founder_notice_claim(uuid,bigint)','telegram_founder_notice_complete(uuid,text)','telegram_lock_notice_recipient(uuid)','telegram_claim_user_notification(uuid)','telegram_claim_founder_notification(uuid,bigint)','telegram_complete_delivery(text,uuid,text)'];
begin
 foreach b in array array['user','founder'] loop
  o:='pkaa_tg_'||b||'_notice_owner';
  opposite:='pkaa_tg_'||case when b='user' then 'founder' else 'user' end||'_notice_owner';
  if not exists(select 1 from pg_catalog.pg_roles where rolname=o and not(rolcanlogin or rolinherit or rolsuper or rolbypassrls or rolcreatedb or rolcreaterole or rolreplication)) then raise exception 'Unsafe notice owner: %',b;end if;
  if has_schema_privilege(o,'private','CREATE') or pg_has_role(o,opposite,'MEMBER') then raise exception 'Unsafe notice owner isolation: %',b;end if;
  if not exists(select 1 from pg_catalog.pg_roles where rolname=current_user and rolsuper) and pg_has_role(current_user,o,'SET') then raise exception 'Installer notice SET path retained';end if;
  foreach f in array array['telegram_'||b||'_notice_claim('||case when b='user' then 'uuid' else 'uuid,bigint' end||')','telegram_'||b||'_notice_complete(uuid,text)'] loop
   p:=to_regprocedure('private.'||f);
   if p is null or not exists(select 1 from pg_catalog.pg_proc x join pg_catalog.pg_roles y on y.oid=x.proowner where x.oid=p and y.rolname=o and x.prosecdef and x.proconfig @> array['search_path=""']) then raise exception 'Notice wrapper configuration mismatch: %',f;end if;
   if has_function_privilege(opposite,p,'EXECUTE') then raise exception 'Cross-bot wrapper execution exposed';end if;
  end loop;
  if has_any_column_privilege(o,'auth.users','SELECT,INSERT,UPDATE') or has_any_column_privilege(o,'public.user_roles','SELECT,INSERT,UPDATE') or has_any_column_privilege(o,'private.account_access_state','SELECT,INSERT,UPDATE') then raise exception 'Notice owner has direct Foundation access';end if;
  if has_table_privilege(o,'private.telegram_notification_queue','INSERT,DELETE,TRUNCATE') or has_any_column_privilege(o,'private.telegram_notification_queue','INSERT') or has_column_privilege(o,'private.telegram_notification_queue','user_id','UPDATE') or has_column_privilege(o,'private.telegram_notification_queue','bot_role','UPDATE') or has_column_privilege(o,'private.telegram_notification_queue','kind','UPDATE') then raise exception 'Queue mutation capability exposed';end if;
  if has_table_privilege(o,'private.telegram_delivery_receipts','DELETE,TRUNCATE') or has_column_privilege(o,'private.telegram_delivery_receipts','bot_role','UPDATE') or has_column_privilege(o,'private.telegram_delivery_receipts','event_id','UPDATE') or has_column_privilege(o,'private.telegram_delivery_receipts','receipt_id','UPDATE') then raise exception 'Receipt identity mutation exposed';end if;
  foreach r in array callers loop
   if pg_has_role(r,o,'MEMBER') or pg_has_role(o,r,'MEMBER') then raise exception 'Notice owner membership exposed: %',r;end if;
  end loop;
 end loop;
 foreach f in array routines loop
  p:=to_regprocedure('private.'||f);
  if p is null then raise exception 'Missing notice routine: %',f;end if;
  if exists(select 1 from pg_catalog.pg_proc x cross join lateral aclexplode(coalesce(x.proacl,acldefault('f',x.proowner))) a where x.oid=p and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'Public notice routine exposed: %',f;end if;
  foreach r in array callers loop
   if has_function_privilege(r,p,'EXECUTE') then raise exception 'Premature notice execution grant: % %',r,f;end if;
  end loop;
 end loop;
 if has_function_privilege('pkaa_tg_founder_notice_owner','private.telegram_lock_notice_recipient(uuid)','EXECUTE') or has_function_privilege('pkaa_tg_founder_notice_owner','private.telegram_claim_user_notification(uuid)','EXECUTE') or has_function_privilege('pkaa_tg_user_notice_owner','private.telegram_claim_founder_notification(uuid,bigint)','EXECUTE') then raise exception 'Cross-bot helper exposed';end if;
 foreach t in array array['telegram_account_links','telegram_notification_preferences','telegram_notification_queue','telegram_delivery_receipts'] loop
  if not exists(select 1 from pg_catalog.pg_class where oid=to_regclass('private.'||t) and relrowsecurity and relforcerowsecurity) then raise exception 'Notice forced RLS missing: %',t;end if;
  foreach r in array callers loop
   if has_table_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') or has_any_column_privilege(r,'private.'||t,'SELECT,INSERT,UPDATE,REFERENCES') then raise exception 'Direct notice data access exposed: % %',r,t;end if;
  end loop;
 end loop;
 if has_any_column_privilege('pkaa_tg_founder_notice_owner','private.telegram_account_links','SELECT,INSERT,UPDATE') or has_any_column_privilege('pkaa_tg_founder_notice_owner','private.telegram_notification_preferences','SELECT,INSERT,UPDATE') then raise exception 'Founder notification owner can access user association data';end if;
end;
$notice_guard$;
-- Catalog checks do not prove row isolation, recipient helper safety,
-- lock compatibility, source-event authorization or actual transport safety.
-- The user owner currently has broad link visibility within its private
-- execution context: reduce this before activation and test the result.
