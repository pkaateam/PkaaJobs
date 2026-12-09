// Owner-level disposable fixture queries, not a production execution adapter.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function telegramAccountRacePlan({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);
 const call=(c,role,id,key)=>{
  const claims=JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false});
  return "BEGIN; SET LOCAL statement_timeout='15s'; SET LOCAL request.jwt.claims='"+claims+"'; SET LOCAL request.jwt.claim.sub='"+c.sub+"'; SELECT private.telegram_link_account('"+c.session_id+"'::uuid,'"+role+"',"+id+",repeat('"+key+"',64),floor(extract(epoch from clock_timestamp()))::bigint); COMMIT;";
 };
 const owners="'"+candidate.sub+"','"+employer.sub+"'";
 return [
  {name:'identity-conflict',queries:[call(candidate,'candidate',501,'a'),call(employer,'employer',501,'b')],expected:['f','t'],verify:"SELECT count(*)=1 FROM private.telegram_account_links WHERE telegram_user_id=501 AND user_id IN ("+owners+");"},
  {name:'shared-replay',queries:[call(candidate,'candidate',502,'c'),call(employer,'employer',503,'c')],expected:['f','t'],verify:"SELECT count(*)=1 FROM private.telegram_account_links WHERE telegram_user_id IN (502,503) AND user_id IN ("+owners+");"}
 ];
}
// Each scenario requires fresh Telegram tables or scoped fixture reset,
// two independent verified connections, committed outcomes and cleanup.
// Do not run with live users or arbitrary claims.
