import {createIntegratedDisputeIntake} from './integrated-dispute-intake.mjs';
import {validateDisputeIntake} from './recruitment-dispute-contract.mjs';
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const outcomes={400:'invalid_request',401:'unauthorized',403:'denied',409:'conflict',429:'rate_limited'};
export function createDisputeHttpHandler({enabled=false,origin,...dependencies}={}){
 const configured=enabled===true&&typeof origin==='string'&&/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin);
 const intake=configured?createIntegratedDisputeIntake({...dependencies,enabled:true}):null;
 return async request=>{
  if(!intake)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/recruitment/disputes/intake')return reply(404,{status:'not_found'});
  if(url.search||!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let data;
  try{
   const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
   data=validateDisputeIntake(JSON.parse(raw));
  }catch{return reply(400,{status:'invalid_request'});}
  try{
   const result=await intake(credential,data);
   if(result.status===201&&result.body?.status==='recorded'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(result.body.disputeId))return reply(201,{status:'recorded',disputeId:result.body.disputeId});
   if(Object.hasOwn(outcomes,result.status))return reply(result.status,{status:outcomes[result.status]});
   return reply(503,{status:result.body?.status==='unavailable'?'unavailable':'outcome_unconfirmed'});
  }catch{return reply(503,{status:'outcome_unconfirmed'});}
 };
}
