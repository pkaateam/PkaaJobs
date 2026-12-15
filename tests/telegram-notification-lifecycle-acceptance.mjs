// Run only inside the guarded disposable transaction after the complete
// notification lifecycle DDL, independently of the earlier claim-only tests.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramNotificationLifecycleSql({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const roles=['user','founder'];
 const routine=b=>['telegram_'+b+'_notice_authorize(uuid,uuid,bigint,text,text'+(b==='founder'?',bigint':'')+')','telegram_'+b+'_notice_deny(uuid,uuid)','telegram_'+b+'_notice_complete(uuid,text)',...(b==='user'?['telegram_user_notice_claim(uuid)']:[])].map(n=>'private.'+n).join(',');
 const caller=b=>'pkaa_fixture_tg_'+b+'_life';
 const owner=b=>'pkaa_tg_'+b+'_notice_owner';
 const setup=roles.map(b=>"CREATE ROLE "+caller(b)+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT "+caller(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO "+caller(b)+"; GRANT "+owner(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner(b)+"; GRANT EXECUTE ON FUNCTION "+routine(b)+" TO "+caller(b)+"; RESET ROLE; REVOKE "+owner(b)+" FROM CURRENT_USER;").join('\n');
 const cleanup=roles.map(b=>"GRANT "+owner(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner(b)+"; REVOKE EXECUTE ON FUNCTION "+routine(b)+" FROM "+caller(b)+"; RESET ROLE; REVOKE "+owner(b)+" FROM CURRENT_USER; REVOKE USAGE ON SCHEMA private FROM "+caller(b)+"; REVOKE "+caller(b)+" FROM CURRENT_USER; DROP ROLE "+caller(b)+";").join('\n');
 // Validate effective grants before executing any lifecycle action. A
 // successful GRANT statement alone does not establish access.
 const catalog=roles.map(b=>{
  const opposite=b==='user'?'founder':'user';
  return `DO $lifecycle_grants$ DECLARE f text; BEGIN
   IF NOT has_schema_privilege('${caller(b)}','private','USAGE') OR pg_has_role('${caller(b)}','${owner(b)}','MEMBER') OR pg_has_role('${caller(b)}','${owner(opposite)}','MEMBER') THEN RAISE EXCEPTION 'Unsafe lifecycle fixture caller';END IF;
   FOREACH f IN ARRAY ARRAY[${routine(b).split(',private.').map((v,i)=>"'"+(i?'private.':'')+v+"'").join(',')}] LOOP
    IF NOT has_function_privilege('${caller(b)}',f,'EXECUTE') THEN RAISE EXCEPTION 'Lifecycle wrapper grant ineffective' USING ERRCODE='42501';END IF;
    IF has_function_privilege('${caller(opposite)}',f,'EXECUTE') OR has_function_privilege('${owner(opposite)}',f,'EXECUTE') THEN RAISE EXCEPTION 'Cross-bot lifecycle wrapper exposed';END IF;
   END LOOP;
   IF has_function_privilege('${caller(b)}','private.telegram_complete_delivery(text,uuid,text)','EXECUTE') OR has_function_privilege('${owner(b)}','private.telegram_complete_delivery(text,uuid,text)','EXECUTE') OR has_any_column_privilege('${caller(b)}','private.telegram_delivery_receipts','SELECT,INSERT,UPDATE') OR has_table_privilege('${caller(b)}','private.telegram_delivery_receipts','DELETE,TRUNCATE') THEN RAISE EXCEPTION 'Lifecycle caller bypass exposed';END IF;
   IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND rolsuper) AND pg_has_role(current_user,'${owner(b)}','SET') THEN RAISE EXCEPTION 'Lifecycle installer SET path retained';END IF;
  END $lifecycle_grants$;`;
 }).join('\n');
 const seed=roles.flatMap((b,i)=>[0,1,2].map(j=>{const e=id(1100+i*10+j),r=id(1200+i*10+j);return "INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+e+",'"+b+"',"+(b==='user'?"'"+candidate.sub+"'":"null")+",'"+(b==='user'?'recruitment_status':'ci_result')+"'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+r+",'"+b+"',"+e+");";})).join('\n');
 const checks=roles.map((b,i)=>{
  const e=id(1100+i*10),r=id(1200+i*10),deniedE=id(1101+i*10),deniedR=id(1201+i*10),other=id(1200+(1-i)*10),otherE=id(1100+(1-i)*10);
  const a=(rr,ee,chat=b==='user'?951:999)=>"private.telegram_"+b+"_notice_authorize("+rr+","+ee+","+chat+",'"+(b==='user'?'recruitment_status':'ci_result')+"','"+(b==='user'?'km':'en')+"'"+(b==='founder'?',999':'')+")";
  const d=(rr,ee)=>"private.telegram_"+b+"_notice_deny("+rr+","+ee+")";
  const c=(rr,out)=>"private.telegram_"+b+"_notice_complete("+rr+",'"+out+"')";
  return `
 SET LOCAL ROLE ${caller(b)};
 DO $lifecycle$ DECLARE result jsonb; BEGIN
 IF current_user<>'${caller(b)}' OR has_function_privilege(current_user,'private.telegram_complete_delivery(text,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Lifecycle caller bypass';END IF;
 IF ${c(r,'delivered')} IS DISTINCT FROM false OR ${c(r,'uncertain')} IS DISTINCT FROM false OR ${c(r,'not_sent')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Unattempted receipt completed';END IF;
 IF ${c(other,'delivered')} IS DISTINCT FROM false OR ${d(other,otherE)}->>'status' IS DISTINCT FROM 'uncertain' THEN RAISE EXCEPTION 'Cross-bot lifecycle mutation';END IF;
 IF ${a(r,e,1)}->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'Substituted recipient authorized';END IF;
 IF ${a(r,deniedE)}->>'status'='authorized' THEN RAISE EXCEPTION 'Substituted event authorized';END IF;
 result:=${a(r,e)};
 IF result->>'status' IS DISTINCT FROM 'authorized' OR result->>'receiptId' IS DISTINCT FROM ${r}::text OR result->>'eventId' IS DISTINCT FROM ${e}::text OR result->>'role' IS DISTINCT FROM '${b}' OR result->'authorized' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Valid lifecycle authorization rejected';END IF;
 IF ${a(r,e)}->>'status' IS DISTINCT FROM 'uncertain' OR ${d(r,e)}->>'status' IS DISTINCT FROM 'uncertain' THEN RAISE EXCEPTION 'Authorized attempt reopened or denied';END IF;
 IF ${c(r,'invalid')} IS DISTINCT FROM false OR private.telegram_${b}_notice_complete(${r},NULL) IS DISTINCT FROM false OR private.telegram_${b}_notice_complete(NULL,'delivered') IS DISTINCT FROM false OR ${c(id(1299),'delivered')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Invalid completion input accepted';END IF;
 IF ${d(r,deniedE)}->>'status' IS DISTINCT FROM 'uncertain' THEN RAISE EXCEPTION 'Mismatched denial mutated receipt';END IF;
 IF ${c(r,'delivered')} IS DISTINCT FROM true OR ${c(r,'uncertain')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Terminal lifecycle mismatch';END IF;
 IF ${d(deniedR,deniedE)}->>'status' IS DISTINCT FROM 'not_sent' OR ${d(deniedR,deniedE)}->>'status' IS DISTINCT FROM 'uncertain' OR ${a(deniedR,deniedE)}->>'status'='authorized' OR ${c(deniedR,'delivered')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Denied attempt reopened';END IF;
 END $lifecycle$;
 RESET ROLE;`;
 }).join('\n');
 return `
 ${setup}
 ${catalog}
 INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('${candidate.sub}',951);
 INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('${candidate.sub}',true,'km');
 ${seed}
 -- The uninterrupted opt-in timestamp must be database-managed. Confirm
 -- locale-only changes and attempts to inject an earlier or later stamp
 -- cannot alter it, even when issued by the synthetic fixture installer.
 DO $consent_stamp_integrity$ DECLARE stamp timestamptz;
 BEGIN
 SELECT consent_since INTO STRICT stamp FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}' AND enabled;
 IF stamp IS NULL OR NOT pg_catalog.isfinite(stamp) THEN RAISE EXCEPTION 'Missing initial consent stamp';END IF;
 IF EXISTS(SELECT 1 FROM private.telegram_notification_queue WHERE bot_role='user' AND user_id='${candidate.sub}' AND created_at<stamp) THEN RAISE EXCEPTION 'Lifecycle seed predates consent';END IF;
 UPDATE private.telegram_notification_preferences SET locale='en',consent_since=stamp-interval '1 day' WHERE user_id='${candidate.sub}';
 IF NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}' AND enabled AND locale='en' AND consent_since=stamp) THEN RAISE EXCEPTION 'Backdated consent or locale renewal accepted';END IF;
 UPDATE private.telegram_notification_preferences SET locale='km',consent_since=stamp+interval '1 day' WHERE user_id='${candidate.sub}';
 IF NOT EXISTS(SELECT 1 FROM private.telegram_notification_preferences WHERE user_id='${candidate.sub}' AND enabled AND locale='km' AND consent_since=stamp) THEN RAISE EXCEPTION 'Future consent stamp accepted';END IF;
 END $consent_stamp_integrity$;
 -- Test the actual database constraint independently of wrapper checks.
 -- An accidental privileged write must not manufacture a transport outcome
 -- for an unattempted receipt. Each failed update rolls back its subtransaction.
 DO $attempt_constraint$ DECLARE violated text; target uuid; final_state text;
 BEGIN
 FOREACH target IN ARRAY ARRAY[${id(1200)},${id(1210)}] LOOP
  FOREACH final_state IN ARRAY ARRAY['delivered','uncertain'] LOOP
   BEGIN
    UPDATE private.telegram_delivery_receipts SET outcome=final_state WHERE receipt_id=target;
    IF NOT FOUND THEN RAISE EXCEPTION 'Attempt constraint fixture missing'; END IF;
    RAISE EXCEPTION 'Unattempted receipt outcome bypassed database constraint';
   EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS violated=CONSTRAINT_NAME;
    IF violated IS DISTINCT FROM 'tg_receipt_attempt_required' THEN RAISE; END IF;
   END;
   IF NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id=target AND outcome='claimed' AND authorized_at IS NULL) THEN RAISE EXCEPTION 'Attempt constraint rollback mismatch';END IF;
  END LOOP;
 END LOOP;
 END $attempt_constraint$;
 ${checks}
 UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE ${caller('user')};
 DO $consent$ BEGIN
 IF private.telegram_user_notice_authorize(${id(1202)},${id(1102)},951,'recruitment_status','km')->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'Revoked consent authorized';END IF;
 END $consent$;
 RESET ROLE;
 -- Re-enabling consent must not authorize the previously queued receipt.
 SELECT pg_catalog.pg_sleep(0.01);
 UPDATE private.telegram_notification_preferences SET enabled=true WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE ${caller('user')};
 DO $renewed_consent$ BEGIN
 IF private.telegram_user_notice_authorize(${id(1202)},${id(1102)},951,'recruitment_status','km')->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'Renewed consent authorized old event';END IF;
 END $renewed_consent$;
 RESET ROLE;
 DO $state$ BEGIN
 -- Check the exact persisted identities rather than merely totals.
 ${roles.map((b,i)=>`IF NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id=${id(1200+i*10)} AND event_id=${id(1100+i*10)} AND bot_role='${b}' AND outcome='delivered' AND authorized_at IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id=${id(1201+i*10)} AND event_id=${id(1101+i*10)} AND bot_role='${b}' AND outcome='not_sent' AND authorized_at IS NULL) OR NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id=${id(1202+i*10)} AND event_id=${id(1102+i*10)} AND bot_role='${b}' AND outcome='claimed' AND authorized_at IS NULL) THEN RAISE EXCEPTION 'Lifecycle exact receipt identity mismatch';END IF;`).join('\n')}
 IF (SELECT count(*) FROM private.telegram_delivery_receipts WHERE outcome='delivered' AND authorized_at IS NOT NULL)<>2 OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE outcome='not_sent' AND authorized_at IS NULL)<>2 OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE outcome='claimed' AND authorized_at IS NULL)<>2 THEN RAISE EXCEPTION 'Lifecycle persisted state mismatch';END IF;
 END $state$;
 -- An event from before the latest opt-in must not create a receipt.
 INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at)
 SELECT ${id(1400)},'user','${candidate.sub}','recruitment_status',created_at
 FROM private.telegram_notification_queue WHERE bot_role='user' AND event_id=${id(1102)};
 INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind)
 VALUES(${id(1401)},'user','${candidate.sub}','recruitment_status');
 SET LOCAL ROLE ${caller('user')};
 DO $claim_cutoff$ BEGIN
 IF private.telegram_user_notice_claim(${id(1400)})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Old event reserved after consent renewal';END IF;
 IF private.telegram_user_notice_claim(${id(1401)})->>'status' IS DISTINCT FROM 'claimed' THEN RAISE EXCEPTION 'Fresh eligible event denied';END IF;
 IF private.telegram_user_notice_claim(${id(1401)})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Duplicate eligible event reserved';END IF;
 END $claim_cutoff$;
 RESET ROLE;
 DO $claim_state$ BEGIN
 IF EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${id(1400)}) OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${id(1401)} AND outcome='claimed' AND authorized_at IS NULL)<>1 THEN RAISE EXCEPTION 'Consent-aware claim receipt mismatch';END IF;
 END $claim_state$;
 -- Exercise a role change between reservation and delivery in this rollback-only fixture.
 SAVEPOINT notice_role_change;
 INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES
 (${id(1410)},'user','${candidate.sub}','recruitment_submission'),
 (${id(1411)},'user','${candidate.sub}','vacancy_review'),
 (${id(1412)},'user','${candidate.sub}','vacancy_expiry'),
 (${id(1413)},'user','${candidate.sub}','recruitment_status');
 SET LOCAL ROLE ${caller('user')};
 DO $candidate_only$ DECLARE event_key uuid; BEGIN
 FOREACH event_key IN ARRAY ARRAY[${id(1410)},${id(1411)},${id(1412)}] LOOP
  IF private.telegram_user_notice_claim(event_key)->>'status' IS DISTINCT FROM 'skipped' THEN
   RAISE EXCEPTION 'Candidate claimed employer notice';
  END IF;
 END LOOP;
 END $candidate_only$;
 RESET ROLE;
 UPDATE public.user_roles SET role='employer' WHERE user_id='${candidate.sub}' AND role='candidate';
 DO $changed_role$ DECLARE reserved uuid; BEGIN
 IF private.telegram_claim_user_notification(${id(1413)})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Employer reserved candidate update';END IF;
 SELECT receipt_id INTO STRICT reserved FROM private.telegram_delivery_receipts WHERE event_id=${id(1401)} AND bot_role='user';
 SET LOCAL ROLE ${caller('user')};
 IF private.telegram_user_notice_authorize(reserved,${id(1401)},951,'recruitment_status','km')->>'status' IS DISTINCT FROM 'denied'
 OR private.telegram_user_notice_claim(${id(1413)})->>'status' IS DISTINCT FROM 'skipped' THEN
  RAISE EXCEPTION 'Employer eligible for candidate update';
 END IF;
 RESET ROLE;
 END $changed_role$;
 SET LOCAL ROLE ${caller('user')};
 DO $employer_only$ DECLARE item record; result jsonb; BEGIN
 FOR item IN SELECT * FROM (VALUES (${id(1410)},'recruitment_submission'),(${id(1411)},'vacancy_review'),(${id(1412)},'vacancy_expiry')) AS notices(event_key,kind) LOOP
  result:=private.telegram_user_notice_claim(item.event_key);
  IF result->>'status' IS DISTINCT FROM 'claimed' OR result->>'kind' IS DISTINCT FROM item.kind THEN
   RAISE EXCEPTION 'Eligible employer claim failed';
  END IF;
  IF private.telegram_user_notice_authorize((result->>'receiptId')::uuid,item.event_key,951,item.kind,'km')->>'status' IS DISTINCT FROM 'authorized' THEN
   RAISE EXCEPTION 'Eligible employer authorization failed';
  END IF;
 END LOOP;
 END $employer_only$;
 RESET ROLE;
 DO $role_state$ BEGIN
 IF EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${id(1413)})
 OR NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${id(1401)} AND outcome='claimed' AND authorized_at IS NULL) THEN
  RAISE EXCEPTION 'Role mismatch changed receipt state';
 END IF;
 END $role_state$;
 ROLLBACK TO SAVEPOINT notice_role_change;
 RELEASE SAVEPOINT notice_role_change;
 -- A fresh event with revoked consent must not consume a delivery receipt.
 INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind)
 VALUES(${id(1402)},'user','${candidate.sub}','recruitment_status');
 UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE ${caller('user')};
 DO $claim_revoked$ BEGIN
 IF private.telegram_user_notice_claim(${id(1402)})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Revoked consent allowed claim';END IF;
 END $claim_revoked$;
 RESET ROLE;
 DO $claim_revoked_state$ BEGIN
 IF EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${id(1402)}) THEN RAISE EXCEPTION 'Revoked consent consumed receipt';END IF;
 END $claim_revoked_state$;
 SELECT pg_catalog.pg_sleep(0.01);
 UPDATE private.telegram_notification_preferences SET enabled=true WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE ${caller('user')};
 DO $claim_renewed$ BEGIN
 IF private.telegram_user_notice_claim(${id(1402)})->>'status' IS DISTINCT FROM 'skipped' THEN RAISE EXCEPTION 'Renewed consent reopened old event';END IF;
 END $claim_renewed$;
 RESET ROLE;
 DO $claim_renewed_state$ BEGIN
 IF EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE bot_role='user' AND event_id=${id(1402)}) THEN RAISE EXCEPTION 'Renewed consent consumed historical receipt';END IF;
 END $claim_renewed_state$;
 ${cleanup}
 `;
}
// Test-only denial calls are not production denial provenance. Founder chat
// is synthetic; real configuration, concurrent execution and transport gates
// remain independent requirements.
