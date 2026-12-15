// Aggregate-only business pipeline report. No hosted activation or financial writes.
import {summarizeBusinessPerformance} from './business-performance-report.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'}});
export function createBusinessPerformanceHandler({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted performance reporting configuration required');
 const authorize=createAdministratorRequestAuthorizer({connect,verifyCredential,now}),transaction=createVerifiedTransaction({verifyCredential,now});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/business-admin/performance')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash||request.body!==null)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorize(token);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  try{
   const client=await connect();let committed=false;
   try{
    const report=await transaction(client,token,admission.actorId,async db=>{
     // One statement: quotation and current review heads share a database snapshot.
     const response=await db.query("select q.id,q.company_id,q.plan_id,q.status,h.event_id,h.request_id as review_request_id,h.company_id as review_company_id,h.plan_id as review_plan_id,h.decision from private.business_service_requests q left join private.business_subscription_review_events h on h.request_id=q.id and not exists(select 1 from private.business_subscription_review_events n where n.request_id=h.request_id and n.previous_event_id=h.event_id) order by q.id limit 10001");
     const rows=response?.rows;if(!Array.isArray(rows)||rows.length>10000)throw Error('Complete performance snapshot unavailable');
     const quotes=[],reviewHeads=[],eventIds=new Set();
     for(const r of rows){
      quotes.push({requestId:r.id,companyId:r.company_id,planId:r.plan_id,status:r.status});
      if(r.event_id!==null){
       if(!id(r.event_id)||eventIds.has(r.event_id)||r.review_request_id!==r.id||r.review_company_id!==r.company_id||r.review_plan_id!==r.plan_id)throw Error('Invalid review head');
       eventIds.add(r.event_id);
       reviewHeads.push({requestId:r.review_request_id,companyId:r.review_company_id,planId:r.review_plan_id,decision:r.decision});
      }else if([r.review_request_id,r.review_company_id,r.review_plan_id,r.decision].some(v=>v!==null))throw Error('Inconsistent review head');
     }
     const result=summarizeBusinessPerformance({quotes,reviewHeads,complete:true});
     const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
     if(check?.rows?.length!==1||check.rows[0].actor!==admission.actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
     return result;
    });
    committed=true;return reply(200,{status:'ok',report});
   }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
  }catch{return reply(503,{status:'unavailable'});}
 };
}
