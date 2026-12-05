// Review-only split-owner account race scenarios. Real independent
// connections must use only the three closed Foundation account wrappers.
// The runner supplies one fresh database epoch sampled before each scenario;
// no live account changes, provider ACL changes or transport.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationAccountRacePlan({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);assert.notEqual(candidate.session_id,employer.session_id);
 const caller='pkaa_fixture_tg_foundation_exec_race';
 const id=n=>"'00000000-0000-4000-8000-"+String(n).padStart(12,'0')+"'::uuid";
 const epoch='__ACCOUNT_AUTH_DATE__';
 const key=k=>"repeat('"+k+"',64)";
 const q=s=>"'"+s+"'";
 const ctx=c=>"SET LOCAL request.jwt.claims='"+JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false})+"'; SET LOCAL request.jwt.claim.sub='"+c.sub+"'; SET LOCAL ROLE "+caller+";";
 const tx=(c,expr)=>"BEGIN; SET LOCAL statement_timeout='15s'; "+ctx(c)+" SELECT "+expr+"; COMMIT;";
 const args=(c,r)=>q(c.sub)+","+q(c.session_id)+","+q(r);
 const seed=(n,c,r,op,more='')=>"INSERT INTO private.telegram_reauthentication_proofs(proof_id,user_id,session_id,participant_role,operation,operation_digest,reauthenticated_at,issued_at,expires_at) VALUES("+id(n)+","+args(c,r)+","+q(op)+",private.telegram_operation_digest("+args(c,r)+","+q(op)+more+"),transaction_timestamp(),transaction_timestamp(),transaction_timestamp()+interval '4 minutes');";
 const seedLink=(n,c,r,t,k)=>seed(n,c,r,'link',","+t+","+key(k)+","+epoch);
 const link=(n,c,r,t,k)=>tx(c,"private.telegram_execute_foundation_link("+id(n)+","+q(c.session_id)+","+q(r)+","+t+","+key(k)+","+epoch+")");
 const pref=(n,c,r,enabled,lang)=>tx(c,"private.telegram_execute_foundation_preferences("+id(n)+","+q(c.session_id)+","+q(r)+","+enabled+","+q(lang)+")");
 const unlink=(n,c,r)=>tx(c,"private.telegram_execute_foundation_unlink("+id(n)+","+q(c.session_id)+","+q(r)+")");
 const actorLock="SELECT 1 FROM auth.users WHERE id="+q(candidate.sub)+" FOR UPDATE;";
 const keyLock=k=>"INSERT INTO private.telegram_identity_replays(replay_key,expires_at) VALUES("+key(k)+",clock_timestamp()+interval '4 minutes');";
 const linkLock=t=>"INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+q(candidate.sub)+","+t+");";
 const proofState=(consumed,unused=[])=>"SELECT count(*) FILTER (WHERE consumed_at IS NOT NULL AND proof_id IN ("+consumed.map(id).join(',')+"))="+consumed.length+" AND count(*)="+(consumed.length+unused.length)+(unused.length?" AND count(*) FILTER (WHERE consumed_at IS NULL AND proof_id IN ("+unused.map(id).join(',')+"))="+unused.length:"")+" FROM private.telegram_reauthentication_proofs;";
 const replayState=keys=>"SELECT count(*)="+keys.length+" AND count(*) FILTER (WHERE replay_key IN ("+keys.map(key).join(',')+"))="+keys.length+" FROM private.telegram_identity_replays;";
 const linksState=(c,t)=>"SELECT count(*)=1 AND count(*) FILTER (WHERE user_id="+q(c.sub)+" AND telegram_user_id="+t+")=1 FROM private.telegram_account_links; SELECT count(*)=1 AND count(*) FILTER (WHERE user_id="+q(c.sub)+" AND NOT enabled AND locale='en')=1 FROM private.telegram_notification_preferences;";
 const existing="INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+q(candidate.sub)+",951); INSERT INTO private.telegram_notification_preferences(user_id,enabled,locale) VALUES("+q(candidate.sub)+",false,'en');";

 const revokedState=n=>"SELECT count(*)=1 AND count(*) FILTER (WHERE proof_id="+id(n)+" AND revoked_at IS NOT NULL AND consumed_at IS NULL)=1 FROM private.telegram_reauthentication_proofs;";
 const revokeProof=n=>"UPDATE private.telegram_reauthentication_proofs SET revoked_at=clock_timestamp() WHERE proof_id="+id(n)+" AND consumed_at IS NULL AND revoked_at IS NULL;";
 const emptyAccount="SELECT count(*)=0 FROM private.telegram_account_links; SELECT count(*)=0 FROM private.telegram_notification_preferences; SELECT count(*)=0 FROM private.telegram_identity_replays;";
 const queued="INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+id(1803)+",'user',"+q(candidate.sub)+",'recruitment_status'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+id(1804)+",'user',"+id(1803)+");";
 const deniedMutation=(expr)=>{
  return "BEGIN; SET LOCAL statement_timeout='15s'; "+ctx(candidate)+" DO $call$ BEGIN BEGIN PERFORM set_config('pkaa.fixture.account_result',CASE WHEN "+expr+" THEN 't' ELSE 'f' END,true); EXCEPTION WHEN insufficient_privilege THEN PERFORM set_config('pkaa.fixture.account_result','f',true); END; END $call$; SELECT current_setting('pkaa.fixture.account_result'); COMMIT;";
 };
 const deniedUnlink=()=>deniedMutation("private.telegram_execute_foundation_unlink("+id(1801)+","+q(candidate.session_id)+",'candidate')");
 const deniedPreference=()=>deniedMutation("private.telegram_execute_foundation_preferences("+id(1801)+","+q(candidate.session_id)+",'candidate',true,'km')");
 const deniedLink=()=>deniedMutation("private.telegram_execute_foundation_link("+id(1801)+","+q(candidate.session_id)+",'candidate',951,"+key('a')+","+epoch+")");
 const unusedProof=proofState([],[1801]).replace("proof_id IN ()","false");
 const both=[['t','f'],['f','t']];
 return [
  // Observe both workers blocked before expiry; the first waits on the
  // preferences row, or on a competing Telegram unique identity.
  {name:'session-expiry-during-preference-lock',sessionExpiry:true,seed:existing+seed(1801,candidate,'candidate','preferences',",null,null,null,true,'km'"),blocker:"SELECT 1 FROM private.telegram_notification_preferences WHERE user_id="+q(candidate.sub)+" FOR UPDATE;",queries:[deniedPreference(),deniedPreference()],allowed:[['f','f']],verify:unusedProof+linksState(candidate,951)+"SELECT count(*)=1 AND count(*) FILTER (WHERE consent_since IS NULL)=1 FROM private.telegram_notification_preferences; SELECT count(*)=0 FROM private.telegram_identity_replays;"},
  {name:'session-expiry-during-link-uniqueness',sessionExpiry:true,seed:seedLink(1801,candidate,'candidate',951,'a'),blocker:"INSERT INTO private.telegram_account_links(user_id,telegram_user_id) VALUES("+q(employer.sub)+",951);",queries:[deniedLink(),deniedLink()],allowed:[['f','f']],verify:unusedProof+emptyAccount},
  // The first caller reaches a blocked FK cascade; the second waits on
  // the same actor lock. The runner must verify actual lock waits and the
  // exact synthetic session expiry before releasing the queue-row blocker.
  {name:'session-expiry-during-unlink-cascade',sessionExpiry:true,seed:existing+seed(1801,candidate,'candidate','unlink')+queued,blocker:"SELECT 1 FROM private.telegram_delivery_receipts WHERE receipt_id="+id(1804)+" FOR UPDATE;",queries:[deniedUnlink(),deniedUnlink()],allowed:[['f','f']],verify:proofState([],[1801]).replace("proof_id IN ()","false")+linksState(candidate,951)+"SELECT count(*)=0 FROM private.telegram_identity_replays;"+"SELECT count(*)=1 AND count(*) FILTER (WHERE event_id="+id(1803)+" AND user_id="+q(candidate.sub)+")=1 FROM private.telegram_notification_queue; SELECT count(*)=1 AND count(*) FILTER (WHERE receipt_id="+id(1804)+" AND event_id="+id(1803)+" AND outcome='claimed')=1 FROM private.telegram_delivery_receipts;"},
  // The revocation transaction owns the proof row before either caller
  // starts. Both must be observed waiting, then the blocker commits.
  {name:'revoked-proof-contention',seed:seedLink(1801,candidate,'candidate',951,'a'),blocker:revokeProof(1801),release:'COMMIT',queries:[link(1801,candidate,'candidate',951,'a'),link(1801,candidate,'candidate',951,'a')],allowed:[['f','f']],verify:revokedState(1801)+emptyAccount},
  // An already expired proof cannot be revived by concurrent submission.
  {name:'expired-proof-contention',seed:seedLink(1801,candidate,'candidate',951,'a')+"UPDATE private.telegram_reauthentication_proofs SET reauthenticated_at=transaction_timestamp()-interval '5 minutes',issued_at=transaction_timestamp()-interval '4 minutes',expires_at=transaction_timestamp()-interval '1 minute' WHERE proof_id="+id(1801)+";",blocker:actorLock,queries:[link(1801,candidate,'candidate',951,'a'),link(1801,candidate,'candidate',951,'a')],allowed:[['f','f']],verify:proofState([],[1801]).replace("proof_id IN ()","false")+"SELECT count(*)=1 AND count(*) FILTER (WHERE expires_at<=clock_timestamp() AND revoked_at IS NULL)=1 FROM private.telegram_reauthentication_proofs;"+emptyAccount},
  {name:'same-proof-single-consumption',seed:seedLink(1801,candidate,'candidate',951,'a'),blocker:actorLock,queries:[link(1801,candidate,'candidate',951,'a'),link(1801,candidate,'candidate',951,'a')],allowed:both,verify:proofState([1801])+replayState(['a'])+linksState(candidate,951)},
  {name:'same-account-competing-identities',seed:seedLink(1801,candidate,'candidate',951,'a')+seedLink(1802,candidate,'candidate',952,'b'),blocker:actorLock,queries:[link(1801,candidate,'candidate',951,'a'),link(1802,candidate,'candidate',952,'b')],allowed:both,verifyByOutcome:[{outcome:['t','f'],sql:proofState([1801,1802])+replayState(['a','b'])+linksState(candidate,951)},{outcome:['f','t'],sql:proofState([1801,1802])+replayState(['a','b'])+linksState(candidate,952)}]},
  {name:'cross-account-shared-replay',seed:seedLink(1801,candidate,'candidate',951,'a')+seedLink(1802,employer,'employer',952,'a'),blocker:keyLock('a'),queries:[link(1801,candidate,'candidate',951,'a'),link(1802,employer,'employer',952,'a')],allowed:both,verifyByOutcome:[{outcome:['t','f'],sql:proofState([1801,1802])+replayState(['a'])+linksState(candidate,951)},{outcome:['f','t'],sql:proofState([1801,1802])+replayState(['a'])+linksState(employer,952)}]},
  {name:'cross-account-shared-identity',seed:seedLink(1801,candidate,'candidate',951,'a')+seedLink(1802,employer,'employer',951,'b'),queries:[link(1801,candidate,'candidate',951,'a'),link(1802,employer,'employer',951,'b')],allowed:both,verifyByOutcome:[{outcome:['t','f'],sql:proofState([1801,1802])+replayState(['a','b'])+linksState(candidate,951)},{outcome:['f','t'],sql:proofState([1801,1802])+replayState(['a','b'])+linksState(employer,951)}]},
  {name:'preference-vs-unlink',seed:existing+seed(1801,candidate,'candidate','preferences',",null,null,null,true,'km'")+seed(1802,candidate,'candidate','unlink'),blocker:actorLock,queries:[pref(1801,candidate,'candidate',true,'km'),unlink(1802,candidate,'candidate')],allowed:[['t','t'],['f','t']],verify:proofState([1801,1802])+"SELECT count(*)=0 FROM private.telegram_account_links; SELECT count(*)=0 FROM private.telegram_notification_preferences; SELECT count(*)=0 FROM private.telegram_identity_replays;"},
  {name:'duplicate-unlink-proof',seed:existing+seed(1801,candidate,'candidate','unlink'),blocker:actorLock,queries:[unlink(1801,candidate,'candidate'),unlink(1801,candidate,'candidate')],allowed:both,verify:proofState([1801])+"SELECT count(*)=0 FROM private.telegram_account_links; SELECT count(*)=0 FROM private.telegram_notification_preferences; SELECT count(*)=0 FROM private.telegram_identity_replays;"},
  {name:'duplicate-preference-proof',seed:existing+seed(1801,candidate,'candidate','preferences',",null,null,null,true,'km'"),blocker:actorLock,queries:[pref(1801,candidate,'candidate',true,'km'),pref(1801,candidate,'candidate',true,'km')],allowed:both,verify:proofState([1801])+"SELECT count(*)=1 AND count(*) FILTER (WHERE user_id="+q(candidate.sub)+" AND enabled AND locale='km')=1 FROM private.telegram_notification_preferences; SELECT count(*)=1 FROM private.telegram_account_links; SELECT count(*)=0 FROM private.telegram_identity_replays;"},
  {name:'unlink-vs-relink-cascade',seed:existing+seed(1801,candidate,'candidate','unlink')+seedLink(1802,candidate,'candidate',952,'a')+"INSERT INTO private.telegram_notification_queue(event_id,bot_role,user_id,kind) VALUES("+id(1803)+",'user',"+q(candidate.sub)+",'recruitment_status'); INSERT INTO private.telegram_delivery_receipts(receipt_id,bot_role,event_id) VALUES("+id(1804)+",'user',"+id(1803)+");",blocker:actorLock,queries:[unlink(1801,candidate,'candidate'),link(1802,candidate,'candidate',952,'a')],allowed:[['t','t'],['t','f']],verifyByOutcome:[{outcome:['t','t'],sql:proofState([1801,1802])+replayState(['a'])+linksState(candidate,952)+"SELECT count(*)=0 FROM private.telegram_notification_queue; SELECT count(*)=0 FROM private.telegram_delivery_receipts;"},{outcome:['t','f'],sql:proofState([1801,1802])+replayState(['a'])+"SELECT count(*)=0 FROM private.telegram_account_links; SELECT count(*)=0 FROM private.telegram_notification_preferences; SELECT count(*)=0 FROM private.telegram_notification_queue; SELECT count(*)=0 FROM private.telegram_delivery_receipts;"}]},
  {name:'competing-preference-proofs',seed:existing+seed(1801,candidate,'candidate','preferences',",null,null,null,true,'km'")+seed(1802,candidate,'candidate','preferences',",null,null,null,false,'zh'"),blocker:actorLock,queries:[pref(1801,candidate,'candidate',true,'km'),pref(1802,candidate,'candidate',false,'zh')],allowed:[['t','t']],verify:proofState([1801,1802])+"SELECT count(*)=1 AND count(*) FILTER (WHERE user_id="+q(candidate.sub)+" AND ((enabled AND locale='km') OR (NOT enabled AND locale='zh')))=1 FROM private.telegram_notification_preferences; SELECT count(*)=1 FROM private.telegram_account_links;"}
 ];
}
// Runner requirements: install the split-owner DDL only; grant the exact
// three entry points as actual owner, no raw helper or table access; verify
// clean state before and after each scenario; use real separate connections;
// substitute a validated DB epoch everywhere, observe both lock waits when
// blocker exists, roll back blockers except the explicitly scoped committed proof revocation, retain positional results and require
// every persisted SQL check to return true. No automatic retry or live grants.
