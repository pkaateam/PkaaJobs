import {validateDisputeIntake} from './recruitment-dispute-contract.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId)&&['candidate','employer'].includes(s.role);
const reply=(status,body)=>({status,body});
 // Review-only service. persist must atomically verify live credential, application
 // participation, quota, deduplication and audit; no production adapter supplied.
export function createDisputeIntake({enabled=false,verifySession,admit,persist}={}){
 return async (credential,input)=>{
  if(enabled!==true||[verifySession,admit,persist].some(f=>typeof f!=='function'))return reply(503,{status:'unavailable'});
  if(typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))return reply(401,{status:'unauthorized'});
  let attempted=false;
  try{
   const s=await verifySession(credential);
   if(!valid(s))return reply(403,{status:'denied'});
   const {ownerId,sessionId,role}=s;
   let data;try{data=validateDisputeIntake(input);}catch{return reply(400,{status:'invalid_request'});}
   const current=async()=>{const x=await verifySession(credential);return valid(x)&&x.ownerId===ownerId&&x.sessionId===sessionId&&x.role===role;};
   if(await admit({credential,ownerId,sessionId,role,operation:'dispute-intake'})!==true)return reply(429,{status:'rate_limited'});
   if(!await current())return reply(403,{status:'denied'});
   attempted=true;
   const result=await persist({credential,ownerId,sessionId,role,...data});
   if(!await current())return reply(503,{status:'outcome_unconfirmed'});
   if(result?.status==='denied')return reply(403,{status:'denied'});
   if(result?.status==='conflict')return reply(409,{status:'conflict'});
   if(result?.status==='rate_limited')return reply(429,{status:'rate_limited'});
   if(result?.status!=='recorded'||result.ownerId!==ownerId||result.applicationId!==data.applicationId||!uuid(result.disputeId))throw Error('Unconfirmed result');
   return reply(201,{status:'recorded',disputeId:result.disputeId});
  }catch{return reply(503,{status:attempted?'outcome_unconfirmed':'unavailable'});}
 };
}
