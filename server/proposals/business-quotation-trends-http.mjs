// Read-only quotation cohort reporting. Default off, no financial mutation.
import {quotationTrendWindow,summarizeQuotationTrends} from './business-quotation-trends.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const keys=['startDate','endDate','period'];
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'}});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>512)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const v=JSON.parse(raw);
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid reporting filter');
 return quotationTrendWindow(v);
}
export function createBusinessQuotationTrendsHandler({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted trends configuration required');
 const authorize=createAdministratorRequestAuthorizer({connect,verifyCredential,now}),transaction=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/business-admin/quotation-trends')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorize(token);}catch{return reply(403,{status:'denied'});}
  if(!uuid(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let window;try{window=await input(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const client=await connect();let committed=false;
   try{
    const report=await transaction(client,token,admission.actorId,async db=>{
     const result=await db.query("select id,company_id,plan_id,status,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.business_service_requests where created_at >= $1::timestamptz and created_at < $2::timestamptz order by created_at,id limit 10001",[window.startUtc,window.endUtc]);
     if(!Array.isArray(result?.rows)||result.rows.length>10000)throw Error('Complete trend population unavailable');
     const quotes=result.rows.map(r=>({requestId:r.id,companyId:r.company_id,planId:r.plan_id,status:r.status,createdAt:r.created_at}));
     const report=summarizeQuotationTrends({...window,quotes,complete:true});
     const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
     if(check?.rows?.length!==1||check.rows[0].actor!==admission.actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
     return report;
    });
    committed=true;return reply(200,{status:'ok',report});
   }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
  }catch{return reply(503,{status:'unavailable'});}
 };
}
