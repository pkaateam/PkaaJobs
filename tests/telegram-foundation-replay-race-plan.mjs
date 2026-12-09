// Disposable-only replay concurrency plan. Real independent connections,
// verified synthetic claims, restricted caller and observed lock contention.
// No production role grants, Auth changes, or real Telegram signature claim.
import assert from 'node:assert/strict';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function telegramFoundationReplayRacePlan({candidate,employer}){
 for(const c of [candidate,employer]){
  assert.match(c.sub,uuid);assert.match(c.session_id,uuid);
  assert.equal(c.role,'authenticated');assert.equal(c.is_anonymous,false);
 }
 assert.notEqual(candidate.sub,employer.sub);assert.notEqual(candidate.session_id,employer.session_id);
 const caller='pkaa_fixture_tg_replay_race';
 const epoch="floor(extract(epoch from clock_timestamp()))::bigint";
 const key=k=>"repeat('"+k+"',64)";
 const reserve=(c,r,k,date=epoch)=>"private.telegram_reserve_replay_via_foundation('"+c.session_id+"','"+r+"',"+key(k)+","+date+")";
 const ctx=c=>"SET LOCAL request.jwt.claims='"+JSON.stringify({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false})+"'; SET LOCAL request.jwt.claim.sub='"+c.sub+"'; SET LOCAL ROLE "+caller+";";
 const call=(c,r,k,date=epoch)=>"BEGIN; SET LOCAL statement_timeout='15s'; "+ctx(c)+" SELECT "+reserve(c,r,k,date)+"; COMMIT;";
 const actorLock="SELECT 1 FROM auth.users WHERE id='"+candidate.sub+"' FOR UPDATE;";
 const holdKey=k=>"INSERT INTO private.telegram_identity_replays(replay_key,expires_at) VALUES("+key(k)+",clock_timestamp()+interval '4 minutes');";
 const state=keys=>"SELECT count(*)="+keys.length+" AND count(*) FILTER (WHERE replay_key IN ("+keys.map(key).join(',')+") AND expires_at>clock_timestamp() AND expires_at<=clock_timestamp()+interval '331 seconds')="+keys.length+" FROM private.telegram_identity_replays;";
 const empty="SELECT count(*)=0 FROM private.telegram_identity_replays;";
 return [
  {name:'same-account-duplicate',blocker:actorLock,queries:[call(candidate,'candidate','a'),call(candidate,'candidate','a')],allowed:[['t','f'],['f','t']],verify:state(['a']),after:call(candidate,'candidate','a'),afterExpected:'f',verifyAfter:state(['a'])},
  {name:'cross-account-duplicate',blocker:holdKey('b'),release:'ROLLBACK',queries:[call(candidate,'candidate','b'),call(employer,'employer','b')],allowed:[['t','f'],['f','t']],verify:state(['b']),after:call(employer,'employer','b'),afterExpected:'f',verifyAfter:state(['b'])},
  {name:'cross-account-independent-keys',queries:[call(candidate,'candidate','c'),call(employer,'employer','d')],allowed:[['t','t']],verify:state(['c','d'])},
  {name:'competing-insert-commit',blocker:holdKey('e'),release:'COMMIT',queries:[call(candidate,'candidate','e'),call(employer,'employer','e')],allowed:[['f','f']],verify:state(['e'])},
  {name:'competing-insert-rollback',blocker:holdKey('f'),release:'ROLLBACK',queries:[call(candidate,'candidate','f'),call(employer,'employer','f')],allowed:[['t','f'],['f','t']],verify:state(['f'])},
  {name:'expired-while-waiting',blocker:holdKey('1'),release:'ROLLBACK',
   // Runner fixes both workers' auth_date to ONE sampled DB epoch minus
   // 295 seconds BEFORE launch, requires both actual lock waits, then
   // waits until DB epoch > auth_date+300 before releasing the blocker.
   // Reject a test where workers never reached the lock or timed out.
   fixedAuthAge:295,releaseAfterExpiry:true,
   queries:[call(candidate,'candidate','1','__FIXED_AUTH_DATE__'),call(employer,'employer','1','__FIXED_AUTH_DATE__')],
   allowed:[['f','f']],verify:empty,after:call(candidate,'candidate','1'),afterExpected:'t',verifyAfter:state(['1'])}
 ];
}
// Runner must install fresh reviewed DDL, grant only wrapper EXECUTE from
// actual owner, verify no direct replay access, observe both Lock waits
// where a blocker is provided, preserve ordered results and check all
// persisted states including afterExpected/verifyAfter. Release defaults to
// ROLLBACK; COMMIT is allowed only for this exact synthetic key fixture.
// Fixed timestamp placeholder must be replaced with a validated DB integer.
// No sleep-only acceptance, no production clocks or provider session changes.
