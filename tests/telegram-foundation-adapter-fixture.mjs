// Synthetic operation proofs and bot signature, disposable provider session and database.
import assert from 'node:assert/strict';
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {createTelegramAccountTransactionStore} from '../server/proposals/telegram-account-transaction-store.mjs';
import {telegramOperationDigest} from '../server/proposals/telegram-operation-digest.mjs';

export async function runTelegramAdapterFixture({claims,credential,verifyCredential,readRoles,connect,expectedLogin,sql}){
 const scope={userId:claims.sub,sessionId:claims.session_id,role:'candidate'};
 for(const id of [scope.userId,scope.sessionId])assert.match(id,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
 const verifySession=async token=>{
  const actor=await verifyCredential(token);
  const membership=await readRoles({credential:token,ownerId:actor.sub});
  assert.deepEqual(membership.roles,['candidate']);
  return {verified:true,active:true,userId:actor.sub,sessionId:actor.session_id,role:'candidate'};
 };
 const userBotToken=randomBytes(32).toString('hex');
 const store=createTelegramAccountTransactionStore({enabled:true,connect,expectedLogin,verifySession,userBotToken});
 const authDate=Math.floor(Date.now()/1000),telegramUserId='945001';
 const user=JSON.stringify({id:Number(telegramUserId)});
 const key=createHmac('sha256','WebAppData').update(userBotToken).digest();
 const replayKey=createHmac('sha256',key).update('auth_date='+authDate+'\nuser='+user).digest('hex');
 const initData=new URLSearchParams({auth_date:String(authDate),user,hash:replayKey}).toString();
 function proof(operation,fields={}){
  const proofId=randomUUID(),digest=telegramOperationDigest({...scope,operation,...fields});
  sql(`INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at)
   VALUES('${proofId}','${scope.userId}','${scope.sessionId}','candidate','${operation}','${digest}',now(),now(),now()+interval '4 minutes');`);
  return proofId;
 }
 console.log('Telegram adapter fixture: seed signed link');
 let phase='proof-setup',link;
 try {
  link={operation:'link',credential,initData,proofId:proof('link',{authDate,telegramUserId,replayKey})};
  console.log('Telegram adapter fixture: link proof seeded');
  phase='session-verification';
  await verifySession(credential);
  console.log('Telegram adapter fixture: provider session verified');
  phase='database-checkout';
  const probe=await connect();
  let probePassed=false;
  try{phase='database-probe';await probe.query('select 1');probePassed=true;}
  finally{if(probePassed)phase='database-release';await probe.release(false);}
 }catch(error){
  // Fixed phase names only; never print credentials, SQL, or raw errors.
  console.error('Telegram adapter fixture: initial check failed phase='+phase);
  throw error;
 }
 console.log('Telegram adapter fixture: verified provider and database checkout');
 assert.equal((await store(link)).status,'linked');
 console.log('Telegram adapter fixture: link committed');
 const replayStatus=(await store(link)).status;
 console.log('Telegram adapter fixture: replay result='+(['denied','linked','uncertain','unavailable'].includes(replayStatus)?replayStatus:'unexpected'));
 assert.equal(replayStatus,'denied');
 const options={enabled:true,locale:'km'};
 console.log('Telegram adapter fixture: seed preferences proof');
 const preferences={operation:'preferences',credential,...options,proofId:proof('preferences',options)};
 console.log('Telegram adapter fixture: preferences proof seeded');
 const preferenceStatus=(await store(preferences)).status;
 console.log('Telegram adapter fixture: preferences result='+(['updated','denied','uncertain','unavailable'].includes(preferenceStatus)?preferenceStatus:'unexpected'));
 assert.equal(preferenceStatus,'updated');
 console.log('Telegram adapter fixture: preferences committed');
 const unlink={operation:'unlink',credential,proofId:proof('unlink')};
 sql(`INSERT INTO private.account_access_state(user_id,sessions_valid_after) VALUES('${scope.userId}',clock_timestamp());`);
 try{
  assert.equal((await store(unlink)).status,'denied');
  sql(`IF NOT EXISTS (SELECT FROM private.telegram_account_links WHERE user_id='${scope.userId}' AND telegram_user_id=${telegramUserId})
   OR NOT EXISTS (SELECT FROM private.telegram_notification_preferences WHERE user_id='${scope.userId}' AND enabled AND locale='km')
   OR NOT EXISTS (SELECT FROM private.telegram_reauthentication_proofs WHERE proof_id='${unlink.proofId}' AND consumed_at IS NULL)
   THEN RAISE EXCEPTION 'Unexpected stale-session adapter state'; END IF;`);
 }finally{sql(`DELETE FROM private.account_access_state WHERE user_id='${scope.userId}';`);}
 assert.equal((await store(unlink)).status,'unlinked');
 assert.equal((await store(unlink)).status,'denied');
 console.log('PASS Telegram account adapter with restricted login, Foundation wrappers, replay and stale-session denial');
}
