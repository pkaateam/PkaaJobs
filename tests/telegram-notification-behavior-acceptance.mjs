// Disposable behavioral acceptance for the two notification capabilities.
// Run after both capability catalogs, only inside a guarded rolled-back local
// database transaction. Synthetic queue rows do not establish source provenance.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramNotificationBehaviorSql({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const user=id(951),founder=id(952),disabled=id(953),expired=id(954),suspended=id(955),shared=id(956),ur=id(957),fr=id(958);
 return `
 CREATE ROLE pkaa_fixture_tg_user_notice NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 CREATE ROLE pkaa_fixture_tg_founder_notice NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
 GRANT pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 GRANT USAGE ON SCHEMA private TO pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice;
 -- Wrapper ownership has already been transferred and installer SET paths
 -- revoked by the catalog. Use only temporary non-inheriting fixture owner
 -- membership to issue these test-only grants as the actual function owners.
 -- A non-owner GRANT may otherwise silently grant nothing.
 GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_user_notice_owner;
 GRANT EXECUTE ON FUNCTION private.telegram_user_notice_claim(uuid),private.telegram_user_notice_complete(uuid,text) TO pkaa_fixture_tg_user_notice;
 RESET ROLE;
 SET LOCAL ROLE pkaa_tg_founder_notice_owner;
 GRANT EXECUTE ON FUNCTION private.telegram_founder_notice_claim(uuid,bigint),private.telegram_founder_notice_complete(uuid,text) TO pkaa_fixture_tg_founder_notice;
 RESET ROLE;
 REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner FROM CURRENT_USER;
 DO $fixture_notice_grants$ BEGIN
 IF NOT has_schema_privilege('pkaa_fixture_tg_user_notice','private','USAGE') OR NOT has_schema_privilege('pkaa_fixture_tg_founder_notice','private','USAGE')
 OR NOT has_function_privilege('pkaa_fixture_tg_user_notice','private.telegram_user_notice_claim(uuid)','EXECUTE')
 OR NOT has_function_privilege('pkaa_fixture_tg_user_notice','private.telegram_user_notice_complete(uuid,text)','EXECUTE')
 OR NOT has_function_privilege('pkaa_fixture_tg_founder_notice','private.telegram_founder_notice_claim(uuid,bigint)','EXECUTE')
 OR NOT has_function_privilege('pkaa_fixture_tg_founder_notice','private.telegram_founder_notice_complete(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Disposable notice caller grant ineffective' USING ERRCODE='42501'; END IF;
 IF pg_has_role('pkaa_fixture_tg_user_notice','pkaa_tg_user_notice_owner','MEMBER') OR pg_has_role('pkaa_fixture_tg_founder_notice','pkaa_tg_founder_notice_owner','MEMBER') THEN RAISE EXCEPTION 'Disposable notice caller owner membership exposed'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND (pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') OR pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) THEN RAISE EXCEPTION 'Disposable notice installer SET path retained'; END IF;
 END $fixture_notice_grants$;
 INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('${candidate.sub}',951),('${employer.sub}',952);
 INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('${candidate.sub}',true,'km'),('${employer.sub}',false,'en');
 INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at) VALUES
 (${user},'user','${candidate.sub}','recruitment_status',clock_timestamp()),
 (${founder},'founder',null,'ci_result',clock_timestamp()),
 (${disabled},'user','${employer.sub}','vacancy_review',clock_timestamp()),
 (${expired},'user','${candidate.sub}','recruitment_status',clock_timestamp()-interval '25 hours'),
 (${suspended},'user','${candidate.sub}','recruitment_status',clock_timestamp()),
 (${shared},'user','${candidate.sub}','recruitment_status',clock_timestamp()),
 (${shared},'founder',null,'daily_report',clock_timestamp());
 -- Preseed claimed receipts only to test cross-role terminal transitions.
 INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES(${ur},'user',${shared}),(${fr},'founder',${shared});
 SET LOCAL ROLE pkaa_fixture_tg_user_notice;
 DO $user_notice$ DECLARE result jsonb; receipt uuid;
 BEGIN
 IF current_user<>'pkaa_fixture_tg_user_notice' THEN RAISE EXCEPTION 'Wrong user notice fixture role';END IF;
 IF has_function_privilege(current_user,'private.telegram_founder_notice_claim(uuid,bigint)','EXECUTE') OR has_function_privilege(current_user,'private.telegram_complete_delivery(text,uuid,text)','EXECUTE') OR has_any_column_privilege(current_user,'private.telegram_account_links','SELECT,INSERT,UPDATE') THEN RAISE EXCEPTION 'User notice caller bypass exposed';END IF;
 IF private.telegram_user_notice_claim(${founder})->>'status' IS DISTINCT FROM 'skipped' OR private.telegram_user_notice_claim(${disabled})->>'status' IS DISTINCT FROM 'skipped' OR private.telegram_user_notice_claim(${expired})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Unauthorized user notification claimed';END IF;
 result:=private.telegram_user_notice_claim(${user});
 IF result->>'status' IS DISTINCT FROM 'claimed' OR result->>'role' IS DISTINCT FROM 'user' OR result->>'chatId' IS DISTINCT FROM '951' OR result->>'locale' IS DISTINCT FROM 'km' OR result->>'kind' IS DISTINCT FROM 'recruitment_status' OR result->>'eventId' IS DISTINCT FROM ${user}::text OR result->'authorized' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'User claim mismatch';END IF;
 receipt:=(result->>'receiptId')::uuid;
 IF receipt IS NULL OR private.telegram_user_notice_claim(${user})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Duplicate user reservation';END IF;
 IF private.telegram_user_notice_complete(${fr},'delivered') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Cross-bot receipt completion';END IF;
 IF private.telegram_user_notice_complete(receipt,'uncertain') IS DISTINCT FROM true OR private.telegram_user_notice_complete(receipt,'delivered') IS DISTINCT FROM false THEN RAISE EXCEPTION 'User terminal receipt transition mismatch';END IF;
 IF private.telegram_user_notice_claim(${user})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Uncertain user receipt reopened';END IF;
 END $user_notice$;
 RESET ROLE;
 SET LOCAL ROLE pkaa_fixture_tg_founder_notice;
 DO $founder_notice$ DECLARE result jsonb; receipt uuid;
 BEGIN
 IF current_user<>'pkaa_fixture_tg_founder_notice' THEN RAISE EXCEPTION 'Wrong founder notice fixture role';END IF;
 IF has_function_privilege(current_user,'private.telegram_user_notice_claim(uuid)','EXECUTE') OR has_function_privilege(current_user,'private.telegram_lock_notice_recipient(uuid)','EXECUTE') OR has_any_column_privilege(current_user,'private.telegram_account_links','SELECT,INSERT,UPDATE') THEN RAISE EXCEPTION 'Founder notice caller bypass exposed';END IF;
 IF private.telegram_founder_notice_claim(${user},999)->>'status' IS DISTINCT FROM 'skipped' OR private.telegram_founder_notice_claim(${founder},0)->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Unauthorized founder notification claimed';END IF;
 result:=private.telegram_founder_notice_claim(${founder},999);
 IF result->>'status' IS DISTINCT FROM 'claimed' OR result->>'role' IS DISTINCT FROM 'founder' OR result->>'chatId' IS DISTINCT FROM '999' OR result->>'kind' IS DISTINCT FROM 'ci_result' OR result->>'eventId' IS DISTINCT FROM ${founder}::text OR result->'authorized' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Founder claim mismatch';END IF;
 receipt:=(result->>'receiptId')::uuid;
 IF receipt IS NULL OR private.telegram_founder_notice_claim(${founder},999)->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Duplicate founder reservation';END IF;
 IF private.telegram_founder_notice_complete(${ur},'delivered') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Cross-bot founder receipt completion';END IF;
 IF private.telegram_founder_notice_complete(receipt,'delivered') IS DISTINCT FROM true OR private.telegram_founder_notice_complete(receipt,'not_sent') IS DISTINCT FROM false THEN RAISE EXCEPTION 'Founder terminal receipt transition mismatch';END IF;
 END $founder_notice$;
 RESET ROLE;
 -- Synthetic candidate only; rollback restores the existing fixture state.
 INSERT INTO private.account_access_state(user_id,suspended) VALUES('${candidate.sub}',true) ON CONFLICT(user_id) DO UPDATE SET suspended=true;
 SET LOCAL ROLE pkaa_fixture_tg_user_notice;
 DO $suspended$ BEGIN
 IF private.telegram_user_notice_claim(${suspended})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Suspended account notification claimed';END IF;
 END $suspended$;
 RESET ROLE;
 DO $final$ BEGIN
 IF (SELECT count(*) FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${user} AND outcome='uncertain')<>1 OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE bot_role='founder' AND event_id=${founder} AND outcome='delivered')<>1 OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE event_id=${shared} AND outcome='claimed')<>2 OR EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE event_id IN (${disabled},${expired},${suspended})) THEN RAISE EXCEPTION 'Notification final state mismatch';END IF;
 END $final$;
 GRANT pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
 SET LOCAL ROLE pkaa_tg_user_notice_owner;
 REVOKE EXECUTE ON FUNCTION private.telegram_user_notice_claim(uuid),private.telegram_user_notice_complete(uuid,text) FROM pkaa_fixture_tg_user_notice;
 RESET ROLE;
 SET LOCAL ROLE pkaa_tg_founder_notice_owner;
 REVOKE EXECUTE ON FUNCTION private.telegram_founder_notice_claim(uuid,bigint),private.telegram_founder_notice_complete(uuid,text) FROM pkaa_fixture_tg_founder_notice;
 RESET ROLE;
 REVOKE pkaa_tg_user_notice_owner,pkaa_tg_founder_notice_owner FROM CURRENT_USER;
 REVOKE USAGE ON SCHEMA private FROM pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice;
 REVOKE pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice FROM CURRENT_USER;
 DO $fixture_notice_cleanup$ BEGIN
 IF has_schema_privilege('pkaa_fixture_tg_user_notice','private','USAGE') OR has_schema_privilege('pkaa_fixture_tg_founder_notice','private','USAGE')
 OR has_function_privilege('pkaa_fixture_tg_user_notice','private.telegram_user_notice_claim(uuid)','EXECUTE')
 OR has_function_privilege('pkaa_fixture_tg_user_notice','private.telegram_user_notice_complete(uuid,text)','EXECUTE')
 OR has_function_privilege('pkaa_fixture_tg_founder_notice','private.telegram_founder_notice_claim(uuid,bigint)','EXECUTE')
 OR has_function_privilege('pkaa_fixture_tg_founder_notice','private.telegram_founder_notice_complete(uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Disposable notice caller privilege retained'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND (pg_has_role(current_user,'pkaa_fixture_tg_user_notice','SET') OR pg_has_role(current_user,'pkaa_fixture_tg_founder_notice','SET') OR pg_has_role(current_user,'pkaa_tg_user_notice_owner','SET') OR pg_has_role(current_user,'pkaa_tg_founder_notice_owner','SET')) THEN RAISE EXCEPTION 'Disposable notice installer SET path retained after cleanup'; END IF;
 END $fixture_notice_cleanup$;
 DROP ROLE pkaa_fixture_tg_user_notice,pkaa_fixture_tg_founder_notice;
 `;
}
// No network delivery. Founder chat ID is synthetic; configuration binding,
// source authorization and concurrent revocation remain separate gates.
