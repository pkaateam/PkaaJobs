// Trusted server composition only. No production mount, credentials or network.
import {createLocalAdministratorModelAdvisory} from './ai-local-administrator-advisory.mjs';
const SQL='select pkaa_ai_review.reserve_local_guidance() as admitted';
// executeCommitted must use a dedicated least-privilege autocommit operation,
// resolve only after commit, enforce DB-side statement/lock limits and discard
// uncertain connections. Never retry or refund an ambiguous reservation.
export function createDurableLocalAdmission({enabled=false,executeCommitted}={}){
 let inFlight=0;
 return async function admit(request,{signal}={}){
  if(enabled!==true||typeof executeCommitted!=='function'||!(signal instanceof AbortSignal)||signal.aborted||inFlight>=2)return false;
  if(!request||Object.getPrototypeOf(request)!==Object.prototype||Reflect.ownKeys(request).length!==2)return false;
  const task=Object.getOwnPropertyDescriptor(request,'task'),units=Object.getOwnPropertyDescriptor(request,'units');
  if(task?.value!=='public-review-guidance'||units?.value!==1)return false;
  inFlight++;
  try{
   const result=await executeCommitted(SQL,[],{signal});
   return !signal.aborted&&result?.rowCount===1&&Array.isArray(result.rows)&&result.rows.length===1&&result.rows[0]?.admitted===true;
  }catch{return false;}
  finally{inFlight--;}
 };
}
// Explicit opt-in, local model only. Existing authorization and deadlines apply.
export function createGovernedLocalAdministratorAdvisory({enabled=false,executeCommitted,timeoutMs=1000}={}){
 return createLocalAdministratorModelAdvisory({enabled,timeoutMs,admitFreeRequest:createDurableLocalAdmission({enabled,executeCommitted})});
}
