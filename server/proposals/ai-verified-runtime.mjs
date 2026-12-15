// Inactive server composition. Inputs are trusted server snapshots, not request bodies.
import {createVerifiedTransaction} from './verified-admin-transaction.mjs';
import {administratorAdvice} from '../admin-advisor.mjs';
import {createLocalAdministratorModelAdvisory} from './ai-local-administrator-advisory.mjs';
import {reviewGuidanceTemplates} from './ai-model-provider.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailable=()=>({status:'unavailable',advice:null});
const valid=(c,now)=>c&&uuid.test(c.sub||'')&&uuid.test(c.session_id||'')&&c.role==='authenticated'&&c.is_anonymous===false&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
// connect must acquire a fresh dedicated direct connection (not a pooler).
// release(true) must physically destroy it and resolve true ONLY on confirmation.
// A failed/hung acquisition or disposal retains capacity; never retry implicitly.
export function createVerifiedLocalAdvisory({enabled=false,connect,verifyCredential,now=Date.now,deadlineMs=1000,scopedIdentityLocks=false}={}){
 if(!Number.isSafeInteger(deadlineMs)||deadlineMs<1||deadlineMs>5000||typeof now!=='function'||typeof scopedIdentityLocks!=='boolean')throw Error('Invalid runtime deadline');
 let active=0;
 return async function advise(credential,snapshot,locale='en'){
  if(enabled!==true||typeof connect!=='function'||typeof verifyCredential!=='function'||typeof credential!=='string'||!credential||credential.length>16384||typeof locale!=='string'||!Object.hasOwn(reviewGuidanceTemplates,locale)||active>=2)return unavailable();
  active++;
  const control=new AbortController(),signal=control.signal;
  let client,disposal,timer,failedDisposal=false;
  const check=()=>{if(signal.aborted)throw Error('Runtime closed');};
  const dispose=()=>{
   if(!client)return Promise.resolve(true);
   if(!disposal)disposal=Promise.resolve().then(()=>client.release(true)).then(ok=>{if(ok!==true)failedDisposal=true;return ok===true;},()=>{failedDisposal=true;return false;});
   return disposal;
  };
  const deadline=new Promise(resolve=>{timer=setTimeout(()=>{control.abort();void dispose();resolve(unavailable());},deadlineMs);});
  const work=(async()=>{
   try{
    const first=await verifyCredential(credential);check();
    if(!valid(first,now))return unavailable();
    const bound={sub:first.sub,session_id:first.session_id};
    client=await connect({signal});check();
    if(typeof client?.query!=='function'||typeof client?.release!=='function')return unavailable();
    const guarded={query:async(...args)=>{check();const result=await client.query(...args);check();return result;}};
    const verifier=async token=>{
     check();const claims=await verifyCredential(token);check();
     if(!valid(claims,now)||claims.sub!==bound.sub||claims.session_id!==bound.session_id)throw Error('Session changed');
     return claims;
    };
    const tx=createVerifiedTransaction({verifyCredential:verifier,now,requireLiveSession:true,scopedIdentityLocks});
    const result=await tx(guarded,credential,bound.sub,async db=>{
     // Validate trusted aggregate inputs before consuming quota. Never trust snapshot identity.
     const input={identity:{rolesVerified:true,roles:['admin']},overview:snapshot?.overview,incidents:snapshot?.incidents};
     const advice=administratorAdvice(input);
     await db.query("set local statement_timeout='1000ms'");
     await db.query("set local lock_timeout='500ms'");
     await db.query('set local role pkaa_ai_admission');
     const r=await db.query('select pkaa_ai_review.reserve_local_guidance() as admitted');
     if(r?.rows?.length!==1||typeof r.rows[0]?.admitted!=='boolean')throw Error('Reservation unconfirmed');
     await db.query('reset role');
     return {input,advice,admitted:r.rows[0].admitted};
    });
    check();
    if(!await dispose())return unavailable();
    check();
    // A confirmed transaction is the sole source of a one-shot local admission.
    let available=result.admitted;
    const model=createLocalAdministratorModelAdvisory({enabled:true,admitFreeRequest:async()=>{const admitted=available;available=false;return admitted;}});
    const advice=await model(result.input,locale);check();
    return {status:'advisory',advice};
   }catch{return unavailable();}
   finally{
    if(client)await dispose();
    if(!failedDisposal)active--;
   }
  })();
  try{return await Promise.race([work,deadline]);}
  finally{clearTimeout(timer);}
 };
}
