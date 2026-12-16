// Disposable integration composition; intentionally not mounted on a live route.
// The trusted snapshot loader must read authorized aggregate evidence only.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {createLocalAdministratorModelAdvisory} from './ai-local-administrator-advisory.mjs';
import {recruitmentLocale} from '../../client/proposals/ai-multilingual-foundation.mjs';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const count=value=>Number.isSafeInteger(value)&&value>=0;
const sources=Object.freeze({
 REVIEW_CRITICAL_INCIDENTS:'incidents.active_critical',
 REVIEW_OPEN_INCIDENTS:'incidents.open',
 REVIEW_COMPANY_QUEUE:'overview.pending_verifications',
 REVIEW_VACANCY_QUEUE:'overview.vacancy_health.pending'
});
const unavailable=()=>({status:'unavailable',reason:'incomplete_evidence',humanReviewRequired:true,recommendations:[]});

export function createIntegratedAdministratorAdvisory({enabled=false,founderId,connect,verifyCredential,loadSnapshot,now=Date.now}={}){
 if(!uuid(founderId)||[connect,verifyCredential,loadSnapshot,now].some(fn=>typeof fn!=='function'))throw Error('Trusted founder advisory configuration required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 const advise=createLocalAdministratorModelAdvisory();
 return async function read(credential,locale='en'){
  if(enabled!==true)throw Error('Integrated advisory unavailable');
  if(typeof credential!=='string'||!credential||credential.length>16384)throw Error('Founder advisory authorization denied');
  // Check the configured founder before loading any administrative evidence.
  const claims=await verifyCredential(credential);
  if(claims?.sub!==founderId||claims.role!=='authenticated'||claims.is_anonymous!==false||!uuid(claims.session_id)||!Number.isSafeInteger(claims.exp)||claims.exp<=now()/1000)throw Error('Founder advisory authorization denied');
  let db,committed=false;
  try{
   db=await connect();
   const result=await run(db,credential,founderId,async tx=>{
    const snapshot=await loadSnapshot(tx);
    if(snapshot?.complete!==true)return unavailable();
    const overview={pending_verifications:snapshot.overview?.pending_verifications,vacancy_health:{pending:snapshot.overview?.vacancy_health?.pending}};
    const incidents={open:snapshot.incidents?.open,active_critical:snapshot.incidents?.active_critical};
    if(![overview.pending_verifications,overview.vacancy_health.pending,incidents.open,incidents.active_critical].every(count))return unavailable();
    const advice=await advise({identity:{rolesVerified:true,roles:['admin']},overview,incidents},recruitmentLocale(locale)?.language??null);
    return {status:'ok',...advice,recommendations:advice.recommendations.map(item=>({...item,evidenceSource:sources[item.code]}))};
   });
   committed=true;
   return result;
  }finally{
   if(db)await db.release(!committed||isTransactionConnectionPoisoned(db));
  }
 };
}
