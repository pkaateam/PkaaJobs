-- REVIEW ONLY. Apply after telegram-persistence.sql and telegram-atomic-admission.sql.
-- No runtime grants, live dispatch, scheduler or hosted migration.
-- Trusted internal executor must verify source ownership before queue insertion.
-- Source-event authorization and account-access checks remain release prerequisites.
create function private.telegram_claim_user_notification(p_event_id uuid)
returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare recipient uuid; chat bigint; lang text; category text; receipt uuid; reserved uuid;
begin
 if p_event_id is null then return jsonb_build_object('status','skipped');end if;
 select q.user_id into recipient from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event_id;
 if not found then return jsonb_build_object('status','skipped');end if;
 -- Match account transaction lock order: actor, link, preference, queue, receipt.
 perform 1 from auth.users u where u.id=recipient and not u.is_anonymous
 and (u.banned_until is null or u.banned_until<=pg_catalog.clock_timestamp()) for update;
 if not found then return jsonb_build_object('status','skipped');end if;
 select l.telegram_user_id,p.locale into chat,lang
 from private.telegram_account_links l join private.telegram_notification_preferences p on p.user_id=l.user_id
 where l.user_id=recipient and p.enabled for update of l,p;
 if not found then return jsonb_build_object('status','skipped');end if;
 select q.kind into category from private.telegram_notification_queue q
 where q.bot_role='user' and q.event_id=p_event_id and q.user_id=recipient
 and q.created_at between statement_timestamp()-interval '24 hours' and statement_timestamp() for update;
 if not found then return jsonb_build_object('status','skipped');end if;
 -- A missing or ambiguous Foundation role is not notification authorization.
 if (select count(*) from public.user_roles r where r.user_id=recipient)<>1
 or not exists(select 1 from public.user_roles r where r.user_id=recipient and r.role::text=case
  when category in ('recruitment_status','candidate_submission') then 'candidate'
  when category in ('recruitment_submission','vacancy_review','vacancy_expiry') then 'employer'
 end) then
 return jsonb_build_object('status','skipped');end if;
 receipt:=pg_catalog.gen_random_uuid();
 insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id)
 values(receipt,'user',p_event_id) on conflict(bot_role,event_id) do nothing returning receipt_id into reserved;
 if reserved is null then return jsonb_build_object('status','skipped');end if;
 return jsonb_build_object('status','claimed','receiptId',reserved,'eventId',p_event_id,'role','user','authorized',true,'chatId',chat,'kind',category,'locale',lang);
end;
$fn$;
-- Founder chat identity must be bound by trusted server configuration, not a public request.
create function private.telegram_claim_founder_notification(p_event_id uuid,p_founder_chat bigint)
returns jsonb language plpgsql security invoker set search_path=''
as $fn$
declare category text; reserved uuid;
begin
 if p_event_id is null or p_founder_chat is null or p_founder_chat not between 1 and 9007199254740991 then return jsonb_build_object('status','skipped');end if;
 select q.kind into category from private.telegram_notification_queue q
 where q.bot_role='founder' and q.event_id=p_event_id and q.user_id is null
 and q.created_at between statement_timestamp()-interval '24 hours' and statement_timestamp() for update;
 if not found then return jsonb_build_object('status','skipped');end if;
 insert into private.telegram_delivery_receipts(receipt_id,bot_role,event_id)
 values(pg_catalog.gen_random_uuid(),'founder',p_event_id)
 on conflict(bot_role,event_id) do nothing returning receipt_id into reserved;
 if reserved is null then return jsonb_build_object('status','skipped');end if;
 return jsonb_build_object('status','claimed','receiptId',reserved,'eventId',p_event_id,'role','founder','authorized',true,'chatId',p_founder_chat,'kind',category,'locale','en');
end;
$fn$;
revoke all on function private.telegram_claim_user_notification(uuid),private.telegram_claim_founder_notification(uuid,bigint)
 from public,anon,authenticated,service_role,pkaa_communication_participant,pkaa_communication_moderator;
-- Reservation must commit before transport. A claim is NOT delivery confirmation.
-- Revocation after commit may race with external delivery; a separately reviewed
-- dispatch/revocation protocol and fresh account-access checks are mandatory.
-- Never retry a claimed or uncertain receipt automatically. No grants yet.
-- The 24-hour eligibility window is provisional; retention is not implemented.
