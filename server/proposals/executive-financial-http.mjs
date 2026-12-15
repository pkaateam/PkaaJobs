// Inactive founder-only executive financial report. No payment mutation.
import {buildExecutiveFinancialSummary} from './executive-financial-summary.mjs';
import {readExecutiveFinancialScope} from './executive-financial-snapshot.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createExecutiveFinancialHandler({enabled=false,origin,founderId,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!uuid(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted executive financial configuration required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/business-admin/executive-financial-review')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash||request.body!==null)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  try{const c=await verifyCredential(token);if(c?.sub!==founderId||c.role!=='authenticated'||c.is_anonymous!==false||!uuid(c.session_id)||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000)return reply(403,{status:'denied'});}catch{return reply(403,{status:'denied'});}
  let db,committed=false;
  try{
   db=await connect();
   const report=await run(db,token,founderId,async tx=>{
    const quota=await tx.query('select private.consume_account_access_rate_limit() as allowed');
    if(quota?.rows?.length!==1||typeof quota.rows[0].allowed!=='boolean')throw Error('Admission unavailable');
    if(!quota.rows[0].allowed)return null;
    return buildExecutiveFinancialSummary(await readExecutiveFinancialScope(tx));
   });
   committed=true;return report===null?reply(429,{status:'rate_limited'}):reply(200,{status:'ok',report});
  }catch{return reply(503,{status:'unavailable'});}
  finally{if(db){try{await db.release(!committed||isTransactionConnectionPoisoned(db));}catch{return reply(503,{status:'unavailable'});}}}
 };
}
