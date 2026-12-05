// Run only inside the guarded disposable transaction after the complete
// notification lifecycle DDL, independently of the earlier claim-only tests.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramNotificationLifecycleSql({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const roles=['user','founder'];
 const routine=b=>['telegram_'+b+'_notice_authorize(uuid,uuid,bigint,text,text'+(b==='founder'?',bigint':'')+')','telegram_'+b+'_notice_deny(uuid,uuid)','telegram_'+b+'_notice_complete(uuid,text)'].map(n=>'private.'+n).join(',');
 const caller=b=>'pkaa_fixture_tg_'+b+'_life';
 const owner=b=>'pkaa_tg_'+b+'_notice_owner';
 const setup=roles.map(b=>"CREATE ROLE "+caller(b)+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT "+caller(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO "+caller(b)+"; GRANT "+owner(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner(b)+"; GRANT EXECUTE ON FUNCTION "+routine(b)+" TO "+caller(b)+"; RESET ROLE; REVOKE "+owner(b)+" FROM CURRENT_USER;").join('\n');
 const cleanup=roles.map(b=>"GRANT "+owner(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner(b)+"; REVOKE EXECUTE ON FUNCTION "+routine(b)+" FROM "+caller(b)+"; RESET ROLE; REVOKE "+owner(b)+" FROM CURRENT_USER; REVOKE USAGE ON SCHEMA private FROM "+caller(b)+"; REVOKE "+caller(b)+" FROM CURRENT_USER; DROP ROLE "+caller(b)+";").join('\n');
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
 IF ${c(r,'delivered')} IS DISTINCT FROM true OR ${c(r,'uncertain')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Terminal lifecycle mismatch';END IF;
 IF ${d(deniedR,deniedE)}->>'status' IS DISTINCT FROM 'not_sent' OR ${d(deniedR,deniedE)}->>'status' IS DISTINCT FROM 'uncertain' OR ${a(deniedR,deniedE)}->>'status'='authorized' OR ${c(deniedR,'delivered')} IS DISTINCT FROM false THEN RAISE EXCEPTION 'Denied attempt reopened';END IF;
 END $lifecycle$;
 RESET ROLE;`;
 }).join('\n');
 return `
 ${setup}
 INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('${candidate.sub}',951);
 INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('${candidate.sub}',true,'km');
 ${seed}
 ${checks}
 UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='${candidate.sub}';
 SET LOCAL ROLE ${caller('user')};
 DO $consent$ BEGIN
 IF private.telegram_user_notice_authorize(${id(1202)},${id(1102)},951,'recruitment_status','km')->>'status' IS DISTINCT FROM 'denied' THEN RAISE EXCEPTION 'Revoked consent authorized';END IF;
 END $consent$;
 RESET ROLE;
 DO $state$ BEGIN
 IF (SELECT count(*) FROM private.telegram_delivery_receipts WHERE outcome='delivered' AND authorized_at IS NOT NULL)<>2 OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE outcome='not_sent' AND authorized_at IS NULL)<>2 OR (SELECT count(*) FROM private.telegram_delivery_receipts WHERE outcome='claimed' AND authorized_at IS NULL)<>2 THEN RAISE EXCEPTION 'Lifecycle persisted state mismatch';END IF;
 END $state$;
 ${cleanup}
 `;
}
// Test-only denial calls are not production denial provenance. Founder chat
// is synthetic; real configuration, concurrent execution and transport gates
// remain independent requirements.
