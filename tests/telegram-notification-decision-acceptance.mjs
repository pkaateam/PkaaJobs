// Disposable decision acceptance. Install lifecycle and decision review SQL
// in an independent guarded rollback transaction before calling this generator.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramNotificationDecisionSql({candidate}){
 assert.match(candidate.sub,uuid);assert.match(candidate.session_id,uuid);
 assert.equal(candidate.role,'authenticated');assert.equal(candidate.is_anonymous,false);
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const roles=['user','founder'];
 const caller=b=>'pkaa_fixture_tg_'+b+'_decision';
 const owner=b=>'pkaa_tg_'+b+'_notice_owner';
 const signature=(b,n)=>'private.telegram_'+b+'_notice_'+n+'(uuid,uuid,bigint,text,text'+(b==='founder'?',bigint':'')+')';
 const setup=roles.map(b=>"CREATE ROLE "+caller(b)+" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS; GRANT "+caller(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; GRANT USAGE ON SCHEMA private TO "+caller(b)+"; GRANT "+owner(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner(b)+"; GRANT EXECUTE ON FUNCTION "+signature(b,'decide')+" TO "+caller(b)+"; RESET ROLE; REVOKE "+owner(b)+" FROM CURRENT_USER;").join('\n');
 const cleanup=roles.map(b=>"GRANT "+owner(b)+" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE; SET LOCAL ROLE "+owner(b)+"; REVOKE EXECUTE ON FUNCTION "+signature(b,'decide')+" FROM "+caller(b)+"; RESET ROLE; REVOKE "+owner(b)+" FROM CURRENT_USER; REVOKE USAGE ON SCHEMA private FROM "+caller(b)+"; REVOKE "+caller(b)+" FROM CURRENT_USER; DROP ROLE "+caller(b)+";").join('\n');
 const catalog=roles.map(b=>{
  const opposite=b==='user'?'founder':'user';
  return "DO $acl$ BEGIN IF NOT has_schema_privilege('"+caller(b)+"','private','USAGE') OR NOT has_function_privilege('"+caller(b)+"','"+signature(b,'decide')+"','EXECUTE') OR has_function_privilege('"+caller(b)+"','"+signature(opposite,'decide')+"','EXECUTE') OR has_function_privilege('"+caller(b)+"','"+signature(b,'authorize')+"','EXECUTE') OR has_function_privilege('"+caller(b)+"','private.telegram_"+b+"_notice_deny(uuid,uuid)','EXECUTE') OR has_function_privilege('"+caller(b)+"','private.telegram_"+b+"_notice_complete(uuid,text)','EXECUTE') OR has_any_column_privilege('"+caller(b)+"','private.telegram_delivery_receipts','SELECT,INSERT,UPDATE') OR pg_has_role('"+caller(b)+"','"+owner(b)+"','MEMBER') OR pg_has_role('"+caller(b)+"','"+owner(opposite)+"','MEMBER') THEN RAISE EXCEPTION 'Unsafe decision fixture ACL';END IF; END $acl$;";
 }).join('\n');
 // 0 fresh, 1 expired, 2 expired previously authorized, 3 future,
 // 4 fresh substituted input, 5 expired wrong-kind input, 6 fresh consent test.
 const seed=roles.flatMap((b,i)=>Array.from({length:7},(_,j)=>{
  const e=id(1400+i*20+j),r=id(1500+i*20+j);
  const stamp=[1,2,5].includes(j)?"clock_timestamp()-interval '25 hours'":j===3?"clock_timestamp()+interval '1 hour'":"clock_timestamp()";
  return "INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind,created_at) VALUES("+e+",'"+b+"',"+(b==='user'?"'"+candidate.sub+"'":"null")+",'"+(b==='user'?'recruitment_status':'ci_result')+"',"+stamp+"); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id,authorized_at) VALUES("+r+",'"+b+"',"+e+","+(j===2?"clock_timestamp()-interval '2 hours'":"null")+");";
 })).join('\n');
 const checks=roles.map((b,i)=>{
  const e=j=>id(1400+i*20+j),r=j=>id(1500+i*20+j);
  const chat=b==='user'?951:999,kind=b==='user'?'recruitment_status':'ci_result',locale=b==='user'?'km':'en';
  const decide=(rr,ee,c=chat,k=kind,l=locale)=>"private.telegram_"+b+"_notice_decide("+rr+","+ee+","+c+",'"+k+"','"+l+"'"+(b==='founder'?',999':'')+")";
  const expect=(expression,status)=>"IF ("+expression+")->>'status' IS DISTINCT FROM '"+status+"' THEN RAISE EXCEPTION 'Decision acceptance mismatch: "+b+" "+status+"';END IF;";
  return [
   "SET LOCAL ROLE "+caller(b)+";",
   "DO $decision$ DECLARE result jsonb; BEGIN",
   expect(decide(r(4),e(4),1),'uncertain'),
   expect(decide(r(4),e(4),chat,kind,'xx'),'uncertain'),
   expect(decide(r(4),e(0)),'uncertain'),
   expect(decide(r(4),e(1)),'uncertain'),
   expect(decide(id(1500+(1-i)*20),id(1400+(1-i)*20)),'uncertain'),
   expect(decide(r(5),e(5),chat,'other_kind'),'uncertain'),
   expect(decide(r(3),e(3)),'uncertain'),
   "result:="+decide(r(0),e(0))+";",
   "IF result->>'status' IS DISTINCT FROM 'authorized' OR result->>'receiptId' IS DISTINCT FROM "+r(0)+"::text OR result->>'eventId' IS DISTINCT FROM "+e(0)+"::text OR result->>'role' IS DISTINCT FROM '"+b+"' OR result->'authorized' IS DISTINCT FROM 'true'::jsonb OR result->>'chatId' IS DISTINCT FROM '"+chat+"' OR result->>'kind' IS DISTINCT FROM '"+kind+"' OR result->>'locale' IS DISTINCT FROM '"+locale+"' THEN RAISE EXCEPTION 'Authorization decision identity mismatch';END IF;",
   expect(decide(r(0),e(0)),'uncertain'),
   "result:="+decide(r(1),e(1))+";",
   "IF result->>'status' IS DISTINCT FROM 'not_sent' OR result->>'receiptId' IS DISTINCT FROM "+r(1)+"::text OR result->>'eventId' IS DISTINCT FROM "+e(1)+"::text OR result->>'role' IS DISTINCT FROM '"+b+"' THEN RAISE EXCEPTION 'Atomic expiry denial identity mismatch';END IF;",
   expect(decide(r(1),e(1)),'uncertain'),
   expect(decide(r(2),e(2)),'uncertain'),
   "END $decision$; RESET ROLE;"
  ].join('\n');
 }).join('\n');
 const state=roles.flatMap((b,i)=>Array.from({length:7},(_,j)=>{
  const outcome=j===1?'not_sent':'claimed',marker=[0,2].includes(j)?'NOT NULL':'NULL';
  return "IF NOT EXISTS(SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id="+id(1500+i*20+j)+" AND event_id="+id(1400+i*20+j)+" AND bot_role='"+b+"' AND outcome='"+outcome+"' AND authorized_at IS "+marker+") THEN RAISE EXCEPTION 'Exact decision receipt state mismatch';END IF;";
 })).join('\n');
 return [
 setup,catalog,
 "INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES('"+candidate.sub+"',951); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES('"+candidate.sub+"',true,'km');",
 seed,checks,
 "UPDATE private.telegram_notification_preferences SET enabled=false WHERE user_id='"+candidate.sub+"';",
 "SET LOCAL ROLE "+caller('user')+"; DO $consent$ BEGIN IF private.telegram_user_notice_decide("+id(1506)+","+id(1406)+",951,'recruitment_status','km')->>'status' IS DISTINCT FROM 'uncertain' THEN RAISE EXCEPTION 'Consent denial must not authorize or finalize';END IF; END $consent$; RESET ROLE;",
 "DO $state$ BEGIN "+state+" IF (SELECT count(*) FROM private.telegram_delivery_receipts)<>14 THEN RAISE EXCEPTION 'Unexpected decision receipt count';END IF; END $state$;",
 cleanup
 ].join('\n');
}
// No actual delivery, trusted source provenance or real founder identity
// claim. Concurrency acceptance and independent configuration remain gates.
