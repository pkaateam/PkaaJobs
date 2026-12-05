import {projectExecutiveFinancialSummary} from './executive-financial-projection.mjs';
// Inactive founder-only report transport. Never persists report or credentials.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createExecutiveFinancialClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!uuid(founderId)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted executive financial client required');
 const identity=(s=getSession())=>{return enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;};
 return async function loadReport({signal}={}){
  const initial=identity();if(!initial||signal?.aborted)throw Error('Report unavailable');
  const guard=()=>{if(identity()!==initial||signal?.aborted)throw Error('Founder session changed');};
  await ensureSession();guard();
  // Bind the credential to the same verified session snapshot used for dispatch.
  const verified=getSession();
  if(!verified||identity(verified)!==initial)throw Error('Founder session changed');
  const token=verified.accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  guard();
  const response=await fetchImpl(origin+'/business-admin/executive-financial-review',{method:'POST',headers:{Authorization:'Bearer '+token},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  // Discard unread private response bodies when a session changed during
  // transport or the response is not a permitted report. Never parse them.
  try{
   guard();if(response.status!==200||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Report unavailable');
  }catch(error){try{await response.body?.cancel();}catch{}throw error;}
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
  try{
   while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>32768)throw Error('Report too large');raw+=decoder.decode(value,{stream:true});}
   const data=JSON.parse(raw+decoder.decode());guard();
   if(data?.status!=='ok'||!data.report||typeof data.report!=='object')throw Error('Invalid report');
   const report=projectExecutiveFinancialSummary(data.report);
   return {...report,schema:'pkaajobs-executive-financial-review-v1',recognizedRevenueStatus:'not-established',subscriptionActivationEnabled:false,entitlementActivationEnabled:false,productionApproved:false};
  }catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 };
}
